// PLA-I86-8 (fork PLA-I3-19, usuarios simulados, docs/maintenance.md): simulated users walk the product's test copy on
// nights with plan left over. From the heartbeat, every minute, after the night's own tick (src/runner/night/index.ts):
//   planLeftOver   the night scheduler's report for one project: plan is left over only at night, on AC power, with the
//                  project's share not used up, the window neither at its limit nor unknown (nightStop: the same reading
//                  missions use), and no mission that could still use the plan: none active anywhere (one at a time,
//                  company-wide) and none waiting that could start now.
//   peopleTick     where plan is left over, one simulated user at a time company-wide walks: the active user of that
//                  project that walked least recently and not in the last WALK_EVERY_MS, as one run on the verifier's
//                  seat (the verifier function, or the QA seat on the ten roles) with work key simuser:<id>. The run is
//                  tool-limited: of Plania's tools it is offered record_simulated_result only (SIMULATED_TOOLS, the
//                  runner), it never resumes a session, and it never judges as the verifier (callerOf). It walks the test
//                  copy (Máquinas' «inicio» copy, the app from the branch where accepted work lands) at a loopback
//                  address, never production: no such copy answering, no walk. It never starts a copy.
// On the MacBook (PLA-I86-8, 00-macbook M5): a walk is optional work, so before queueing one peopleTick reads the machine
// the way admission does (readMachine) and queues nothing when memory or disk is short, or when the reading is off
// (why "memory"). Admission holds a walk queued earlier while memory is short even with nothing else live
// (src/runner/runner.ts admit, hold "machine"), where an ordinary first run would start.
// A project with no night share, or no simulated user, sees nothing new. The plan its walks use counts against the
// project's night share (nightBudget). Nothing here lands, merges or publishes.
import { and, asc, eq, inArray, like, max, sql } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { agentRuns, nightMissions, projects, simulatedUsers, type Project, type SimulatedUser } from "../../db/schema.js";
import { copiasRead } from "../../maquinas/copias.js";
import { verifierAgent } from "../../world/admission.js";
import { appUrl, type Copia } from "../../../ui/src/lib/cuarto.js";
import { livePidsOn, memoryRoom, readMachine, workerId, type MachineFacts } from "../admission.js";
import { loadSettings } from "../limits.js";
import { ACTIVE_STATUSES, SIMULATED_PREFIX, insertRun, simulatedUserOfRun } from "../queue.js";
import { worktreeRoot } from "../worktree.js";
import { candidates, nightStop } from "./index.js";
import { ACTIVE_MISSION } from "./missions.js";
import { nightOn } from "./settings.js";

export { SIMULATED_TOOLS } from "./mark.js";
export const SIMULATED_MARK = "[simulated user]";
// One walk per user per night, at most.
export const WALK_EVERY_MS = 12 * 3_600_000;
// One walk at a time, across the company.
export const PEOPLE_PARALLEL = 1;

export type LeftOver = { left: true } | { left: false; why: "off" | "day" | "battery" | "share" | "window" | "unknown" | "missions" };

/** Whether the night scheduler reports plan left over for this project now. See the top of the file. */
export async function planLeftOver(db: Db, p: Project, now: Date): Promise<LeftOver> {
  if (!nightOn(p.settings)) return { left: false, why: "off" };
  const stop = await nightStop(db, p, now);
  if (stop) return { left: false, why: stop === "day" || stop === "battery" || stop === "share" || stop === "window" ? stop : "unknown" };
  const [active] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(nightMissions)
    .where(inArray(nightMissions.state, [...ACTIVE_MISSION]));
  if ((active?.n ?? 0) > 0) return { left: false, why: "missions" };
  for (const c of await candidates(db, now)) if (!(await nightStop(db, c.project, now))) return { left: false, why: "missions" };
  return { left: true };
}

/** The test copy's address, when it answers on this machine (a copy that is on, or one outside Plania); null otherwise. */
export async function testCopyUrl(db: Db, p: Pick<Project, "slug">): Promise<string | null> {
  const read = await copiasRead(db, p.slug).catch(() => null);
  const c = read?.copias.find((x) => x.kind === "inicio");
  return c ? appUrl(c as unknown as Copia) : null;
}

export const isLoopback = (url: string): boolean => {
  try {
    const h = new URL(url).hostname.replace(/^\[|\]$/g, "");
    return h === "localhost" || h === "127.0.0.1" || h === "::1" || h.endsWith(".localhost");
  } catch {
    return false;
  }
};

/** What the walk is told: the goal, the steps it may take, the copy, and how to report. Never more. */
export function simulatedReason(u: Pick<SimulatedUser, "goal" | "steps">, url: string, slug: string): string {
  return [
    `${SIMULATED_MARK} You are a simulated user of the product, not a builder or a judge. Walk the product's test copy at ${url} as a person would, with a browser, and try to reach this goal: "${u.goal}".`,
    "You may only take these steps:",
    ...u.steps.map((s) => `- ${s}`),
    `Change no code, file or setting, and touch nothing but that address: never production, never another site. Type no real data: invent it (example.com addresses). When you reach the goal, or cannot go on, call record_simulated_result once (project ${slug}, reached true or false, a one-line note on where it stopped) and stop.`,
  ].join("\n");
}

/** PLA-I86-8: whether the Mac has room for a walk: memory for one more run over the floor, and disk. No reading: no. */
export function walkRoom(f: MachineFacts | null, minFreeMb: number, minFreeDiskGb: number): boolean {
  return !!f && f.freeDiskGb >= minFreeDiskGb && memoryRoom(f, minFreeMb, 0);
}

export type PeopleDeps = {
  copyUrl?: (db: Db, p: Project) => Promise<string | null>;
  // The machine reading admission uses; tests inject it. Null: the check is off, and a walk does not start.
  machine?: () => Promise<MachineFacts | null>;
  env?: NodeJS.ProcessEnv;
};
export type PeopleTick = { started: string | null; why: Record<string, string> };

/** One pass: at most one simulated user starts, in a project with plan left over. See the top of the file. */
export async function peopleTick(db: Db, now = new Date(), deps: PeopleDeps = {}): Promise<PeopleTick> {
  const out: PeopleTick = { started: null, why: {} };
  const users = await db.select().from(simulatedUsers).where(eq(simulatedUsers.state, "active")).orderBy(asc(simulatedUsers.createdAt));
  if (!users.length) return out;
  const live = await db
    .select({ id: agentRuns.id })
    .from(agentRuns)
    .where(and(inArray(agentRuns.status, [...ACTIVE_STATUSES]), like(agentRuns.workKey, `${SIMULATED_PREFIX}%`)))
    .limit(PEOPLE_PARALLEL);
  if (live.length >= PEOPLE_PARALLEL) {
    out.why["*"] = "walking";
    return out;
  }
  const projectIds = [...new Set(users.map((u) => u.projectId))];
  const rows = await db.select().from(projects).where(inArray(projects.id, projectIds)).orderBy(asc(projects.slug));
  let room: boolean | null = null;
  for (const p of rows) {
    if (p.runsPaused) continue;
    const left = await planLeftOver(db, p, now);
    if (!left.left) {
      out.why[p.slug] = left.why;
      continue;
    }
    // The user that walked least recently, and not within WALK_EVERY_MS: each user's last walk, one row per work key.
    const walks = await db
      .select({ workKey: agentRuns.workKey, at: max(agentRuns.queuedAt) })
      .from(agentRuns)
      .where(and(eq(agentRuns.projectId, p.id), like(agentRuns.workKey, `${SIMULATED_PREFIX}%`)))
      .groupBy(agentRuns.workKey);
    const last = new Map(walks.map((w) => [simulatedUserOfRun(w), w.at ? new Date(w.at).getTime() : 0]));
    const lastWalk = (id: string) => last.get(id) ?? 0;
    const due = users
      .filter((u) => u.projectId === p.id && now.getTime() - lastWalk(u.id) >= WALK_EVERY_MS)
      .sort((a, b) => lastWalk(a.id) - lastWalk(b.id) || a.createdAt.getTime() - b.createdAt.getTime());
    if (!due.length) {
      out.why[p.slug] = "walked";
      continue;
    }
    // Only a copy that is already running: this never starts one (it adds no server to the Mac).
    const url = await (deps.copyUrl ?? testCopyUrl)(db, p).catch(() => null);
    if (!url || !isLoopback(url)) {
      out.why[p.slug] = "no_copy";
      continue;
    }
    // PLA-I86-8: the Mac's memory and disk, read once per pass, as admission reads them.
    if (room === null) {
      const env = deps.env ?? process.env;
      const settings = await loadSettings(db);
      const minFreeMb = env.PLANIA_MIN_FREE_MB !== undefined ? Number(env.PLANIA_MIN_FREE_MB) : settings.minFreeMb;
      const facts = await (deps.machine ?? (async () => readMachine(worktreeRoot(env), env, await livePidsOn(db, workerId(env)))))().catch(() => null);
      room = walkRoom(facts, minFreeMb, settings.minFreeDiskGb);
    }
    if (!room) {
      out.why[p.slug] = "memory";
      continue;
    }
    const seat = await verifierAgent(db, p);
    if (!seat) {
      out.why[p.slug] = "no_seat";
      continue;
    }
    const u = due[0]!;
    const q = await insertRun(db, {
      agent: seat,
      project: { id: p.id },
      role: "qa",
      taskKey: null,
      simulatedUserId: u.id,
      trigger: "event",
      reason: simulatedReason(u, url, p.slug),
      summary: "Simulated user: a walk of the test copy",
      queuedAt: now,
    });
    out.started = q.kind === "queued" ? q.run.id : q.existing.id;
    out.why[p.slug] = "started";
    break;
  }
  return out;
}
