// PLA-I108-3: before and after once per initiative. The step's side.
//
// A step of an initiative that builds on one branch used to get its own photo pass after finish (two copies, a
// browser, minutes each) and its own QA captures, and the initiative's close photographed everything once more. Now
// such a step gets neither: its visual Done-when items close with the photos its builder took with look, of the
// delivered commit, with nothing uncommitted in the folder; the one before-and-after pass is the close's
// (src/captures/initiative-pass.ts). A standalone ticket, and a step of an initiative that does not build on one
// branch, keep their own pass.
//
//   photosOnce(db, t)                 the initiative whose close photographs this step, or null
//   stepLookProof(tx, id, muestra, c) per muestra view, the builder's good photos of the delivered commit
//   closeWithLooks(tx, emit, ...)     finish: tick the open visual items with those photos, or refuse
//   onceState(commit)                 the photo state such a step carries (nothing waits for per-step photos)
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { captureStills, checks, events, results, type Project, type Task } from "../db/schema.js";
import { ToolError } from "../mcp/errors.js";
import type { Ctx, Emit, Q } from "../mcp/tx.js";
import { isVisualCheck } from "../mcp/visual-check.js";
import { oneBranchOf, type OneBranch } from "../runner/one-branch.js";
import type { Muestra } from "./muestra.js";

/** The initiative whose close takes this step's before and after: set for a step of an initiative on one branch. */
export async function photosOnce(db: Q, t: Pick<Task, "id" | "parentId">): Promise<OneBranch | null> {
  return t.parentId ? oneBranchOf(db, t.id) : null;
}

const sameCommit = (a: string | null | undefined, b: string | null | undefined): boolean => {
  if (!a || !b) return true; // unknown on one side: the still's ticket is the tie (as photoProof reads it)
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  return x.length <= y.length ? y.startsWith(x) : x.startsWith(y);
};

export type LookProof = {
  views: { key: string; label: string; path: string; ok: number; still_ids: string[] }[];
  /** The views with no good photo: none taken, every one failed, of another commit, or with uncommitted changes. */
  missing: { key: string; label: string; path: string }[];
  still_ids: string[];
};

/** For each view of the muestra, the builder's own photos (look) that came out, of the delivered commit, taken with a
 * clean folder. A view is matched by its key, else by its path. */
export async function stepLookProof(tx: Q, taskId: string, muestra: Pick<Muestra, "vistas">, commit: string | null | undefined): Promise<LookProof> {
  const rows = await tx
    .select({ id: captureStills.id, pageKey: captureStills.pageKey, path: captureStills.path, commit: captureStills.commit })
    .from(captureStills)
    .where(and(eq(captureStills.taskId, taskId), eq(captureStills.side, "mira"), eq(captureStills.status, "ok"), eq(captureStills.dirty, false)))
    .orderBy(desc(captureStills.takenAt));
  const good = rows.filter((r) => !!r.commit && sameCommit(r.commit, commit));
  const views = muestra.vistas.map((v) => {
    const mine = good.filter((r) => r.pageKey === v.key || r.path === v.path);
    return { key: v.key, label: v.label, path: v.path, ok: mine.length, still_ids: mine.map((r) => r.id) };
  });
  return { views, missing: views.filter((v) => v.ok === 0).map(({ key, label, path }) => ({ key, label, path })), still_ids: [...new Set(views.flatMap((v) => v.still_ids))] };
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
  const rows = await tx
    .select({ pageKey: captureStills.pageKey, path: captureStills.path, commit: captureStills.commit, viewport: captureStills.viewport, part: captureStills.part })
    .from(captureStills)
    .where(and(eq(captureStills.taskId, taskId), eq(captureStills.side, "mira"), eq(captureStills.status, "ok"), eq(captureStills.dirty, false)))
    .orderBy(desc(captureStills.takenAt));
  const good = rows.filter((r) => !!r.commit && sameCommit(r.commit, commit));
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

const LOOK_EVENTS = ["look.taken", "look.failed"];

/** finish, on a builder's run, for a step whose photos come once with its initiative. The visual items still open
 *  - are ticked by one visual result that carries the builder's photos, when every view of the muestra has a good one;
 *  - are refused (VISUAL_NEEDS_PHOTO, naming the views) when the builder looked and a view has no good photo: a look
 *    whose photos all failed, or taken before the last commit or over uncommitted changes, proves nothing;
 *  - are left for the caller when the builder never looked (it is told to) or when its last look failed on the
 *    machine (LOOK_FAILED): then they wait for the initiative's pass, as they waited for the step's.
 * Returns the item numbers it ticked. */
export async function closeWithLooks(
  tx: Q,
  emit: Emit,
  p: Pick<Project, "slug">,
  t: Pick<Task, "id" | "key" | "branch">,
  muestra: Pick<Muestra, "vistas"> | null | undefined,
  commit: string | null | undefined,
  ctx: Ctx,
  opts: { public_url?: string } = {},
): Promise<number[]> {
  if (!muestra?.vistas.length) return [];
  const open = (await tx.select().from(checks).where(and(eq(checks.taskId, t.id), eq(checks.done, false), isNull(checks.waivedAt))).orderBy(checks.n)).filter((c) => isVisualCheck(c.text));
  if (!open.length) return [];
  const proof = await stepLookProof(tx, t.id, muestra, commit);
  if (proof.missing.length) {
    const [last] = await tx.select({ type: events.type }).from(events).where(and(eq(events.taskId, t.id), inArray(events.type, LOOK_EVENTS))).orderBy(desc(events.createdAt), desc(events.id)).limit(1);
    if (!last || last.type === "look.failed") return [];
    throw new ToolError("VISUAL_NEEDS_PHOTO", {
      ns: open.map((c) => c.n),
      views: proof.missing.map((v) => v.path),
      commit: commit ?? null,
      hint: `no good photo of ${proof.missing.map((v) => v.path).join(", ")} at the commit you deliver: a photo counts when it came out (status ok), was taken after your last commit and with nothing uncommitted in the folder. Commit, call look {key, views} with every view of the muestra, open the stills, then finish again. This step gets no photo pass of its own: these photos are what closes its visual items.`,
    });
  }
  const base = (opts.public_url ?? process.env.PLANIA_PUBLIC_URL ?? "http://127.0.0.1:3737").replace(/\/$/, "");
  const [r] = await tx
    .insert(results)
    .values({
      taskId: t.id,
      kind: "visual",
      verdict: "pass",
      cite: `The builder's own photos of the delivered commit, taken with a clean folder: ${proof.still_ids.length} of ${proof.views.length === 1 ? "1 view" : `${proof.views.length} views`}.`,
      commit: commit?.trim().toLowerCase() || null,
      branch: t.branch ?? null,
      attachments: proof.still_ids.slice(0, 24).map((id) => `${base}/api/projects/${p.slug}/captures/${id}.png`),
      actor: ctx.actor,
    })
    .returning();
  for (const c of open) {
    await tx.update(checks).set({ done: true, doneAt: sql`now()`, doneBy: ctx.actor, evidenceId: r!.id, waitingPhotosAt: null }).where(eq(checks.id, c.id));
    await emit("check.set", t, { n: c.n, text: c.text, done: true, evidence_id: r!.id, source: "builder_look" });
  }
  await emit("result.added", t, { result_id: r!.id, kind: "visual", verdict: "pass", cite: r!.cite, checks: open.map((c) => c.n) });
  return open.map((c) => c.n);
}

/** The photo state of a step whose before and after come with its initiative: settled, nothing pending, no note.
 * `initiative` tells every reader (the card, the automatic accept, the QA lane) that no per-step pass is due. */
export const onceState = (commit: string | null) => ({ state: "lista" as const, attempts: 0, error: null, commit, initiative: true as const, at: new Date().toISOString() });
