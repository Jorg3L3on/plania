// PLA-I86-8 (fork PLA-I3-19, usuarios simulados, docs/maintenance.md): simulated users and their results.
//   user    a goal in the owner's plain words, the part of the product it belongs to (an initiative or a ticket with no
//           initiative, or a goal: the parts of the Producto map) and the steps it may take. The owner writes them
//           (his screen's cookie routes, src/api/simulated.ts); no agent does.
//   result  whether one walk reached the goal, written only by the run that walked (record_simulated_result, its own
//           run token: a live run whose work key is simuser:<that user>). One per run.
//   number  per part: of its active users with a result, how many reached their goal in their latest walk. Read by the
//           Producto map into the tile's «7 de 10 personas lo logran». It never proves a behaviour (callerOf never
//           counts a walk as the verifier) and never changes a tile's colour (the colour is scenario results only).
// Every read is bounded by the project and, for results, by the latest row per user (distinct on); no whole table is
// read to be filtered here.
import { and, asc, count, eq, sql } from "drizzle-orm";
import type { Identity } from "../auth/tokens.js";
import type { Db } from "../db/client.js";
import { agentRuns, goals, simulatedUserResults, simulatedUsers, tasks, type SimulatedUser } from "../db/schema.js";
import { ToolError } from "../mcp/errors.js";
import { findProject } from "../mcp/queries.js";
import { writeTx, type Ctx, type Q } from "../mcp/tx.js";
import { simulatedUserOfRun } from "../runner/queue.js";

export const SIM_GOAL_MAX = 300;
export const SIM_STEPS_MAX = 12;
export const SIM_STEP_MAX = 200;
export const SIM_NOTE_MAX = 300;
export const SIM_USERS_MAX = 50; // per project
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The part a user belongs to, as the map names parts: the task's id, or the goal's. */
export const partOfUser = (u: Pick<SimulatedUser, "taskId" | "goalId">): string | null => u.taskId ?? u.goalId ?? null;

export type SimulatedUserView = { id: string; part_id: string | null; goal: string; steps: string[]; state: string; last: { reached: boolean; at: string } | null };

/** A user's latest result, as the distinct-on read gives it. */
export type LatestResult = { userId: string; reached: boolean; at: Date };

/** The latest result of every user of the project: one row per user. */
async function latestResults(db: Q, projectId: string): Promise<LatestResult[]> {
  const res = await db.execute<{ user_id: string; reached: boolean; at: Date | string }>(sql`
    select distinct on (user_id) user_id, reached, at
      from simulated_user_results
     where project_id = ${projectId}
     order by user_id, at desc`);
  return res.rows.map((r) => ({ userId: r.user_id, reached: r.reached, at: r.at instanceof Date ? r.at : new Date(r.at) }));
}

// ---- The owner's records

export type NewSimulatedUser = { part_id?: unknown; goal?: unknown; steps?: unknown };
type Refusal = { error: "INVALID_BODY"; field: string; hint: string } | { error: "NO_PART" } | { error: "TOO_MANY" };

/** Checks the owner's body; the part must be one of the project's map parts: an initiative or a ticket with none, or a goal. */
export async function createSimulatedUser(db: Db, projectId: string, body: NewSimulatedUser): Promise<{ ok: true; user: SimulatedUser } | ({ ok: false } & Refusal)> {
  const goal = typeof body.goal === "string" ? body.goal.trim() : "";
  if (!goal || goal.length > SIM_GOAL_MAX) return { ok: false, error: "INVALID_BODY", field: "goal", hint: `1 to ${SIM_GOAL_MAX} characters` };
  const steps = Array.isArray(body.steps) ? body.steps.filter((s): s is string => typeof s === "string").map((s) => s.trim()).filter(Boolean) : [];
  if (!Array.isArray(body.steps) || !steps.length || steps.length > SIM_STEPS_MAX || steps.some((s) => s.length > SIM_STEP_MAX)) return { ok: false, error: "INVALID_BODY", field: "steps", hint: `1 to ${SIM_STEPS_MAX} lines of up to ${SIM_STEP_MAX} characters` };
  const partId = typeof body.part_id === "string" && UUID.test(body.part_id) ? body.part_id : null;
  if (!partId) return { ok: false, error: "INVALID_BODY", field: "part_id", hint: "the id of a part of the map" };
  // The part check, the count and the insert in one transaction (the fork counted outside its write).
  return db.transaction(async (tx) => {
    const [task] = await tx.select({ kind: tasks.kind, parentId: tasks.parentId }).from(tasks).where(and(eq(tasks.id, partId), eq(tasks.projectId, projectId))).limit(1);
    const isPart = !!task && (task.kind === "initiative" || (task.kind === "ticket" && !task.parentId));
    const [goalRow] = isPart ? [] : await tx.select({ id: goals.id }).from(goals).where(and(eq(goals.id, partId), eq(goals.projectId, projectId))).limit(1);
    if (!isPart && !goalRow) return { ok: false as const, error: "NO_PART" as const };
    // One writer at a time per project, so two posts cannot both pass the count.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`simulated_users:${projectId}`}))`);
    const [n] = await tx.select({ n: count() }).from(simulatedUsers).where(and(eq(simulatedUsers.projectId, projectId), eq(simulatedUsers.state, "active")));
    if ((n?.n ?? 0) >= SIM_USERS_MAX) return { ok: false as const, error: "TOO_MANY" as const };
    const [user] = await tx
      .insert(simulatedUsers)
      .values({ projectId, taskId: isPart ? partId : null, goalId: goalRow ? partId : null, goal, steps })
      .returning();
    return { ok: true as const, user: user! };
  });
}

export async function retireSimulatedUser(db: Db, projectId: string, id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const rows = await db
    .update(simulatedUsers)
    .set({ state: "retired", updatedAt: new Date() })
    .where(and(eq(simulatedUsers.id, id), eq(simulatedUsers.projectId, projectId)))
    .returning({ id: simulatedUsers.id });
  return rows.length > 0;
}

export async function listSimulatedUsers(db: Q, projectId: string): Promise<SimulatedUserView[]> {
  const users = await db.select().from(simulatedUsers).where(eq(simulatedUsers.projectId, projectId)).orderBy(asc(simulatedUsers.createdAt));
  if (!users.length) return [];
  const latest = new Map((await latestResults(db, projectId)).map((r) => [r.userId, r]));
  return users.map((u) => {
    const last = latest.get(u.id);
    return { id: u.id, part_id: partOfUser(u), goal: u.goal, steps: u.steps, state: u.state, last: last ? { reached: last.reached, at: last.at.toISOString() } : null };
  });
}

// ---- The number per part

export type PeopleCount = { reached: number; total: number };

/** Per part: of its active users with a result, how many reached their goal in their latest walk. Pure. */
export function peopleByPart(users: Pick<SimulatedUser, "id" | "taskId" | "goalId" | "state">[], results: Pick<LatestResult, "userId" | "reached" | "at">[]): Map<string, PeopleCount> {
  const latest = new Map<string, Pick<LatestResult, "reached" | "at">>();
  for (const r of results) {
    const had = latest.get(r.userId);
    if (!had || r.at.getTime() > had.at.getTime()) latest.set(r.userId, r);
  }
  const out = new Map<string, PeopleCount>();
  for (const u of users) {
    const part = partOfUser(u);
    if (!part || u.state !== "active") continue;
    const last = latest.get(u.id);
    if (!last) continue;
    const c = out.get(part) ?? { reached: 0, total: 0 };
    c.total += 1;
    if (last.reached) c.reached += 1;
    out.set(part, c);
  }
  return out;
}

export async function projectPeople(db: Q, projectId: string): Promise<Map<string, PeopleCount>> {
  const users = await db
    .select({ id: simulatedUsers.id, taskId: simulatedUsers.taskId, goalId: simulatedUsers.goalId, state: simulatedUsers.state })
    .from(simulatedUsers)
    .where(and(eq(simulatedUsers.projectId, projectId), eq(simulatedUsers.state, "active")));
  if (!users.length) return new Map();
  return peopleByPart(users, await latestResults(db, projectId));
}

// ---- The walk's own result (record_simulated_result)

export type SimulatedResultInput = { project: string; reached: boolean; note?: string };

/** Only the live run that walks for a simulated user, by its own run token, records that walk's result. */
export async function recordSimulatedResult(db: Db, input: SimulatedResultInput, identity: Pick<Identity, "runId"> | null | undefined, ctx: Ctx) {
  const p = await findProject(db, input.project);
  const runId = identity?.runId;
  const [run] = runId && UUID.test(runId) ? await db.select().from(agentRuns).where(eq(agentRuns.id, runId)).limit(1) : [];
  const userId = run ? simulatedUserOfRun(run) : null;
  if (!run || !userId || !UUID.test(userId) || run.projectId !== p.id || !["starting", "running"].includes(run.status)) {
    throw new ToolError("SIMULATED_USER_ONLY", { hint: "only the run Plania started for a simulated user records its walk" });
  }
  if (typeof input.reached !== "boolean") throw new ToolError("INVALID_FILTER", { field: "reached", hint: "true or false" });
  const note = (input.note ?? "").trim().slice(0, SIM_NOTE_MAX);
  return writeTx(db, p, ctx, async (tx, emit) => {
    const [user] = await tx.select({ id: simulatedUsers.id }).from(simulatedUsers).where(and(eq(simulatedUsers.id, userId), eq(simulatedUsers.projectId, p.id))).limit(1);
    if (!user) throw new ToolError("SIMULATED_USER_ONLY", { hint: "the simulated user is gone" });
    const [row] = await tx
      .insert(simulatedUserResults)
      .values({ projectId: p.id, userId, runId: run.id, reached: input.reached, note })
      .onConflictDoUpdate({ target: simulatedUserResults.runId, set: { reached: input.reached, note, at: sql`now()` } })
      .returning();
    // The log names ids and the outcome only.
    await emit("simulated_user.walked", null, { user_id: userId, reached: input.reached });
    return { simulated_user: userId, reached: row!.reached };
  });
}
