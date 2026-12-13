// PLA-I99-3: what the close of an initiative is due on, and whether the owner may be asked about it. Kept apart from
// the close itself (src/runner/close.ts) so the module review reads it without importing the close's machinery.
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { events, tasks, type Project } from "../db/schema.js";
import { SETTLED, ST } from "../state/status.js";
import { verifyListOf, type VerifyEntry } from "./build-step.js";
import { repoPathOf } from "./worktree.js";
import { serviceAgent } from "./events.js";
import { isOneBranch } from "./one-branch.js";
import type { Agent } from "../db/schema.js";

export const CLOSE_EV = {
  started: "close.started",
  passed: "close.passed",
  failed: "close.failed",
  // PLA-I99-4: the checks and photos passed; the close waits for its one QA run (close.qa_queued names it).
  checked: "close.checked",
  qaQueued: "close.qa_queued",
  // On the step the close sent back.
  returned: "close.returned",
  // The machine's own retry, kept out of the history.
  retry: "close.retry",
  // The machine failed every try: recorded on the initiative, no card.
  error: "close.error",
} as const;
// The events that end one close: a delivery after the last of them asks for a new one.
export const ENDED = [CLOSE_EV.passed, CLOSE_EV.failed, CLOSE_EV.error] as const;

export type Step = { id: string; key: string; title: string; status: string; branch: string | null; ownerAgent: string | null; version: number };

/** What a close of this project does besides its events: its close entries and whether it takes the whole photo set.
 *  PLA-I108-9 whole: the initiative builds on one branch, so its steps ran only the quick part of the list: the close
 *  runs the whole list (every entry, whole) and the build, once, on the final commit. */
export function closeWork(p: Pick<Project, "settings">, dir: string | null, whole = false): { list: VerifyEntry[]; photos: boolean } {
  return { list: verifyListOf(p, dir, undefined, whole ? "all" : "close"), photos: !!p.settings.capture?.pages?.length };
}
/** Whether this project's initiatives are closed at all: close entries, a photo set, or a QA agent to walk it. */
export const closeNeeded = (p: Pick<Project, "settings">, dir: string | null, qa = false, whole = false): boolean => {
  const w = closeWork(p, dir, whole);
  return w.list.length > 0 || w.photos || qa;
};
/** PLA-I99-4: who walks the close: the project's QA seat, or the shared one when it has none. None for a project with
 *  no code, or with QA turned off (settings.qa.enabled false). */
export async function closeQaAgent(db: Db, p: Pick<Project, "id" | "slug" | "settings">): Promise<Agent | null> {
  if (p.settings.local?.no_code || p.settings.qa?.enabled === false) return null;
  return serviceAgent(db, "qa", { id: p.id, slug: p.slug });
}

export async function stepsOf(db: Db, initiativeId: string): Promise<Step[]> {
  return db
    .select({ id: tasks.id, key: tasks.key, title: tasks.title, status: tasks.status, branch: tasks.branch, ownerAgent: tasks.ownerAgent, version: tasks.version })
    .from(tasks)
    .where(and(eq(tasks.parentId, initiativeId), eq(tasks.kind, "ticket"), sql`${tasks.status} <> ${ST.wontDo}`))
    .orderBy(tasks.phase, tasks.key);
}

/** Every step delivered (In review or landed) and at least one not published yet: the last step is in. */
export const allDelivered = (steps: Pick<Step, "status">[]): boolean =>
  steps.length > 0 && steps.every((s) => (SETTLED as readonly string[]).includes(s.status)) && steps.some((s) => s.status === ST.inReview || s.status === ST.merged);

/** When each step was last delivered (its last move into In review), newest first. */
export async function deliveries(db: Db, stepIds: string[]): Promise<{ taskId: string; at: Date }[]> {
  if (!stepIds.length) return [];
  const rows = await db
    .select({ taskId: events.taskId, at: sql<Date>`max(${events.createdAt})` })
    .from(events)
    .where(and(inArray(events.taskId, stepIds), eq(events.type, "task.status"), sql`${events.payload}->>'to' = ${ST.inReview}`))
    .groupBy(events.taskId);
  return rows.map((r) => ({ taskId: r.taskId!, at: new Date(r.at) })).sort((a, b) => b.at.getTime() - a.at.getTime());
}

/** The close's own events on the initiative since the last delivery of any step. */
export async function closeEventsSince(db: Db, initiativeId: string, since: Date | null, types: readonly string[]) {
  return db
    .select({ type: events.type, at: events.createdAt, payload: events.payload })
    .from(events)
    .where(and(eq(events.taskId, initiativeId), inArray(events.type, [...types]), since ? gt(events.createdAt, since) : sql`true`))
    .orderBy(desc(events.createdAt), desc(events.id));
}

/** PLA-I99-3: whether the owner may be asked about this initiative: no close is needed, or one passed after the last
 *  delivery of its steps. The module review reads it. */
export async function closeCleared(db: Db, p: Pick<Project, "id" | "slug" | "settings">, initiativeId: string, env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  if (!closeNeeded(p, repoPathOf(p.slug, p.settings, env), !!(await closeQaAgent(db, p)), await isOneBranch(db, initiativeId))) return true;
  const steps = await stepsOf(db, initiativeId);
  const last = (await deliveries(db, steps.map((s) => s.id)))[0]?.at ?? null;
  const [ended] = await closeEventsSince(db, initiativeId, last, ENDED);
  return ended?.type === CLOSE_EV.passed;
}

