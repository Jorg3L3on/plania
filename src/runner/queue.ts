// PLA-I60-1: the one place a run is queued. Every insert into agent_runs goes through insertRun:
//   work_key  what the run is about for that agent: task:<KEY>, consulta:<uuid> or general. The partial unique index
//             agent_runs_active_work_unique allows one queued/starting/running run per (agent, project, work_key), so
//             two wakes for the same work coalesce in SQL, from any process, with no check-then-insert race.
//   trigger   why it was queued; lane which cap it counts against; reason what its prompt says it is for.
// A wake that coalesces into a queued run appends its reason there (the run reads every event it absorbed). One that
// coalesces into a live run is kept in `absorbed`; when that run finishes, one retry is queued for it (finishRun).
import { and, eq, inArray, sql } from "drizzle-orm";
import { agentRuns, agents, projects, type Agent, type AgentRun, type RunLane, type RunTrigger } from "../db/schema.js";
import type { Q } from "../mcp/tx.js";
import { roleOf } from "./limits.js";
import { functionOf } from "./functions.js";
import { crewSeatFor } from "./function-seats.js";

export const ACTIVE_STATUSES = ["queued", "starting", "running"] as const;
export const LIVE_STATUSES = ["starting", "running"] as const;
const REASON_MAX = 2000;

// PLA-I67-6: trial:<id> is a skill trial (src/runner/trial.ts); it has no task key.
// PLA-I86-3 (fork PLA-I3-13): sketch:<id> is a «Borrador» of a sketch round (src/sketches/); it has no task key either.
// PLA-I86-8 (fork PLA-I3-19): simuser:<id> is a simulated user's walk of the test copy (src/runner/night/people.ts); no
// task key either.
export const workKeyOf = (taskKey: string | null | undefined, consultaId?: string | null, trialId?: string | null, sketchId?: string | null, simulatedUserId?: string | null): string =>
  simulatedUserId ? `${SIMULATED_PREFIX}${simulatedUserId}` : sketchId ? `sketch:${sketchId}` : trialId ? `trial:${trialId}` : consultaId ? `consulta:${consultaId}` : taskKey ? `task:${taskKey}` : "general";

export const SIMULATED_PREFIX = "simuser:";
/** PLA-I86-8: the simulated user a run walks for, or null when it is not such a run. */
export const simulatedUserOfRun = (run: Pick<AgentRun, "workKey">): string | null => (run.workKey.startsWith(SIMULATED_PREFIX) ? run.workKey.slice(SIMULATED_PREFIX.length) : null);

export const sketchIdOfRun = (run: Pick<AgentRun, "workKey">): string | null => (run.workKey.startsWith("sketch:") ? run.workKey.slice("sketch:".length) : null);

export const consultaIdOfRun = (run: Pick<AgentRun, "workKey">): string | null => (run.workKey.startsWith("consulta:") ? run.workKey.slice("consulta:".length) : null);

export type RunInsert = {
  agent: Pick<Agent, "id">;
  project: { id: string };
  role: string;
  taskKey: string | null;
  consultaId?: string | null;
  trialId?: string | null;
  // PLA-I86-3: a sketch's run: lane sketch, work key sketch:<id>.
  sketchId?: string | null;
  // PLA-I86-8: a simulated user's walk: lane work, work key simuser:<id>.
  simulatedUserId?: string | null;
  trigger: RunTrigger;
  reason?: string | null;
  // Display text for the queued row (the screen shows it); never read for meaning.
  summary: string;
  queuedAt?: Date;
  reserveTokens?: number;
  notBefore?: Date | null;
  // false: a coalesced wake does not add its reason to the run it joins (the brief's plan wakes carry their own).
  appendReason?: boolean;
};

export type RunInserted = { kind: "queued"; run: AgentRun } | { kind: "coalesced"; existing: Pick<AgentRun, "id" | "status"> };

// PLA-I3-12 (PLA-I86-1): in a project on the four functions, work queued for one of the ten roles' seats goes to the
// function that replaces it (the screen's buttons, the brief, consultas and the QA lane alike), so no run of the ten
// roles is queued there. A seat's cadence wake is upkeep and goes to the tender. A skill trial stays on the seat it
// tries. On the ten roles nothing changes: the seat is the agent given, and a run of a role seat has no function.
async function seatOf(tx: Q, input: RunInsert): Promise<{ agentId: string; role: string; fn: string | null }> {
  const [row] = await tx.select().from(agents).where(eq(agents.id, input.agent.id)).limit(1);
  if (!row) return { agentId: input.agent.id, role: input.role, fn: null };
  const [project] = input.trialId ? [] : await tx.select().from(projects).where(eq(projects.id, input.project.id)).limit(1);
  const seat = project ? await crewSeatFor(tx, row, project, input.trigger === "cadence") : row;
  return seat.id === row.id ? { agentId: row.id, role: input.role, fn: functionOf(seat) } : { agentId: seat.id, role: roleOf(seat) ?? input.role, fn: functionOf(seat) };
}

// Insert a queued run, or coalesce into the active run on the same work key.
// `seated` is the seat an earlier pass already chose (the retry below), so the crew lookup runs once.
export async function insertRun(tx: Q, input: RunInsert, seated?: { agentId: string; role: string; fn: string | null }): Promise<RunInserted> {
  const lane: RunLane = input.sketchId ? "sketch" : input.consultaId ? "consulta" : "work";
  const workKey = workKeyOf(input.taskKey, input.consultaId, input.trialId, input.sketchId, input.simulatedUserId);
  const reason = input.reason?.trim() ? input.reason.trim().slice(0, REASON_MAX) : null;
  const seat = seated ?? (await seatOf(tx, input));
  const [row] = await tx
    .insert(agentRuns)
    .values({
      agentId: seat.agentId,
      projectId: input.project.id,
      taskKey: input.taskKey,
      role: seat.role,
      function: seat.fn,
      status: "queued",
      summary: input.summary.slice(0, 500),
      queuedAt: input.queuedAt ?? new Date(),
      reserveTokens: input.reserveTokens ?? 0,
      workKey,
      trigger: input.trigger,
      lane,
      reason,
      notBefore: input.notBefore ?? null,
    })
    .onConflictDoNothing({ target: [agentRuns.agentId, agentRuns.projectId, agentRuns.workKey], where: sql.raw(`status in ('queued', 'starting', 'running')`) })
    .returning();
  if (row) {
    // Delivered when this transaction commits: every worker listening admits within a moment (runner.ts).
    await notifyQueue(tx);
    return { kind: "queued", run: row };
  }
  const [existing] = await tx
    .select({ id: agentRuns.id, status: agentRuns.status })
    .from(agentRuns)
    .where(and(eq(agentRuns.agentId, seat.agentId), eq(agentRuns.projectId, input.project.id), eq(agentRuns.workKey, workKey), inArray(agentRuns.status, [...ACTIVE_STATUSES])))
    .limit(1);
  // The other run ended between the conflict and this read: try once more.
  if (!existing) return insertRun(tx, input, seat);
  if (reason && input.appendReason !== false) {
    // Appended in SQL, so two wakes coalescing at once never overwrite each other's reason.
    const col = existing.status === "queued" ? agentRuns.reason : agentRuns.absorbed;
    const name = existing.status === "queued" ? "reason" : "absorbed";
    await tx
      .update(agentRuns)
      .set({ [name]: sql`right(coalesce(nullif(${col}, '') || E'\n', '') || ${reason}, ${REASON_MAX})` })
      .where(and(eq(agentRuns.id, existing.id), sql`position(${reason} in coalesce(${col}, '')) = 0`));
  }
  return { kind: "coalesced", existing: { id: existing.id, status: existing.status } };
}

// The active run of this agent on this work key, if any.
export async function activeRunOn(tx: Q, agentId: string, projectId: string, workKey: string): Promise<AgentRun | null> {
  const [row] = await tx
    .select()
    .from(agentRuns)
    .where(and(eq(agentRuns.agentId, agentId), eq(agentRuns.projectId, projectId), eq(agentRuns.workKey, workKey), inArray(agentRuns.status, [...ACTIVE_STATUSES])))
    .limit(1);
  return row ?? null;
}

// PLA-I60-2: called after a commit that queued a run, so admission runs in seconds instead of at the next tick.
// The runner registers it; tests and scripts without a runner leave it a no-op.
let kick: () => void = () => {};
export const setQueueKick = (fn: () => void): void => {
  kick = fn;
};
export const kickQueue = (): void => {
  try {
    kick();
  } catch {
    // a kick never fails the write that caused it
  }
};

export const QUEUE_CHANNEL = "plania_runs";
export async function notifyQueue(tx: Q): Promise<void> {
  await tx.execute(sql`select pg_notify(${QUEUE_CHANNEL}, '')`).catch(() => undefined);
}
