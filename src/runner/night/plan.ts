// PLA-I86-4 (fork PLA-I3-14): the plan side of the night shift: what a mission is worth per plan it uses, how much of the week's plan
// night work has used, and whether the current window lets anything start. Read-only. docs/night-shift.md says the
// same in words.
import { and, eq, gt, gte, inArray, isNotNull, like, sql } from "drizzle-orm";
import { agentRuns, nightMissions, type AgentRun, type NightMission, type Project, type Task } from "../../db/schema.js";
import type { Q } from "../../mcp/tx.js";
import { lastReading, loadSettings, planView, weekBounds, weekUsage, type PlanState } from "../limits.js";
import { nightOf } from "./settings.js";

// ---- Value per plan used

// Value comes from what the plan already knows: the ticket's priority, and the owner's own requests first. A request
// is worth 1.5 times its priority's value: above every ticket of its priority, below every ticket of the priority above
// (the factor stays under 2, the step between priorities), the same order get_next uses.
export const PRIORITY_VALUE: Record<string, number> = { P0: 8, P1: 4, P2: 2, P3: 1 };
export const REQUEST_FACTOR = 1.5;
export const valueOf = (t: Pick<Task, "priority" | "origin">): number => (PRIORITY_VALUE[t.priority ?? ""] ?? 1) * (t.origin === "owner" ? REQUEST_FACTOR : 1);

// Plan used is estimated from what similar runs cost: the median plan used (input + output tokens) of the worker runs
// (role taller) that ended with known usage on a ticket in the last 30 days, in the project, else across the company.
// On the MacBook (M3) an attempt is one worker run and Plania's own check pass, which uses no plan; the verifier field
// stays 0 so the screen and the fork's shape read the same. With nothing known, DEFAULT_RUN_TOKENS per run.
export const SIMILAR_DAYS = 30;
export const DEFAULT_RUN_TOKENS = 200_000;
const used = (r: Pick<AgentRun, "inputTokens" | "outputTokens">): number => Number(r.inputTokens) + Number(r.outputTokens);
const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : Math.round((s[mid - 1]! + s[mid]!) / 2);
};

export type AttemptEstimate = { tokens: number; worker: number; verifier: number; from: "project" | "company" | "default" };

export async function attemptEstimate(db: Q, projectId: string, now: Date): Promise<AttemptEstimate> {
  const since = new Date(now.getTime() - SIMILAR_DAYS * 86_400_000);
  // Work-lane runs only: a sketch round's runs and the owner's questions are not work.
  const runs = await db
    .select({ projectId: agentRuns.projectId, inputTokens: agentRuns.inputTokens, outputTokens: agentRuns.outputTokens })
    .from(agentRuns)
    .where(
      and(
        inArray(agentRuns.status, ["ok", "fail"]),
        eq(agentRuns.role, "taller"),
        eq(agentRuns.lane, "work"),
        gt(agentRuns.queuedAt, since),
        isNotNull(agentRuns.taskKey),
        isNotNull(agentRuns.endedAt),
        sql`${agentRuns.inputTokens} + ${agentRuns.outputTokens} > 0`,
      ),
    );
  const mine = runs.filter((r) => r.projectId === projectId);
  for (const [scope, from] of [[mine, "project"], [runs, "company"]] as const) {
    const worker = median(scope.map(used));
    if (worker != null) return { tokens: worker, worker, verifier: 0, from };
  }
  return { tokens: DEFAULT_RUN_TOKENS, worker: DEFAULT_RUN_TOKENS, verifier: 0, from: "default" };
}

/** Value per million tokens of one attempt: the scheduler's order, highest first. */
export const scoreOf = (value: number, estimateTokens: number): number => value / (Math.max(estimateTokens, 1) / 1_000_000);

// ---- The week's share and the window

export type NightStop = "off" | "share" | "window" | "unknown";
export type NightBudget = {
  share_pct: number;
  // Points of the seven-day window night missions of this project used this week; null when it cannot be known.
  used_pct: number | null;
  night_tokens: number;
  week_tokens: number;
  seven_day_pct: number | null;
  window: PlanState;
  week_starts: string;
  // Why nothing may start now, or null when night work may go on.
  stop: NightStop | null;
};

/** Every run a mission started, by id. */
export const runsOfMission = (m: Pick<NightMission, "attempts" | "deliveryRunId">): string[] => [
  ...m.attempts.flatMap((a) => [a.worker_run, a.verifier_run]).filter((x): x is string => !!x),
  ...(m.deliveryRunId ? [m.deliveryRunId] : []),
];

// The plan's own week: the seven days before its reset when the last reading names one still ahead, else Monday 00:00.
async function weekStartOf(db: Q, now: Date): Promise<Date> {
  const reading = await lastReading(db);
  const reset = reading?.sevenDayResetsAt;
  if (reset && reset.getTime() > now.getTime()) return new Date(reset.getTime() - 7 * 86_400_000);
  return (await weekBounds(db, now)).startsAt;
}

/**
 * How much of the week's plan this project's night missions used, and whether night work may start anything now.
 *
 * - The plan's seven-day window is read from planReadings (seven_day_pct, the last reading). The tokens behind one point
 *   of it are this week's plan used by every run (input + output, weekUsage) divided by seven_day_pct.
 * - Night used = the plan used by this project's mission runs started this week, in points: night tokens × seven_day_pct
 *   / week tokens. No night tokens yet is 0 points. Night tokens with no reading, or a reading at 0, is unknown: stop.
 * - Night work stops when used ≥ share_pct (share), and whenever the current window, as planView reads planReadings,
 *   is stopped or unknown (window), with the screen's override ignored: the night never goes past the window's limit.
 */
export async function nightBudget(db: Q, project: Pick<Project, "id" | "settings">, now: Date): Promise<NightBudget> {
  const share = nightOf(project.settings).share_pct;
  const start = await weekStartOf(db, now);
  const reading = await lastReading(db);
  const settings = await loadSettings(db);
  const view = planView(reading, settings.planGuardPct, now, false);
  const week = (await weekUsage(db, { kind: "all" }, start)).used;
  const ids = (await db.select({ attempts: nightMissions.attempts, deliveryRunId: nightMissions.deliveryRunId }).from(nightMissions).where(eq(nightMissions.projectId, project.id))).flatMap(runsOfMission);
  // PLA-I86-8: simulated users' walks are night work of the project too, inside the same share. Only walks queued from a
  // day before the week's start are looked at, so the read stays bounded.
  const walks = await db
    .select({ id: agentRuns.id })
    .from(agentRuns)
    .where(and(eq(agentRuns.projectId, project.id), gt(agentRuns.queuedAt, new Date(start.getTime() - 86_400_000)), like(agentRuns.workKey, "simuser:%")));
  for (const w of walks) ids.push(w.id);
  const [row] = ids.length
    ? await db
        .select({ n: sql<string>`coalesce(sum(${agentRuns.inputTokens} + ${agentRuns.outputTokens}), 0)` })
        .from(agentRuns)
        .where(and(inArray(agentRuns.id, ids), gte(sql`coalesce(${agentRuns.startedAt}, ${agentRuns.queuedAt})`, start)))
    : [{ n: "0" }];
  const night = Number(row?.n ?? 0);
  const seven = view.seven_day_pct;
  const usedPct = night === 0 ? 0 : seven != null && seven > 0 && week > 0 ? (night * seven) / week : null;
  const stop: NightStop | null = share <= 0 ? "off" : view.state === "stopped" ? "window" : view.state === "unknown" ? "unknown" : usedPct == null ? "unknown" : usedPct >= share ? "share" : null;
  return { share_pct: share, used_pct: usedPct, night_tokens: night, week_tokens: week, seven_day_pct: seven, window: view.state, week_starts: start.toISOString(), stop };
}
