// The builder's photos of its change are the step's photos (PLA-I108-3, PLA-I109-2).
//
// No step gets a photo pass after finish any more (PLA-I109-4 deleted it, and the close's before-and-after pass): a
// screen step's builder looks at the delivered commit (look), and those photos, framed on the part that changed, are
// what the owner sees while it is built. What closes its Done when items about the screen is the initiative's verdict
// (PLA-I125-3, src/captures/veredicto/).
//
//   photosOnce(db, t)                   the initiative whose copy a step looks at (one branch), or null
//   requireChangePhotos(tx, id, m, c)   finish: both sizes of every view, with the part found, or refuse
//   waitForVerdict(tx, emit, t, ns)     finish: the items the initiative's verdict closes wait for it
//   onceState(commit)                   the photo state such a step carries (nothing waits for photos)
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { checks, type Task } from "../db/schema.js";
import { ToolError } from "../mcp/errors.js";
import type { Emit, Q } from "../mcp/tx.js";
import { oneBranchOf, type OneBranch } from "../runner/one-branch.js";
import type { Muestra } from "./muestra.js";
import { looksOf } from "./store.js";
import { sameCommit } from "./version.js";

/** The initiative a step builds on one branch with: its builder looks at the initiative's copy. */
export async function photosOnce(db: Q, t: Pick<Task, "id" | "parentId">): Promise<OneBranch | null> {
  return t.parentId ? oneBranchOf(db, t.id) : null;
}

/** PLA-I109-2: the sizes every view of a delivery is photographed at. */
export const CHANGE_SIZES = ["desktop", "phone"] as const;

export type ChangePhotosProof = {
  /** Views with no good photo of the delivered commit at one or more sizes. */
  missing: { key: string; path: string; sizes: string[] }[];
  /** Views whose good photo did not find its part (scroll matched nothing). */
  noPart: { key: string; path: string; scroll: string | null; sizes: string[] }[];
};

/** PLA-I109-2: the builder's photos a screen delivery needs: for every muestra view, at desktop and phone, a photo that
 *  came out, of the delivered commit, taken with nothing uncommitted, that found the view's part. A view is matched by
 *  its key, else by its path. */
export async function changePhotosProof(tx: Q, taskId: string, muestra: Pick<Muestra, "vistas">, commit: string | null | undefined): Promise<ChangePhotosProof> {
  const good = (await looksOf(tx, taskId, { clean: true })).filter((r) => sameCommit(r.commit, commit));
  const missing: ChangePhotosProof["missing"] = [];
  const noPart: ChangePhotosProof["noPart"] = [];
  for (const v of muestra.vistas) {
    const mine = good.filter((r) => r.pageKey === v.key || r.path === v.path);
    const lacking = CHANGE_SIZES.filter((size) => !mine.some((r) => r.viewport === size));
    if (lacking.length) missing.push({ key: v.key, path: v.path, sizes: [...lacking] });
    // The newest photo of each size is the one the owner sees: it must have found the part.
    const partless = CHANGE_SIZES.filter((size) => {
      const newest = mine.find((r) => r.viewport === size);
      return newest && !newest.part;
    });
    if (partless.length) noPart.push({ key: v.key, path: v.path, scroll: v.scroll ?? null, sizes: [...partless] });
  }
  return { missing, noPart };
}

/** PLA-I109-2: finish refuses a screen delivery without its photos (CHANGE_PHOTOS_MISSING) or with photos that did not
 *  find their part (PHOTO_PART_MISSING), while the builder's copy is warm and a look fixes it. */
export async function requireChangePhotos(tx: Q, taskId: string, muestra: Pick<Muestra, "vistas">, commit: string | null | undefined): Promise<void> {
  const proof = await changePhotosProof(tx, taskId, muestra, commit);
  if (proof.missing.length)
    throw new ToolError("CHANGE_PHOTOS_MISSING", {
      missing: proof.missing,
      commit: commit ?? null,
      hint: `commit everything, then call look {key, views} with every view of the muestra (each with its scroll) and open the stills; a photo counts when it came out, of the commit you deliver, with nothing uncommitted. Missing: ${proof.missing.map((v) => `${v.path} (${v.sizes.join(", ")})`).join("; ")}`,
    });
  if (proof.noPart.length)
    throw new ToolError("PHOTO_PART_MISSING", {
      missing: proof.noPart,
      hint: `the photo found nothing for the view's scroll: fix the selector (or the page), look again, then finish. ${proof.noPart.map((v) => `${v.path}: ${v.scroll ?? "no scroll"}`).join("; ")}`,
    });
}

/** finish: the Done when items only the initiative's verdict closes wait for it (PLA-I125-3). They were ticked here with
 *  the builder's own photos, by the words in them. Returns the item numbers now waiting. */
export async function waitForVerdict(tx: Q, emit: Emit, t: Pick<Task, "id" | "key">, ns: Set<number>): Promise<number[]> {
  if (!ns.size) return [];
  const open = await tx.update(checks).set({ waitingPhotosAt: sql`now()` }).where(and(eq(checks.taskId, t.id), inArray(checks.n, [...ns]), eq(checks.done, false), isNull(checks.waivedAt))).returning({ n: checks.n, text: checks.text });
  for (const c of open) await emit("check.waiting_photos", t, { n: c.n, text: c.text });
  return open.map((c) => c.n).sort((x, y) => x - y);
}

/** The photo state of a step delivered with its builder's photos: settled, nothing pending, no note. */
export const onceState = (commit: string | null) => ({ state: "lista" as const, attempts: 0, error: null, commit, initiative: true as const, at: new Date().toISOString() });
