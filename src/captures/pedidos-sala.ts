// PLA-I125-5: what the owner asked for, as the list beside the live app: one line per step he sees change, with where in
// the app it is. This is the only place that list is made, so another source can take over here without touching
// the room or its screen.
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { tasks, type Task } from "../db/schema.js";
import { ST } from "../state/status.js";
import { resultItems, seVeOf } from "./proof.js";
import { splitAnchor } from "./run.js";

/** part: the CSS selector of the part (by_id: an address's #anchor). follow: the link to take from path to get there.
 *  steps: the part shows only after using the page (a click, a filled field). */
export type Lugar = { view: string; label: string; path: string; part: string | null; by_id: boolean; follow: string | null; steps: boolean };
/** state: what Plania's own check said of it; null while nothing has. */
export type Pedido = { id: string; title: string; sentence: string | null; places: Lugar[]; state: "ok" | "half" | "missing" | null };

const placesOf = (s: Pick<Task, "muestra">): Lugar[] =>
  (s.muestra?.vistas ?? []).map((v): Lugar => {
    const [path, anchor] = splitAnchor(v.path);
    // A follow that is an address means the first link that starts with it (followSelector, src/captures/run.ts).
    const follow = v.follow ? (v.follow.startsWith("/") ? `a[href^=${JSON.stringify(v.follow)}]` : v.follow) : null;
    return { view: v.key, label: v.label, path, part: v.scroll ?? (anchor ? `#${anchor}` : null), by_id: !v.scroll && !!anchor, follow, steps: !!v.acciones?.length };
  });

// PLA-I125-7: what could not be checked has no state here either: nothing says it is right or wrong.
const STATE = { there: "ok", half: "half", missing: "missing", unsure: null } as const;

export async function pedidosOf(db: Db, initiativeId: string): Promise<Pedido[]> {
  const steps = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.parentId, initiativeId), eq(tasks.kind, "ticket"), inArray(tasks.status, [ST.inReview, ST.merged, ST.released, ST.done])))
    .orderBy(asc(tasks.phase), asc(tasks.createdAt));
  const seen = steps.filter((s) => seVeOf(s) !== false && s.muestra);
  // PLA-I125-4: once this version was tested, the list is what was asked for, thing by thing, with what was found. A step
  // may have asked for several; each is looked for on that step's pages.
  const tested = await resultItems(db, initiativeId);
  if (tested)
    return tested.map((i) => {
      const step = steps.find((s) => s.key === i.step);
      return { id: i.key, title: i.name, sentence: i.sentence ?? i.words, places: step ? placesOf(step) : [], state: STATE[i.state] };
    });
  return seen.map((s) => ({ id: s.key, title: s.title, sentence: s.muestra!.frase, places: placesOf(s), state: null }));
}
