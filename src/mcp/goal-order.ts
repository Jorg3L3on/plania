// ADR 0022: the order of goals, in one place. Pure: the board, the runner's goal (projectGoal), Compañía's heading
// (goalOf) and the screen's facts all sort with these functions, so "the project's #1" means one goal everywhere.
//
// - A goal's level is the owner's: urgent, important or normal.
// - A project goal's effective level is the higher of its own and its active company goals' levels.
// - Company goals: effective level, then position, then title.
// - Project goals of one project: effective level; a level set on the goal itself before one it only inherits; then
//   the order of its first company goal; then its position under that company goal; a goal with no active company
//   goal comes last within its level, by its own position; then the oldest.
// - Siblings under one company goal: effective level, set before inherited, position under that parent, title.
import { GOAL_PRIORITIES } from "../db/schema.js";

export type GoalPriority = (typeof GOAL_PRIORITIES)[number];

export const PRIORITY_RANK: Record<GoalPriority, number> = { urgent: 0, important: 1, normal: 2 };

export function isPriority(s: string): s is GoalPriority {
  return (GOAL_PRIORITIES as readonly string[]).includes(s);
}

export type OrderParent = { id: string; position: number };

export type OrderGoal = {
  id: string;
  projectId: string | null;
  title: string;
  status: string;
  priority: string;
  position: number;
  createdAt: number;
  // The company goals it sits under (goal_parents), each with the goal's position among that parent's children.
  parents: OrderParent[];
  // goals.parent_id, read only to skip a sub-goal of the same project (data from before PLA-I46-4).
  legacyParentId: string | null;
};

export type Effective = { priority: GoalPriority; from: string | null };

const rankOf = (p: string): number => (isPriority(p) ? PRIORITY_RANK[p] : PRIORITY_RANK.normal);
const levelOf = (p: string): GoalPriority => (isPriority(p) ? p : "normal");

export type GoalIndex = {
  byId: Map<string, OrderGoal>;
  // Company goals in their order; the index is a company goal's place.
  companyPlace: Map<string, number>;
  effective: Map<string, Effective>;
};

const compareCompany = (a: OrderGoal, b: OrderGoal) =>
  rankOf(a.priority) - rankOf(b.priority) || a.position - b.position || a.title.localeCompare(b.title) || a.createdAt - b.createdAt;

export function indexGoals(goals: readonly OrderGoal[]): GoalIndex {
  const byId = new Map(goals.map((g) => [g.id, g]));
  const company = goals.filter((g) => g.projectId === null).sort(compareCompany);
  const companyPlace = new Map(company.map((g, i) => [g.id, i]));
  const effective = new Map<string, Effective>();
  for (const g of goals) {
    let best: Effective = { priority: levelOf(g.priority), from: null };
    if (g.projectId !== null) {
      // The parents in company order, so a tie between two lifting parents names the first one.
      const lifting = activeParents(g, byId, companyPlace);
      for (const p of lifting) {
        const parent = byId.get(p.id)!;
        if (rankOf(parent.priority) < PRIORITY_RANK[best.priority]) best = { priority: levelOf(parent.priority), from: parent.id };
      }
    }
    effective.set(g.id, best);
  }
  return { byId, companyPlace, effective };
}

function activeParents(g: OrderGoal, byId: Map<string, OrderGoal>, companyPlace: Map<string, number>): OrderParent[] {
  return g.parents
    .filter((p) => byId.get(p.id)?.status === "active" && companyPlace.has(p.id))
    .sort((a, b) => companyPlace.get(a.id)! - companyPlace.get(b.id)!);
}

export function effectiveOf(ix: GoalIndex, id: string): Effective {
  return ix.effective.get(id) ?? { priority: "normal", from: null };
}

/** The company goals in their order. */
export function sortCompany(ix: GoalIndex, goals: readonly OrderGoal[]): OrderGoal[] {
  return goals.filter((g) => g.projectId === null).sort((a, b) => ix.companyPlace.get(a.id)! - ix.companyPlace.get(b.id)!);
}

function projectKey(ix: GoalIndex, g: OrderGoal): number[] {
  const eff = effectiveOf(ix, g.id);
  const first = activeParents(g, ix.byId, ix.companyPlace)[0];
  return [
    PRIORITY_RANK[eff.priority],
    eff.from === null ? 0 : 1,
    first ? ix.companyPlace.get(first.id)! : Number.MAX_SAFE_INTEGER,
    first ? first.position : g.position,
    g.createdAt,
  ];
}

function compareKeys(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}

/** Project goals (any projects) in the project order of the ADR; ties end on the title. */
export function sortProjectGoals(ix: GoalIndex, goals: readonly OrderGoal[]): OrderGoal[] {
  return [...goals].sort((a, b) => compareKeys(projectKey(ix, a), projectKey(ix, b)) || a.title.localeCompare(b.title));
}

/** The children of one company goal, in the order the board draws them. */
export function sortSiblings(ix: GoalIndex, parentId: string, children: readonly OrderGoal[]): OrderGoal[] {
  const key = (g: OrderGoal) => {
    const eff = effectiveOf(ix, g.id);
    return [PRIORITY_RANK[eff.priority], eff.from === null ? 0 : 1, g.parents.find((p) => p.id === parentId)?.position ?? 0];
  };
  return [...children].sort((a, b) => compareKeys(key(a), key(b)) || a.title.localeCompare(b.title));
}

/**
 * The project's #1: its active goals in the project order, skipping a sub-goal of the same project (PLA-I46-4).
 * Null when the project has no active goal.
 */
export function topOfProject(ix: GoalIndex, projectId: string): OrderGoal | null {
  const own = [...ix.byId.values()].filter((g) => {
    if (g.projectId !== projectId || g.status !== "active") return false;
    const legacy = g.legacyParentId ? ix.byId.get(g.legacyParentId) : undefined;
    return !(legacy && legacy.projectId === projectId);
  });
  return sortProjectGoals(ix, own)[0] ?? null;
}
