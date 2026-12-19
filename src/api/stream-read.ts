// PLA-74 (moved out of routes.ts for Plania Light, which builds its rail from the same read).
import { asc, desc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { projects, tasks } from "../db/schema.js";
import { DONE_LIKE, ST } from "../state/status.js";

// PLA-74: what the stream (/ceo) draws, without the per-project digest: open ideas and open tickets with their title
// and stage, and how many tickets are in review and done. The full read (GET /api/projects in routes.ts) weighed 1.3 MB and took up to 7 s.
// "Cancelled" is no status Plania writes today; old rows may still carry it.
const STREAM_CLOSED = [...DONE_LIKE, ST.wontDo, "Cancelled"];
export async function streamRead(db: Db) {
  const [all, open, counts] = await Promise.all([
    db.select({ id: projects.id, slug: projects.slug, title: projects.title, prefix: projects.keyPrefix }).from(projects).orderBy(asc(projects.slug)),
    db
      .select({ project_id: tasks.projectId, key: tasks.key, kind: tasks.kind, title: tasks.title, status: tasks.status, stage: tasks.stage, promoted_to: tasks.promotedTo })
      .from(tasks)
      .where(
        sql`(${tasks.kind} = 'idea' and ${tasks.status} = ${ST.open} and ${tasks.promotedTo} is null)
          or (${tasks.kind} = 'ticket' and ${tasks.status} not in (${sql.join(STREAM_CLOSED.map((x) => sql`${x}`), sql`, `)}))`,
      )
      .orderBy(sql`${tasks.priority} asc nulls last`, desc(tasks.updatedAt)),
    db
      .select({
        project_id: tasks.projectId,
        done: sql<number>`count(*) filter (where ${tasks.status} in (${sql.join(DONE_LIKE.map((x) => sql`${x}`), sql`, `)}))::int`,
        revision: sql<number>`count(*) filter (where ${tasks.status} = ${ST.inReview})::int`,
      })
      .from(tasks)
      .where(eq(tasks.kind, "ticket"))
      .groupBy(tasks.projectId),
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
    };
  });
}
