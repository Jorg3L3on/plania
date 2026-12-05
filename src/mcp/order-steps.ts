// PLA-270 (guided test): the steps an owner's request was split into, and the requests a step belongs to.
//
// A «Hacerlo ya» request (a ticket with origin owner) is answered by its PO in one of two ways (the order's scope,
// src/api/company-actions.ts): a plan (`propose` kind plan, whose tickets Plania records in the proposal's `created`), or
// Ready tickets for Taller made by hand in the PO's run on the request. Either way the delivery the owner reviews is the
// step's: it carries the photos, the tests and the PR. The request itself has nothing to show.
//
// Read here, a request's steps are:
//   plan     the tickets every plan naming it (proposal.order) created, under the keys they have today (aliases)
//   session  code tickets created by a run that wrote on this request and no other owner's request, after its first
//            write on it (oneRequestSessions); the request's own ticket and other owner requests aside
// Pure reads; the caller decides (src/runner/threads.ts hides the request's Aceptar while a step is open;
// src/mcp/writes.ts closes the request once its steps landed).
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { events, taskAliases, tasks, threadMessages, threads, type Task } from "../db/schema.js";
import type { Q } from "./tx.js";
import { CLOSED } from "../state/status.js";

// Sessions that are not an agent's run: the screen and the server's own moves.
const NOT_A_RUN = ["web", "system"];
const CODE = ["code", "bug", "debt"];

const isRequest = (t: Pick<Task, "kind" | "origin">) => t.kind === "ticket" && t.origin === "owner";

// Review fix (PLA-270): the session link is trusted only for a run that wrote on exactly one owner's request (the PO's
// run on it), and only for tickets that run created after it first wrote on that request. A long-lived session that
// touched several requests, or made a ticket before it ever saw the request, links nothing.
const oneRequestSessions = (projectId: string, orderId: ReturnType<typeof sql>) => sql`
  select sx.actor->>'session_id' from ${events} sx join ${tasks} rx on rx.id = sx.task_id
  where sx.project_id = ${projectId} and rx.kind = 'ticket' and rx.origin = 'owner'
    and sx.actor->>'session_id' is not null and sx.actor->>'session_id' not in (${sql.join(NOT_A_RUN.map((s) => sql`${s}`), sql`, `)})
  group by 1 having bool_and(sx.task_id = ${orderId})`;

/** Keys a ticket answers to: its own and its aliases (a step moved under an initiative got a new key). */
async function keysOf(q: Q, projectId: string, taskId: string, key: string): Promise<string[]> {
  const rows = await q.select({ alias: taskAliases.alias }).from(taskAliases).where(and(eq(taskAliases.projectId, projectId), eq(taskAliases.taskId, taskId)));
  return [key, ...rows.map((r) => r.alias)];
}

async function byKeys(q: Q, projectId: string, keys: string[]): Promise<Task[]> {
  if (!keys.length) return [];
  const direct = await q.select().from(tasks).where(and(eq(tasks.projectId, projectId), inArray(tasks.key, keys)));
  const moved = await q
    .select({ t: tasks })
    .from(taskAliases)
    .innerJoin(tasks, eq(tasks.id, taskAliases.taskId))
    .where(and(eq(taskAliases.projectId, projectId), inArray(taskAliases.alias, keys)));
  const all = new Map([...direct, ...moved.map((r) => r.t)].map((t) => [t.id, t]));
  return [...all.values()];
}

const planRows = (q: Q, projectId: string, where: ReturnType<typeof sql>) =>
  q
    .select({ proposal: threadMessages.proposal })
    .from(threadMessages)
    .innerJoin(threads, eq(threads.id, threadMessages.threadId))
    .where(and(eq(threads.projectId, projectId), sql`${threadMessages.proposal}->>'kind' = 'plan'`, where));

/** The steps of an owner's request; empty for any other ticket, or a request nobody split. */
export async function orderSteps(q: Q, order: Task): Promise<Task[]> {
  if (!isRequest(order)) return [];
  const orderKeys = await keysOf(q, order.projectId, order.id, order.key);
  const plans = await planRows(q, order.projectId, sql`${threadMessages.proposal}->>'order' in (${sql.join(orderKeys.map((k) => sql`${k}`), sql`, `)})`);
  const created = plans.flatMap((r) => r.proposal?.created ?? []);
  const fromPlans = await byKeys(q, order.projectId, created);
  const made = await q.execute<{ id: string }>(sql`
    select distinct t.id from ${events} e join ${tasks} t on t.id = e.task_id
    where e.project_id = ${order.projectId} and e.type = 'task.created' and t.id <> ${order.id} and t.kind = 'ticket'
      and coalesce(t.origin, '') <> 'owner' and coalesce(t.work_type, 'code') in (${sql.join(CODE.map((c) => sql`${c}`), sql`, `)})
      and e.actor->>'session_id' in (${oneRequestSessions(order.projectId, sql`${order.id}`)})
      and e.created_at >= (select min(f.created_at) from ${events} f where f.task_id = ${order.id} and f.actor->>'session_id' = e.actor->>'session_id')`);
  const ids = made.rows.map((r) => r.id).filter((id) => !fromPlans.some((t) => t.id === id));
  const fromSession = ids.length ? await q.select().from(tasks).where(inArray(tasks.id, ids)) : [];
  return [...fromPlans, ...fromSession].filter((t) => t.id !== order.id);
}

/** The owner's requests a ticket is a step of (see orderSteps for what links them). */
export async function ordersOfStep(q: Q, step: Task): Promise<Task[]> {
  if (step.kind !== "ticket" || isRequest(step)) return [];
  const stepKeys = await keysOf(q, step.projectId, step.id, step.key);
  const plans = await planRows(q, step.projectId, sql`${threadMessages.proposal}->'created' ?| array[${sql.join(stepKeys.map((k) => sql`${k}`), sql`, `)}]::text[]`);
  const planned = await byKeys(q, step.projectId, [...new Set(plans.map((r) => r.proposal?.order).filter((k): k is string => !!k))]);
  const bySession = !CODE.includes(step.workType ?? "code") ? { rows: [] as { id: string }[] } : await q.execute<{ id: string }>(sql`
    select distinct o.id from ${events} c
    join ${events} e on e.project_id = c.project_id and e.actor->>'session_id' = c.actor->>'session_id'
    join ${tasks} o on o.id = e.task_id
    where c.task_id = ${step.id} and c.type = 'task.created'
      and c.actor->>'session_id' in (${oneRequestSessions(step.projectId, sql`o.id`)})
      and o.kind = 'ticket' and o.origin = 'owner' and o.id <> ${step.id}
      and e.created_at <= c.created_at`);
  const ids = bySession.rows.map((r) => r.id).filter((id) => !planned.some((t) => t.id === id));
  const linked = ids.length ? await q.select().from(tasks).where(and(inArray(tasks.id, ids), ne(tasks.id, step.id))) : [];
  return [...planned, ...linked].filter(isRequest);
}

/** PLA-270: an owner's request with no PR of its own waits on its steps while one is open: it has nothing to accept
 * (src/runner/threads.ts gives its message no actions; src/api/etapa.ts does not call it delivered). */
export async function waitsOnSteps(q: Q, t: Task): Promise<boolean> {
  if (!isRequest(t) || t.prUrl) return false;
  return (await orderSteps(q, t)).some((s) => !(CLOSED as readonly string[]).includes(s.status));
}
