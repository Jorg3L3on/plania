// PLA-I81-4: what a project's Panel needs beyond the company read. Who works now is already there (each teammate's
// `now`, and src/api/etapa.ts for the steps), so this read adds only what nothing else serves: how long each seat
// usually takes on one thing, from that seat's own finished runs in this project. PLA-203: per thing, not per run:
// a seat works a ticket over several runs (one build of minutes, many wake-ups of seconds), and the median of the
// runs read as under a minute. The Panel uses it to draw how far a
// run is and, later, to say when the next thing reaches the owner. Reads only: no write, no migration.
//   GET /api/company/projects/:slug/panel
import { sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { ToolError } from "../mcp/errors.js";
import { roleOf } from "../runner/limits.js";

/** How many things a seat's usual duration is taken from (the ones it worked last). */
export const USUAL_SAMPLE = 20;
/** Under this many things the Panel says nothing about duration: a guess from two would mislead. */
export const USUAL_MIN = 3;
/** How far back the read looks for the runs (the newest of the project, every seat together). */
const LOOK_BACK = 1200;

export type PanelUsual = {
  /** The seat's role exactly as the team's `role` in the company read (src/api/company-org.ts), so the screen
   *  matches a teammate to its usual time by that one name. */
  role: string;
  /** The median seconds the seat spent on one thing (all its finished runs on that ticket, added up), over the
   *  things it worked last; null with fewer than USUAL_MIN. */
  seconds: number | null;
  /** How many things it was taken from. */
  runs: number;
};
export type PanelRead = { usual: PanelUsual[] };

type Row = Record<string, unknown>;

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

export async function panelRead(db: Db, slug: string): Promise<PanelRead> {
  const [p] = (await db.execute(sql`select id from projects where slug = ${slug} limit 1`)).rows as Row[];
  if (!p) throw new ToolError("PROJECT_NOT_FOUND", { project: slug });
  // A run that ended well on a thing of the project: not an answer to «Preguntar» (its own lane, a minute long) nor
  // a run with no ticket (a wake-up with nothing to take), which would make every seat look fast.
  const out = (
    await db.execute(sql`
      select a.slug, a.role, a.role_template, a.capabilities, r.task_key, extract(epoch from (r.ended_at - r.started_at)) as secs
      from agent_runs r join agents a on a.id = r.agent_id
      where r.project_id = ${p.id} and r.status = 'ok' and r.lane = 'work' and r.task_key is not null
        and r.started_at is not null and r.ended_at is not null and r.ended_at > r.started_at
      order by r.ended_at desc limit ${LOOK_BACK}`)
  ).rows as Row[];
  // Newest run first, so a seat's things come in the order it last worked them (a Map keeps insertion order).
  const by = new Map<string, Map<string, number>>();
  for (const r of out) {
    const agent = { slug: String(r.slug), role: String(r.role), role_template: (r.role_template as string | null) ?? null, capabilities: Array.isArray(r.capabilities) ? (r.capabilities as string[]) : [] };
    const role = roleOf(agent) ?? agent.role;
    const things = by.get(role) ?? new Map<string, number>();
    const key = String(r.task_key);
    things.set(key, (things.get(key) ?? 0) + Number(r.secs));
    by.set(role, things);
  }
  return {
    usual: [...by.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([role, things]) => {
        const secs = [...things.values()].slice(0, USUAL_SAMPLE);
        return { role, seconds: secs.length >= USUAL_MIN ? Math.round(median(secs)) : null, runs: secs.length };
      }),
  };
}
