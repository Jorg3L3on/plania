// PLA-I86-4 (fork PLA-I3-14, El turno de noche): the night's tick, from the heartbeat (src/jobs/heartbeat.ts), every
// minute. It does nothing at all while no project gave night work a share (settings.night.share_pct, default 0).
//   1. Every active mission takes its next step (src/runner/night/missions.ts). The boundary between two steps stops
//      it when the project's night is over, the Mac is on battery, its weekly share is used, or the window is at its
//      limit.
//   2. At night, in a project with a share, every ticket a mission may take gets a waiting mission.
//   3. When no mission is active, the scheduler starts the one with the most value per plan used, in a project whose
//      night, power, share and window allow it. One mission at a time, company-wide (8 GB on this Mac).
//   4. The MacBook (00-macbook M6): while a mission works, its check pass runs or its delivery run is live, Plania holds
//      `caffeinate` (src/runner/night/power.ts); otherwise it lets the Mac sleep. A gap between two ticks inside a
//      night with a mission at work is recorded on the mission (sleeps): a sleep when the Mac says it slept then, else
//      Plania was stopped.
// Nothing here publishes, lands, merges or asks GitHub anything: it queues runs through insertRun and writes its own
// records.
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import type { Q } from "../../mcp/tx.js";
import { agentRuns, machineState, nightMissions, projects, tasks, type NightMission, type NightSleep, type Project, type Task } from "../../db/schema.js";
import { isSessionOf } from "../run-session.js";
import { ST } from "../../state/status.js";
import { ACTIVE_MISSION, RESUMABLE_STOPS, createMission, eligible, passRunning, startMission, stepMission, stopMission, type EndReason } from "./missions.js";
import { loadSettings } from "../limits.js";
import { attemptEstimate, nightBudget, runsOfMission, scoreOf, valueOf } from "./plan.js";
import { holdAwake, lastSleep, readPower, releaseAwake } from "./power.js";
import { isNight, nightOn } from "./settings.js";

export { MISSION_MARK, isMissionRun } from "./mark.js";

// At most this many missions are active at once, across the company.
export const NIGHT_PARALLEL = 1;
// A gap between two ticks longer than this, inside a night with a mission at work, is a sleep or a stop.
export const SLEEP_GAP_MS = 5 * 60_000;

/** Why a project's night work may not start a step now, or null. Battery (or unknown power) is checked after the hour. */
export async function nightStop(db: Db, p: Project, now: Date): Promise<EndReason | null> {
  if (!isNight(p.settings, now)) return "day";
  if ((await readPower()) !== "ac") return "battery";
  const b = await nightBudget(db, p, now);
  if (b.stop === "off") return "share";
  return b.stop;
}

async function heldByNobodyLive(db: Db, m: NightMission, t: Task, now: Date): Promise<boolean> {
  if (!t.leaseUntil || t.leaseUntil.getTime() <= now.getTime()) return true;
  const holder = (t.owner as { session_id?: string } | null)?.session_id;
  const mine = runsOfMission(m).filter((id) => holder && isSessionOf(holder, id));
  if (!mine.length) return false;
  const [run] = await db.select({ status: agentRuns.status }).from(agentRuns).where(eq(agentRuns.id, mine[0]!)).limit(1);
  return !!run && !["queued", "starting", "running"].includes(run.status);
}

export type Candidate = { mission: NightMission; project: Project; value: number; estimate: number; score: number };

/** Missions that may start tonight, best first: value per plan used, then the oldest. */
export async function candidates(db: Db, now: Date): Promise<Candidate[]> {
  const rows = await db
    .select({ m: nightMissions, p: projects, t: tasks })
    .from(nightMissions)
    .innerJoin(projects, eq(projects.id, nightMissions.projectId))
    .innerJoin(tasks, eq(tasks.id, nightMissions.taskId))
    .where(inArray(nightMissions.state, ["waiting", "stopped"]));
  const out: Candidate[] = [];
  const estimates = new Map<string, number>();
  for (const { m, p, t } of rows) {
    if (m.state === "stopped" && !RESUMABLE_STOPS.includes(m.endReason as EndReason)) continue;
    if (!nightOn(p.settings) || p.runsPaused) continue;
    // A stopped mission picks up again only on a ticket still free: Ready, or In progress held by nobody live (no lease,
    // a lapsed one, or the lease of one of this mission's own runs that ended).
    const free = t.status === ST.ready || (t.status === ST.inProgress && (await heldByNobodyLive(db, m, t, now)));
    if (!free) continue;
    const value = valueOf(t);
    if (!estimates.has(p.id)) estimates.set(p.id, (await attemptEstimate(db, p.id, now)).tokens);
    const estimate = estimates.get(p.id)!;
    out.push({ mission: m, project: p, value, estimate, score: scoreOf(value, estimate) });
  }
  return out.sort((a, b) => b.score - a.score || a.mission.createdAt.getTime() - b.mission.createdAt.getTime());
}

export type NightTick = { stepped: number; created: number; started: string | null; awake: boolean };

let chain: Promise<unknown> = Promise.resolve();
/** One pass at a time in this process: two ticks never step the same mission at once. */
export function nightTick(db: Db, now = new Date()): Promise<NightTick> {
  const run = chain.then(() => tick(db, now));
  chain = run.catch(() => undefined);
  return run;
}

const LAST_TICK = "night.last_tick";
async function lastTick(db: Db): Promise<Date | null> {
  const [row] = await db.select({ value: machineState.value }).from(machineState).where(eq(machineState.key, LAST_TICK)).limit(1);
  const at = row?.value.at;
  return typeof at === "string" ? new Date(at) : null;
}
async function markTick(db: Db, now: Date): Promise<void> {
  const value = { at: now.toISOString() };
  await db.insert(machineState).values({ key: LAST_TICK, value }).onConflictDoUpdate({ target: machineState.key, set: { value, updatedAt: sql`now()` } });
}

// The last time a night could not start a mission for lack of AC power, and in which projects: the morning brief
// says so (src/brief/facts.ts), and the Ajustes section shows it. One row, rewritten.
export const POWER_SKIP = "night.power_skip";
async function markPowerSkip(db: Db, slugs: string[], now: Date): Promise<void> {
  const [row] = await db.select({ value: machineState.value }).from(machineState).where(eq(machineState.key, POWER_SKIP)).limit(1);
  const prev = row?.value as { first_at?: string; at?: string; projects?: string[] } | undefined;
  // The same night (the last skip under 12 hours ago) keeps its first time and adds projects.
  const same = prev?.at && now.getTime() - new Date(prev.at).getTime() < 12 * 3_600_000;
  const value = { first_at: same ? prev!.first_at ?? prev!.at : now.toISOString(), at: now.toISOString(), power: await readPower(), projects: [...new Set([...(same ? prev!.projects ?? [] : []), ...slugs])] };
  await db.insert(machineState).values({ key: POWER_SKIP, value }).onConflictDoUpdate({ target: machineState.key, set: { value, updatedAt: sql`now()` } });
}
export type PowerSkip = { first_at: string; at: string; power: string; projects: string[] };
export async function powerSkip(db: Q): Promise<PowerSkip | null> {
  const [row] = await db.select({ value: machineState.value }).from(machineState).where(eq(machineState.key, POWER_SKIP)).limit(1);
  const v = row?.value as Partial<PowerSkip> | undefined;
  return v?.at && v.first_at ? { first_at: v.first_at, at: v.at, power: v.power ?? "unknown", projects: v.projects ?? [] } : null;
}

/** A gap since the last tick, inside the night, with missions at work: recorded on each of them, once. */
async function recordGap(db: Db, active: NightMission[], now: Date): Promise<void> {
  const before = await lastTick(db);
  if (!before || now.getTime() - before.getTime() <= SLEEP_GAP_MS || !active.length) return;
  const sleep = await lastSleep();
  const slept = !!sleep && sleep.slept.getTime() >= before.getTime() - 60_000 && sleep.slept.getTime() <= now.getTime();
  const entry: NightSleep = slept ? { from: sleep!.slept.toISOString(), to: (sleep!.woke.getTime() > sleep!.slept.getTime() ? sleep!.woke : now).toISOString(), cause: "sleep" } : { from: before.toISOString(), to: now.toISOString(), cause: "stopped" };
  for (const m of active) {
    if (m.sleeps.some((s) => s.from === entry.from)) continue;
    await db
      .update(nightMissions)
      .set({ sleeps: [...m.sleeps, entry], updatedAt: now })
      .where(eq(nightMissions.id, m.id));
  }
}

/** Whether anything of a mission is at work: a working or verifying mission, a check pass, or a live delivery run. */
async function atWork(db: Db): Promise<boolean> {
  const [active] = await db.select({ n: sql<number>`count(*)::int` }).from(nightMissions).where(inArray(nightMissions.state, [...ACTIVE_MISSION]));
  if ((active?.n ?? 0) > 0 || passRunning()) return true;
  const [delivering] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(nightMissions)
    .innerJoin(agentRuns, eq(agentRuns.id, nightMissions.deliveryRunId))
    .where(and(eq(nightMissions.state, "passed"), inArray(agentRuns.status, ["queued", "starting", "running"])));
  return (delivering?.n ?? 0) > 0;
}

/**
 * PLA-I86-11 «Parar todo»: every mission at work stops as the owner's (end reason owner, «Lo detuviste tú»), which is
 * final: «Reanudar» never picks it up again. The Mac may sleep. It runs in the ticks' own chain, so a tick never steps a
 * mission this stopped. Returns each stopped mission's ticket title and project.
 */
export function stopNight(db: Db, now = new Date()): Promise<{ what: string; project: string }[]> {
  const run = chain.then(() => stopAtWork(db, now));
  chain = run.catch(() => undefined);
  return run;
}

async function stopAtWork(db: Db, now: Date): Promise<{ what: string; project: string }[]> {
  const rows = await db
    .select({ m: nightMissions, what: tasks.title, project: projects.title })
    .from(nightMissions)
    .innerJoin(tasks, eq(tasks.id, nightMissions.taskId))
    .innerJoin(projects, eq(projects.id, nightMissions.projectId))
    .where(inArray(nightMissions.state, [...ACTIVE_MISSION]));
  const out: { what: string; project: string }[] = [];
  for (const r of rows) {
    const m = await stopMission(db, r.m, now);
    if (m.state === "stopped") out.push({ what: r.what, project: r.project });
  }
  await releaseAwake(db);
  return out;
}

async function tick(db: Db, now: Date): Promise<NightTick> {
  const out: NightTick = { stepped: 0, created: 0, started: null, awake: false };
  // PLA-I86-11: while the company is paused («Parar todo», or Compañía's switch) the night starts nothing, steps
  // nothing and lets the Mac sleep, until the owner resumes.
  if ((await loadSettings(db)).companyPaused) {
    await releaseAwake(db);
    await markTick(db, now);
    return out;
  }
  const on = (await db.select().from(projects)).filter((p) => nightOn(p.settings));
  const active = await db.select().from(nightMissions).where(inArray(nightMissions.state, [...ACTIVE_MISSION]));
  // A project whose share went back to 0 still lets its active missions reach their boundary, where they stop.
  if (!on.length && !active.length && !passRunning()) {
    await releaseAwake(db);
    return out;
  }
  await recordGap(db, active.filter((m) => on.some((p) => p.id === m.projectId && isNight(p.settings, now))), now);
  await markTick(db, now);
  const boundary = (p: Project) => nightStop(db, p, now);
  for (const m of active) {
    await stepMission(db, m, boundary, now);
    out.stepped += 1;
  }
  for (const p of on) {
    if (p.runsPaused || !isNight(p.settings, now)) continue;
    const taken = new Set((await db.select({ taskId: nightMissions.taskId }).from(nightMissions).where(and(eq(nightMissions.projectId, p.id), sql`${nightMissions.state} <> 'passed'`))).map((m) => m.taskId));
    for (const t of await db.select().from(tasks).where(and(eq(tasks.projectId, p.id), eq(tasks.kind, "ticket"), eq(tasks.status, ST.ready)))) {
      if (taken.has(t.id) || !(await eligible(db, p, t, now))) continue;
      await createMission(db, p, t, now);
      out.created += 1;
    }
  }
  const [still] = await db.select({ n: sql<number>`count(*)::int` }).from(nightMissions).where(inArray(nightMissions.state, [...ACTIVE_MISSION]));
  if ((still?.n ?? 0) < NIGHT_PARALLEL) {
    const offPower = new Set<string>();
    for (const c of await candidates(db, now)) {
      const stop = await nightStop(db, c.project, now);
      if (stop === "battery") offPower.add(c.project.slug);
      if (stop) continue;
      const m = await startMission(db, c.mission, now);
      if ((ACTIVE_MISSION as readonly string[]).includes(m.state)) {
        out.started = m.id;
        break;
      }
    }
    if (offPower.size) await markPowerSkip(db, [...offPower], now);
  }
  // The Mac stays awake only while a mission is at work, and only on AC (-s): asleep otherwise.
  if (await atWork(db)) await holdAwake(db, now);
  else await releaseAwake(db);
  out.awake = (await atWork(db)) && (await readPower()) === "ac";
  return out;
}
