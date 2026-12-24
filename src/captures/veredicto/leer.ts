// PLA-I125-3: the verdict as it was stored. Its readers are src/captures/proof.ts (what a card shows) and the close.
import { and, desc, eq } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { events } from "../../db/schema.js";
import { sameCommit } from "../version.js";
import type { Item, Verdict } from "./tipos.js";

export const VERDICT_EV = "close.verdict";

export const countOf = (items: Pick<Item, "state">[]) => {
  const n = (s: Item["state"]) => items.filter((i) => i.state === s).length;
  return { total: items.length, there: n("there"), half: n("half"), missing: n("missing") };
};

/** The last verdict of one version of an initiative. */
export async function verdictAt(db: Db, initiativeId: string, commit: string | null): Promise<Verdict | null> {
  if (!commit) return null;
  const rows = await db
    .select({ payload: events.payload })
    .from(events)
    .where(and(eq(events.taskId, initiativeId), eq(events.type, VERDICT_EV)))
    .orderBy(desc(events.createdAt), desc(events.id));
  return (rows.find((r) => sameCommit((r.payload as Verdict).commit, commit))?.payload as Verdict | undefined) ?? null;
}
