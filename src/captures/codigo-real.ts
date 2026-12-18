// PLA-I111-4 («Al terminar decide el código real»). At finish the plan's prediction of a step's kind of change
// (cambio: se_ve | se_comporta | no_se_ve) meets the diff, read through the project's app map (PLA-I110): the screens
// whose files hold a changed file are the screens the step reaches (screensReached).
//
//   mapKnown(db, projectId)            whether the map was read (ok, or an app with no screens): only then the diff decides
//   reconcile(planned, real)           the 3x3 matrix: is a muestra required, refused or dropped, and did the plan miss
//   viewsOnScreens(muestra, routes)    the muestra's views that open a reached screen (only those are photographed)
//   igualViews(tx, ...)                the views whose delivered photos are byte for byte a photo of another commit
//   alcanceOf(db, projectId, t)        «Lo que alcanza» on the step's page, from the reach finish recorded
//
// A project whose map was never read (or failed) keeps the older rule: UI-file globs and the plan's mark (PLA-I109-2).
// A diff that cannot be read stays unknown: tasks.cambio null, and the step asks (src/asking/at-end.ts ownerLooks).
import { and, desc, eq, isNotNull, ne } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { appMapPartNames, appMapParts, appMapScreens, appMaps, captureStills, events, type Task } from "../db/schema.js";
import type { Q } from "../mcp/tx.js";
import { routePattern } from "../screen/map/photos.js";
import { screensReached } from "../screen/map/reach.js";
import type { Alcance } from "../../ui/src/lib/lo-que-alcanza.js";
import type { Cambio, Muestra } from "./muestra.js";
import { CHANGE_SIZES } from "./once.js";

/** The reach a finish read, on the step (hidden from its history; «Lo que alcanza» and the run report read it). */
export const STEP_REACH = "step.reach";

/** The project's app map was read: the diff, through it, decides the step's kind of change. */
export async function mapKnown(db: Q, projectId: string): Promise<boolean> {
  const [m] = await db.select({ status: appMaps.status }).from(appMaps).where(eq(appMaps.projectId, projectId)).limit(1);
  return m?.status === "ok" || m?.status === "sin_pantallas";
}

export type Planned = Cambio | null;
/** required: the step needs a muestra of the reached screens; dropped: no muestra and no photos (a planned one is not
 * copied, a sent one is set aside); refused: a sent muestra is MUESTRA_NOT_EXPECTED. mismatch: the plan said the owner
 * would see nothing on a screen and the diff reaches one. */
export type Reconciled = { muestra: "required" | "dropped" | "refused"; mismatch: boolean };

/**
 * planned \ real   se_ve                 se_comporta   no_se_ve
 * se_ve            required              dropped       dropped
 * se_comporta      required, mismatch    dropped       dropped
 * no_se_ve         required, mismatch    refused       refused
 * (none)           required              dropped       dropped
 */
export function reconcile(planned: Planned, real: Cambio): Reconciled {
  if (real === "se_ve") return { muestra: "required", mismatch: planned === "no_se_ve" || planned === "se_comporta" };
  return { muestra: planned === "no_se_ve" ? "refused" : "dropped", mismatch: false };
}

const pathOnly = (p: string): string => p.split(/[?#]/)[0] || "/";

/** Does this view open one of these routes: its path, its url, or the record a follow path opens. A follow given as a
 * CSS selector cannot be read here: the view is kept. */
export function viewOnScreens(v: Muestra["vistas"][number], routes: readonly string[]): boolean {
  if (v.follow && !v.follow.startsWith("/")) return true;
  const pats = routes.map(routePattern);
  const paths = [pathOnly(v.path), ...(v.url ? [v.url.replace(/\*$/, "x")] : [])];
  if (v.follow) paths.push(v.follow, `${v.follow.replace(/\/$/, "")}/x`);
  return paths.some((p) => pats.some((re) => re.test(p)));
}

/** The muestra cut to the views that open a reached screen, and the keys of the views left out. */
export function viewsOnScreens(m: Muestra, routes: readonly string[]): { muestra: Muestra | null; dropped: string[] } {
  const kept = m.vistas.filter((v) => viewOnScreens(v, routes));
  const dropped = m.vistas.filter((v) => !kept.includes(v)).map((v) => v.key);
  return { muestra: kept.length ? { ...m, vistas: kept } : null, dropped };
}

const sameCommit = (a: string, b: string): boolean => {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  return x.length <= y.length ? y.startsWith(x) : x.startsWith(y);
};

/**
 * «Igual»: a view whose newest clean photo of the delivered commit, at every size, is the same image (the store keys an
 * image by its hash) as the newest clean photo of the same path and size taken of another commit (the builder's look
 * before its change, or the test copy's). all: every view came back igual, so the change shows nothing.
 */
export async function igualViews(tx: Q, projectId: string, taskId: string, m: Pick<Muestra, "vistas">, commit: string | null | undefined): Promise<{ same: string[]; all: boolean }> {
  if (!commit || !m.vistas.length) return { same: [], all: false };
  const mine = await tx
    .select({ id: captureStills.id, pageKey: captureStills.pageKey, path: captureStills.path, viewport: captureStills.viewport, file: captureStills.file, commit: captureStills.commit })
    .from(captureStills)
    .where(and(eq(captureStills.taskId, taskId), eq(captureStills.side, "mira"), eq(captureStills.status, "ok"), eq(captureStills.dirty, false), isNotNull(captureStills.file)))
    .orderBy(desc(captureStills.takenAt));
  const same: string[] = [];
  for (const v of m.vistas) {
    let all = true;
    for (const size of CHANGE_SIZES) {
      const own = mine.find((r) => (r.pageKey === v.key || r.path === v.path) && r.viewport === size && !!r.commit && sameCommit(r.commit, commit));
      if (!own?.file) {
        all = false;
        break;
      }
      const before = await tx
        .select({ file: captureStills.file, commit: captureStills.commit })
        .from(captureStills)
        .where(and(eq(captureStills.projectId, projectId), eq(captureStills.path, own.path), eq(captureStills.viewport, size), eq(captureStills.status, "ok"), eq(captureStills.dirty, false), isNotNull(captureStills.commit), ne(captureStills.id, own.id)))
        .orderBy(desc(captureStills.takenAt))
        .limit(20);
      const base = before.find((r) => !!r.commit && !sameCommit(r.commit, commit));
      if (!base || base.file !== own.file) {
        all = false;
        break;
      }
    }
    if (all) same.push(v.key);
  }
  return { same, all: same.length === m.vistas.length };
}

/** What a finish read, as STEP_REACH carries it. */
export type ReachRecord = { planned: Planned; real: Cambio; files: string[]; screens: string[]; igual: string[]; internal: boolean; dropped_views: string[] };

/**
 * «Lo que alcanza» (PLA-I111-5's tiles): every part of the current map with its screens, how many of them the step's
 * files change, and whether its muestra shows one it does not change. Null when no finish recorded a reach or the map
 * was not read.
 */
export async function alcanceOf(db: Db, projectId: string, t: Pick<Task, "id" | "muestra">): Promise<Alcance | null> {
  const [e] = await db.select({ payload: events.payload }).from(events).where(and(eq(events.taskId, t.id), eq(events.type, STEP_REACH))).orderBy(desc(events.id)).limit(1);
  const files = (e?.payload as Partial<ReachRecord> | undefined)?.files;
  if (!Array.isArray(files)) return null;
  const [m] = await db.select({ id: appMaps.id, status: appMaps.status }).from(appMaps).where(eq(appMaps.projectId, projectId)).limit(1);
  if (!m || (m.status !== "ok" && m.status !== "sin_pantallas")) return null;
  const [parts, screens, names, reached] = await Promise.all([
    db.select().from(appMapParts).where(eq(appMapParts.mapId, m.id)).orderBy(appMapParts.menuOrder, appMapParts.key),
    db.select({ route: appMapScreens.route, part: appMapScreens.partKey }).from(appMapScreens).where(eq(appMapScreens.mapId, m.id)),
    db.select().from(appMapPartNames).where(eq(appMapPartNames.projectId, projectId)),
    screensReached(db, projectId, files),
  ]);
  if (!parts.length) return null;
  const named = new Map(names.map((n) => [n.partKey, n.name]));
  const changed = new Set(reached.map((r) => r.route));
  const views = t.muestra?.vistas ?? [];
  return {
    parts: parts.map((p) => {
      const mine = screens.filter((s) => s.part === p.key).map((s) => s.route);
      const n = mine.filter((r) => changed.has(r)).length;
      const shown = n === 0 && views.some((v) => viewOnScreens(v, mine));
      return { name: named.get(p.key) ?? p.name, screens: mine.length, changed: n, ...(shown ? { shown: true } : {}) };
    }),
  };
}
