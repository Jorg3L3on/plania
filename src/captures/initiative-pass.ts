// PLA-I108-3: before and after once per initiative. The close's side.
//
// The steps of an initiative on one branch are not photographed one by one any more (src/captures/once.ts). When the
// last step is in, the close (src/runner/close.ts) already holds what «después» needs: the initiative's branch at its
// final commit, running on a throwaway copy of the app's database. This module takes the one pass there:
//   - the views: every step's muestra views, in step order, each with its own photo script (acciones, follow, scroll,
//     the account it signs in as); the same view shown by two steps is taken once;
//   - the rows: every step's muestra datos, loaded into both copies statement by statement (a row that needs a column
//     the start branch does not have yet is skipped there);
//   - «antes»: the project's test copy, which runs the start branch; a view that is not there yet is a new page;
//   - «después»: the close's own copy, at the final commit.
// The project's pages (settings.capture.pages) stay what they were at the close: the regression set, photographed on
// «después» only, before any row is loaded.
// Photos never send anything back and never fail the close: what did not come out is written on the pass.
//
// What the pass left is one event on the initiative (initiative.photos) plus its stills (task = the initiative, side
// antes or despues). initiativePhotosRead is the read for whoever draws the owner's final review.
import { hostname } from "node:os";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { captureStills, checks, events, projects, tasks, type Actor, type Project } from "../db/schema.js";
import { writeTx, type Ctx } from "../mcp/tx.js";
import { settleWaitingPhotos } from "../mcp/writes.js";
import { CLOSE_EV, ENDED } from "../runner/close-ready.js";
import { ST } from "../state/status.js";
import type { DiffBox } from "./diff.js";
import type { Muestra } from "./muestra.js";
import { crashed, markDiffs, resolvePaths, viewsOf, type ParSide, type ParVista } from "./probador.js";
import { cargarDatos, encender, pgPathFor, pruebaEnv, pruebaInfo, pruebaOf } from "./prueba.js";
import { checkoutEnv, runCapture, shellExec, type CaptureInput, type CaptureSummary, type Exec, type ViewPage } from "./run.js";
import { VIEWPORT_NAMES, type ViewportName } from "./settings.js";
import { imageUrl } from "./store.js";

export const INITIATIVE_PHOTOS_EVENT = "initiative.photos";

const actor = (): Actor => ({ agent: "plania", session_id: "close", machine: hostname() });
const ctx = (): Ctx => ({ actor: actor(), system: true, tool: "close" });
const short = (e: unknown) => (e instanceof Error ? e.message : String(e)).split("\n")[0]!.slice(0, 300);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type InitiativeView = { key: string; label: string; path: string; estado: string | null; steps: string[] };
type StepSample = { id: string; key: string; muestra: Muestra };

/** The steps of the initiative that carry a muestra, in step order. A step that was dropped does not count. */
async function samplesOf(db: Db, initiativeId: string): Promise<StepSample[]> {
  const rows = await db
    .select({ id: tasks.id, key: tasks.key, phase: tasks.phase, muestra: tasks.muestra })
    .from(tasks)
    .where(and(eq(tasks.parentId, initiativeId), eq(tasks.kind, "ticket"), sql`${tasks.status} <> ${ST.wontDo}`, sql`${tasks.muestra} is not null`));
  return rows
    .sort((a, b) => (a.phase ?? 999) - (b.phase ?? 999) || a.key.localeCompare(b.key, "en", { numeric: true }))
    .map((r) => ({ id: r.id, key: r.key, muestra: r.muestra as Muestra }));
}

// Two steps showing the same thing (same path, same state, same script, same account) are one view of the initiative.
const identity = (v: ViewPage, estado: string | null) => JSON.stringify([v.path, estado, v.acciones ?? null, v.follow ?? null, v.scroll ?? null, (v as { as?: string }).as ?? null, v.session ?? false]);

export type InitiativeSet = { views: ViewPage[]; shown: InitiativeView[]; datos: string[]; errors: string[] };

/** The union of every step's muestra: its views as pages to shoot (each with its datos-independent photo script), the
 * same list as the owner reads it, and every step's rows. made: a step's views with their paths already resolved
 * (path_command), by step key; a step without one uses its muestra's plain paths. */
export function unionOf(samples: StepSample[], made: Map<string, ViewPage[]> = new Map()): InitiativeSet {
  const views: ViewPage[] = [];
  const shown: InitiativeView[] = [];
  const seen = new Map<string, number>();
  const keys = new Set<string>();
  for (const s of samples) {
    const pages = made.get(s.key) ?? viewsOf(s.muestra);
    s.muestra.vistas.forEach((vista, n) => {
      const page = pages[n];
      if (!page) return;
      const id = identity(page, vista.estado ?? null);
      const had = seen.get(id);
      if (had !== undefined) {
        shown[had]!.steps.push(s.key);
        return;
      }
      // One key per view of the initiative: a second step's «inicio» on another path gets its step's number.
      let key = page.key;
      for (let i = 2; keys.has(key); i++) key = `${page.key}-${i}`.slice(0, 40);
      keys.add(key);
      seen.set(id, views.length);
      views.push({ ...page, key });
      shown.push({ key, label: vista.label, path: vista.path, estado: vista.estado ?? null, steps: [s.key] });
    });
  }
  const datos = [...new Set(samples.map((s) => s.muestra.datos?.trim()).filter((d): d is string => !!d))];
  return { views, shown, datos, errors: [] };
}

export type BeforeCopy = { base_url: string; checkout: string; branch: string | null; commit: string | null; env: Record<string, string>; load?: (sql: string) => Promise<unknown> };

export type InitiativePassDeps = {
  capture?: (db: Db, input: CaptureInput) => Promise<CaptureSummary>;
  exec?: Exec;
  /** «antes»: the copy of the start branch. Default: the project's test copy, started if it is off. null: none. */
  before?: (db: Db, slug: string) => Promise<BeforeCopy | null>;
  beforeWaitMs?: number;
  pollMs?: number;
};

export type InitiativePassInput = {
  initiative: { id: string; key: string };
  /** «después»: the close's copy of the initiative's branch, already answering. */
  after: { base_url: string; checkout: string; branch: string; commit: string; env: Record<string, string>; env_file?: string | null };
  /** The start branch, by name: what «antes» is said to be. */
  start: string;
};

export type InitiativePass = {
  commit: string;
  branch: string;
  before: { branch: string | null; commit: string | null } | null;
  views: InitiativeView[];
  ok: number;
  failed: number;
  nuevas: string[]; // the keys of the views that are not on the start branch: the initiative's new pages
  still_ids: string[];
  error: string | null;
  run_ids: { antes: string | null; despues: string | null };
};

const BEFORE_WAIT_MS = 6 * 60_000;

/** The project's test copy (the start branch), started when it is off, waited for until it answers. */
async function testCopy(db: Db, slug: string, deps: InitiativePassDeps): Promise<BeforeCopy | null> {
  await encender(db, slug, { stills: false }).catch(() => null);
  const until = Date.now() + (deps.beforeWaitMs ?? BEFORE_WAIT_MS);
  for (;;) {
    const c = pruebaOf(slug);
    if (!c || c.phase === "failed" || c.phase === "off" || c.phase === "unavailable") return null;
    if (c.phase === "live" && c.port) break;
    if (Date.now() > until) return null;
    await sleep(deps.pollMs ?? 1000);
  }
  const c = pruebaOf(slug)!;
  const info = pruebaInfo(slug);
  return {
    base_url: `http://localhost:${c.port}`,
    checkout: info?.worktree ?? "",
    branch: info?.branch ?? null,
    commit: info?.commit ?? null,
    env: pruebaEnv(slug),
    load: (sqlText) => cargarDatos(slug, "sandbox", sqlText, { earlier: true }),
  };
}

/** Loads rows into the close's own throwaway database, statement by statement (a row another step already made is
 * skipped). Never the app's own database: only the URL the copy was given. */
async function loadAfter(url: string, cwd: string, sqlText: string, exec: Exec): Promise<void> {
  await exec(`psql "$PLANIA_COPY_URL" -X -q -v ON_ERROR_STOP=0 -f -`, { cwd, stdin: sqlText, timeoutMs: 60_000, env: checkoutEnv({ PATH: await pgPathFor(url), PLANIA_COPY_URL: url }) });
}

/** The one before-and-after pass of an initiative. Returns null when no step carries a muestra. Never throws. */
export async function initiativePass(db: Db, p: Project, input: InitiativePassInput, deps: InitiativePassDeps = {}): Promise<InitiativePass | null> {
  const { initiative: i, after } = input;
  const samples = await samplesOf(db, i.id);
  if (!samples.length) return null;
  const exec = deps.exec ?? shellExec;
  const capture = deps.capture ?? runCapture;
  const errors: string[] = [];
  const out: InitiativePass = { commit: after.commit, branch: after.branch, before: null, views: [], ok: 0, failed: 0, nuevas: [], still_ids: [], error: null, run_ids: { antes: null, despues: null } };
  try {
    // Every step's rows, in the close's own database first (the views' paths may need them).
    const copyUrl = Object.values(after.env)[0];
    const all = unionOf(samples);
    if (copyUrl) for (const d of all.datos) await loadAfter(copyUrl, after.checkout, d, exec).catch((e) => errors.push(short(e)));
    // A view whose path the copy has to make (a signed link) gets it from its path_command, run in the close's copy.
    const made = new Map<string, ViewPage[]>();
    for (const s of samples) {
      if (!s.muestra.vistas.some((v) => v.path_command)) continue;
      const r = await resolvePaths(s.muestra, after.checkout, after.env_file ?? null, after.env, { exec });
      if (r.ok) made.set(s.key, r.views);
      else errors.push(r.error);
    }
    const set = unionOf(samples, made);
    out.views = set.shown;

    // Antes: the start branch. A view that is not there yet is a new page, not an error.
    const before = await (deps.before ?? ((d, slug) => testCopy(d, slug, deps)))(db, p.slug).catch(() => null);
    if (before) {
      out.before = { branch: before.branch ?? input.start, commit: before.commit };
      if (before.load) for (const d of set.datos) await before.load(d).catch(() => null);
      const antes = await capture(db, { project: p.slug, checkout: before.checkout || after.checkout, base_url: before.base_url, branch: before.branch ?? input.start, commit: before.commit ?? undefined, task_key: i.key, views: set.views, side: "antes", allow_missing: true, actor: actor(), env: before.env }).catch((e) => (errors.push(short(e)), null));
      out.run_ids.antes = antes?.run_id ?? null;
    }
    // Después: the initiative's branch at its final commit.
    const despues = await capture(db, { project: p.slug, checkout: after.checkout, base_url: after.base_url, branch: after.branch, commit: after.commit, task_key: i.key, views: set.views, side: "despues", actor: actor(), env: after.env }).catch((e) => (errors.push(short(e)), null));
    if (despues) {
      out.run_ids.despues = despues.run_id;
      await markDiffs(db, p, { id: i.id }, despues.run_id).catch((e) => errors.push(short(e)));
      const good = despues.stills.filter((s) => s.status === "ok");
      out.ok = good.length;
      out.failed = despues.stills.length - good.length;
      out.still_ids = good.map((s) => s.id);
      const first = despues.stills.find((s) => s.status === "error" && s.error)?.error;
      if (first) errors.push(first);
      const fresh = await db.select({ pageKey: captureStills.pageKey }).from(captureStills).where(and(eq(captureStills.runId, despues.run_id), sql`${captureStills.diff}->>'nueva' = 'true'`));
      out.nuevas = [...new Set(fresh.map((r) => r.pageKey))];
      // A step's visual items that waited for photos (its builder's look failed on the machine) close with these,
      // when every one of its views came out.
      const okPages = new Set(good.map((s) => s.page));
      for (const s of samples) {
        const mine = set.shown.filter((v) => v.steps.includes(s.key)).map((v) => v.key);
        if (!mine.length || !mine.every((k) => okPages.has(k))) continue;
        const [waiting] = await db.select({ id: checks.id }).from(checks).where(and(eq(checks.taskId, s.id), eq(checks.done, false), sql`${checks.waitingPhotosAt} is not null`)).limit(1);
        if (!waiting) continue;
        const ids = good.filter((g) => mine.includes(g.page)).map((g) => g.id);
        await settleWaitingPhotos(db, { project: p.slug, key: s.key, ok: true, still_ids: ids, commit: after.commit, cite: `The initiative's own photo pass at its final commit: ${ids.length} photos of this step's views.` }, ctx()).catch((e) => errors.push(short(e)));
      }
    }
  } catch (e) {
    errors.push(short(e));
  }
  out.error = errors.length ? [...new Set(errors)].join(" · ").slice(0, 600) : null;
  await writeTx(db, p, ctx(), async (_tx, emit) => {
    await emit(INITIATIVE_PHOTOS_EVENT, { id: i.id, key: i.key }, out);
  }).catch((e) => console.log(`[close] ${i.key}: could not record the photo pass: ${short(e)}`));
  return out;
}

// ---- The read

export type InitiativeVista = ParVista & { steps: string[] };
export type InitiativePhotosRead = {
  key: string;
  /** none: no pass yet and none running. tomando: the close is running. lista: the pass is there (it may carry an error). */
  state: "none" | "tomando" | "lista";
  /** The final commit the «después» side shows, and where «antes» was taken (the start branch and its commit). */
  commit: string | null;
  branch: string | null;
  before: { branch: string | null; commit: string | null } | null;
  /** What did not come out, in the capture's own words; null when everything did. */
  error: string | null;
  at: string | null;
  /** One entry per view of the initiative, with both sides at each size; kind nueva marks a page the start branch does not have. */
  vistas: InitiativeVista[];
  /** The new pages only (kind nueva), in the same order. */
  nuevas: InitiativeVista[];
  /** true when a step was delivered again after the pass: the photos are of an older commit until the close runs again. */
  stale: boolean;
};

/** The initiative's one before-and-after pass and its state, for the owner's final review. null: no such initiative. */
export async function initiativePhotosRead(db: Db, slug: string, key: string): Promise<InitiativePhotosRead | null> {
  const [p] = await db.select().from(projects).where(eq(projects.slug, slug)).limit(1);
  if (!p) return null;
  const [t] = await db.select().from(tasks).where(and(eq(tasks.projectId, p.id), eq(tasks.key, key), eq(tasks.kind, "initiative"))).limit(1);
  if (!t) return null;
  const [last] = await db.select({ at: events.createdAt, payload: events.payload }).from(events).where(and(eq(events.taskId, t.id), eq(events.type, INITIATIVE_PHOTOS_EVENT))).orderBy(desc(events.createdAt), desc(events.id)).limit(1);
  const [closeEv] = await db.select({ type: events.type, at: events.createdAt }).from(events).where(and(eq(events.taskId, t.id), inArray(events.type, [CLOSE_EV.started, ...ENDED]))).orderBy(desc(events.createdAt), desc(events.id)).limit(1);
  const running = closeEv?.type === CLOSE_EV.started && (!last || last.at < closeEv.at);
  const pass = (last?.payload ?? null) as InitiativePass | null;
  const base = { key: t.key, commit: pass?.commit ?? null, branch: pass?.branch ?? null, before: pass?.before ?? null, error: pass?.error ?? null, at: last?.at.toISOString() ?? null };
  if (!pass) return { ...base, state: running ? "tomando" : "none", vistas: [], nuevas: [], stale: false };
  const runs = [pass.run_ids.antes, pass.run_ids.despues].filter((r): r is string => !!r);
  const rows = runs.length ? await db.select().from(captureStills).where(and(eq(captureStills.taskId, t.id), inArray(captureStills.runId, runs))).orderBy(desc(captureStills.takenAt)) : [];
  const pick = (view: string, vp: ViewportName, side: "antes" | "despues") => rows.find((r) => r.pageKey === view && r.viewport === vp && r.side === side) ?? null;
  const sideOf = (r: (typeof rows)[number] | null): ParSide => ({
    still: r && r.status === "ok" ? { id: r.id, image_url: imageUrl(slug, r.id), width: r.width, height: r.height, taken_at: r.takenAt.toISOString() } : null,
    error: r && r.status === "error" && !r.missing ? r.error : null,
    missing: Boolean(r?.missing),
  });
  const vistas: InitiativeVista[] = pass.views.map((v) => {
    const per = Object.fromEntries(
      VIEWPORT_NAMES.map((vp) => {
        const d = pick(v.key, vp, "despues");
        const diff = d?.diff && "x" in (d.diff as object) ? (d.diff as DiffBox) : null;
        return [vp, { antes: sideOf(pick(v.key, vp, "antes")), despues: sideOf(d), diff }];
      }),
    ) as Record<ViewportName, { antes: ParSide; despues: ParSide; diff: DiffBox | null }>;
    const desk = pick(v.key, "desktop", "despues");
    const raw = desk?.diff as Record<string, unknown> | null | undefined;
    const kind: ParVista["kind"] = crashed(per.desktop.despues.error) ? "error" : per.desktop.antes.missing || raw?.nueva ? "nueva" : !per.desktop.antes.still ? "sin_antes" : raw && "x" in raw ? "cambio" : desk?.status === "ok" ? "igual" : "sin_antes";
    return { key: v.key, label: v.label, path: v.path, estado: v.estado, kind, steps: v.steps, ...per };
  });
  // A step delivered again after the pass: the close runs again and takes it again; until then the photos are older.
  const [later] = await db
    .select({ id: events.id })
    .from(events)
    .innerJoin(tasks, eq(tasks.id, events.taskId))
    .where(and(eq(tasks.parentId, t.id), eq(events.type, "task.status"), sql`${events.payload}->>'to' = ${ST.inReview}`, sql`${events.createdAt} > ${last!.at.toISOString()}::timestamptz`))
    .limit(1);
  return { ...base, state: running ? "tomando" : "lista", vistas, nuevas: vistas.filter((v) => v.kind === "nueva"), stale: !!later };
}
