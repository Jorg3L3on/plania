// PLA-I111-6: whether the routes were right. route.decided is written on the idea when its idea stage is delivered
// (stage-docs.ts); route.mismatch on a step at finish when its idea's route left Design out and the step's own diff
// touched screen files (PLA-I111-4: the screens the app map says it reaches, when the map was read; else the UI
// file globs). Over a project's last ROUTE_WINDOW decided ideas, the Panel says «ruta acertada N de M»; with
// more than ROUTE_MISS_LIMIT of them missed, Design is the default of the next proposals (proposeRoute's
// designByDefault), and the owner sees why in one line.
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { events, tasks } from "../db/schema.js";
import { ROUTE_DECIDED, ROUTE_MISMATCH } from "./ideas.js";
import type { Emit, Q } from "./tx.js";

export const ROUTE_WINDOW = 10;
export const ROUTE_MISS_LIMIT = 2;

/** N of M: hits over the last decided ideas; design_by_default once more than ROUTE_MISS_LIMIT of them missed. */
export type RouteScore = { hits: number; total: number; misses: number; design_by_default: boolean };

/** A step finished with screen files in its diff: if its idea's route left Design out, the route missed (once a step). */
export async function recordRouteMismatch(tx: Q, emit: Emit, step: { id: string; key: string; parentId: string | null }): Promise<boolean> {
  if (!step.parentId) return false;
  const [parent] = await tx.select({ key: tasks.key, projectId: tasks.projectId }).from(tasks).where(eq(tasks.id, step.parentId)).limit(1);
  if (!parent) return false;
  const [idea] = await tx
    .select({ key: tasks.key, route: tasks.route })
    .from(tasks)
    .where(and(eq(tasks.projectId, parent.projectId), eq(tasks.kind, "idea"), eq(tasks.promotedTo, parent.key)))
    .orderBy(desc(tasks.updatedAt))
    .limit(1);
  if (!idea?.route?.length || idea.route.includes("design")) return false;
  const [seen] = await tx
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.taskId, step.id), eq(events.type, ROUTE_MISMATCH), sql`coalesce(${events.payload}->>'kind', '') <> 'plan'`))
    .limit(1);
  if (seen) return false;
  await emit(ROUTE_MISMATCH, { id: step.id, key: step.key }, { idea: idea.key, stage: "design", route: idea.route });
  return true;
}

/**
 * PLA-I111-4: the plan said a step shows nothing on a screen (no_se_ve, or a behaviour) and its diff, read through the
 * app map, reaches screens. Recorded once a step, on the step and on its initiative (kind plan, with the prediction and
 * the screens); the owner sees the step (src/asking/at-end.ts mismatchedOf). It carries no idea, so it never counts
 * against the idea's route (routeScores).
 */
export async function recordPlanMismatch(tx: Q, emit: Emit, step: { id: string; key: string; parentId: string | null }, what: { planned: string | null; screens: string[] }): Promise<boolean> {
  const [seen] = await tx
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.taskId, step.id), eq(events.type, ROUTE_MISMATCH), sql`${events.payload}->>'kind' = 'plan'`))
    .limit(1);
  if (seen) return false;
  const payload = { kind: "plan", planned: what.planned, real: "se_ve", screens: what.screens.slice(0, 12) };
  await emit(ROUTE_MISMATCH, { id: step.id, key: step.key }, payload);
  if (step.parentId) {
    const [parent] = await tx.select({ id: tasks.id, key: tasks.key }).from(tasks).where(eq(tasks.id, step.parentId)).limit(1);
    if (parent) await emit(ROUTE_MISMATCH, parent, { ...payload, step: step.key });
  }
  return true;
}

/** Each project's score over its last ROUTE_WINDOW decided ideas (projects with none are left out). */
export async function routeScores(db: Q, projectIds?: readonly string[]): Promise<Map<string, RouteScore>> {
  const where = projectIds?.length ? and(eq(events.type, ROUTE_DECIDED), inArray(events.projectId, [...projectIds])) : eq(events.type, ROUTE_DECIDED);
  const decided = await db.select({ projectId: events.projectId, key: events.taskKey, id: events.id }).from(events).where(where).orderBy(desc(events.id));
  const last = new Map<string, string[]>();
  for (const d of decided) {
    if (!d.projectId || !d.key) continue;
    const keys = last.get(d.projectId) ?? [];
    if (keys.length < ROUTE_WINDOW && !keys.includes(d.key)) keys.push(d.key);
    last.set(d.projectId, keys);
  }
  const out = new Map<string, RouteScore>();
  if (!last.size) return out;
  const missed = await db
    .selectDistinct({ projectId: events.projectId, idea: sql<string>`${events.payload}->>'idea'` })
    .from(events)
    .where(and(eq(events.type, ROUTE_MISMATCH), inArray(events.projectId, [...last.keys()])));
  for (const [projectId, keys] of last) {
    const misses = keys.filter((k) => missed.some((m) => m.projectId === projectId && m.idea === k)).length;
    out.set(projectId, { hits: keys.length - misses, total: keys.length, misses, design_by_default: misses > ROUTE_MISS_LIMIT });
  }
  return out;
}

/** The reason Design is the default of this project's next route proposals, or null (proposeRoute's designByDefault). */
export async function designByDefaultFor(db: Q, projectId: string): Promise<string | null> {
  const s = (await routeScores(db, [projectId])).get(projectId);
  return s?.design_by_default ? `the routes of ${s.misses} of the last ${s.total} ideas left Design out and a step changed a screen anyway: Design is the default now` : null;
}
