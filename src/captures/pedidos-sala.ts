// PLA-I125-5: what the owner asked for, as the list beside the live app: one line per step he sees change, with where in
// the app it is. This is the only place that list is made, so another source can take over here without touching
// the room or its screen.
import { and, asc, eq, inArray } from "drizzle-orm";
import { tasks } from "../db/schema.js";
import type { Q } from "../mcp/tx.js";
import { ST } from "../state/status.js";
import { seVeOf } from "./proof.js";
import { splitAnchor } from "./run.js";

/** part: the CSS selector of the part (by_id: an address's #anchor). follow: the link to take from path to get there.
 *  steps: the part shows only after using the page (a click, a filled field). */
export type Lugar = { view: string; label: string; path: string; part: string | null; by_id: boolean; follow: string | null; steps: boolean };
/** state: what Plania's own check said of it; null while nothing has. */
export type Pedido = { id: string; title: string; sentence: string | null; places: Lugar[]; state: "ok" | "half" | "missing" | null };

export async function pedidosOf(db: Q, initiativeId: string): Promise<Pedido[]> {
  const steps = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.parentId, initiativeId), eq(tasks.kind, "ticket"), inArray(tasks.status, [ST.inReview, ST.merged, ST.released, ST.done])))
    .orderBy(asc(tasks.phase), asc(tasks.createdAt));
  return steps
    .filter((s) => seVeOf(s) !== false && s.muestra)
    .map((s) => ({
      id: s.key,
      title: s.title,
      sentence: s.muestra!.frase,
      places: s.muestra!.vistas.map((v): Lugar => {
        const [path, anchor] = splitAnchor(v.path);
        // A follow that is an address means the first link that starts with it (followSelector, src/captures/run.ts).
        const follow = v.follow ? (v.follow.startsWith("/") ? `a[href^=${JSON.stringify(v.follow)}]` : v.follow) : null;
        return { view: v.key, label: v.label, path, part: v.scroll ?? (anchor ? `#${anchor}` : null), by_id: !v.scroll && !!anchor, follow, steps: !!v.acciones?.length };
      }),
      state: null,
    }));
}
