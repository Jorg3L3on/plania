// ADR 0022: goals as goal-order reads them, from the database, and the project's #1. Kept apart from goals.ts (which
// pulls in the write path) so the runner and the screen's routes can ask for a project's goal without it.
import { goalParents, goals, type Goal } from "../db/schema.js";
import { indexGoals, topOfProject, type GoalIndex, type OrderGoal, type OrderParent } from "./goal-order.js";
import type { Q } from "./tx.js";

export type GoalOrder = { rows: Goal[]; order: OrderGoal[]; ix: GoalIndex };

export async function loadGoalOrder(db: Q): Promise<GoalOrder> {
  const rows = await db.select().from(goals);
  const links = await db.select().from(goalParents);
  const parentsOf = new Map<string, OrderParent[]>();
  for (const l of links) {
    const list = parentsOf.get(l.goalId) ?? [];
    list.push({ id: l.parentId, position: l.position });
    parentsOf.set(l.goalId, list);
  }
  // A parent_id that names a company goal with no goal_parents row yet (a write by a build from before ADR 0022)
  // counts as a link, at the goal's own position.
  const company = new Set(rows.filter((r) => r.projectId === null).map((r) => r.id));
  for (const r of rows) {
    if (!r.parentId || !company.has(r.parentId)) continue;
    const list = parentsOf.get(r.id) ?? [];
    if (!list.some((p) => p.id === r.parentId)) parentsOf.set(r.id, [...list, { id: r.parentId, position: r.position }]);
  }
  const order: OrderGoal[] = rows.map((r) => ({
    id: r.id,
    projectId: r.projectId,
    title: r.title,
    status: r.status,
    priority: r.priority,
    position: r.position,
    createdAt: r.createdAt.getTime(),
    parents: parentsOf.get(r.id) ?? [],
    legacyParentId: r.parentId,
  }));
  return { rows, order, ix: indexGoals(order) };
}

/** The project's #1 goal (ADR 0022), or null when it has no active goal. */
export async function topProjectGoal(db: Q, projectId: string): Promise<Goal | null> {
  const { rows, ix } = await loadGoalOrder(db);
  const top = topOfProject(ix, projectId);
  return top ? (rows.find((r) => r.id === top.id) ?? null) : null;
}

/** Every project's #1 goal, by project id. */
export async function topGoalsByProject(db: Q): Promise<Map<string, Goal>> {
  const { rows, ix } = await loadGoalOrder(db);
  const out = new Map<string, Goal>();
  const projectIds = new Set(rows.flatMap((r) => (r.projectId ? [r.projectId] : [])));
  for (const id of projectIds) {
    const top = topOfProject(ix, id);
    const row = top ? rows.find((r) => r.id === top.id) : undefined;
    if (row) out.set(id, row);
  }
  return out;
}
