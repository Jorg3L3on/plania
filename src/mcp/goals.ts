import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { GOAL_PRIORITIES, GOAL_STATUSES, goalParents, goals, projects, tasks, type Task } from "../db/schema.js";
import { bus } from "../events.js";
import { ST } from "../state/status.js";
import { ToolError } from "./errors.js";
import { effectiveOf, isPriority, sortCompany, sortProjectGoals, sortSiblings, type GoalPriority, type OrderGoal } from "./goal-order.js";
import { loadGoalOrder } from "./goal-top.js";
import { WRITE_LOCK, writeTx, type Ctx, type Q } from "./tx.js"; // the same advisory lock as writeTx, so a goal write queues with every other write

// Company goals (no project) and the project goals under them. An initiative points at one goal
// with tasks.goal_id; a ticket shows that chain through its parent. Progress is how many of the
// linked initiatives' tickets are Done, rolled up from a project goal to its company goal.
// Nothing here scores an OKR or enforces target_on.
// ADR 0025: a project goal sits under one or more company goals (goal_parents) and counts in each; every goal has a
// level (urgent, important, normal) and the order of goal-order.ts. Only the owner sets the level: set_goal ignores it.


export type GoalProgress = { done: number; total: number };

export type GoalInitiative = { key: string; title: string; status: string };

export type GoalView = {
  id: string;
  title: string;
  why: string;
  status: (typeof GOAL_STATUSES)[number];
  priority: GoalPriority;
  // The level the order uses: its own, or a higher one from an active company goal (named in priority_from).
  effective_priority: GoalPriority;
  priority_from: { id: string; title: string } | null;
  target_on: string | null;
  position: number;
  project: string | null;
  // The first of parent_ids, for readers from before ADR 0025.
  parent_id: string | null;
  parent_ids: string[];
  progress: GoalProgress;
  initiatives: GoalInitiative[];
  children: GoalView[];
};

export type WhyLink = {
  level: "task" | "initiative" | "project_goal" | "company_goal";
  key: string | null;
  title: string;
  why: string | null;
};

export type SetGoalInput = {
  id?: string;
  project?: string | null;
  parent_id?: string | null;
  parent_ids?: string[];
  title?: string;
  why?: string;
  status?: string;
  priority?: string;
  target_on?: string | null;
  position?: number;
};

function isStatus(s: string): s is GoalView["status"] {
  return (GOAL_STATUSES as readonly string[]).includes(s);
}

function checkStatus(status: string): GoalView["status"] {
  if (!isStatus(status)) throw new ToolError("INVALID_GOAL", { field: "status", allowed: GOAL_STATUSES });
  return status;
}

function checkTarget(v: string | null | undefined): string | null | undefined {
  if (v === undefined || v === null) return v;
  const day = new Date(`${v}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== v) {
    throw new ToolError("INVALID_GOAL", { field: "target_on", hint: "YYYY-MM-DD" });
  }
  return v;
}

function checkPosition(v: number | undefined): number | undefined {
  if (v === undefined) return v;
  if (!Number.isInteger(v) || v < 0 || v > 100_000) throw new ToolError("INVALID_GOAL", { field: "position" });
  return v;
}

// The goal an initiative may point at: a company goal, or a goal of this project. Anything else is missing.
export async function resolveInitiativeGoal(db: Q, projectId: string, goalId: string | null): Promise<string | null> {
  if (goalId === null) return null;
  const [g] = await db.select().from(goals).where(eq(goals.id, goalId)).limit(1);
  if (!g || (g.projectId !== null && g.projectId !== projectId)) throw new ToolError("GOAL_NOT_FOUND", { field: "goal_id" });
  return g.id;
}

// task → initiative → project goal → company goal. Null when the initiative (or the ticket's parent) has no goal.
export async function whyChainOf(db: Q, task: Task): Promise<WhyLink[] | null> {
  const initiative =
    task.kind === "initiative"
      ? task
      : task.kind === "ticket" && task.parentId
        ? ((await db.select().from(tasks).where(eq(tasks.id, task.parentId)).limit(1))[0] ?? null)
        : null;
  if (!initiative?.goalId) return null;
  const { rows, ix } = await loadGoalOrder(db);
  const goal = rows.find((g) => g.id === initiative.goalId);
  if (!goal) return null;
  const chain: WhyLink[] = [];
  if (task.kind === "ticket") chain.push({ level: "task", key: task.key, title: task.title, why: null });
  chain.push({ level: "initiative", key: initiative.key, title: initiative.title, why: null });
  const link = (g: { title: string; why: string }, level: WhyLink["level"]): WhyLink => ({ level, key: null, title: g.title, why: g.why || null });
  if (goal.projectId) {
    chain.push(link(goal, "project_goal"));
    // ADR 0025: every company goal it serves, in the company order.
    const parents = (ix.byId.get(goal.id)?.parents ?? []).map((p) => p.id).sort((a, b) => (ix.companyPlace.get(a) ?? 0) - (ix.companyPlace.get(b) ?? 0));
    for (const id of parents) {
      const parent = rows.find((g) => g.id === id);
      if (parent) chain.push(link(parent, "company_goal"));
    }
  } else {
    chain.push(link(goal, "company_goal"));
  }
  return chain;
}

async function loadBoard(db: Q): Promise<GoalView[]> {
  const { order, ix } = await loadGoalOrder(db);
  const slugRows = await db.select({ id: projects.id, slug: projects.slug }).from(projects);
  const slugs = new Map(slugRows.map((p) => [p.id, p.slug]));
  // Progress is Done over the work still meant to happen: a Won't do ticket, and every ticket of a Won't do initiative,
  // count in neither. Counted in the total, a goal with one dropped ticket could never reach 100% (Inicio's Metas card
  // drew the dropped initiative out of its segments while its tickets still held the share down).
  const counts = await db.execute<{ goal_id: string; done: number; total: number }>(sql`
    select i.goal_id as goal_id,
           count(*)::int as total,
           count(*) filter (where c.status = 'Done')::int as done
    from tasks c
    join tasks i on i.id = c.parent_id
    where c.kind = 'ticket' and i.kind = 'initiative' and i.goal_id is not null
      and c.status <> ${ST.wontDo} and i.status <> ${ST.wontDo}
    group by i.goal_id`);
  const progress = new Map<string, GoalProgress>();
  for (const row of counts.rows) progress.set(row.goal_id, { done: row.done, total: row.total });
  const inits = await db
    .select({ key: tasks.key, title: tasks.title, status: tasks.status, goalId: tasks.goalId })
    .from(tasks)
    .where(sql`${tasks.kind} = 'initiative' and ${tasks.goalId} is not null`);
  const byGoal = new Map<string, GoalInitiative[]>();
  for (const init of inits) {
    if (!init.goalId) continue;
    const list = byGoal.get(init.goalId) ?? [];
    list.push({ key: init.key, title: init.title, status: init.status });
    byGoal.set(init.goalId, list);
  }
  const rows = new Map((await db.select().from(goals)).map((r) => [r.id, r]));
  const view = (g: OrderGoal, children: GoalView[]): GoalView => {
    const row = rows.get(g.id)!;
    const eff = effectiveOf(ix, g.id);
    const from = eff.from ? ix.byId.get(eff.from) : undefined;
    const parentIds = [...g.parents].sort((a, b) => (ix.companyPlace.get(a.id) ?? 0) - (ix.companyPlace.get(b.id) ?? 0)).map((p) => p.id);
    const own = progress.get(g.id) ?? { done: 0, total: 0 };
    return {
      id: g.id,
      title: g.title,
      why: row.why,
      status: checkStatus(g.status),
      priority: isPriority(g.priority) ? g.priority : "normal",
      effective_priority: eff.priority,
      priority_from: from ? { id: from.id, title: from.title } : null,
      target_on: row.targetOn,
      position: g.position,
      project: g.projectId ? (slugs.get(g.projectId) ?? null) : null,
      parent_id: parentIds[0] ?? null,
      parent_ids: parentIds,
      progress: children.reduce((sum, c) => ({ done: sum.done + c.progress.done, total: sum.total + c.progress.total }), own),
      initiatives: (byGoal.get(g.id) ?? []).sort((a, b) => a.key.localeCompare(b.key)),
      children,
    };
  };
  const company = sortCompany(ix, order).map((c) => {
    const kids = sortSiblings(ix, c.id, order.filter((g) => g.parents.some((p) => p.id === c.id)));
    return view(c, kids.map((k) => view(k, [])));
  });
  // Project goals with no company goal: grouped by project (by slug), each project's in its order.
  const loose = order.filter((g) => g.projectId !== null && g.parents.length === 0);
  const bySlug = (g: OrderGoal) => slugs.get(g.projectId!) ?? "";
  const looseSorted = [...new Set(loose.map(bySlug))]
    .sort((a, b) => a.localeCompare(b))
    .flatMap((slug) => sortProjectGoals(ix, loose.filter((g) => bySlug(g) === slug)));
  return [...company, ...looseSorted.map((g) => view(g, []))];
}

function findGoal(nodes: GoalView[], id: string): GoalView | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const child = findGoal(node.children, id);
    if (child) return child;
  }
  return undefined;
}

export async function listGoals(db: Q, project?: string): Promise<{ goals: GoalView[] }> {
  const tree = await loadBoard(db);
  if (!project) return { goals: tree };
  const [p] = await db.select({ id: projects.id }).from(projects).where(eq(projects.slug, project)).limit(1);
  if (!p) throw new ToolError("PROJECT_NOT_FOUND");
  // The project's goals once each (a goal under two company goals shows twice in the tree), in the project order:
  // the active ones first, so the first is the project's #1, then the closed ones.
  const { order, ix } = await loadGoalOrder(db);
  const own = order.filter((g) => g.projectId === p.id);
  const sorted = [...sortProjectGoals(ix, own.filter((g) => g.status === "active")), ...sortProjectGoals(ix, own.filter((g) => g.status !== "active"))];
  return { goals: sorted.map((g) => ({ ...findGoal(tree, g.id)!, children: [] })) };
}

async function goalView(db: Q, id: string): Promise<GoalView> {
  const found = findGoal(await loadBoard(db), id);
  if (!found) throw new ToolError("GOAL_NOT_FOUND", { field: "id" });
  return { ...found, children: found.project === null ? found.children : [] };
}

async function resolveParent(db: Q, parentId: string, selfId: string | undefined, field: string): Promise<string> {
  if (selfId && parentId === selfId) throw new ToolError("INVALID_GOAL", { field });
  const [parent] = await db.select().from(goals).where(eq(goals.id, parentId)).limit(1);
  if (!parent) throw new ToolError("GOAL_NOT_FOUND", { field });
  if (parent.projectId !== null) throw new ToolError("INVALID_GOAL", { field, hint: "the parent is a company goal" });
  return parent.id;
}

// parent_ids, or the older single parent_id: undefined leaves the parents as they are, [] clears them.
async function resolveParents(db: Q, input: SetGoalInput, selfId?: string): Promise<{ ids: string[] | undefined; field: string }> {
  if (input.parent_ids !== undefined && input.parent_id !== undefined) {
    throw new ToolError("INVALID_GOAL", { field: "parent_ids", hint: "pass parent_ids or parent_id, not both" });
  }
  const field = input.parent_ids !== undefined ? "parent_ids" : "parent_id";
  const raw = input.parent_ids ?? (input.parent_id === undefined ? undefined : input.parent_id === null ? [] : [input.parent_id]);
  if (raw === undefined) return { ids: undefined, field };
  const ids: string[] = [];
  for (const id of new Set(raw)) ids.push(await resolveParent(db, id, selfId, field));
  return { ids, field };
}

function checkPriority(v: string | undefined): GoalPriority | undefined {
  if (v === undefined) return v;
  if (!isPriority(v)) throw new ToolError("INVALID_GOAL", { field: "priority", allowed: GOAL_PRIORITIES });
  return v;
}

async function resolveProject(db: Q, slug: string | null): Promise<{ id: string; slug: string } | null> {
  if (slug === null) return null;
  const [p] = await db.select({ id: projects.id, slug: projects.slug }).from(projects).where(eq(projects.slug, slug)).limit(1);
  if (!p) throw new ToolError("PROJECT_NOT_FOUND");
  return p;
}

async function nextPosition(db: Q, projectId: string | null): Promise<number> {
  const [row] = (
    await db.execute<{ n: number }>(sql`
      select coalesce(max(g.position), -1)::int + 1 as n
      from goals g
      where g.project_id is not distinct from ${projectId}::uuid
        and not exists (select 1 from goal_parents gp where gp.goal_id = g.id)`)
  ).rows;
  return row?.n ?? 0;
}

async function nextChildPosition(db: Q, parentId: string): Promise<number> {
  const [row] = (
    await db.execute<{ n: number }>(sql`select coalesce(max(position), -1)::int + 1 as n from goal_parents where parent_id = ${parentId}::uuid`)
  ).rows;
  return row?.n ?? 0;
}

// The goal's company goals become ids: links kept keep their position, new ones go last under their parent, and
// goals.parent_id follows the first (ADR 0025: kept for an older build until a later migration drops it).
async function setParents(tx: Q, goalId: string, ids: string[]): Promise<void> {
  const current = await tx.select().from(goalParents).where(eq(goalParents.goalId, goalId));
  const gone = current.filter((l) => !ids.includes(l.parentId)).map((l) => l.parentId);
  if (gone.length) await tx.delete(goalParents).where(and(eq(goalParents.goalId, goalId), inArray(goalParents.parentId, gone)));
  for (const id of ids) {
    if (current.some((l) => l.parentId === id)) continue;
    await tx.insert(goalParents).values({ goalId, parentId: id, position: await nextChildPosition(tx, id) });
  }
  await tx.update(goals).set({ parentId: ids[0] ?? null }).where(eq(goals.id, goalId));
}

async function assertNoLinkedMove(db: Q, goalId: string): Promise<void> {
  const [linked] = await db.select({ id: tasks.id }).from(tasks).where(eq(tasks.goalId, goalId)).limit(1);
  if (linked) throw new ToolError("INVALID_GOAL", { field: "project", hint: "unlink the initiatives first" });
}

async function hasChildren(db: Q, goalId: string): Promise<boolean> {
  const [link] = await db.select({ id: goalParents.goalId }).from(goalParents).where(eq(goalParents.parentId, goalId)).limit(1);
  if (link) return true;
  const [legacy] = await db.select({ id: goals.id }).from(goals).where(eq(goals.parentId, goalId)).limit(1);
  return !!legacy;
}

async function writeGoal(tx: Q, input: SetGoalInput): Promise<string> {
  const targetOn = checkTarget(input.target_on);
  const position = checkPosition(input.position);
  const priority = checkPriority(input.priority);
  if (!input.id) {
    const title = input.title?.trim();
    if (!title) throw new ToolError("INVALID_GOAL", { field: "title" });
    const status = checkStatus(input.status ?? "active");
    const project = await resolveProject(tx, input.project ?? null);
    const parents = await resolveParents(tx, input);
    const parentIds = parents.ids ?? [];
    if (!project && parentIds.length) throw new ToolError("INVALID_GOAL", { field: parents.field, hint: "a company goal has no parent" });
    const [row] = await tx
      .insert(goals)
      .values({
        projectId: project?.id ?? null,
        title,
        why: input.why?.trim() ?? "",
        status,
        priority: priority ?? "normal",
        targetOn: targetOn ?? null,
        position: position ?? (await nextPosition(tx, project?.id ?? null)),
      })
      .returning({ id: goals.id });
    await setParents(tx, row!.id, parentIds);
    return row!.id;
  }

  const [existing] = await tx.select().from(goals).where(eq(goals.id, input.id)).limit(1);
  if (!existing) throw new ToolError("GOAL_NOT_FOUND", { field: "id" });
  const title = input.title === undefined ? existing.title : input.title.trim();
  if (!title) throw new ToolError("INVALID_GOAL", { field: "title" });
  const status = input.status === undefined ? checkStatus(existing.status) : checkStatus(input.status);
  const project = input.project === undefined ? null : await resolveProject(tx, input.project);
  const projectId = input.project === undefined ? existing.projectId : (project?.id ?? null);
  const parents = await resolveParents(tx, input, existing.id);
  const currentIds = (await tx.select({ id: goalParents.parentId }).from(goalParents).where(eq(goalParents.goalId, existing.id))).map((r) => r.id);
  const parentIds = parents.ids ?? currentIds;
  if (!projectId && parentIds.length) throw new ToolError("INVALID_GOAL", { field: parents.field, hint: "a company goal has no parent" });
  if (projectId !== existing.projectId) {
    if (await hasChildren(tx, existing.id)) throw new ToolError("INVALID_GOAL", { field: "project", hint: "a goal with project goals under it stays a company goal" });
    await assertNoLinkedMove(tx, existing.id);
  }
  await tx
    .update(goals)
    .set({
      title,
      why: input.why === undefined ? existing.why : input.why.trim(),
      status,
      priority: priority ?? existing.priority,
      targetOn: targetOn === undefined ? existing.targetOn : targetOn,
      position: position === undefined ? existing.position : position,
      projectId,
      ...(projectId === null ? { parentId: null } : {}),
      updatedAt: sql`now()`,
    })
    .where(eq(goals.id, existing.id));
  if (parents.ids !== undefined) await setParents(tx, existing.id, parents.ids);
  return existing.id;
}

async function projectOf(db: Q, input: SetGoalInput): Promise<{ id: string; slug: string } | null> {
  if (input.project) return resolveProject(db, input.project);
  if (!input.id || input.project === null) return null;
  const [row] = await db
    .select({ id: projects.id, slug: projects.slug })
    .from(goals)
    .innerJoin(projects, eq(projects.id, goals.projectId))
    .where(eq(goals.id, input.id))
    .limit(1);
  return row ?? null;
}

// One goal write: a project goal goes through writeTx (one goal.set event), a company goal takes the same lock alone.
async function inGoalWrite(db: Db, project: { id: string; slug: string } | null, ctx: Ctx, run: (tx: Q) => Promise<GoalView>): Promise<GoalView> {
  if (project) {
    return writeTx(db, project, ctx, async (tx, emit) => {
      const view = await run(tx);
      await emit("goal.set", null, { id: view.id, title: view.title, status: view.status });
      return view;
    });
  }
  const view = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${WRITE_LOCK})`);
    return run(tx);
  });
  bus.publish({ type: "project", project: "" });
  return view;
}

export async function setGoal(db: Db, input: SetGoalInput, ctx: Ctx): Promise<GoalView> {
  const project = await projectOf(db, input);
  return inGoalWrite(db, project, ctx, async (tx) => goalView(tx, await writeGoal(tx, input)));
}

export type MoveGoalInput = { id: string; parent_id: string | null; direction: "up" | "down" };

/**
 * Subir / Bajar (ADR 0025): swaps a goal with the nearest of its siblings that has the same effective level, the
 * same source of that level (set or inherited) and the same open or closed state. A closed goal between two active
 * ones is skipped and keeps its place; a move never crosses what the order puts first. Siblings are the children of
 * parent_id, else the company goals, else the project's goals with no company goal. At either end it changes nothing.
 */
export async function moveGoal(db: Db, input: MoveGoalInput, ctx: Ctx): Promise<GoalView> {
  const [row] = await db.select({ projectId: goals.projectId }).from(goals).where(eq(goals.id, input.id)).limit(1);
  if (!row) throw new ToolError("GOAL_NOT_FOUND", { field: "id" });
  const [project] = row.projectId ? await db.select({ id: projects.id, slug: projects.slug }).from(projects).where(eq(projects.id, row.projectId)).limit(1) : [];
  return inGoalWrite(db, project ?? null, ctx, async (tx) => {
    const { order, ix } = await loadGoalOrder(tx);
    const goal = ix.byId.get(input.id);
    if (!goal) throw new ToolError("GOAL_NOT_FOUND", { field: "id" });
    let group: OrderGoal[];
    let save: (g: OrderGoal, position: number) => Promise<unknown>;
    if (input.parent_id) {
      const parentId = input.parent_id;
      if (!goal.parents.some((p) => p.id === parentId)) throw new ToolError("INVALID_GOAL", { field: "parent_id", hint: "the goal is not under that company goal" });
      group = sortSiblings(ix, parentId, order.filter((g) => g.parents.some((p) => p.id === parentId)));
      const posOf = (g: OrderGoal) => g.parents.find((p) => p.id === parentId)!.position;
      // An upsert: a link only in goals.parent_id (an older build's write) gets its row here.
      save = (g, position) =>
        posOf(g) === position
          ? Promise.resolve()
          : tx
              .insert(goalParents)
              .values({ goalId: g.id, parentId, position })
              .onConflictDoUpdate({ target: [goalParents.goalId, goalParents.parentId], set: { position } });
    } else {
      if (goal.projectId !== null && goal.parents.length) throw new ToolError("INVALID_GOAL", { field: "parent_id", hint: "name the company goal it moves under" });
      group = goal.projectId === null ? sortCompany(ix, order) : sortProjectGoals(ix, order.filter((g) => g.projectId === goal.projectId && g.parents.length === 0));
      save = (g, position) => (g.position === position ? Promise.resolve() : tx.update(goals).set({ position, updatedAt: sql`now()` }).where(eq(goals.id, g.id)));
    }
    const peer = (g: OrderGoal) => {
      const eff = effectiveOf(ix, g.id);
      return `${eff.priority}|${eff.from === null}|${g.status === "active"}`;
    };
    const at = group.findIndex((g) => g.id === goal.id);
    const step = input.direction === "up" ? -1 : 1;
    let to = at + step;
    while (group[to] && peer(group[to]!) !== peer(goal)) to += step;
    if (group[to]) {
      [group[at], group[to]] = [group[to]!, group[at]!];
      for (const [i, g] of group.entries()) await save(g, i);
    }
    return goalView(tx, goal.id);
  });
}

const readOnly = { readOnlyHint: true, openWorldHint: false } as const;
const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;

const actor = z
  .object({
    agent: z.string().min(1).max(60).optional(),
    session_id: z.string().min(1).max(120),
    machine: z.string().max(120).optional(),
    model: z.string().max(120).optional(),
  })
  .describe("Who is writing. Required on every write; recorded in the event log");

const request_id = z.string().min(1).optional().describe("Optional idempotency key. Retrying a project goal with the same request_id returns the first response");

type Hooks = {
  run: (fn: () => Promise<unknown>) => Promise<CallToolResult>;
  writeHandler: (
    tool: string,
    fn: (input: SetGoalInput, ctx: Ctx) => Promise<unknown>,
  ) => (input: { actor: { session_id: string } }) => Promise<CallToolResult>;
};

export function registerGoalTools(server: McpServer, db: Db, hooks: Hooks): void {
  server.registerTool(
    "list_goals",
    {
      description: [
        "Company goals and the project goals under them. Without project: company goals, each with its project goals in children.",
        "With project: only that project's goals, each once, in priority order: the active ones first, so the first is the project's main goal (the one a run is told about), then the closed ones.",
        "progress is {done, total} of the linked initiatives' tickets (status Done over every ticket; Won't do tickets, and the tickets of a Won't do initiative, count in neither); a company goal adds its children's progress.",
        "A project goal may sit under several company goals (parent_ids) and then appears under each and counts in each. priority is the owner's level (urgent, important, normal); effective_priority also takes the highest level of its active company goals, named in priority_from.",
        "initiatives lists the initiatives whose goal_id is this goal. target_on is stored and never enforced. Dropped (archived) goals stay in the list.",
      ].join(" "),
      inputSchema: {
        project: z.string().min(1).optional().describe("Project slug. Omit for the whole company tree"),
      },
      annotations: readOnly,
    },
    ({ project }) => hooks.run(() => listGoals(db, project)),
  );

  server.registerTool(
    "set_goal",
    {
      description: [
        "Create or update a goal. Omit id to create (title required). Pass id to update; only the fields you pass change.",
        "project is the slug of a project goal. Omit it, or pass null, for a company goal (no parent). parent_ids are the company goals a project goal sits under (zero or more; [] clears them); parent_id is the older form for one.",
        "priority is the owner's choice: this tool does not set it.",
        "status is active, done or dropped. target_on is YYYY-MM-DD and only a label. Link an initiative with create_task or set_task goal_id, not here.",
        "A goal another project owns, or an unknown id, is GOAL_NOT_FOUND. A company goal with a parent, a parent that is itself a project goal, or a bad date is INVALID_GOAL.",
      ].join(" "),
      inputSchema: {
        actor,
        request_id,
        id: z.string().uuid().optional().describe("Omit to create; pass the id from list_goals to update"),
        project: z.string().min(1).nullable().optional().describe("Project slug, or null for a company goal. Omit on update to leave it"),
        parent_id: z.string().uuid().nullable().optional().describe("One company goal this project goal sits under. Null clears them. Use parent_ids for several"),
        parent_ids: z.array(z.string().uuid()).max(20).optional().describe("Every company goal this project goal sits under; replaces the current ones. [] clears them"),
        title: z.string().min(1).optional(),
        why: z.string().optional().describe("The reason, shown on the goal and in a task's why chain"),
        status: z.string().optional().describe("active | done | dropped"),
        target_on: z.string().nullable().optional().describe("YYYY-MM-DD. Stored only; nothing becomes overdue from it"),
        position: z.number().int().optional().describe("Order among its siblings. Omit to append"),
      },
      annotations: write,
    },
    // ADR 0025: the level is the owner's; an agent's priority never reaches the write.
    hooks.writeHandler("set_goal", (input, ctx) => {
      const { priority: _owner, ...rest } = input as SetGoalInput;
      return setGoal(db, rest, ctx);
    }),
  );
}
