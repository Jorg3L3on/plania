// PLA-I99-7: how many runs in a row one seat ended holding a step without moving it (the rules are at the top of
// src/runner/held-turns.ts, which records each such turn). Read here, apart from the write, so the loop's snapshot
// (src/runner/loop/state.ts) and the screen's turn facts (src/state/turn-facts.ts) share one query and this module
// depends on nothing that depends on them.
import { sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { events } from "../db/schema.js";
import { RUN_SESSION_PATTERN } from "../runner/run-session.js";
import { ST } from "./status.js";

export const HELD_TURN = "turn.ended_holding";
// The agent name Plania's own jobs write as (SYSTEM_ACTOR and the loop's actor in src/mcp/tx.ts and src/runner/loop/act.ts).
const PLANIA = "plania";

export type NoProgress = { agentId: string; agent: string; turns: number; said: string | null; runId: string | null };

/**
 * For each of these tickets, the seat whose runs ended holding it without moving it, and how many did in a row since
 * the step last changed (the rules at the top of this file). Tickets with none are absent. One query.
 */
export async function noProgressOf(db: Pick<Db, "execute">, taskIds: readonly string[]): Promise<Map<string, NoProgress>> {
  const out = new Map<string, NoProgress>();
  if (!taskIds.length) return out;
  const ids = sql.join(taskIds.map((id) => sql`${id}::uuid`), sql`, `);
  const rows = (
    await db.execute<{ task_id: string; payload: Record<string, unknown> | null }>(sql`
      select e.task_id, e.payload from ${events} e
      where e.type = ${HELD_TURN} and e.task_id in (${ids})
        and e.id > coalesce((
          select max(r.id) from ${events} r
          where r.task_id = e.task_id and r.type <> ${HELD_TURN} and (
            r.type = 'question.answered'
            or (r.type = 'task.status' and coalesce(r.payload->>'to', '') not in (${ST.ready}, ${ST.inProgress}, ${ST.needsOwner}))
            or (lower(coalesce(r.actor->>'agent', '')) <> ${PLANIA} and coalesce(r.actor->>'session_id', '') !~ ${RUN_SESSION_PATTERN})
          )), 0)
      order by e.task_id, e.id`)
  ).rows;
  for (const r of rows) {
    const p = r.payload ?? {};
    const taskId = String(r.task_id);
    const agentId = typeof p.agent_id === "string" ? p.agent_id : null;
    // A run that moved the step ends the row of no-progress turns before it.
    if (!agentId || p.moved === true) {
      out.delete(taskId);
      continue;
    }
    const said = typeof p.said === "string" && p.said.trim() ? p.said : null;
    const runId = typeof p.run_id === "string" ? p.run_id : null;
    const agent = typeof p.agent === "string" ? p.agent : "";
    const cur = out.get(taskId);
    if (cur && cur.agentId === agentId) out.set(taskId, { ...cur, turns: cur.turns + 1, said, runId });
    else out.set(taskId, { agentId, agent, turns: 1, said, runId });
  }
  return out;
}
