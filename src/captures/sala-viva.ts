// PLA-I125-5: the live app of a final review. The initiative's room (src/captures/rooms.ts: the exact commit the owner is
// asked about, with a database of its own) with the app running in it, signed in as the main test user, behind Plania's
// proxy (src/captures/vivo.ts) so it can be used and pointed at inside the review.
//
//   abrirSala(slug, key, origin)   starts it, or hands back the one that is on; answers at once, the start goes on behind
//                                  origin: Plania's page that asks; without one there is no room (PLA-394)
//   leerSala(db, slug, key)        starting, running, failed (why, and whose it is) or stopped, and what was asked for
//   usarSala / cerrarSala          the owner is using it / is done
//   seguirSala / salirSala         a page of Plania's still shows it / went away (PLA-394: with none left it goes off)
//   marcarSala(db, slug, key, m)   keeps a crop of the element he pointed at, and says of which version and account
//
// It is optional: nothing about a review waits for it. One is on at a time (this is somebody's own machine), it stops
// when nobody has used it for IDLE_MS, it has been on for MAX_ON_MS or no page of Plania's shows it (PAGE_MS), and it gives the room back the moment Plania needs it to take photos.
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { and, eq, isNull, sql } from "drizzle-orm";
import { withDb, type Db } from "../db/client.js";
import { footprints, projects, tasks, type Project, type Task } from "../db/schema.js";
import { processCommand } from "../lib/proc-command.js";
import { supported } from "../lib/system-support.js";
import { ToolError } from "../mcp/errors.js";
import { registerFootprint, releaseFootprint } from "../mcp/footprint.js";
import type { Ctx } from "../mcp/tx.js";
import { freePort, startApp, type StartApp, type StartedApp } from "../runner/qa.js";
import { launchCamera } from "./camara/playwright.js";
import type { LaunchBrowser } from "./camara/tipos.js";
import { knowSala } from "./escalera.js";
import { cropRaster, decodePng, encodePng } from "./png.js";
import { pedidosOf, type Pedido } from "./pedidos-sala.js";
import { cleanMarcas, unaLinea, type Marca } from "./preguntas.js";
import { IDLE_MS } from "./prueba.js";
import { ownerOf, type FailureOwner, type FailureReason } from "./reasons.js";
import { prepareRoom, stayInRoom, type ReadyRoom, type RoomDeps } from "./rooms.js";
import { sessionCookies } from "./run.js";
import { VIEWPORTS } from "./settings.js";
import { recordStill } from "./store.js";
import { initiativeHead, sameCommit } from "./version.js";
import { measuredWaits } from "./waits.js";
import { ROOM_HOST } from "../auth/origin.js";
import { MAX_ON_MS, openFront, type Front } from "./vivo.js";

export type SalaPhase = "starting" | "running" | "failed" | "stopped";
/** left: no page of Plania's shows it any more. idle: nobody used it. limit: on for MAX_ON_MS. closed: the owner closed it. needed: Plania took the room back, or is working in it now.
 *  other: another initiative's was opened. ended: the app went off by itself. */
export type SalaStop = "left" | "idle" | "limit" | "closed" | "needed" | "other" | "ended";
export type SalaRead = {
  key: string;
  title: string;
  phase: SalaPhase;
  /** What a start is doing. */
  doing: "room" | "app" | "session" | null;
  reason: FailureReason | null;
  owner: FailureOwner | null;
  stopped: SalaStop | null;
  commit: string | null;
  /** The branch has moved on since it was opened. */
  newer: boolean;
  local_url: string | null;
  tailnet_url: string | null;
  signed_in: boolean;
  user: string | null;
  asked: Pedido[];
};

export type SalaDeps = {
  room?: RoomDeps;
  prepareRoom?: typeof prepareRoom;
  startApp?: StartApp;
  freePort?: () => Promise<number>;
  signIn?: typeof sessionCookies;
  launch?: LaunchBrowser;
  footprints?: boolean;
  timers?: boolean;
  now?: () => number;
};
let deps: SalaDeps = {};
/** Tests only. @internal */
export function setSalaDeps(d: SalaDeps): void {
  deps = d;
}

type Viva = {
  id: string; // the initiative's
  slug: string;
  key: string;
  commit: string | null;
  phase: SalaPhase;
  doing: SalaRead["doing"];
  reason: FailureReason | null;
  stopped: SalaStop | null;
  origins: Set<string>;
  /** Plania's pages that show it, each with when it last said so (PLA-394), and since when there is none. */
  pages: Map<string, number>;
  emptyAt: number | null;
  /** When the owner last asked for it. */
  askedAt: number;
  usedAt: number;
  room: ReadyRoom | null;
  release: (() => void) | null;
  app: StartedApp | null;
  pid: number | null;
  port: number | null;
  front: Front | null;
  signedIn: boolean;
  user: string | null;
  ending: Promise<void> | null;
};
/** The last one of each initiative, on or off: an off one still says why. */
const salas = new Map<string, Viva>();
// PLA-I125-6: the review's card reads from here whether live can be offered.
knowSala((id) => salas.get(id) ?? null);
const now = () => (deps.now ?? Date.now)();
const isOn = (v: Viva | undefined): v is Viva => v?.phase === "starting" || v?.phase === "running";

const SESSION = "plania-sala-viva";
const ctx = (machine = hostname()): Ctx => ({ actor: { agent: "plania", session_id: SESSION, machine }, system: true, tool: "sala-viva" });
const log = (v: Viva, s: string) => console.log(`[sala] ${v.key} ${s}`);
const line = (e: unknown) => (e instanceof Error ? e.message : String(e)).split("\n")[0]!.slice(0, 200);

async function find(db: Db, slug: string, key: string): Promise<{ p: Project; i: Task }> {
  const [p] = await db.select().from(projects).where(eq(projects.slug, slug)).limit(1);
  if (!p) throw new ToolError("PROJECT_NOT_FOUND", { project: slug });
  const [i] = await db.select().from(tasks).where(and(eq(tasks.projectId, p.id), eq(tasks.key, key), eq(tasks.kind, "initiative"))).limit(1);
  if (!i) throw new ToolError("TASK_NOT_FOUND", { key });
  return { p, i };
}

/** The origin of the page that will frame the app. The route only passes Plania's own (src/auth/origin.ts); one that a
 *  room or the app in it answers on is refused here too: what runs in the frame cannot name itself its frame. */
function pageOrigin(origin: string | undefined): string {
  const ports = [...salas.values()].flatMap((v) => [v.port, v.front?.port]).filter((n) => n);
  if (!origin || !/^https?:\/\/[^/\s;,'"]+$/.test(origin) || new URL(origin).hostname === ROOM_HOST || ports.includes(Number(new URL(origin).port || 0))) throw new ToolError("INVALID_FILTER", { field: "origin", hint: "the live app opens from Plania's own page only" });
  return origin;
}
/** A page shows it: it says so when it opens it and every few seconds after. */
function shownBy(v: Viva, page: string): void {
  v.pages.set(page, now());
  v.emptyAt = null;
}

/** pagina: which of Plania's pages asks (any name of its own), so that one going away does not turn it off for another. */
export async function abrirSala(db: Db, slug: string, key: string, origin?: string, pagina = ""): Promise<SalaRead> {
  const { p, i } = await find(db, slug, key);
  const page = pageOrigin(origin);
  const head = await initiativeHead(db, i.id);
  const had = salas.get(i.id);
  if (isOn(had) && (!had.commit || !head || sameCommit(had.commit, head))) {
    had.origins.add(page);
    shownBy(had, pagina);
    had.askedAt = had.usedAt = now();
    return leerSala(db, slug, key);
  }
  const v: Viva = {
    id: i.id, slug, key, commit: head, phase: "starting", doing: "room", reason: null, stopped: null, origins: new Set([...(had?.origins ?? []), page]), pages: new Map(had?.pages), emptyAt: null,
    askedAt: now(), usedAt: now(), room: null, release: null, app: null, pid: null, port: null, front: null, signedIn: false, user: p.settings.capture?.session?.user ?? null, ending: null,
  };
  shownBy(v, pagina);
  const others = [...salas.values()].filter(isOn);
  salas.set(i.id, v);
  hook();
  void (async () => {
    // A later version of this one, or another initiative's: only one is on.
    await Promise.all(others.map((o) => end(o, "other")));
    await withDb((own) => start(own, p, i, v));
  })().catch((e: unknown) => fail(v, "setup_failed", line(e)));
  return leerSala(db, slug, key);
}

/** Whether it was turned off, or replaced, while it was starting. */
const gone = (v: Viva) => salas.get(v.id) !== v || v.phase !== "starting";

async function start(db: Db, p: Project, i: Task, v: Viva): Promise<void> {
  const s = p.settings.capture;
  if (!s || !v.commit || !supported("stills")) return fail(v, "setup_failed", !s ? "the project has no capture settings" : !v.commit ? "nobody knows where the branch ends" : "not on this system");
  const made = await (deps.prepareRoom ?? prepareRoom)(db, { project: p, initiative: i, commit: v.commit }, deps.room);
  if (gone(v)) return;
  if (!made.ok) return fail(v, made.reason, made.error);
  const release = stayInRoom(made.room.id, () => end(v, "needed"));
  // Plania is taking its photos in there: two servers cannot share a folder.
  if (!release) return end(v, "needed");
  Object.assign(v, { room: made.room, release, doing: "app" });
  const port = (v.port = await (deps.freePort ?? freePort)());
  const env = made.env(port);
  const command = s.start_command.replaceAll("{port}", String(port));
  const base = `http://localhost:${port}`;
  const app = await (deps.startApp ?? startApp)({
    cwd: made.room.path,
    command,
    url: base + (s.ready_path ?? "/"),
    port,
    timeoutMs: (await measuredWaits(db, p.slug)).qa_start_ms,
    env,
    onPid: (pid) => {
      v.pid = pid;
      if (deps.footprints !== false) void withDb((own) => registerFootprint(own, { project: p.slug, kind: "server", locator: `port:${port}`, purpose: `The live app of ${v.key}, for its review`, teardown: `kill -TERM -${pid}`, details: { pid, pgid: pid, server_pid: process.pid, command, commit: v.commit, task_key: v.key } }, ctx())).catch(() => undefined);
    },
  });
  // Turned off while it came up: end() could not stop what it did not have yet.
  if (gone(v)) return app.stop();
  v.app = app;
  if (!app.ok) return fail(v, "setup_failed", app.error ?? "the app did not start");
  v.doing = "session";
  let cookies: { name: string; value: string }[] = [];
  if (s.session)
    cookies = await (deps.signIn ?? sessionCookies)({ base_url: base, checkout: made.room.path, settings: s, env }).catch((e: unknown) => {
      log(v, `opens without its test account: ${line(e)}`);
      return [];
    });
  if (gone(v)) return;
  const front = await openFront(`${v.slug}/${v.key}`, {
    target: port,
    cookies,
    used: () => void (v.usedAt = now()),
    framed: { origins: () => [...v.origins] },
  });
  if (gone(v)) return front.close();
  Object.assign(v, { front, phase: "running", doing: null, usedAt: now(), signedIn: !s.session || cookies.length > 0 });
  log(v, `live at ${v.commit!.slice(0, 7)} on ${front.local_url}`);
}

/** Lets go of everything it had. Safe to call twice: the second waits for the first. */
function drop(v: Viva): Promise<void> {
  v.ending ??= (async () => {
    await v.front?.close().catch(() => undefined);
    await v.app?.stop().catch(() => undefined);
    // Still coming up: its process is stopped here, and start() finds it gone.
    if (!v.app && v.pid) {
      signal(v.pid);
      for (let i = 0; i < 25 && alive(v.pid); i++) await new Promise((r) => setTimeout(r, 200));
    }
    v.release?.();
    const at = v.port;
    if (at && deps.footprints !== false) await withDb((db) => releaseFootprint(db, { project: v.slug, kind: "server", locator: `port:${at}` }, ctx())).catch(() => undefined);
    Object.assign(v, { front: null, app: null, pid: null, port: null, release: null });
  })();
  return v.ending;
}
async function end(v: Viva, why: SalaStop): Promise<void> {
  if (isOn(v)) {
    Object.assign(v, { phase: "stopped", stopped: why, doing: null });
    log(v, `off (${why})`);
  }
  await drop(v);
}
async function fail(v: Viva, reason: FailureReason, detail: string): Promise<void> {
  if (gone(v)) return;
  Object.assign(v, { phase: "failed", reason, doing: null });
  log(v, `did not start (${reason}): ${detail}`);
  await drop(v);
}
const signal = (pid: number) => {
  try {
    process.kill(process.platform === "win32" ? pid : -pid, "SIGTERM");
  } catch {
    // already gone
  }
};

export async function leerSala(db: Db, slug: string, key: string): Promise<SalaRead> {
  const { i } = await find(db, slug, key);
  const v = salas.get(i.id);
  if (v?.phase === "running" && v.pid && !alive(v.pid)) await end(v, "ended");
  const [head, asked] = await Promise.all([initiativeHead(db, i.id), pedidosOf(db, i.id)]);
  const on = v?.phase === "running" ? v.front : null;
  return {
    key: i.key,
    title: i.title,
    phase: v?.phase ?? "stopped",
    doing: v?.doing ?? null,
    reason: v?.reason ?? null,
    owner: v?.reason ? ownerOf(v.reason) : null,
    stopped: v?.stopped ?? null,
    commit: v?.commit ?? head,
    newer: isOn(v) && !!head && !!v.commit && !sameCommit(head, v.commit),
    local_url: on?.local_url ?? null,
    tailnet_url: on?.tailnet_url ?? null,
    signed_in: v?.signedIn ?? false,
    user: v?.user ?? null,
    asked,
  };
}

const byKey = (slug: string, key: string) => [...salas.values()].find((v) => v.slug === slug && v.key === key);
/** The owner did something in the page that asked the app for nothing (he scrolled, he wrote). */
export function usarSala(slug: string, key: string): void {
  const v = byKey(slug, key);
  if (v) v.usedAt = now();
}
/** He is done with it on this page: off now, unless another page of his still shows it. */
export async function cerrarSala(slug: string, key: string, pagina = ""): Promise<void> {
  const v = byKey(slug, key);
  if (!isOn(v)) return;
  v.pages.delete(pagina);
  if (!seen(v)) await end(v, "closed");
}
export function seguirSala(slug: string, key: string, pagina = ""): void {
  const v = byKey(slug, key);
  if (isOn(v)) shownBy(v, pagina);
}
/** The page went away by itself: closed, or loading again. sweepSalas gives it BACK_MS to come back. */
export function salirSala(slug: string, key: string, pagina = ""): void {
  const v = byKey(slug, key);
  if (!isOn(v) || !v.pages.delete(pagina)) return;
  if (!v.pages.size) v.emptyAt = now();
}

/** A page that has said nothing for this long is gone: the tab was killed, the phone locked. Pages say it every 20 s, and
 *  a browser lets one in the background speak once a minute. */
export const PAGE_MS = 90_000;
/** What loading the page again may take. */
export const BACK_MS = 10_000;
const seen = (v: Viva): boolean => [...v.pages.values()].some((at) => now() - at < PAGE_MS);
const left = (v: Viva): boolean => (v.emptyAt !== null ? now() - v.emptyAt >= BACK_MS : !seen(v));

/** Stops the ones no page of Plania's shows, the ones nobody has used for the idle time, and (PLA-394) the ones on for too
 *  long since the owner asked: what counts as use is the app's own traffic, and an app that never stops asking would stay
 *  on for ever. One still starting only stops when he left. */
export async function sweepSalas(idleMs = IDLE_MS): Promise<string[]> {
  const why = (v: Viva): SalaStop | null => (!isOn(v) ? null : left(v) ? "left" : v.phase !== "running" ? null : now() - v.usedAt >= idleMs ? "idle" : now() - v.askedAt >= MAX_ON_MS ? "limit" : null);
  const off = [...salas.values()].flatMap((v) => ((w) => (w ? [{ v, w }] : []))(why(v)));
  await Promise.all(off.map(({ v, w }) => end(v, w)));
  return off.map(({ v }) => v.key);
}
/** Tests only: a server that stops signals them instead (signalSalas). @internal */
export async function stopAllSalas(): Promise<void> {
  await Promise.all([...salas.values()].map((v) => end(v, "closed")));
}
/** Plania stopping: the apps get their signal now; their footprints are released at the next start (reapSalas). */
export function signalSalas(): void {
  for (const v of salas.values()) if (v.pid) signal(v.pid);
}

let sweeper: NodeJS.Timeout | null = null;
function hook(): void {
  if (sweeper || deps.timers === false) return;
  sweeper = setInterval(() => void sweepSalas().catch(() => undefined), 10_000);
  sweeper.unref();
  process.once("exit", signalSalas);
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
/** At Plania's start: an app an earlier server left running is stopped, only when its command line still is the one that
 *  was started, and its footprint released. */
export async function reapSalas(db: Db, cmdOf: (pid: number) => Promise<string | null> = (pid) => processCommand(pid)): Promise<number> {
  const rows = await db
    .select({ locator: footprints.locator, machine: footprints.machine, details: footprints.details, project: projects.slug })
    .from(footprints)
    .innerJoin(projects, eq(projects.id, footprints.projectId))
    .where(and(eq(footprints.kind, "server"), isNull(footprints.releasedAt), sql`${footprints.holder}->>'session_id' = ${SESSION}`));
  let n = 0;
  for (const r of rows) {
    const d = (r.details.declared ?? r.details) as { pid?: number; command?: string; server_pid?: number };
    const server = Number(d.server_pid);
    // This server's own, or another's that is still up.
    if (server > 1 && (server === process.pid || alive(server))) continue;
    const pid = Number(d.pid);
    if (pid > 1 && d.command && (await cmdOf(pid).catch(() => null))?.includes(d.command)) signal(pid);
    await releaseFootprint(db, { project: r.project, kind: "server", locator: r.locator }, ctx(r.machine ?? undefined)).catch(() => undefined);
    n += 1;
  }
  return n;
}

// ---- A pin on a live element

const PAD = 24;
// One browser at a time.
let shooting: Promise<unknown> = Promise.resolve();

/** The element, brought into view: its words, to know it is the one that was touched, and where it is in the window. */
const elementScript = (selector: string): string => `(() => { /* __planiaElemento */
  let el = null;
  try { el = document.querySelector(${JSON.stringify(selector)}); } catch {}
  if (!el) return null;
  el.scrollIntoView({ block: 'center' });
  const r = el.getBoundingClientRect();
  return { text: (el.innerText || el.textContent || '').split(/\\s+/).join(' ').trim(), x: r.left, y: r.top, w: r.width, h: r.height };
})()`;

/** Completes a pin the owner put on a live element: of which version and account, and a crop of it, taken on the same page
 *  in a browser of Plania's own. No crop when that page shows something else there (he had opened a menu, he had written
 *  something): a picture of another thing would mislead whoever builds. */
export async function marcarSala(db: Db, slug: string, key: string, raw: unknown): Promise<Marca> {
  const { p, i } = await find(db, slug, key);
  const v = salas.get(i.id);
  if (v?.phase !== "running" || !v.front || !v.commit) throw new ToolError("INVALID_FILTER", { field: "sala", hint: "the live app is not on" });
  v.usedAt = now();
  const [clean] = cleanMarcas([raw]);
  if (!clean?.route || !clean.selector) throw new ToolError("INVALID_FILTER", { field: "marca", hint: "a live pin names its route and its element" });
  const m: Marca = { ...clean, commit: v.commit, ...(v.signedIn && v.user ? { account: v.user } : {}) };
  const { commit, front } = v;
  const mine = shooting.then(async (): Promise<string | null> => {
    const size = VIEWPORTS[m.width];
    const b = await (deps.launch ?? launchCamera)();
    try {
      await b.page.setViewport({ ...size, ...(m.viewport ? { width: m.viewport.w, height: m.viewport.h } : {}) });
      await b.page.goto(front.local_url + m.route);
      await b.page.settle?.();
      const at = await b.page.evaluate<{ text: string; x: number; y: number; w: number; h: number } | null>(elementScript(m.selector!));
      // The app's page answers this: what it says is a place only when it is numbers and words.
      if (!at || typeof at.text !== "string" || ![at.x, at.y, at.w, at.h].every(Number.isFinite)) return null;
      const says = unaLinea(at.text);
      if (at.w < 1 || at.h < 1 || (m.text && says && !says.startsWith(m.text) && !m.text.startsWith(says))) return null;
      const r = decodePng(await b.page.screenshot(false));
      if (!r) return null;
      const k = size.scale;
      const w = Math.round((at.w + PAD * 2) * k);
      const h = Math.round((at.h + PAD * 2) * k);
      const png = encodePng(cropRaster(r, Math.round((at.x - PAD) * k), Math.round((at.y - PAD) * k), w, h));
      const row = await recordStill(db, p.slug, {
        projectId: p.id, taskId: i.id, runId: randomUUID(), pageKey: "marca-en-vivo", pageLabel: "Marca en la app", path: m.route!.split(/[?#]/)[0]!, viewport: m.width,
        width: Math.round(w / k), height: Math.round(h / k), commit, branch: i.branch, actor: { agent: "owner", session_id: "screen" }, side: null, ok: true, png, url: null,
      });
      return row.id;
    } finally {
      await b.close();
    }
  });
  shooting = mine.catch(() => undefined);
  const still = await mine.catch((e: unknown) => {
    log(v, `no picture of the pin: ${line(e)}`);
    return null;
  });
  return still ? { ...m, still } : m;
}
