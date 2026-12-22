// PLA-I96-3: what a step or an initiative spent, for the screen's «Lo que gastó» (the step's page) and the
// initiative's «Tokens» line (its Resumen). One read, the runs it summed listed alongside, so the figure and its
// breakdown are always the same runs.
//
//   GET /api/company/projects/:slug/gasto/:key
//
// Which runs count is the board's rule (projectTokens, src/api/etapa.ts): a run counts toward the task its task_key
// names (the key or a former key), and only when its work key is task:<KEY>. Tokens are every kind, through the one
// helper (src/lib/run-tokens.ts). The cost is the CLI's list-price figure: on a subscription the owner pays the
// subscription, so every place that shows it says so (words in ui/src/lib/gasto.ts). A run whose cost was not
// recorded (before migration 0098, or a run whose usage nobody could count) leaves the sum's cost partial.
import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import type { Db } from "../db/client.js";
import { withDb } from "../db/client.js";
import { agentRuns, agents, taskAliases, tasks } from "../db/schema.js";
import { sumTokens, totalOf, type TokenCounts } from "../lib/run-tokens.js";
import { projectOf } from "./company-runner.js";

export type Spent = TokenCounts & { total: number };
export type RunSpend = Spent & {
  id: string;
  task_key: string;
  agent: string;
  agent_name: string | null;
  role: string;
  model: string | null;
  status: string;
  started_at: string | null;
  minutes: number | null;
  cost_usd: number | null;
};
// cost_usd sums the runs that recorded one; cost_partial: some run did not (the sum is a floor).
export type SpendSum = Spent & { runs: number; minutes: number; cost_usd: number | null; cost_partial: boolean };
export type StepSpend = SpendSum & { key: string; title: string };
export type Gasto = {
  key: string;
  kind: "ticket" | "initiative";
  title: string;
  sum: SpendSum;
  // Newest first, every run summed.
  runs: RunSpend[];
  // Initiative only: each step's sum (most first, steps that spent nothing left out) and what was spent before
  // building (runs on the initiative's own key and on the ideas promoted to it).
  steps?: StepSpend[];
  before?: SpendSum;
};

type Row = Record<string, unknown>;
const num = (v: unknown) => (v == null ? 0 : Number(v));
const date = (v: unknown) => (v == null ? null : v instanceof Date ? v : new Date(String(v)));

function spentOf(t: TokenCounts): Spent {
  return { ...t, total: totalOf(t) };
}

/** The sum of some runs: every kind of token through the helper, the minutes they ran, and their list price. */
export function sumOf(runs: readonly RunSpend[]): SpendSum {
  const tokens = spentOf(sumTokens(runs));
  const priced = runs.filter((r) => r.cost_usd != null);
  const cost = priced.length ? Math.round(priced.reduce((a, r) => a + r.cost_usd!, 0) * 1e6) / 1e6 : null;
  const minutes = Math.round(runs.reduce((a, r) => a + (r.minutes ?? 0), 0) * 10) / 10;
  return { ...tokens, runs: runs.length, minutes, cost_usd: cost, cost_partial: priced.length > 0 && priced.length < runs.length };
}

/** Every run that counts toward the given tasks (by task id), newest first, tagged with the task id it counts for. */
export async function runsOfTasks(db: Db, projectId: string, taskIds: readonly string[]): Promise<(RunSpend & { task_id: string })[]> {
  if (!taskIds.length) return [];
  const ids = sql.join(taskIds.map((id) => sql`${id}::uuid`), sql`, `);
  const rows = (
    await db.execute(sql`
      select r.id, r.task_key, coalesce(t.id, al.task_id) as task_id, a.slug as agent, a.name as agent_name, r.role,
        r.requested_model as model, r.status, r.started_at, r.ended_at,
        r.input_tokens, r.output_tokens, r.cache_read_tokens, r.cache_create_tokens, r.cost_usd
      from ${agentRuns} r
      join ${agents} a on a.id = r.agent_id
      left join ${tasks} t on t.project_id = r.project_id and t.key = r.task_key
      left join ${taskAliases} al on al.project_id = r.project_id and al.alias = r.task_key
      where r.project_id = ${projectId} and r.task_key is not null and r.work_key like 'task:%'
        and coalesce(t.id, al.task_id) in (${ids})
      order by coalesce(r.started_at, r.queued_at) desc, r.id`)
  ).rows as Row[];
  return rows.map((r) => {
    const counts = { input: num(r.input_tokens), output: num(r.output_tokens), cacheRead: num(r.cache_read_tokens), cacheCreate: num(r.cache_create_tokens) };
    const started = date(r.started_at);
    const ended = date(r.ended_at);
    const minutes = started && ended ? Math.max(0, Math.round(((ended.getTime() - started.getTime()) / 60_000) * 10) / 10) : null;
    return {
      ...spentOf(counts),
      id: String(r.id),
      task_id: String(r.task_id),
      task_key: String(r.task_key),
      agent: String(r.agent),
      agent_name: r.agent_name == null ? null : String(r.agent_name),
      role: String(r.role),
      model: r.model == null ? null : String(r.model),
      status: String(r.status),
      started_at: started?.toISOString() ?? null,
      minutes,
      cost_usd: r.cost_usd == null ? null : Number(r.cost_usd),
    };
  });
}

const strip = ({ task_id: _t, ...r }: RunSpend & { task_id: string }): RunSpend => r;

/** What one ticket or one initiative spent; null when the project has no such task (or it is an idea). */
export async function gastoOf(db: Db, projectId: string, key: string): Promise<Gasto | null> {
  // The key, or a former key of the task (task_aliases).
  const pick = { id: tasks.id, key: tasks.key, kind: tasks.kind, title: tasks.title };
  const [task] = [
    ...(await db.select(pick).from(tasks).where(and(eq(tasks.projectId, projectId), eq(tasks.key, key))).limit(1)),
    ...(await db.select(pick).from(taskAliases).innerJoin(tasks, eq(tasks.id, taskAliases.taskId)).where(and(eq(taskAliases.projectId, projectId), eq(taskAliases.alias, key))).limit(1)),
  ];
  if (!task || (task.kind !== "ticket" && task.kind !== "initiative")) return null;
  const id = String(task.id);
  const head = { key: String(task.key), kind: task.kind as Gasto["kind"], title: String(task.title) };
  if (task.kind === "ticket") {
    const runs = (await runsOfTasks(db, projectId, [id])).map(strip);
    return { ...head, sum: sumOf(runs), runs };
  }
  const steps = (await db.execute(sql`select id, key, title from ${tasks} where project_id = ${projectId} and parent_id = ${id} and kind = 'ticket'`)).rows as Row[];
  const ideas = (await db.execute(sql`select id from ${tasks} where project_id = ${projectId} and kind = 'idea' and promoted_to = ${head.key}`)).rows as Row[];
  const beforeIds = new Set([id, ...ideas.map((r) => String(r.id))]);
  const all = await runsOfTasks(db, projectId, [...beforeIds, ...steps.map((s) => String(s.id))]);
  const bySteps = steps
    .map((s) => ({ key: String(s.key), title: String(s.title), ...sumOf(all.filter((r) => r.task_id === String(s.id))) }))
    .filter((s) => s.runs > 0)
    .sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));
  return { ...head, sum: sumOf(all), runs: all.map(strip), steps: bySteps, before: sumOf(all.filter((r) => beforeIds.has(r.task_id))) };
}

export const gastoRoutes = new Hono();
gastoRoutes.get("/projects/:slug/gasto/:key", async (c) => {
  const out = await withDb(async (db) => {
    const p = await projectOf(db, c.req.param("slug"));
    return p ? gastoOf(db, p.id, c.req.param("key")) : null;
  });
  return out ? c.json(out) : c.json({ error: "NOT_FOUND" }, 404);
});
