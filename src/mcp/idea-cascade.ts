// PLA-I88-21: an idea that became a ticket or an initiative is hidden on the screen (the row shows what it became)
// and its discard is refused (IDEA_PROMOTED). So when what it became is dropped as Won't do, the idea is dropped
// with it: the owner's (or the delegated agent's) closing is the go. An idea planned as «extend» added tickets to an
// initiative that stays open; it is dropped once every ticket its brief plan result lists is Won't do. Done never
// cascades: a built idea is not dropped.
import { and, eq, inArray, sql } from "drizzle-orm";
import { briefPlanRequests, tasks, type Project, type Task } from "../db/schema.js";
import { ST } from "../state/status.js";
import { defineWords, say } from "../words.js";
import { SYSTEM_ACTOR, type Emit, type Q } from "./tx.js";

export const IDEA_CASCADE_WORDS = defineWords({
  es: { dropped: (key: string) => `Se descartó porque se descartó lo que llegó a ser (${key}).` },
  en: { dropped: (key: string) => `Dropped because what it became (${key}) was dropped.` },
});

/** The Open ideas an «extend» brief plan made tickets for, when every one of those tickets is now Won't do. */
async function extendIdeasDone(tx: Q, p: Project, closed: Pick<Task, "key">): Promise<string[]> {
  const rows = await tx
    .select({ targets: briefPlanRequests.targets })
    .from(briefPlanRequests)
    .where(sql`${briefPlanRequests.targets}::text like ${`%"${closed.key}"%`}`);
  const lists = new Map<string, string[]>();
  for (const r of rows)
    for (const t of r.targets)
      if (t.slug === p.slug)
        for (const res of t.results)
          if (res.status === "created" && res.shape === "extend" && res.idea_key && res.ticket_keys?.includes(closed.key)) lists.set(res.idea_key, res.ticket_keys);
  const out: string[] = [];
  for (const [idea, keys] of lists) {
    const st = await tx.select({ status: tasks.status }).from(tasks).where(and(eq(tasks.projectId, p.id), inArray(tasks.key, keys)));
    if (st.length === keys.length && st.every((x) => x.status === ST.wontDo)) out.push(idea);
  }
  return out;
}

/** Drops the Open ideas whose promoted_to is the task just dropped, and «extend» ideas whose tickets are all dropped. */
export async function dropIdeasOfDropped(tx: Q, emit: Emit, p: Project, closed: Pick<Task, "key" | "kind">): Promise<string[]> {
  const extend = closed.kind === "ticket" ? await extendIdeasDone(tx, p, closed) : [];
  const dropped = await tx
    .update(tasks)
    .set({ status: ST.wontDo, resolvedAt: new Date(), statusChangedAt: sql`now()`, version: sql`${tasks.version} + 1`, updatedAt: sql`now()` })
    .where(
      and(
        eq(tasks.projectId, p.id),
        eq(tasks.kind, "idea"),
        eq(tasks.status, ST.open),
        extend.length ? sql`(${tasks.promotedTo} = ${closed.key} or ${inArray(tasks.key, extend)})` : eq(tasks.promotedTo, closed.key),
      ),
    )
    .returning();
  const reason = say(IDEA_CASCADE_WORDS).dropped(closed.key);
  for (const idea of dropped) {
    await emit("task.status", idea, { from: ST.open, to: ST.wontDo, reason, dropped_with: closed.key }, SYSTEM_ACTOR);
    await emit("note", idea, { text: reason }, SYSTEM_ACTOR);
  }
  return dropped.map((d) => d.key);
}
