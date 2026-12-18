// PLA-I114-4: «Tomar fotos» from the Mapa. The map's photos only ever came as a by-product (the test copy's few pages,
// a builder's looks, El Probador), so most screens of a read map had none and nothing could ask for them. Here the
// owner asks: Plania starts (or reuses) the project's test copy and photographs, at desktop size, the screens of the
// map that have no photo yet (or the ones named), one pass per project at a time, in the background. The stills are
// ordinary capture_stills (side null, desktop), so mapPhotos (photos.ts) shows them with nothing else to change.
//
// A route is a pattern; a photo needs a real address. A fixed route is its own address (route groups dropped). A route
// with a value (/listas/[id]) takes a real address seen in an earlier still of the project; when none was ever seen it
// is left out and named in needExample, so the screen can ask the owner for one, which comes back as `path`.
import { hostname } from "node:os";
import { eq, sql } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { captureStills, projects } from "../../db/schema.js";
import { rolesOf, type CaptureSettings } from "../../captures/settings.js";
import { defineWords, say } from "../../words.js";
import { runCapture, type CaptureInput, type CaptureSummary, type ViewPage } from "../../captures/run.js";
import { encender, liveCopyOf, pruebaOf } from "../../captures/prueba.js";
import { isSignIn, routePattern } from "./photos.js";
import { mapRead } from "./store.js";
import type { MapaFotos } from "../../../ui/src/lib/mapa.js";

/** The route as an address when it has no value in it: route groups dropped; null when a value is needed. */
export function fixedPath(route: string): string | null {
  const parts = route.split("/").filter(Boolean).filter((s) => !/^\(.*\)$/.test(s));
  if (parts.some((s) => /^\[.*\]$/.test(s) || s.startsWith(":") || s === "*")) return null;
  return `/${parts.join("/")}`;
}

const pathOf = (p: string | null): string | null => {
  if (!p) return null;
  try {
    return new URL(p, "http://x").pathname;
  } catch {
    return null;
  }
};

/** Each route's address: itself when fixed, else the first seen address it matches (fixed routes claim theirs first,
 *  as mapPhotos does, so /producto/nuevo is never taken for /producto/[id]); null when none fits. */
export function resolvePaths(routes: string[], seen: string[], allRoutes: string[] = routes): Map<string, string | null> {
  const fixed = new Set(allRoutes.map(fixedPath).filter((x): x is string => x !== null));
  const out = new Map<string, string | null>();
  for (const r of routes) {
    const own = fixedPath(r);
    if (own !== null) {
      out.set(r, own);
      continue;
    }
    const re = routePattern(r);
    out.set(r, seen.find((p) => re.test(p) && !fixed.has(p)) ?? null);
  }
  return out;
}

/** PLA-I114-5: the screens a visitor opens signed out (sign in, sign up, the auth callback, a forgotten password). */
const SIGN_IN = /^(login|log-in|signin|sign-in|signup|sign-up|entrar|ingresar|acceder|registro|registrarse|register|oauth|auth|callback|olvide|forgot|reset|recuperar)$/i;
export const signedOut = (route: string): boolean => route.split("/").filter(Boolean).filter((x) => !/^\(.*\)$/.test(x)).some((x) => SIGN_IN.test(x));

/**
 * A view per screen: key and label from the route, so the stills say which screen they are. PLA-I114-5: signed in
 * like the project's own pages (the test user; the account of a role when the route starts with it, /admin → admin),
 * signed out on the sign-in screens, and a not-found heading fails the photo.
 */
export const viewOf = (route: string, path: string, capture?: Pick<CaptureSettings, "session"> | null): ViewPage => {
  const v: ViewPage = {
    key: `mapa-${route.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "inicio"}`.slice(0, 40),
    label: route.slice(0, 60),
    path,
  };
  if (capture?.session && !signedOut(route)) {
    v.session = true;
    const first = route.split("/").filter(Boolean).find((x) => !/^\(.*\)$/.test(x))?.toLowerCase();
    const role = rolesOf(capture).find((r) => r === first);
    if (role) v.as = role;
  }
  v.not_found_heading = true;
  return v;
};

// What a failed pass says on the Mapa (MapaFotos.error).
const FOTOS_WORDS = defineWords({
  es: { noStart: "La copia de prueba no arrancó.", tooSlow: "La copia de prueba tardó demasiado en arrancar." },
  en: { noStart: "The test copy did not start.", tooSlow: "The test copy took too long to start." },
});

export type FotosDeps = {
  capture?: (db: Db, input: CaptureInput) => Promise<CaptureSummary>;
  /** The live copy to shoot, or null; started on demand with start. */
  live?: (slug: string) => ReturnType<typeof liveCopyOf>;
  start?: (db: Db, slug: string) => Promise<{ phase: string; error: string | null }>;
  phase?: (slug: string) => { phase: string; error: string | null } | null;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** How long a copy may take to come up before the pass gives up. */
  startMs?: number;
};

let deps: FotosDeps = {};
/** Tests inject the copy and the capture. @internal */
export function setFotosDeps(d: FotosDeps): void {
  deps = d;
}

const passes = new Map<string, MapaFotos>();
const running = new Map<string, Promise<void>>();

/** The project's photo pass, as the Mapa reads it; null when none ran since Plania started. */
export const fotosOf = (slug: string): MapaFotos | null => passes.get(slug) ?? null;

/** Waits for the background pass (tests). @internal */
export async function fotosSettled(slug: string): Promise<void> {
  await running.get(slug);
}

/** Tests: forget every pass. @internal */
export function resetFotos(): void {
  passes.clear();
  running.clear();
  deps = {};
}

export type TakeAsk = { routes?: string[]; route?: string; path?: string };
export type TakeAnswer = { ok: true; fotos: MapaFotos } | { ok: false; error: "PROJECT_NOT_FOUND" | "MAP_NOT_READ" | "PHOTOS_RUNNING" | "NOTHING_TO_TAKE" | "PATH_NOT_ROUTE"; fotos?: MapaFotos | null };

/**
 * Starts a pass: route + path (an address the owner typed for one screen), routes (these screens, photo or not), or
 * nothing (every screen without a photo). Answers at once; the pass goes on in the background.
 */
export async function takeMapPhotos(db: Db, slug: string, ask: TakeAsk = {}): Promise<TakeAnswer> {
  const had = passes.get(slug);
  if (had?.state === "taking") return { ok: false, error: "PHOTOS_RUNNING", fotos: had };
  const m = await mapRead(db, slug);
  if (!m) return { ok: false, error: "PROJECT_NOT_FOUND" };
  if (!m.read || m.read.status !== "ok") return { ok: false, error: "MAP_NOT_READ" };
  const all = m.read.screens.map((s) => s.route);
  const known = new Set(all);
  let wanted: string[];
  const typed = new Map<string, string>();
  if (ask.route) {
    if (!known.has(ask.route)) return { ok: false, error: "NOTHING_TO_TAKE" };
    if (ask.path) {
      const p = pathOf(ask.path.trim());
      if (!p || !routePattern(ask.route).test(p)) return { ok: false, error: "PATH_NOT_ROUTE" };
      typed.set(ask.route, p);
    }
    wanted = [ask.route];
  } else if (ask.routes?.length) wanted = ask.routes.filter((r) => known.has(r));
  // PLA-I114-7: a screen that only leads elsewhere has nothing of its own to photograph.
  else wanted = all.filter((r) => !m.read!.photos?.[r] && !m.read!.redirects?.[r]);
  if (!wanted.length) return { ok: false, error: "NOTHING_TO_TAKE" };

  const [p] = await db.select({ id: projects.id, settings: projects.settings }).from(projects).where(eq(projects.slug, slug)).limit(1);
  const rows = await db.execute<{ path: string; url: string | null }>(sql`
    select distinct path, url from ${captureStills} where ${captureStills.projectId} = ${p!.id} and ${captureStills.status} = 'ok'`);
  const seen = [...new Set(rows.rows.flatMap((r) => [pathOf(r.path), pathOf(r.url)]).filter((x): x is string => !!x))];
  const paths = resolvePaths(wanted, seen, all);
  for (const [r, path] of typed) paths.set(r, path);
  const shots = wanted.flatMap((r) => (paths.get(r) ? [{ route: r, view: viewOf(r, paths.get(r)!, p!.settings.capture) }] : []));
  const views = shots.map((x) => x.view);
  const needExample = wanted.filter((r) => !paths.get(r));
  const now = deps.now ?? Date.now;
  const pass: MapaFotos = { state: views.length ? "taking" : "done", asked: wanted.length, total: views.length, taken: 0, failed: 0, needExample, error: null, startedAt: new Date(now()).toISOString(), endedAt: views.length ? null : new Date(now()).toISOString(), failedRoutes: [], failedWhy: {}, redirected: 0 };
  passes.set(slug, pass);
  if (views.length) {
    const work = shoot(db, slug, shots, pass).catch((e) => {
      pass.state = "failed";
      pass.error = e instanceof Error ? e.message.split("\n")[0]!.slice(0, 300) : String(e);
      pass.endedAt = new Date(now()).toISOString();
    });
    running.set(slug, work);
  }
  return { ok: true, fotos: pass };
}

const ACTOR = { agent: "plania", session_id: "mapa-fotos", machine: hostname() };

async function shoot(db: Db, slug: string, shots: { route: string; view: ViewPage }[], pass: MapaFotos): Promise<void> {
  const views = shots.map((x) => x.view);
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const live = deps.live ?? liveCopyOf;
  const phase = deps.phase ?? ((s: string) => pruebaOf(s));
  // The test copy: the one up, else started now (without its own stills) and waited for.
  let copy = live(slug);
  if (!copy) {
    const r = await (deps.start ?? ((d, s) => encender(d, s, { stills: false })))(db, slug);
    const until = now() + (deps.startMs ?? 6 * 60_000);
    let ph: { phase: string; error: string | null } | null = r;
    while (!copy && now() < until) {
      if (ph?.phase === "failed" || ph?.phase === "unavailable") throw new Error(ph.error ?? say(FOTOS_WORDS).noStart);
      await sleep(2000);
      copy = live(slug);
      ph = phase(slug);
    }
    if (!copy) throw new Error(say(FOTOS_WORDS).tooSlow);
  }
  const out = await (deps.capture ?? runCapture)(db, { project: slug, checkout: copy.checkout, base_url: copy.base_url, branch: copy.branch, env: copy.env, views, viewports: ["desktop"], actor: ACTOR });
  // PLA-I114-7: a photo that landed on another page (not a sign-in screen) is a screen that only leads there.
  const leads = (x: (typeof out.stills)[number]) => {
    const to = x.wrong && x.url ? pathOf(x.url) : null;
    return !!to && !isSignIn(to);
  };
  pass.redirected = out.stills.filter((x) => x.status !== "ok" && leads(x)).length;
  const bad = new Set(out.stills.filter((x) => x.status !== "ok" && !leads(x)).map((x) => x.page));
  pass.taken = views.length - bad.size - pass.redirected;
  pass.failed = bad.size;
  pass.failedRoutes = shots.filter((x) => bad.has(x.view.key)).map((x) => x.route);
  // PLA-I114-6: each failed screen's reason, as the capture gave it, so the Mapa can say why.
  const why = new Map(out.stills.filter((x) => x.status !== "ok").map((x) => [x.page, x.error ?? ""]));
  pass.failedWhy = Object.fromEntries(shots.filter((x) => bad.has(x.view.key)).map((x) => [x.route, (why.get(x.view.key) ?? "").slice(0, 300)]));
  pass.state = "done";
  pass.endedAt = new Date(now()).toISOString();
}
