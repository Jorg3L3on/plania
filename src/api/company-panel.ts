// PLA-I81-4: what a project's Panel needs beyond the company read. Who works now is already there (each teammate's
// `now`, and src/api/etapa.ts for the steps), so this read adds only what nothing else serves: how long a run of
// each seat usually takes, from that seat's own finished runs in this project. The Panel uses it to draw how far a
// run is and, later, to say when the next thing reaches the owner. Reads only: no write, no migration.
//   GET /api/company/projects/:slug/panel
import { sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { ToolError } from "../mcp/errors.js";

/** How many finished runs a seat's usual duration is taken from (the newest ones). */
export const USUAL_SAMPLE = 20;
/** Under this many finished runs the Panel says nothing about duration: a guess from two runs would mislead. */
export const USUAL_MIN = 3;

export type PanelUsual = {
  /** The seat's role template (product-owner, research, artist, taller, qa…), as the team's `role`. */
  role: string;
  /** The median seconds of its newest finished runs; null with fewer than USUAL_MIN. */
  seconds: number | null;
  /** How many finished runs it was taken from. */
  runs: number;
};
export type PanelRead = { usual: PanelUsual[] };

type Row = Record<string, unknown>;

export async function panelRead(db: Db, slug: string): Promise<PanelRead> {
  const [p] = (await db.execute(sql`select id from projects where slug = ${slug} limit 1`)).rows as Row[];
  if (!p) throw new ToolError("PROJECT_NOT_FOUND", { project: slug });
  // A run that ended well, on real work (not the QA lane's own bookkeeping), with both ends known.
  const out = (
    await db.execute(sql`
      with done as (
        select coalesce(a.role_template, a.role) as role, extract(epoch from (r.ended_at - r.started_at)) as secs,
               row_number() over (partition by coalesce(a.role_template, a.role) order by r.ended_at desc) as n
        from agent_runs r join agents a on a.id = r.agent_id
        where r.project_id = ${p.id} and r.status = 'ok' and r.started_at is not null and r.ended_at is not null and r.ended_at > r.started_at
      )
      select role, count(*)::int as runs, percentile_cont(0.5) within group (order by secs) as median
      from done where n <= ${USUAL_SAMPLE} group by role order by role`)
  ).rows as Row[];
  return {
    usual: out.map((r) => {
      const runs = Number(r.runs);
      return { role: String(r.role), seconds: runs >= USUAL_MIN ? Math.round(Number(r.median)) : null, runs };
    }),
  };
}
