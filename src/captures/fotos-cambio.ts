// PLA-I109-2: «Fotos del cambio». What the owner sees of a delivery is the builder's own photos (look, side 'mira') of
// the delivered commit, each with the box of the part the change is in (capture_stills.part), so the screen frames
// that part instead of the page's top. No before, no second pass after finish, no regression gallery.
//
//   stepFotos(db, slug, t)          a step's newest clean photo per view and size, with its part
//   fotosDelCambio(db, slug, key)   an initiative's steps in order: the photos of each step the owner sees change on a
//                                   screen, and one line for each step that changes nothing on a screen
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { captureStills, projects, tasks, type Task } from "../db/schema.js";
import { ST } from "../state/status.js";
import { imageUrl } from "./store.js";

export type Part = { x: number; y: number; w: number; h: number };
export type FotoCambio = {
  id: string;
  key: string;
  label: string;
  path: string;
  viewport: string;
  image_url: string;
  width: number | null;
  height: number | null;
  part: Part | null;
  commit: string | null;
  taken_at: string;
  /** PLA-I121-1: taken before the owner last asked for changes on this initiative: he already saw it. */
  old?: boolean;
};
export type PasoCambio = {
  key: string;
  title: string;
  /** The muestra's sentence: what changes for the people who use the app. */
  frase: string | null;
  /** false: the step changes nothing on a screen (no photos are shown for it); null: nobody said. */
  se_ve: boolean | null;
  fotos: FotoCambio[];
};
export type FotosDelCambio = { key: string; pasos: PasoCambio[] };

const VP_ORDER = (vp: string) => (vp === "desktop" ? 0 : vp === "phone" ? 1 : 2);

/** Does the owner see this step change on a screen: the plan's mark, else the kind of change finish stored. */
export function seVeOf(t: Pick<Task, "seVe" | "cambio" | "muestra">): boolean | null {
  if (typeof t.seVe === "boolean") return t.seVe;
  if (t.cambio) return t.cambio === "se_ve";
  return t.muestra ? true : null;
}

/** A step's photos: for each view of its muestra (every view when it has none), the newest photo per size that came
 * out, taken with nothing uncommitted. */
export async function stepFotos(db: Db, slug: string, t: Pick<Task, "id" | "muestra">): Promise<FotoCambio[]> {
  const rows = await db
    .select()
    .from(captureStills)
    .where(and(eq(captureStills.taskId, t.id), eq(captureStills.side, "mira"), eq(captureStills.status, "ok"), eq(captureStills.dirty, false)))
    .orderBy(desc(captureStills.takenAt));
  const views = t.muestra?.vistas ?? null;
  const wanted = (r: (typeof rows)[number]) => !views || views.some((v) => v.key === r.pageKey || v.path === r.path);
  const seen = new Set<string>();
  const out: FotoCambio[] = [];
  for (const r of rows) {
    if (!wanted(r)) continue;
    const id = `${r.pageKey}\n${r.viewport}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id: r.id, key: r.pageKey, label: r.pageLabel, path: r.path, viewport: r.viewport, image_url: imageUrl(slug, r.id), width: r.width, height: r.height, part: r.part ?? null, commit: r.commit, taken_at: r.takenAt.toISOString() });
  }
  const order = (k: string) => (views ? views.findIndex((v) => v.key === k) : 0);
  return out.sort((a, b) => order(a.key) - order(b.key) || a.key.localeCompare(b.key, "en") || VP_ORDER(a.viewport) - VP_ORDER(b.viewport));
}

/** The initiative's steps in plan order, each with what the owner sees of it. Null when the initiative is unknown.
 * since: when the owner last asked for changes (PLA-I121-1); a photo taken before it is marked old. */
export async function fotosDelCambio(db: Db, slug: string, key: string, since: Date | null = null): Promise<FotosDelCambio | null> {
  const [p] = await db.select({ id: projects.id }).from(projects).where(eq(projects.slug, slug)).limit(1);
  if (!p) return null;
  const [ini] = await db.select({ id: tasks.id, key: tasks.key }).from(tasks).where(and(eq(tasks.projectId, p.id), eq(tasks.key, key), eq(tasks.kind, "initiative"))).limit(1);
  if (!ini) return null;
  const steps = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.parentId, ini.id), eq(tasks.kind, "ticket"), inArray(tasks.status, [ST.inReview, ST.merged, ST.released, ST.done])))
    .orderBy(asc(tasks.phase), asc(tasks.createdAt));
  const pasos: PasoCambio[] = [];
  for (const s of steps) {
    const se_ve = seVeOf(s);
    const fotos = se_ve === false ? [] : await stepFotos(db, slug, s);
    pasos.push({ key: s.key, title: s.title, frase: s.muestra?.frase ?? null, se_ve, fotos: fotos.map((f) => ({ ...f, old: since !== null && new Date(f.taken_at) < since })) });
  }
  return { key: ini.key, pasos };
}
