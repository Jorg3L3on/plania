// PLA-I99-10 (ADR 0022): an initiative the runner builds is one branch, one worktree and one pull request; a step is a
// run of commits on it. Which initiatives: those whose first step is admitted while the project's
// settings.velocidad.una_rama is on and none of whose steps started in the old shape (a branch, a pull request or a
// claim workspace of its own). The decision is taken once, in admission's transaction, and its marker is one
// `initiative.one_branch` event on the initiative: every later read asks for it. No migration.
//
//   oneBranchOf(db, stepId)      the initiative a step builds on, when it carries the marker
//   decideOneBranch(tx, ...)     admission: puts the step's initiative on one branch when the setting says so
//   placeOf(...)                 where a step works: its own folder and branch, or its initiative's
import { and, desc, eq, ne, sql } from "drizzle-orm";
import type { Q } from "../mcp/tx.js";
import { branches, events, projects, tasks, type Workspace } from "../db/schema.js";
import { velocidadOf } from "./velocidad.js";
import { branchFor } from "./worktree.js";
import { earlyBaseOf } from "./stack.js";
import { ST } from "../state/status.js";

export const ONE_BRANCH_EVENT = "initiative.one_branch";
const ACTOR = { agent: "plania", session_id: "runner" };

export type OneBranch = { initiativeId: string; key: string; branch: string };

/** The initiative a step builds on, when that initiative is on one branch. null: the step works the old way. */
export async function oneBranchOf(db: Q, stepId: string): Promise<OneBranch | null> {
  const [row] = await db
    .select({ id: tasks.id, key: tasks.key, branch: tasks.branch, payload: events.payload })
    .from(tasks)
    .innerJoin(events, and(eq(events.taskId, tasks.id), eq(events.type, ONE_BRANCH_EVENT)))
    .where(sql`${tasks.id} = (select s.parent_id from ${tasks} s where s.id = ${stepId})`)
    .orderBy(desc(events.id))
    .limit(1);
  if (!row) return null;
  const branch = row.branch?.trim() || String((row.payload as { branch?: string }).branch ?? "").trim();
  return branch ? { initiativeId: row.id, key: row.key, branch } : null;
}

/** The facts the decision reads, apart from the store. */
export type OneBranchFacts = {
  setting: boolean;
  // The step's parent is an initiative that is not closed.
  initiative: { key: string; branch: string | null; status: string } | null;
  // The initiative carries the marker already.
  marked: boolean;
  // Its steps as they are: the branch, pull request and claim workspace branch each records.
  steps: { branch: string | null; prUrl: string | null; workspaceBranch: string | null }[];
  // The idea's branch the early skeleton was built on, when there is one.
  early: string | null;
  pattern: string | null;
};

/** Whether a step of an initiative already started in the old shape: one of them records a branch, a pull request or a
 *  workspace branch other than the initiative's own. */
export function startedOldShape(f: Pick<OneBranchFacts, "initiative" | "steps">): boolean {
  const own = f.initiative?.branch?.trim() || null;
  return f.steps.some((s) => !!s.prUrl?.trim() || [s.branch, s.workspaceBranch].some((b) => !!b?.trim() && b.trim() !== own));
}

/** The branch an initiative gets when it is put on one branch: the one set by hand, else the early skeleton's idea
 *  branch, else the project's pattern for its key. null: it stays in the old shape. */
export function oneBranchDecision(f: OneBranchFacts): string | null {
  if (!f.setting || !f.initiative || f.marked) return null;
  if (([ST.done, ST.wontDo] as string[]).includes(f.initiative.status)) return null;
  if (startedOldShape(f)) return null;
  return f.initiative.branch?.trim() || f.early || branchFor(f.initiative.key, f.pattern);
}

/**
 * Admission (inside its transaction, under ADMIT_LOCK): the step's initiative is put on one branch when the project's
 * setting is on, it has no marker yet and none of its steps started the old way. Writes the initiative's branch, the
 * branch registry row and the marker event. Returns the initiative's place, marked now or before; null for a step that
 * works the old way (a standalone ticket, an old-shape initiative, the setting off).
 */
export async function decideOneBranch(tx: Q, stepId: string, pattern: string | null): Promise<OneBranch | null> {
  const had = await oneBranchOf(tx, stepId);
  if (had) return had;
  const [step] = await tx.select({ parentId: tasks.parentId, projectId: tasks.projectId, kind: tasks.kind }).from(tasks).where(eq(tasks.id, stepId)).limit(1);
  if (!step?.parentId || step.kind !== "ticket") return null;
  const [ini] = await tx.select({ id: tasks.id, key: tasks.key, kind: tasks.kind, branch: tasks.branch, status: tasks.status }).from(tasks).where(eq(tasks.id, step.parentId)).limit(1);
  if (!ini || ini.kind !== "initiative") return null;
  const [p] = await tx.select({ settings: projects.settings }).from(projects).where(eq(projects.id, step.projectId)).limit(1);
  const setting = velocidadOf(p?.settings).una_rama;
  if (!setting) return null;
  const steps = await tx.select({ branch: tasks.branch, prUrl: tasks.prUrl, workspace: tasks.workspace }).from(tasks).where(and(eq(tasks.parentId, ini.id), eq(tasks.kind, "ticket")));
  const early = (await earlyBaseOf(tx, stepId))?.branch ?? null;
  const branch = oneBranchDecision({
    setting,
    initiative: { key: ini.key, branch: ini.branch, status: ini.status },
    marked: false,
    steps: steps.map((s) => ({ branch: s.branch, prUrl: s.prUrl, workspaceBranch: (s.workspace as Workspace | null)?.branch ?? null })),
    early,
    pattern,
  });
  if (!branch) return null;
  // Another live initiative owning the name keeps it: this one stays in the old shape rather than share a branch.
  const [owned] = await tx
    .select({ owner: branches.ownerTaskId })
    .from(branches)
    .innerJoin(tasks, eq(tasks.id, branches.ownerTaskId))
    .where(and(eq(branches.projectId, step.projectId), eq(branches.name, branch), ne(tasks.id, ini.id), eq(tasks.kind, "initiative"), sql`${tasks.status} not in (${ST.done}, ${ST.wontDo})`))
    .limit(1);
  if (owned) return null;
  if (ini.branch !== branch) {
    await tx.update(tasks).set({ branch, version: sql`${tasks.version} + 1`, updatedAt: sql`now()` }).where(eq(tasks.id, ini.id));
    await tx.insert(events).values({ projectId: step.projectId, taskId: ini.id, taskKey: ini.key, type: "task.updated", actor: ACTOR, payload: { changes: { branch: [ini.branch, branch] }, via: "runner.one_branch" } });
  }
  await tx
    .insert(branches)
    .values({ projectId: step.projectId, name: branch, ownerTaskId: ini.id })
    .onConflictDoUpdate({ target: [branches.projectId, branches.name], set: { ownerTaskId: ini.id, updatedAt: sql`now()` } });
  await tx.insert(events).values({ projectId: step.projectId, taskId: ini.id, taskKey: ini.key, type: ONE_BRANCH_EVENT, actor: ACTOR, payload: { branch, from: early ?? null, step_id: stepId } });
  return { initiativeId: ini.id, key: ini.key, branch };
}

/** Where a step works: its initiative's folder key and branch when the initiative is on one branch, else its own. */
export function placeOf(step: { key: string; branch: string | null }, one: OneBranch | null, pattern: string | null): { folderKey: string; branch: string; from: string | null } {
  if (one) return { folderKey: one.key, branch: one.branch, from: one.branch };
  return { folderKey: step.key, branch: step.branch?.trim() || branchFor(step.key, pattern), from: null };
}

// PLA-I99-11 (ADR 0022): what a step of an initiative on one branch delivers and how it is accepted.
//   step.commits {from, to, branch}: written by finish. to: the commit its result names; from: where the step started,
//     the newest `to` any step of the initiative recorded before it (null: the branch's own start, off the start branch).
//   step.accepted {commit, by}: written by Aceptar and the automatic accept, which merge nothing.
export const STEP_COMMITS_EVENT = "step.commits";
export const STEP_ACCEPTED_EVENT = "step.accepted";

export type StepRange = { from: string | null; to: string; branch: string };

/** A step's newest recorded commit range, or null. */
export async function stepRangeOf(db: Q, stepId: string): Promise<StepRange | null> {
  const [e] = await db.select({ payload: events.payload }).from(events).where(and(eq(events.taskId, stepId), eq(events.type, STEP_COMMITS_EVENT))).orderBy(desc(events.id)).limit(1);
  const p = e?.payload as Partial<StepRange> | undefined;
  return p?.to ? { from: p.from ?? null, to: p.to, branch: p.branch ?? "" } : null;
}

/** Where the next delivery on an initiative's branch starts: the newest `to` any of its steps recorded. */
export async function branchEndOf(db: Q, initiativeId: string): Promise<string | null> {
  const [e] = await db
    .select({ payload: events.payload })
    .from(events)
    .innerJoin(tasks, eq(tasks.id, events.taskId))
    .where(and(eq(tasks.parentId, initiativeId), eq(events.type, STEP_COMMITS_EVENT)))
    .orderBy(desc(events.id))
    .limit(1);
  return ((e?.payload as { to?: string } | undefined)?.to ?? null) || null;
}

/** The range finish records for a step on one branch delivering `to`: from the branch's end so far (a re-delivery after
 *  a change asked starts on top of any later step's commits). Null when `to` is the range it already has. */
export async function nextStepRange(db: Q, stepId: string, one: { initiativeId: string; branch: string }, to: string): Promise<StepRange | null> {
  if ((await stepRangeOf(db, stepId))?.to === to) return null;
  return { from: await branchEndOf(db, one.initiativeId), to, branch: one.branch };
}

/** The pictures of a step on one branch: before at the commit before it (null: the start branch, as for any step), after
 *  at its last commit. Old-shape steps (no range) keep the start branch and their branch head. */
export function photoRefsOf(range: StepRange | null): { antesAt: string | null; despuesAt: string | null } {
  return range ? { antesAt: range.from, despuesAt: range.to } : { antesAt: null, despuesAt: null };
}
