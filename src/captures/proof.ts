// PLA-I125-1: the one reader. What proof a card shows is decided here and nowhere else: for a step, for an initiative's
// final review, for the release card and for Plania Light. Before, 18 queries in 10 files each chose their own photos,
// none asked which commit they were of, and one final review drew six tabs from five commits
// (test/i125-1-un-lector.test.ts fails when a file outside this one and the store reads the stills).
//
// The rule: a photo is current only when it is of the version being looked at: the head of the initiative's branch on
// its final review, the step's delivered commit on a step. A photo of any other commit, or of no known commit, is never
// in `fotos`; where it is all there is for a view, it comes in `trabajo`, marked work, with its commit and its time.
//
//   stepProof(db, slug, t)            a step's photos: Light's delivery card
//   finalProof(db, slug, key, since)  an initiative's steps in order, each with its proof of the head commit
//   finalResult(db, slug, key)        what Plania found when it tested that version: the count, and each asked thing with
//                                     its state, its sentence and its proof (PLA-I125-3, src/captures/veredicto/); which
//                                     proof that is (escalera.ts) and what changed since he last answered (vuelta.ts)
//   closePhotos(db, slug, ini)        the close's own photos of the whole app at that commit
//   stepLooks(db, slug, t, head)      every look of a step, each said current or not: the step's page
//   reelPhoto(db, slug, t)            the release card's picture of a ticket
//   pinnedStill(db, taskId, ...)      the photo the owner put a pin on: the one his card showed
//
// PLA-I125-7: that rule is held by the types: fotoOf calls a photo current only when it is given a StillOf, and only
// src/captures/of-version.ts makes one.
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { captureRooms, projects, tasks, type CaptureStill, type Task } from "../db/schema.js";
import type { Q } from "../mcp/tx.js";
import { ownCommitOf } from "../runner/one-branch.js";
import { ST } from "../state/status.js";
import { escaleraOf, type Escalera } from "./escalera.js";
import type { Muestra } from "./muestra.js";
import { stillsOf, type StillOf } from "./of-version.js";
import { imageUrl, stillsById, stillsOfTasks } from "./store.js";
import { countOf, verdictAt, verdictSeen } from "./veredicto/leer.js";
import { vueltaOf } from "./veredicto/vuelta.js";
import type { Result, ResultFinding, ResultItem } from "./veredicto/tipos.js";
import { initiativeHead, stepHead } from "./version.js";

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
  /** current: of the version being looked at. work: of an earlier commit, taken while it was being built. */
  proof: "current" | "work";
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
  /** Proof of the version being looked at, only. */
  fotos: FotoCambio[];
  /** Work photos, for the views and sizes with no current proof. */
  trabajo: FotoCambio[];
};
/** commit: the version every photo in `fotos` is of; null when nobody knows where the branch ends. */
export type FotosDelCambio = { key: string; commit: string | null; pasos: PasoCambio[] };
export type StepProof = { commit: string | null; fotos: FotoCambio[]; trabajo: FotoCambio[] };

type View = Muestra["vistas"][number];
const VP_ORDER = (vp: string) => (vp === "desktop" ? 0 : vp === "phone" ? 1 : 2);
const matches = (v: Pick<View, "key" | "path">, r: Pick<CaptureStill, "pageKey" | "path">) => v.key === r.pageKey || v.path === r.path;
/** A photo of the step's own: its builder's look, or one taken for it in a room. The crop around a pin, or a plain look at
 *  the test copy tied to the ticket, is not. */
const ofStep = (r: CaptureStill) => r.side === "mira" || !!r.roomId;
/** PLA-I125-5: the crop around something the owner pointed at in the live app. It hangs from the initiative, whose other
 *  photos are of whole pages: it is proof of nothing. */
const isPin = (r: CaptureStill) => r.pageKey.startsWith("marca-");
/** A view that is just its address: a photo of the page as it opens shows it. One that follows a link, clicks, signs in
 *  as somebody else or names a state is only shown by a photo taken that way. */
const plain = (v: View) => !v.follow && !v.acciones?.length && !v.as && !v.estado;

/** Does the owner see this step change on a screen: the plan's mark, else the kind of change finish stored. */
export function seVeOf(t: Pick<Task, "seVe" | "cambio" | "muestra">): boolean | null {
  if (typeof t.seVe === "boolean") return t.seVe;
  if (t.cambio) return t.cambio === "se_ve";
  return t.muestra ? true : null;
}

function fotoOf(slug: string, r: StillOf, proof: "current", as?: View): FotoCambio;
function fotoOf(slug: string, r: CaptureStill, proof: "work", as?: View): FotoCambio;
function fotoOf(slug: string, r: CaptureStill, proof: FotoCambio["proof"], as?: View): FotoCambio {
  return {
  id: r.id,
  key: as?.key ?? r.pageKey,
  label: as?.label ?? r.pageLabel,
  path: r.path,
  viewport: r.viewport,
  image_url: imageUrl(slug, r.id),
  width: r.width,
  height: r.height,
  part: r.part ?? null,
  commit: r.commit,
  taken_at: r.takenAt.toISOString(),
  proof,
  };
}

/** One photo per view and size: a room's before a look's, the newest first; then the work photos of what is missing.
 *  commits: the names of the version being looked at. */
function pick(slug: string, views: View[] | null, own: CaptureStill[], shared: CaptureStill[], commits: (string | null)[]): Pick<StepProof, "fotos" | "trabajo"> {
  const slot = (key: string, vp: string) => `${key}\n${vp}`;
  const taken = new Set<string>();
  const fotos: FotoCambio[] = [];
  const trabajo: FotoCambio[] = [];
  const put = (list: FotoCambio[], f: FotoCambio) => {
    if (taken.has(slot(f.key, f.viewport))) return;
    taken.add(slot(f.key, f.viewport));
    list.push(f);
  };
  const viewOf = (r: CaptureStill) => views?.find((v) => v.key === r.pageKey) ?? views?.find((v) => matches(v, r));
  // PLA-I125-6: a picture the builder handed in is never proof of a version, whatever commit it was handed in at, and
  // only stands, as a work photo, for the view it names: its address may be a guess.
  const given = (r: CaptureStill) => !!r.proof?.given;
  const mine = (views ? own.filter((r) => viewOf(r)) : own).filter((r) => !given(r) || !views || views.some((v) => v.key === r.pageKey));
  const now = stillsOf(mine, ...commits);
  for (const r of [...now.filter((x) => x.roomId), ...now.filter((x) => !x.roomId)]) put(fotos, fotoOf(slug, r, "current", viewOf(r)));
  // The photos of the whole app at this version stand for a view that is only an address.
  for (const v of views ?? []) if (plain(v)) for (const r of stillsOf(shared, ...commits)) if (r.path === v.path) put(fotos, fotoOf(slug, r, "current", v));
  const proven = new Set<CaptureStill>(now);
  for (const r of mine) if (!proven.has(r)) put(trabajo, fotoOf(slug, r, "work", viewOf(r)));
  const order = (k: string) => (views ? views.findIndex((v) => v.key === k) : 0);
  const sort = (l: FotoCambio[]) => l.sort((a, b) => order(a.key) - order(b.key) || a.key.localeCompare(b.key, "en") || VP_ORDER(a.viewport) - VP_ORDER(b.viewport));
  return { fotos: sort(fotos), trabajo: sort(trabajo) };
}

/** The names of the version a step delivered. PLA-I109-1: after a join the head is the commit the join made on the
 *  initiative's branch, and a look of the step's own commit is current for it: the merge adds its siblings' work. */
async function namesOf(db: Q, taskId: string, head: string | null): Promise<(string | null)[]> {
  return [head, head ? await ownCommitOf(db, taskId, head).catch(() => null) : null];
}

/** A step's proof: its photos of the commit it delivered, and the work photos of the views that have none. */
export async function stepProof(db: Db, slug: string, t: Pick<Task, "id" | "muestra">): Promise<StepProof> {
  const commit = await stepHead(db, t);
  const own = (await stillsOfTasks(db, [t.id], { clean: true })).filter(ofStep);
  return { commit, ...pick(slug, t.muestra?.vistas ?? null, own, [], await namesOf(db, t.id, commit)) };
}

/** The initiative's steps in plan order, each with what the owner sees of it at the version he is asked about. Null when
 * the initiative is unknown. since: when the owner last asked for changes (PLA-I121-1); a photo from before is old. */
export async function finalProof(db: Db, slug: string, key: string, since: Date | null = null): Promise<FotosDelCambio | null> {
  const [ini] = await db
    .select({ id: tasks.id, key: tasks.key })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(and(eq(projects.slug, slug), eq(tasks.key, key), eq(tasks.kind, "initiative")))
    .limit(1);
  if (!ini) return null;
  const steps = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.parentId, ini.id), eq(tasks.kind, "ticket"), inArray(tasks.status, [ST.inReview, ST.merged, ST.released, ST.done])))
    .orderBy(asc(tasks.phase), asc(tasks.createdAt));
  const commit = await initiativeHead(db, ini.id);
  const all = await stillsOfTasks(db, [ini.id, ...steps.map((s) => s.id)], { clean: true });
  const shared = all.filter((r) => r.taskId === ini.id && !isPin(r));
  const dated = (f: FotoCambio): FotoCambio => ({ ...f, old: since !== null && new Date(f.taken_at) < since });
  const pasos = steps.map((s): PasoCambio => {
    const se_ve = seVeOf(s);
    const got = se_ve === false ? { fotos: [], trabajo: [] } : pick(slug, s.muestra?.vistas ?? null, all.filter((r) => r.taskId === s.id && ofStep(r)), shared, [commit]);
    return { key: s.key, title: s.title, frase: s.muestra?.frase ?? null, se_ve, fotos: got.fotos.map(dated), trabajo: got.trabajo.map(dated) };
  });
  return { key: ini.key, commit, pasos };
}

/** work as soon as one screen has nothing newer: a card that mixes both never calls them the final version's. */
const photosIn = (f: FotosDelCambio | null): Escalera["photos"] => (f?.pasos.some((p) => p.trabajo.length) ? "work" : f?.pasos.some((p) => p.fotos.length) ? "final" : "none");

/** PLA-I125-3: the result of testing the version the owner is asked about. Null when the initiative is unknown. A result
 *  of an earlier version is never given: state waiting says this one has not been tested yet. The final review's card
 *  reads it, on the decision it draws (src/api/company-decisions.ts) and at GET /api/projects/:slug/resultado/:key. */
export async function finalResult(db: Db, slug: string, key: string): Promise<Result | null> {
  const [ini] = await db
    .select({ id: tasks.id, key: tasks.key })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(and(eq(projects.slug, slug), eq(tasks.key, key), eq(tasks.kind, "initiative")))
    .limit(1);
  if (!ini) return null;
  const commit = await initiativeHead(db, ini.id);
  const seen = await verdictSeen(db, ini.id, commit);
  const v = seen?.verdict;
  const round = await vueltaOf(db, ini.id, commit, v?.items ?? []);
  // PLA-I125-6: with nothing tested, the steps' own photos are what there is: of this version, of an earlier one, or none.
  const shown = v && !v.error && v.items.length && v.stills.length ? "final" : photosIn(await finalProof(db, slug, key));
  const proof = await escaleraOf(db, ini.id, commit, v ?? null, shown);
  if (!v) return { key: ini.key, state: "waiting", commit, at: null, room: null, count: countOf([]), items: [], reviewer: null, dropped: 0, error: null, proof, round };
  const [room] = v.room ? await db.select({ id: captureRooms.id, commit: captureRooms.commit, state: captureRooms.state }).from(captureRooms).where(eq(captureRooms.id, v.room)).limit(1) : [];
  const ids = [...new Set(v.items.flatMap((i) => [i.proof?.still, ...(i.shots ?? []).map((s) => s.still), ...i.findings.map((f) => f.still)]).filter((x): x is string => !!x))];
  const stills = new Map(stillsOf(await stillsById(db, ids), commit).map((r) => [r.id, r]));
  const photo = (still: string | null | undefined, part: Part | null) => {
    const r = still ? stills.get(still) : undefined;
    return r ? { ...fotoOf(slug, r, "current"), part } : null;
  };
  const photosOf = (i: (typeof v.items)[number]) =>
    (i.shots ?? (i.proof ? [i.proof] : [])).flatMap((s) => photo(s.still, s.part) ?? []).sort((x, y) => VP_ORDER(x.viewport) - VP_ORDER(y.viewport));
  return {
    key: ini.key,
    state: v.error ? "failed" : "ready",
    commit,
    at: seen.at.toISOString(),
    room: room ? { id: room.id, commit: room.commit, open: room.state === "ready" } : null,
    count: countOf(v.items),
    items: v.items.map((i) => ({ key: i.key, step: i.step, name: i.name, words: i.words, state: i.state, sentence: i.sentence, unsure: i.unsure ?? null, photo: photo(i.proof?.still, i.proof?.part ?? null), photos: photosOf(i), findings: i.findings.map((f): ResultFinding => ({ kind: f.kind, sentence: f.sentence, viewports: f.viewports, photo: photo(f.still, f.part) })) })),
    reviewer: v.reviewer,
    dropped: v.dropped,
    error: v.error,
    proof,
    round,
  };
}

/** PLA-I125-4: the asked things of the version being looked at, for the live app's list; null while nobody tested it. */
export async function resultItems(db: Db, initiativeId: string): Promise<Pick<ResultItem, "key" | "step" | "name" | "words" | "state" | "sentence">[] | null> {
  const v = await verdictAt(db, initiativeId, await initiativeHead(db, initiativeId));
  return v && !v.error && v.items.length ? v.items : null;
}

/** The close's photos of the whole app at the version the owner is asked about. They used to be dropped, and the final
 *  review showed older ones. */
export async function closePhotos(db: Db, slug: string, initiativeId: string): Promise<FotoCambio[]> {
  const commit = await initiativeHead(db, initiativeId);
  if (!commit) return [];
  return pick(slug, null, (await stillsOfTasks(db, [initiativeId], { clean: true })).filter((r) => !isPin(r)), [], [commit]).fotos;
}

// PLA-I105-4: a photo the builder took of its own copy while building (a look), the newest per view and size.
// current: taken with nothing uncommitted, at the step's last commit.
export type MiraFoto = { id: string; key: string; label: string; path: string; viewport: string; image_url: string; width: number | null; height: number | null; part: Part | null; commit: string | null; dirty: boolean; taken_at: string; current: boolean };
export async function stepLooks(db: Db, slug: string, taskId: string, head: (looks: number) => Promise<string | null>): Promise<MiraFoto[]> {
  const rows = (await stillsOfTasks(db, [taskId]).catch(() => [])).filter(ofStep);
  const current = new Set<CaptureStill>(stillsOf(rows, ...(await namesOf(db, taskId, await head(rows.length)))));
  const seen = new Set<string>();
  return rows
    .filter((r) => {
      const id = `${r.pageKey}\n${r.viewport}`;
      return seen.has(id) ? false : !!seen.add(id);
    })
    .map((r) => {
      const { proof: _proof, ...f } = fotoOf(slug, r, "work");
      return { ...f, dirty: r.dirty, current: current.has(r) };
    })
    .sort((a, b) => a.key.localeCompare(b.key, "en") || VP_ORDER(a.viewport) - VP_ORDER(b.viewport) || a.viewport.localeCompare(b.viewport, "en"));
}

/** PLA-I52-7: the release card's picture of a ticket: its first view with proof of what it delivered, at desktop. */
export async function reelPhoto(db: Db, slug: string, t: Pick<Task, "id" | "muestra">): Promise<FotoCambio | null> {
  if (!t.muestra) return null;
  return (await stepProof(db, slug, t)).fotos.find((f) => f.viewport === "desktop") ?? null;
}

/** The photo a pin of the owner's sits on: the one his card showed of that view and size. The final review's first (a step
 *  of an initiative is reviewed there), then the step's own; a work photo only where neither had a current one. */
export async function pinnedStill(db: Db, taskId: string, view: string, viewport: string): Promise<CaptureStill | null> {
  const [t] = await db.select({ id: tasks.id, key: tasks.key, parentId: tasks.parentId, muestra: tasks.muestra, slug: projects.slug }).from(tasks).innerJoin(projects, eq(projects.id, tasks.projectId)).where(eq(tasks.id, taskId)).limit(1);
  if (!t) return null;
  const [ini] = t.parentId ? await db.select({ key: tasks.key }).from(tasks).where(eq(tasks.id, t.parentId)).limit(1) : [];
  const final = ini ? (await finalProof(db, t.slug, ini.key))?.pasos.find((p) => p.key === t.key) : undefined;
  const own = await stepProof(db, t.slug, t);
  const shown = [final?.fotos, own.fotos, final?.trabajo, own.trabajo].flatMap((l) => l ?? []).find((f) => f.key === view && f.viewport === viewport);
  return shown ? ((await stillsById(db, [shown.id]))[0] ?? null) : null;
}
