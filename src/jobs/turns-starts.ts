// PLA-I108-1: the turn watchdog's part for work that stopped at its start. The loop retries a start that failed for a
// cause on the machine by itself, quickly, a few times (src/runner/loop/model.ts markStartRetries). When those tries run
// out the step's newest run is the failed one: its turn is «failed», the initiative shows under «Te toca» with the reason
// and its retry, and before this nothing looked at it again. Every sweep (a minute), per project:
//   - the open steps are grouped by initiative (a loose ticket is its own group);
//   - a group with a Ready step that could not start, or a run waiting in the queue, and no run live on any of its
//     steps, is idle; one that stays idle for IDLE_GRACE_MS (two minutes) is acted on:
//       * its first step (by phase) that may be tried again now, of those whose newest run failed at start for a machine
//         cause, is queued again, and a turn.start_retried event on the step says so;
//       * a run of it that only waits in the queue gets admission woken (no event: it costs one admission pass).
// PLA-408: one step was queued again every 11 minutes for days, some 370 times: its branch was checked out in a folder
// of another session, which Plania must not touch, and no retry could change that. So when a step may be tried again:
//   - «branch in another folder»: while a folder outside Plania's root holds the branch nothing is queued and nothing is
//     written; the pass that finds it free queues the step at once. The read is one local `git worktree list`;
//   - any other machine cause (and that one, when the holder is Plania's own busy folder, is on another machine, or git
//     cannot say): after startRetryWait, which doubles with each slow retry that failed, up to START_RETRY_MAX_MS.
// A step that may not be tried yet does not keep its siblings waiting.
// A Ready step no run ever reached is the loop's and the older watchdog's (turn «nobody», src/jobs/turns.ts). Nothing
// here raises a card or a notification: the step's own «No pudo arrancar» card is already the owner's.
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { tasks, type Project } from "../db/schema.js";
import type { ProjectTicket } from "../api/etapa.js";
import { workPatternOf } from "../camino/store.js";
import { recordEvent, SYSTEM_ACTOR } from "../mcp/tx.js";
import { workPlaceOf } from "../runner/parallel-steps.js";
import { kickQueue, notifyQueue } from "../runner/queue.js";
import { failedStartOf, isMachineStartFailure, retryFailedStart, type FailedStart } from "../runner/start-retry.js";
import { defaultGit, heldOutside, repoPathOf, worktreeRoot, type GitFn } from "../runner/worktree.js";
import { ST } from "../state/status.js";

export const IDLE_GRACE_MS = 2 * 60_000;
export const START_RETRY_WINDOW_MS = 10 * 60_000;
export const START_RETRY_MAX_MS = 2 * 60 * 60_000;
/** The wait after the last of `retries` slow retries in a row that failed: 10, 20, 40, 80 minutes, then two hours. */
export const startRetryWait = (retries: number): number => (retries < 1 ? 0 : Math.min(START_RETRY_WINDOW_MS * 2 ** (retries - 1), START_RETRY_MAX_MS));
export const START_RETRIED_EVENT = "turn.start_retried";

// When each group was first seen idle. In memory: after a restart the two minutes start again.
const firstIdle = new Map<string, number>();
// PLA-408: the steps whose branch the last pass saw held outside. In memory: after a restart a step freed meanwhile
// waits what is left of its startRetryWait at most.
const seenHeld = new Set<string>();
export const resetStartWatchForTests = () => {
  firstIdle.clear();
  seenHeld.clear();
};

type Row = Pick<ProjectTicket, "key" | "status" | "phase" | "parent_key" | "arranque" | "turn">;

const failedAtStart = (r: Row): boolean => r.status === ST.ready && r.turn?.turn === "failed" && isMachineStartFailure(r.arranque?.summary);

/** The steps of an idle group that could not start for a machine cause, first by phase; and whether a run of the
 *  group waits in the queue. Null when the group is not idle (a run is live on it, or nothing of it waits to start). */
export function idleGroup(rows: Row[]): { failed: Row[]; queued: boolean } | null {
  if (rows.some((r) => r.turn?.turn === "agent_working")) return null;
  const failed = rows
    .filter(failedAtStart)
    .sort((a, b) => (a.phase ?? 999) - (b.phase ?? 999) || a.key.localeCompare(b.key));
  const queued = rows.some((r) => r.turn?.turn === "agent_queued" && r.turn.reason === "run_queued");
  return failed.length || queued ? { failed, queued } : null;
}

type StartSweep = { planHolds?: boolean; env?: NodeJS.ProcessEnv; git?: GitFn };
type WatchedProject = Pick<Project, "id" | "slug" | "settings">;

/** Whether a folder outside Plania's root holds the branch this step's run needs. null: not known from here. */
async function branchHeld(db: Db, p: WatchedProject, step: { id: string; key: string; branch: string | null }, last: FailedStart, o: StartSweep): Promise<boolean | null> {
  if (last.reason !== "branch in another folder" || last.remote) return null;
  const { at } = await workPlaceOf(db, step, last.role, await workPatternOf(db, p.id));
  return heldOutside({ repo: repoPathOf(p.slug, p.settings, o.env), root: worktreeRoot(o.env), project: p.slug, key: at.folderKey, branch: at.branch }, o.git ?? defaultGit);
}

/** One project's pass. planHolds: the plan guard holds every new run, so nothing is retried. Returns the runs queued. */
export async function sweepFailedStarts(db: Db, p: WatchedProject, rows: Row[], now: Date, o: StartSweep = {}): Promise<number> {
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    if (!r.turn) continue;
    const g = r.parent_key ?? r.key;
    groups.set(g, [...(groups.get(g) ?? []), r]);
  }
  let retried = 0;
  let kick = false;
  const prefix = `${p.id}:`;
  const seen = new Set<string>();
  for (const [g, list] of groups) {
    const idle = idleGroup(list);
    if (!idle) continue;
    const mark = `${prefix}${g}`;
    seen.add(mark);
    const first = firstIdle.get(mark) ?? now.getTime();
    firstIdle.set(mark, first);
    if (now.getTime() - first < IDLE_GRACE_MS || o.planHolds) continue;
    if (idle.queued) kick = true;
    for (const { key } of idle.failed) {
      const [t] = await db.select({ id: tasks.id, key: tasks.key, branch: tasks.branch }).from(tasks).where(and(eq(tasks.projectId, p.id), eq(tasks.key, key))).limit(1);
      const last = t ? await failedStartOf(db, p.id, key) : null;
      if (!t || !last) continue;
      const held = await branchHeld(db, p, t, last, o);
      if (held) {
        seenHeld.add(`${prefix}${key}`);
        continue;
      }
      const freed = held === false && seenHeld.has(`${prefix}${key}`);
      if (!freed && last.lastRetryAt && now.getTime() - last.lastRetryAt.getTime() < startRetryWait(last.slowRetries)) continue;
      const run = await retryFailedStart(db, p, key, last, now);
      if (!run) continue;
      seenHeld.delete(`${prefix}${key}`);
      await recordEvent(db, p, { actor: SYSTEM_ACTOR, system: true, tool: "turn.watchdog" }, START_RETRIED_EVENT, { id: t.id, key }, { run_id: run.runId, agent: run.agent, group: g, idle_ms: now.getTime() - first });
      retried += 1;
      break;
    }
  }
  for (const k of firstIdle.keys()) if (k.startsWith(prefix) && !seen.has(k)) firstIdle.delete(k);
  const stillFailed = new Set(rows.filter(failedAtStart).map((r) => `${prefix}${r.key}`));
  for (const k of seenHeld) if (k.startsWith(prefix) && !stillFailed.has(k)) seenHeld.delete(k);
  if (kick || retried) {
    await notifyQueue(db);
    kickQueue();
  }
  return retried;
}
