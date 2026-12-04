// PLA-I83-5 (fork PLA-I3-4): the loop in shadow. With PLANIA_LOOP=shadow (or on, which does the same until PLA-I3-5) admission and a
// timer call shadowPass: it reads the plan (loadLoopState), works out the runs that should exist (desired), compares them
// with the runs there are (diff) and records each new difference as a loop.diff event. It starts nothing, queues nothing
// and changes no run: the wake table (src/runner/events.ts) keeps doing the waking. With PLANIA_LOOP off (the default) it
// returns at once and reads nothing.
//
// Where loop.diff goes: the events log (the events table), beside the wake.queued rows it is compared with, not a
// domain event (src/store/domain-events.ts): it is what the loop itself thought, an observation for the owner's sessions
// to read with list_events, not a fact about the plan. It is inserted directly under writeTx's global lock, not through
// writeTx (whose emit calls onWriteEvent), so no wake rule ever reads it; the screen's feeds leave it out
// (src/mcp/summary.ts).
import { sql } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { events } from "../../db/schema.js";
import { WRITE_LOCK } from "../../mcp/tx.js";
import { LOOP_DIFF_EVENT } from "../../state/activity.js";
import { desired, diff, diffKey, loopMode, type LoopDiff, type LoopMode, type LoopState } from "./model.js";
import { loadLoopState } from "./state.js";

export { LOOP_DIFF_EVENT };
// At most this many loop.diff rows in one pass; the rest wait for the next one (they are still differences then).
const MAX_PER_PASS = 50;

// The differences already recorded and still there: each is logged once while it lasts, again if it comes back.
const recorded = new Set<string>();
export function resetShadowForTests(): void {
  recorded.clear();
}

export type ShadowPass = { mode: LoopMode; differences: LoopDiff[]; recorded: LoopDiff[] };

function payloadOf(d: LoopDiff, state: LoopState, mode: LoopMode, source: string): { projectId: string; taskKey: string | null; payload: Record<string, unknown> } {
  const slug = (id: string) => state.agents.find((a) => a.id === id)?.slug ?? id;
  const role = (id: string) => state.agents.find((a) => a.id === id)?.role ?? null;
  if (d.kind === "missing") {
    const w = d.want;
    return {
      projectId: w.projectId,
      taskKey: w.taskKey,
      payload: { kind: "missing", mode, source, agent: slug(w.agentId), role: role(w.agentId), task_key: w.taskKey, rule: w.rule, since: new Date(w.since).toISOString() },
    };
  }
  const run = d.run;
  return {
    projectId: run.projectId,
    taskKey: run.taskKey,
    payload: { kind: "extra", mode, source, agent: slug(run.agentId), role: role(run.agentId), task_key: run.taskKey, run_id: run.id, trigger: run.trigger, queued_at: new Date(run.queuedAt).toISOString() },
  };
}

// One pass. Called outside any write (it reads committed state, then makes one write of its own for the events).
export async function shadowPass(db: Db, now: Date, opts: { env?: NodeJS.ProcessEnv; source?: "admission" | "timer" } = {}): Promise<ShadowPass> {
  const mode = loopMode(opts.env ?? process.env);
  if (mode === "off") return { mode, differences: [], recorded: [] };
  const state = await loadLoopState(db, now);
  const differences = diff(desired(state), state.runs);
  const keys = new Set(differences.map(diffKey));
  for (const k of [...recorded]) if (!keys.has(k)) recorded.delete(k);
  const fresh = differences.filter((d) => !recorded.has(diffKey(d))).slice(0, MAX_PER_PASS);
  if (!fresh.length) return { mode, differences, recorded: [] };
  const projectIds = new Set(state.projects.map((p) => p.id));
  const rows = fresh
    .map((d) => payloadOf(d, state, mode, opts.source ?? "admission"))
    .filter((row) => projectIds.has(row.projectId))
    .map((row) => ({ projectId: row.projectId, taskId: null, taskKey: row.taskKey, type: LOOP_DIFF_EVENT, actor: { agent: "plania", session_id: "loop" }, payload: row.payload }));
  // One multi-row insert under the global write lock: list_events promises ids commit in order across projects.
  if (rows.length)
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${WRITE_LOCK})`);
      await tx.insert(events).values(rows);
    });
  for (const d of fresh) recorded.add(diffKey(d));
  return { mode, differences, recorded: fresh };
}

// PLA-I3-4, PLA-I83-5: the loop's own timer, beside admission's. Nothing when PLANIA_LOOP is off.
export const SHADOW_INTERVAL_MS = 60_000;
export function startShadowTimer(db: Db, env: NodeJS.ProcessEnv, log: (line: string) => void = () => {}): () => void {
  if (loopMode(env) === "off") return () => {};
  const t = setInterval(() => {
    void shadowPass(db, new Date(), { env, source: "timer" }).then(
      (r) => r.recorded.length && log(`[loop] ${r.recorded.length} new difference(s) with the wake table`),
      (e: unknown) => log(`[loop] shadow pass failed: ${e instanceof Error ? e.message : String(e)}`),
    );
  }, SHADOW_INTERVAL_MS);
  t.unref?.();
  return () => clearInterval(t);
}
