// PLA-356: an idea whose newest run failed says so where the screen said «Quieta» (an idea woken while Claude was
// signed out looked like nobody had tried). Steps carry the same as `arranque` (src/api/etapa.ts). A run still queued
// or going, or one that ended well or was stopped, is no failure; a skipped wake did nothing, so it is not read.
import { sql } from "drizzle-orm";
import { agentRuns } from "../db/schema.js";
import type { Q } from "../mcp/tx.js";

/** summary: the run's own line ("fail: signed out (1 turns)"); the screen words it (ui/src/lib/fallo.ts). */
export type IdeaFallo = { summary: string; at: string | null };

export async function fallosOf(db: Q, projectId: string, keys: string[]): Promise<Map<string, IdeaFallo>> {
  if (!keys.length) return new Map();
  const rows = (
    await db.execute(sql`
      select distinct on (r.task_key) r.task_key, r.status, r.summary, r.ended_at
      from ${agentRuns} r
      where r.project_id = ${projectId} and r.status <> 'skipped' and r.lane <> 'consulta'
        and r.task_key in (${sql.join(keys.map((k) => sql`${k}`), sql`, `)})
      order by r.task_key, r.queued_at desc`)
  ).rows as { task_key: string; status: string; summary: string; ended_at: Date | string | null }[];
  return new Map(rows.filter((r) => r.status === "fail").map((r) => [r.task_key, { summary: r.summary, at: r.ended_at ? new Date(r.ended_at).toISOString() : null }]));
}
