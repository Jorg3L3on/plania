// PLA-74 (moved out of routes.ts for Plania Light, which builds its rail from the same read).
import { asc, desc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { projects, tasks } from "../db/schema.js";
import { STAGE_DOCS, skippedOf, STAGES, type Stage } from "../mcp/ideas.js";
import { DONE_LIKE, ST } from "../state/status.js";

// PLA-74: what the stream (/) draws, without the per-project digest: open ideas and open tickets with their title
// and stage, and how many tickets are in review and done. The full read (GET /api/projects in routes.ts) weighed 1.3 MB and took up to 7 s.
// "Cancelled" is no status Plania writes today; old rows may still carry it.
const STREAM_CLOSED = [...DONE_LIKE, ST.wontDo, "Cancelled"];
const closedList = sql.join(STREAM_CLOSED.map((x) => sql`${x}`), sql`, `);
const doneList = sql.join(DONE_LIKE.map((x) => sql`${x}`), sql`, `);

// PLA-I120-1: how far back «Hecho hoy» looks. The server does not know the owner's day here, so it sends a little over
// a day and the screen keeps what landed on his (ui/src/lib/todos.ts).
export const LANDED_HOURS = 26;

/**
 * PLA-I120-1: the idea stages a thing does not go through: the ones its route leaves out, also those still ahead, and
 * of the ones before `until`, those that left no doc (an idea ordered straight to the board has no research to show).
 */
export function stagesSkipped(route: readonly string[] | null, docTitles: ReadonlySet<string>, until: Stage): Stage[] {
  const out: readonly Stage[] = skippedOf(route);
  return STAGES.slice(1).filter((s) => out.includes(s) || (STAGES.indexOf(s) < STAGES.indexOf(until) && !docTitles.has(STAGE_DOCS[s as Exclude<Stage, "ready">].doc)));
}

export async function streamRead(db: Db, now = new Date()) {
  const landedAt = sql`coalesce(${tasks.resolvedAt}, ${tasks.statusChangedAt})`;
  const since = new Date(now.getTime() - LANDED_HOURS * 3_600_000).toISOString();
  const [all, open, counts, ideas, due, landed] = await Promise.all([
    db.select({ id: projects.id, slug: projects.slug, title: projects.title, prefix: projects.keyPrefix }).from(projects).orderBy(asc(projects.slug)),
    db
      .select({ project_id: tasks.projectId, key: tasks.key, kind: tasks.kind, title: tasks.title, status: tasks.status, stage: tasks.stage, promoted_to: tasks.promotedTo })
      .from(tasks)
      .where(
        sql`(${tasks.kind} = 'idea' and ${tasks.status} = ${ST.open} and ${tasks.promotedTo} is null)
          or (${tasks.kind} = 'ticket' and ${tasks.status} not in (${closedList}))`,
      )
      .orderBy(sql`${tasks.priority} asc nulls last`, desc(tasks.updatedAt)),
    db
      .select({
        project_id: tasks.projectId,
        done: sql<number>`count(*) filter (where ${tasks.status} in (${doneList}))::int`,
        revision: sql<number>`count(*) filter (where ${tasks.status} = ${ST.inReview})::int`,
      })
      .from(tasks)
      .where(eq(tasks.kind, "ticket"))
      .groupBy(tasks.projectId),
    // The open ideas, and the ideas behind open work, with the stage docs each one left.
    db
      .select({
        project_id: tasks.projectId,
        key: tasks.key,
        stage: tasks.stage,
        route: tasks.route,
        promoted_to: tasks.promotedTo,
        // Table names typed out: in a one-table select drizzle drops them, and the inner query would match itself.
        docs: sql<string[]>`coalesce((select array_agg(distinct d.title) from docs d where d.task_id = tasks.id), '{}')`,
      })
      .from(tasks)
      .where(
        sql`${tasks.kind} = 'idea' and ((${tasks.status} = ${ST.open} and ${tasks.promotedTo} is null)
          or exists (select 1 from tasks w where w.project_id = tasks.project_id and w.key = tasks.promoted_to and w.status not in (${closedList})))`,
      ),
    db
      .select({ project_id: tasks.projectId, key: tasks.key, due_on: tasks.dueOn })
      .from(tasks)
      .where(sql`${tasks.kind} <> 'idea' and ${tasks.dueOn} is not null and ${tasks.status} not in (${closedList})`),
    db
      .select({ project_id: tasks.projectId, key: tasks.key, title: tasks.title, at: sql<Date | string>`${landedAt}` })
      .from(tasks)
      .where(sql`${tasks.kind} = 'ticket' and ${tasks.status} in (${doneList}) and ${landedAt} >= ${since}::timestamptz`)
      .orderBy(sql`${landedAt} desc`)
      .limit(300),
  ]);
  return all.map((p) => {
    const n = counts.find((x) => x.project_id === p.id);
    return {
      slug: p.slug,
      title: p.title,
      prefix: p.prefix,
      done: n?.done ?? 0,
      revision: n?.revision ?? 0,
      tasks: open.filter((t) => t.project_id === p.id).map((t) => ({ key: t.key, kind: t.kind, title: t.title, status: t.status, stage: t.stage, promoted_to: t.promoted_to })),
      // PLA-I120-1: what Todos draws beside the work: the path each thing took, what is overdue, what landed lately.
      paths: ideas
        .filter((i) => i.project_id === p.id)
        .map((i) => ({ key: i.promoted_to ?? i.key, idea: i.key, skip: stagesSkipped(i.route, new Set(i.docs), i.promoted_to ? "ready" : ((i.stage as Stage | null) ?? "idea")) })),
      due: due.filter((t) => t.project_id === p.id).map((t) => ({ key: t.key, due_on: t.due_on! })),
      landed: landed.filter((t) => t.project_id === p.id).map((t) => ({ key: t.key, title: t.title, at: new Date(t.at).toISOString() })),
    };
  });
}
