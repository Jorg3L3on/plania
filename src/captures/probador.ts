// PLA-I52-3: antes y después. When a delivery with a muestra lands, Plania runs sandbox (antes) and the delivery's
// copy (después) side by side, photographs every view of the muestra at 1440 and 390 on both, marks a path that did
// not exist before as new, and boxes what changed. Only then is the delivery the owner's turn (probadorGate).
// PLA-I108-4: if no picture of the delivery can be taken, the reason stays as a note on the delivery and the ticket
// does not move; only a failure of the code (a view's route is not there or errors) sends it back to Taller, once.
// Nobody is shown a blind card.
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { hostname } from "node:os";
import path from "node:path";
import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { agentRuns, agents, captureStills, events, projects, pullRequests, tasks, threadMessages, threads, type Project, type Task } from "../db/schema.js";
import { ToolError } from "../mcp/errors.js";
import type { Ctx } from "../mcp/tx.js";
import { setTask, settleWaitingPhotos } from "../mcp/writes.js";
import { enqueueWake } from "../runner/events.js";
import { lessonsBrokenBy } from "../runner/lesson-watch.js";
import { supported } from "../lib/system-support.js";
import { pngDiff, type DiffBox } from "./diff.js";
import { changedFiles, DEFAULT_UI_GLOBS, uiFiles, type Muestra } from "./muestra.js";
import { caseViews, emptyCases } from "./vacios.js";
import { measuredWaits, REVISION_EVENT } from "./waits.js";
import { qaChecking } from "./machine-turn.js";
import { heavyQueue, type HeavyQueue } from "../runner/heavy.js";
import { antesEnv, antesRead, apagar, apagarAntes, apagarEntrega, cargarDatos, copyCommandEnv, datosDe, encender, encenderEntrega, encenderAntes, entregaEnv, entregaRead, hashDatos, pruebaEnv, pruebaInfo, pruebaOf, pruebaRead, BRANCH, type Lane } from "./prueba.js";
import { runCapture, shellExec, type CaptureInput, type CaptureSummary, type Exec, type ViewPage } from "./run.js";
import { ENV_FILES, type MaquinasSettings } from "../maquinas/env.js";
import { imageUrl, readFile, recordStill } from "./store.js";
import { preguntasOf, type QA } from "./preguntas.js";
import { landingOf, landsOn, VIEWPORT_NAMES, VIEWPORTS, type ViewportName } from "./settings.js";
import { codeFailure } from "./access.js";
import { SISTEMA } from "../../ui/src/lib/sistema.js";
import { defineWords, say } from "../words.js";
import { branchEndOf, oneBranchOf, ownCommitOf, photoRefsOf, stepRangeOf } from "../runner/one-branch.js";
import { onceState, photosOnce } from "./once.js";
import { defaultGit, repoPathOf, type GitFn } from "../runner/worktree.js";

// PLA-I2-10: why pictures are missing, the note back to Taller and the card's hold, in the install's language; the
// Spanish is unchanged.
export const PROBADOR_WORDS = defineWords({
  es: {
    planiaFailed: (why: string) => `Plania falló al tomar las fotos: ${why}`,
    cleaned: (files: string) => `limpié ${files}`,
    noBranch: "La entrega no tiene rama: no hay fotos",
    photosProve: (n: number) => `Plania fotografió la entrega: ${n} ${n === 1 ? "foto" : "fotos"} de todas las vistas de la muestra`,
    noStart: (why: string) => `No se pudo encender la copia de la entrega: ${why}`,
    late: "La copia de la entrega no arrancó a tiempo",
    noDatos: (why: string) => `Los datos de la muestra no se cargaron: ${why}`,
    before: (why: string) => `Antes: ${why}`,
    noBefore: "Sin antes: la copia de prueba no arrancó",
    noShoot: (why: string) => `No se pudo fotografiar la entrega: ${why}`,
    noView: "ninguna vista salió",
    // PLA-I101-2
    allSame: (views: string[]) => `todas las vistas salieron iguales que antes (${views.map((v) => `«${v}»`).join(", ")}): la muestra no llega al cambio. Haz en la muestra lo que haría una persona para verlo (¿un botón sigue desactivado? ¿falta llenar algo o pulsar otro antes?)`,
    noPicture: (why: string) => `No salió ninguna foto de la entrega: ${why}`,
    someMissing: (n: number, of: number, why: string | undefined) => `${n} de ${of} fotos no salieron (${why})`,
    returned: (error: string) => `Plania no pudo fotografiar la entrega para El Probador: ${error}. Revisa la muestra (rutas, sesión, acciones) o que la app arranque, y vuelve a entregar.`,
    // PLA-327
    scriptHint: "Un paso de la muestra no encontró nada en la página: usa selectores estables (#id, [name=…], [data-…]); input[type=text] no encuentra un <input> escrito sin type",
    // PLA-I82-26: the same mistake an approved lesson was learned from.
    againstLesson: (lessons: string[]) => ` Es el mismo error que dejó una lección aprobada por el dueño: ${lessons.map((l) => `«${l}»`).join(" ")}. Síguela antes de entregar otra vez.`,
    olderCommit: (sha: string) => `Las fotos son de un commit anterior (${sha})`,
    unavailable: (what: string) => `Fotos: ${what}`,
    missing: (why: string) => `Faltan fotos: ${why}`,
    waitLane: "Espera a que terminen las fotos de otra entrega.",
    // PLA-308
    waitQa: "Espera a que QA termine sus pruebas en este proyecto.",
    // PLA-I99-8
    waitSlot: "Espera su turno: la máquina está compilando o probando otra cosa.",
    closingLive: "Cierra la copia en vivo de otra entrega que quedó abierta.",
    wrongPage: (why: string) => `${why}. Hay que corregir la muestra o la pantalla y volver a tomar las fotos.`,
    // PLA-I92-3
    notFound: (why: string) => `Una vista salió como página no encontrada: ${why}. Hay que corregir la ruta de la vista en la muestra`,
    noPathCommand: (label: string, why: string) => `No se pudo sacar la ruta de la vista «${label}» con su comando: ${why}`,
    pathCommandCode: (code: number | null) => `terminó con código ${code}`,
    pathCommandOutput: (got: string) => `no imprimió una ruta que empiece con / (imprimió «${got}»)`,
    // PLA-I92-3 (review): the copy has no checkout folder, so the command would run in the wrong place.
    pathCommandNoFolder: "la copia de la entrega no tiene carpeta de trabajo donde correrlo",
  },
  en: {
    planiaFailed: (why: string) => `Plania failed while taking the pictures: ${why}`,
    cleaned: (files: string) => `cleaned ${files}`,
    noBranch: "The delivery has no branch: no pictures",
    photosProve: (n: number) => `Plania photographed the delivery: ${n} ${n === 1 ? "picture" : "pictures"} of every view of the sample`,
    noStart: (why: string) => `Could not turn on the delivery's copy: ${why}`,
    late: "The delivery's copy did not start in time",
    noDatos: (why: string) => `The preview's data did not load: ${why}`,
    before: (why: string) => `Before: ${why}`,
    noBefore: "No before: the test copy did not start",
    noShoot: (why: string) => `Could not photograph the delivery: ${why}`,
    noView: "no view came out",
    allSame: (views: string[]) => `every view came out the same as before (${views.map((v) => `«${v}»`).join(", ")}): the preview does not reach the change. Do in the preview what a person would do to see it (is a button still disabled? is something to fill or press first missing?)`,
    noPicture: (why: string) => `No picture of the delivery came out: ${why}`,
    someMissing: (n: number, of: number, why: string | undefined) => `${n} of ${of} pictures did not come out (${why})`,
    returned: (error: string) => `Plania could not photograph the delivery for El Probador: ${error}. Check the preview (paths, session, actions) or that the app starts, and deliver again.`,
    scriptHint: "A step of the preview found nothing on the page: use stable selectors (#id, [name=…], [data-…]); input[type=text] misses an <input> written with no type",
    againstLesson: (lessons: string[]) => ` It is the same mistake an approved lesson of the owner came from: ${lessons.map((l) => `«${l}»`).join(" ")}. Follow it before you deliver again.`,
    olderCommit: (sha: string) => `The pictures are of an earlier commit (${sha})`,
    unavailable: (what: string) => `Pictures: ${what}`,
    missing: (why: string) => `Pictures missing: ${why}`,
    waitLane: "Waits for another delivery's pictures to finish.",
    waitQa: "Waits for QA to finish its tests on this project.",
    waitSlot: "Waits its turn: the machine is building or testing something else.",
    closingLive: "Closing another delivery's live copy that was left open.",
    wrongPage: (why: string) => `${why}. The preview or the screen needs fixing and the pictures taking again.`,
    notFound: (why: string) => `A view came out as the not-found page: ${why}. The view's path in the preview needs fixing`,
    noPathCommand: (label: string, why: string) => `Could not get the path of the view «${label}» from its command: ${why}`,
    pathCommandCode: (code: number | null) => `it ended with code ${code}`,
    pathCommandOutput: (got: string) => `it did not print a path that starts with / (it printed «${got}»)`,
    pathCommandNoFolder: "the delivery copy has no working folder to run it in",
  },
});

export type ProbadorState = {
  state: "tomando" | "lista" | "fallo";
  attempts: number; // failed tries so far
  error: string | null; // why pictures are missing (lista with error = partial)
  commit: string | null; // the delivery's commit the pictures show
  at: string;
  // PLA-52: the PR head the sweep asked a retake for; a second mismatch on the same head opens the card with the reason.
  for_head?: string | null;
  // PLA-158 (F-27): what a pass in «tomando» waits on (another pass on the project's lane, the delivery copy held by
  // another delivery), in the owner's words; null while it works. The card and the board line show it.
  waiting?: string | null;
  // PLA-I74-10: a photo landed on another page than its view declares. error says which, in the owner's words, and
  // it holds «Aceptar» back (the card and the server's accept).
  wrong?: boolean;
  // PLA-308: the last lines the delivery's copy printed before it failed (scrubbed, as Ver detalle shows them).
  detail?: string | null;
  // PLA-308: the failure was the machine's (the copy did not start, answer or stay up), not the delivery's: the ticket
  // stays In review and the sweep tries again once the machine is quiet.
  machine?: boolean;
  // PLA-308: the quiet retries taken on this day (UTC), at most MAX_QUIET_RETRIES a day.
  retries?: { day: string; n: number };
  // PLA-I101-2: passes whose every view came out the same as before on a step that changes the screen (carried, like
  // retries). The first goes back to Taller; a later one lets the step through, marked sin_foto for the module review.
  blanks?: number;
  sin_foto?: boolean;
  // PLA-327: the pass failed on a step of the delivery's own photo script (a fill, click, follow or scroll that found
  // nothing). Not the machine's: it went back to the builder, and a retake would fail the same way.
  script?: boolean;
  // PLA-I108-3: a step whose before and after come once, with its initiative (src/captures/once.ts): no pass of its
  // own is due, so nothing waits for one.
  initiative?: boolean;
};

export type ProbadorDeps = {
  capture?: (db: Db, input: CaptureInput) => Promise<CaptureSummary>;
  encender?: typeof encender;
  encenderEntrega?: typeof encenderEntrega;
  encenderAntes?: typeof encenderAntes; // PLA-I99-11
  cargarDatos?: typeof cargarDatos; // PLA-78
  apagarEntrega?: typeof apagarEntrega; // PLA-158
  waitMs?: number;
  installMs?: number; // PLA-I87-11: the extra wait for a copy still starting (its install limit)
  pollMs?: number;
  returnToTaller?: boolean; // false: tests that only look at the state
  // PLA-324: whether a first blank sample goes back to Taller. Unset, it follows returnToTaller. A quiet retake sets
  // returnToTaller false (the machine's failures never bounce) but a sample that shows nothing is the builder's.
  blankToTaller?: boolean;
  forHead?: string | null; // PLA-52: the PR head this retake is for (the sweep's)
  retryNavMs?: number; // PLA-I82-2: a retake's wait per page
  exec?: Exec; // PLA-I92-3: a view's path_command
  qaWaitMs?: number; // PLA-308: the longest a pass waits for QA's checks on the project
  heavyQueue?: HeavyQueue; // PLA-I99-8: the machine's heavy-work queue by default
  qaBusy?: (slug: string) => boolean; // PLA-308: tests
};

// PLA-I82-2: how long a page may take on the retake after a timeout (Chrome's usual wait is 30 s).
export const RETRY_NAV_MS = 90_000;
/** PLA-I82-2: a picture that did not come out only because the copy was slow to answer (Chrome's wait ran out, the
 * copy did not answer the first request), as opposed to a page that answered with an error. */
export const timedOut = (error: string | null | undefined): boolean =>
  !!error && !crashed(error) && /no answer after \d+ s|no responde en |does not answer at /.test(error);

const WAIT_MS = 240_000;
// PLA-308: a QA lane's list runs up to its steps' limits (a full test run took 25 minutes on a loaded machine).
const QA_WAIT_MS = 30 * 60_000;
// PLA-308: a pass the machine broke is tried again on its own after this long, while nothing else loads the project,
// up to MAX_QUIET_RETRIES times a day.
export const QUIET_RETRY_MS = 30 * 60_000;
export const MAX_QUIET_RETRIES = 3;
// PLA-I87-11: the copy's own install limit (src/captures/prueba.ts), waited on top while the copy is still starting.
const INSTALL_MS = 600_000;
const POLL_MS = 1_000;
export const MAX_ATTEMPTS = 2;
const SYSTEM = { agent: "plania", session_id: "plania-probador" };
const ctx = (): Ctx => ({ actor: { ...SYSTEM, machine: hostname() }, system: true, tool: "probador" });
const short = (e: unknown) => (e instanceof Error ? e.message : String(e)).split("\n")[0]!.slice(0, 300);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const running = new Set<string>(); // project/key: one pass at a time per delivery

// PLA-106 (guided test PLA-86, F-34): a project has one delivery copy, but passes were only kept apart per delivery.
// Two deliveries landing together (MIA-40 and MIA-I10-5) used the copy at once: one rebuilt its database and loaded its
// rows while the other was mid-pass, and the second load failed with a duplicate key. Passes of one project now wait
// their turn on that project's lane; another project's never waits.
const lanes = new Map<string, Promise<unknown>>();
export const laneBusy = (slug: string): boolean => lanes.has(slug);
export function onLane<T>(slug: string, work: () => Promise<T>): Promise<T> {
  const before = lanes.get(slug) ?? Promise.resolve();
  const mine = before.catch(() => undefined).then(work);
  const tail = mine.catch(() => undefined);
  lanes.set(slug, tail);
  void tail.then(() => {
    if (lanes.get(slug) === tail) lanes.delete(slug);
  });
  return mine;
}

async function load(db: Db, slug: string, key: string): Promise<{ p: Project; t: Task } | null> {
  const [p] = await db.select().from(projects).where(eq(projects.slug, slug)).limit(1);
  if (!p) return null;
  const [t] = await db.select().from(tasks).where(and(eq(tasks.projectId, p.id), eq(tasks.key, key))).limit(1);
  return t ? { p, t } : null;
}

// PLA-I73-1: a pass's start and end are events, so the initiative's stopwatch reads photo time from its own records
// (until now only the server log had it). The end carries each phase's seconds.
async function passEvent(db: Db, t: Pick<Task, "id" | "key" | "projectId">, type: "probador.started" | "probador.pass", payload: Record<string, unknown>): Promise<void> {
  await db
    .insert(events)
    .values({ projectId: t.projectId, taskId: t.id, taskKey: t.key, type, actor: ctx().actor, payload })
    .catch((e) => console.log(`[probador] ${t.key}: could not record ${type}: ${short(e)}`));
}

async function setState(db: Db, t: Task, s: Omit<ProbadorState, "at">): Promise<ProbadorState> {
  // PLA-308: the day's quiet retries outlive every state of the pass, so the cap holds.
  const retries = s.retries ?? t.probador?.retries;
  const blanks = s.blanks ?? t.probador?.blanks;
  const state = { ...s, ...(retries ? { retries } : {}), ...(blanks ? { blanks } : {}), at: new Date().toISOString() };
  await db.update(tasks).set({ probador: state }).where(eq(tasks.id, t.id));
  return state;
}

// PLA-I82-4 (guided test 4): every view is photographed whole (full_page), so a change below the first screen shows in
// the pair and reads «cambió»; scroll brings the part it names into view first.
export const viewsOf = (m: Muestra): ViewPage[] =>
  m.vistas.map((v) => ({ key: v.key, label: v.label, path: v.path, full_page: true, ...(v.session || v.as ? { session: true } : {}), ...(v.as ? { as: v.as } : {}), ...(v.follow ? { follow: v.follow } : {}), ...(v.acciones ? { acciones: v.acciones } : {}), ...(v.url ? { url: v.url } : {}), ...(v.scroll ? { scroll: v.scroll } : {}), ...(v.estado ? { empty_ok: true } : {}) }));

// Takes the delivery's pairs. Returns the new state, or null when there is nothing to show (no capture settings,
// no muestra, no branch). Never throws for a picture problem: that is the state's error.
export async function probar(db: Db, slug: string, key: string, deps: ProbadorDeps = {}): Promise<ProbadorState | null> {
  const id = `${slug}/${key}`;
  if (running.has(id)) return null;
  // PLA-I2-4: nothing to photograph with here (probadorGate says so on the card).
  if (!supported("stills") || !supported("test_copy")) return null;
  // PLA-I108-3: a step of an initiative on one branch gets no pass of its own: its photos come once, at the close.
  const mine = await load(db, slug, key);
  // PLA-I109-2: a delivery finished with its builder's own photos of the change carries no pass at all.
  if (mine?.t.probador?.initiative) return mine.t.probador;
  if (mine && (await photosOnce(db, mine.t))) {
    if (!mine.t.muestra || !mine.p.settings.capture) return null;
    if (mine.t.probador?.initiative) return mine.t.probador;
    return setState(db, mine.t, onceState((await stepRangeOf(db, mine.t.id))?.to ?? null));
  }
  running.add(id);
  try {
    // PLA-158 (F-27): a pass behind another one of the same project says so on its card instead of a bare «tomando».
    if (laneBusy(slug)) {
      const got = await load(db, slug, key);
      if (got?.t.muestra && got.p.settings.capture) {
        const s = got.t.probador;
        await setState(db, got.t, { state: "tomando", attempts: s?.attempts ?? 0, error: null, commit: s?.commit ?? null, for_head: deps.forHead ?? s?.for_head ?? null, waiting: say(PROBADOR_WORDS).waitLane });
      }
    }
    return await onLane(slug, () => pass(db, slug, key, deps));
  } catch (e) {
    // PLA-52: never left «tomando». An error of Plania's own is not Taller's to fix: the sweep tries once more, then
    // the card shows with the reason.
    console.log(`[probador] ${id} failed: ${short(e)}`);
    const got = await load(db, slug, key).catch(() => null);
    if (!got) return null;
    return failed(db, got.p, got.t, got.t.probador?.attempts ?? 0, say(PROBADOR_WORDS).planiaFailed(short(e)), { ...deps, returnToTaller: false }, false, undefined, true).catch((e2) => {
      console.log(`[probador] ${id} could not record the failure: ${short(e2)}`);
      return null;
    });
  } finally {
    running.delete(id);
  }
}

export const probando = (slug: string, key?: string): boolean => (key ? running.has(`${slug}/${key}`) : [...running].some((id) => id.startsWith(`${slug}/`)));

async function pass(db: Db, slug: string, key: string, deps: ProbadorDeps): Promise<ProbadorState | null> {
  const got = await load(db, slug, key);
  if (!got) return null;
  const { p, t } = got;
  const settings = p.settings.capture;
  const branch = t.branch || t.workspace?.branch;
  if (!settings || !t.muestra) return null;
  const attempts = t.probador?.attempts ?? 0;
  // PLA-52: a delivery with no branch cannot be photographed; the card shows with the reason instead of waiting forever.
  if (!branch) return setState(db, t, { state: "lista", attempts, error: say(PROBADOR_WORDS).noBranch, commit: null });
  await setState(db, t, { state: "tomando", attempts, error: null, commit: t.probador?.commit ?? null, for_head: deps.forHead ?? t.probador?.for_head ?? null, waiting: null });
  await passEvent(db, t, "probador.started", { attempts });
  // PLA-308: never start the copies while a QA lane of this project runs its checks: both loaded the machine at once
  // and the delivery's copy never answered. Waits up to QA_WAIT_MS, saying so on the card, then goes on.
  const qaBusy = deps.qaBusy ?? qaChecking;
  if (qaBusy(slug)) {
    const tomando = { state: "tomando" as const, attempts, error: null, commit: t.probador?.commit ?? null, for_head: deps.forHead ?? t.probador?.for_head ?? null };
    await setState(db, t, { ...tomando, waiting: say(PROBADOR_WORDS).waitQa });
    const until = Date.now() + (deps.qaWaitMs ?? QA_WAIT_MS);
    while (qaBusy(slug) && Date.now() < until) await sleep(deps.pollMs ?? POLL_MS);
    await setState(db, t, { ...tomando, waiting: null });
  }
  // PLA-I99-8: the copies' installs and builds and the browser are heavy work: the pass takes a slot of the machine's
  // heavy-work queue (the one a builder run's own build waits in), after its wait for QA so the two never hold each
  // other. While it waits the card says so.
  const tomando = { state: "tomando" as const, attempts, error: null, commit: t.probador?.commit ?? null, for_head: deps.forHead ?? t.probador?.for_head ?? null };
  let waited = false;
  const release = await (deps.heavyQueue ?? heavyQueue()).acquire(() => {
    waited = true;
    void setState(db, t, { ...tomando, waiting: say(PROBADOR_WORDS).waitSlot }).catch(() => null);
  });
  try {
    if (waited) await setState(db, t, { ...tomando, waiting: null });
    const muestra = t.muestra;
    return await photograph(db, slug, p, { ...t, muestra }, settings, branch, attempts, deps);
  } finally {
    release();
  }
}

async function photograph(db: Db, slug: string, p: Project, t: Task & { muestra: NonNullable<Task["muestra"]> }, settings: NonNullable<Project["settings"]["capture"]>, branch: string, attempts: number, deps: ProbadorDeps): Promise<ProbadorState | null> {
  // PLA-110 (guided test PLA-86, F-40): passes took 10–20 minutes and the log could not say where. Each phase's
  // seconds go to the server log at the end, so a slow pass shows its own breakdown.
  const clock = Date.now();
  const lap: string[] = [];
  const mark = (what: string) => lap.push(`${what} ${Math.round((Date.now() - clock) / 1000)}s`);

  // PLA-I99-11 (ADR 0022): a step on its initiative's one branch is photographed against the steps before it: «antes»
  // is that branch at the commit where the step began (its own copy, lane antes), «después» at its own last commit. A
  // first step (from null) and every old-shape step keep the start branch's test copy as «antes».
  const range = await stepRangeOf(db, t.id);
  const { antesAt, despuesAt } = photoRefsOf(range);
  const pinned = antesAt && range ? { key: t.key, branch: range.branch || branch, at: antesAt } : null;
  const beforeLane: Lane = pinned ? "antes" : "sandbox";
  const beforeOf = () => (pinned ? antesRead(slug) : pruebaOf(slug));
  const beforeInfo = (): { worktree: string | null; branch: string | null; commit: string | null } | null => (pinned ? antesRead(slug) : pruebaInfo(slug));
  const beforeEnv = () => (pinned ? antesEnv(slug) : pruebaEnv(slug));

  // Both copies, then wait until each answers (or fails).
  const startSandbox = deps.encender ?? encender;
  const startEntrega = deps.encenderEntrega ?? encenderEntrega;
  // PLA-154 (guided test 3): «outside» means the app's own dev server answers on settings.port. After a restart reaped
  // the sandbox copy, Plania's own delivery copy was on that port and was photographed as «antes»: every view IGUAL,
  // and the card blamed Taller. A port one of Plania's copies holds is never outside.
  const ownPort = entregaRead(slug)?.port ?? null;
  const outside = !pinned && !pruebaOf(slug) && ownPort !== settings.port && (await pruebaRead(slug, settings)).phase === "running";
  // PLA-78: a copy whose database carries another muestra's fake rows starts again on a fresh copy, so one
  // delivery's rows never show in another's pictures.
  const want = hashDatos(t.muestra.datos);
  const sbDatos = datosDe(slug, beforeLane);
  if (!outside && sbDatos && sbDatos !== want) await (pinned ? apagarAntes(db, slug) : apagar(db, slug)).catch(() => null);
  // PLA-158 (F-27): one delivery copy per project. When it holds another delivery (the live copy the owner opened for
  // it and left open), the new delivery wins: that copy closes now and the owner can open the live view again. The
  // card says what the pass is doing meanwhile.
  const held = entregaRead(slug);
  if (held?.key && held.key !== t.key) {
    const state = { state: "tomando" as const, attempts, error: null, commit: t.probador?.commit ?? null, for_head: deps.forHead ?? t.probador?.for_head ?? null };
    await setState(db, t, { ...state, waiting: say(PROBADOR_WORDS).closingLive });
    await (deps.apagarEntrega ?? apagarEntrega)(db, slug).catch(() => null);
    await setState(db, t, { ...state, waiting: null });
  }
  // PLA-I74-10: Artist's empty states are photographed on a copy no muestra rows have touched yet.
  const cases = await emptyCases(db, t);
  const enDatos = datosDe(slug, "entrega");
  if (enDatos && (enDatos !== want || cases.length)) await apagarEntrega(db, slug).catch(() => null);
  if (pinned) await (deps.encenderAntes ?? encenderAntes)(db, slug, pinned).catch(() => null);
  else if (!outside) await startSandbox(db, slug, { stills: false }).catch(() => null);
  try {
    // PLA-I99-11: a step on its initiative's one branch is photographed at its own last commit (photoRefsOf).
    await startEntrega(db, slug, { key: t.key, branch: range?.branch || branch, head: despuesAt ?? deps.forHead ?? null, ...(despuesAt ? { at: despuesAt } : {}) });
  } catch (e) {
    return failed(db, p, t, attempts, say(PROBADOR_WORDS).noStart(short(e)), deps, false, lap, true);
  }
  // PLA-I74-7: a slow project's copies get the time its check-up measured (and a minute to install and copy the base).
  const wait = deps.waitMs ?? Math.max(WAIT_MS, (await measuredWaits(db, slug)).ready_ms + 60_000);
  const until = Date.now() + wait;
  // PLA-I87-11: a copy still starting is making progress: it stops itself at each step's own limit (the install's
  // ten minutes, the measured time to answer). A delivery copy that had to install from scratch took six minutes and
  // was called late at four while it was still installing. So past the measured wait, a copy still starting is
  // waited for, up to the install's limit on top.
  const cap = until + (deps.installMs ?? INSTALL_MS);
  const settled = (ph: string | undefined) => ph === "live" || ph === "failed";
  const starting = (ph: string | undefined) => ph === "starting";
  for (;;) {
    const e = entregaRead(slug);
    const s = outside ? "live" : beforeOf()?.phase;
    if (settled(e?.phase) && settled(s)) break;
    if (Date.now() > cap) break;
    if (Date.now() > until && !starting(e?.phase) && !starting(s)) break;
    await sleep(deps.pollMs ?? POLL_MS);
  }
  const e = entregaRead(slug);
  mark("copias");
  // PLA-309: files the app had changed in Plania's own copies, put back before they started, are named on the pass.
  const cleaned = [...new Set([...(e?.reset ?? []), ...((outside ? null : beforeOf())?.reset ?? [])])];
  if (cleaned.length) lap.push(say(PROBADOR_WORDS).cleaned(cleaned.join(", ").slice(0, 200)));
  // PLA-I87-12: a copy that never answered with no error of its own is Plania's (the machine was slow), not the
  // delivery's: the pass is retaken, the ticket stays In review.
  // PLA-308: so is a copy that failed at the machine's level (closed while starting, never answered, no free port):
  // the ticket stays In review and the copy's last lines go on the event and the card.
  if (!e || e.phase !== "live" || !e.port) return failed(db, p, t, attempts, e?.error ?? say(PROBADOR_WORDS).late, deps, false, lap, !e?.error || e.machine === true, e?.detail ?? null);

  // PLA-I74-10: the empty-state cases, before any row is loaded: what the app's migrations and defaults leave.
  let vacios: CaptureSummary | null = null;
  if (cases.length) {
    const capture = deps.capture ?? runCapture;
    const sbLive = !outside && beforeOf()?.phase === "live" && !datosDe(slug, beforeLane);
    const info = beforeInfo();
    const sbPort = beforeOf()?.port;
    if (sbLive && sbPort)
      await capture(db, { project: slug, checkout: info?.worktree ?? e.worktree ?? "", base_url: `http://localhost:${sbPort}`, branch: info?.branch ?? BRANCH, commit: info?.commit ?? undefined, task_key: t.key, views: caseViews(cases), side: "antes", allow_missing: true, actor: ctx().actor, env: beforeEnv() }).catch(() => null);
    vacios = await capture(db, { project: slug, checkout: e.worktree ?? "", base_url: `http://localhost:${e.port}`, branch, commit: e.commit ?? undefined, task_key: t.key, views: caseViews(cases), side: "despues", actor: ctx().actor, env: entregaEnv(slug) }).catch(() => null);
    mark("vacios");
  }

  // PLA-78: the muestra's fake rows, in the delivery's database (a failure goes back to Taller: its SQL is wrong for
  // its own branch) and in the test copy's (a failure there is fine: the rows may need the branch's new columns).
  if (t.muestra.datos) {
    const load = deps.cargarDatos ?? cargarDatos;
    const d = await load(slug, "entrega", t.muestra.datos);
    if (!d.ok) return failed(db, p, t, attempts, say(PROBADOR_WORDS).noDatos(d.error), deps, false, lap);
    if (!outside && beforeOf()?.phase === "live") {
      const a = await load(slug, beforeLane, t.muestra.datos, { bestEffort: true });
      if (!a.ok) console.log(`[probador] ${slug}/${t.key}: antes without the muestra's datos: ${a.error}`);
      else if ("partial" in a && a.partial) console.log(`[probador] ${slug}/${t.key}: antes with the statements that fit sandbox (${a.partial})`);
    }
  }

  // PLA-97 (guided test PLA-86, F-20): the rows the initiative's earlier accepted steps seeded (branch hours, advisors)
  // were gone in every later step's copy. They load after this delivery's own, on both copies.
  for (const sql of await earlierDatos(db, t)) {
    const load = deps.cargarDatos ?? cargarDatos;
    await load(slug, "entrega", sql, { earlier: true }).catch(() => null);
    if (!outside && beforeOf()?.phase === "live") await load(slug, beforeLane, sql, { earlier: true }).catch(() => null);
  }
  mark("datos");
  // PLA-I92-3: a view whose path the copy has to make (a signed link) gets it from its path_command, run in the
  // delivery copy; a command that fails is a failed pass with its reason, never a photo of a guessed path.
  const envFile = (wt: string) => envFileIn(wt, p.settings.maquinas);
  const made = await resolvePaths(t.muestra, e.worktree ?? "", envFile(e.worktree ?? ""), entregaEnv(slug), deps);
  if (!made.ok) return failed(db, p, t, attempts, made.error, deps, false, lap);
  const views = made.views;
  const capture = deps.capture ?? runCapture;
  const actor = ctx().actor;
  // Antes: sandbox. A view that is not there yet is a new screen, not an error.
  const sb = outside ? { port: settings.port, phase: "live" } : beforeOf();
  let antesError: string | null = null;
  let antes: CaptureSummary | null = null;
  const sbInfo = beforeInfo();
  const antesInput = (list: ViewPage[]): CaptureInput => ({ project: slug, checkout: sbInfo?.worktree ?? e.worktree ?? "", base_url: `http://localhost:${sb!.port}`, branch: sbInfo?.branch ?? BRANCH, commit: sbInfo?.commit ?? undefined, task_key: t.key, views: list, side: "antes", allow_missing: true, actor, env: beforeEnv() });
  if (sb?.phase === "live" && sb.port) {
    // PLA-I92-3: the antes copy makes its own path where it can (its database, its code); else the delivery's.
    const sbWt = sbInfo?.worktree ?? null;
    const own = sbWt && !outside ? await resolvePaths(t.muestra, sbWt, envFile(sbWt), beforeEnv(), deps) : null;
    const antesViews = own?.ok ? own.views : views;
    antes = await capture(db, antesInput(antesViews)).catch((err) => ((antesError = say(PROBADOR_WORDS).before(short(err))), null));
  } else antesError = say(PROBADOR_WORDS).noBefore;
  mark("antes");
  // Después: the delivery.
  const despuesInput = (list: ViewPage[]): CaptureInput => ({ project: slug, checkout: e.worktree ?? "", base_url: `http://localhost:${e.port}`, branch, commit: e.commit ?? undefined, task_key: t.key, views: list, side: "despues", actor, env: entregaEnv(slug) });
  // PLA-I105-4: when the builder already photographed every view at both sizes, clean, at this very commit (its
  // looks, src/captures/look.ts), those photos are the after side and the delivery is not photographed again.
  let despues: CaptureSummary | null = await looksAsAfter(db, p, t, views, { commit: e.commit ?? null, branch, base_url: `http://localhost:${e.port}`, actor }).catch((err) => (console.log(`[probador] ${slug}/${t.key}: the builder's photos were not reused: ${short(err)}`), null));
  if (!despues) {
    try {
      despues = await capture(db, despuesInput(views));
    } catch (err) {
      return failed(db, p, t, attempts, say(PROBADOR_WORDS).noShoot(short(err)), deps, false, lap, antesBlind(antes, antesError, sb?.phase === "live"));
    }
  }
  mark("despues");
  // PLA-I82-2 (guided test 4): a copy that was only slow («no answer after 30 s») is not Taller's to fix. The views whose
  // pictures timed out are taken once more, after a warm-up request, with a longer wait; only what still fails counts.
  // A page that showed an error, a wrong page or a missing link is not retried.
  const slowKeys = (s: CaptureSummary | null) => new Set((s?.stills ?? []).filter((x) => x.status === "error" && timedOut(x.error)).map((x) => x.page));
  const slowAfter = slowKeys(despues);
  const slowBefore = slowKeys(antes);
  if (slowAfter.size || slowBefore.size) {
    const nav = { nav_ms: deps.retryNavMs ?? RETRY_NAV_MS, warm: true };
    if (slowBefore.size && antes)
      await capture(db, { ...antesInput(views.filter((v) => slowBefore.has(v.key))), ...nav }).catch((err) => console.log(`[probador] ${slug}/${t.key}: antes retake failed: ${short(err)}`));
    if (slowAfter.size) {
      const again = await capture(db, { ...despuesInput(views.filter((v) => slowAfter.has(v.key))), ...nav }).catch((err) => (console.log(`[probador] ${slug}/${t.key}: retake failed: ${short(err)}`), null));
      if (again) {
        await markDiffs(db, p, t, despues.run_id);
        const kept = despues.stills.filter((x) => !slowAfter.has(x.page));
        const stills = [...kept, ...again.stills];
        const ok = stills.filter((x) => x.status === "ok").length;
        despues = { ...again, ok, failed: stills.length - ok, stills, run_id: again.run_id };
      }
    }
    mark("reintento");
  }
  console.log(`[probador] ${slug}/${t.key}: ${lap.join(", ")}`);
  // PLA-I82-23 (guided test 4): the pass's one probador.pass event carries its verdict and its phases; a pass that
  // fails below no longer logs ok:true first.
  await markDiffs(db, p, t, despues.run_id);
  if (vacios) {
    await markDiffs(db, p, t, vacios.run_id);
    despues = { ...despues, ok: despues.ok + vacios.ok, failed: despues.failed + vacios.failed, stills: [...despues.stills, ...vacios.stills] };
  }
  // PLA-I92-3 (guided test 7): a view that opened the not-found page is a failed pass with its reason, even when other
  // views came out: the owner was shown a «después» of «Página no encontrada» and it became Publicar's thumbnail.
  const lost = despues.stills.find((x) => x.not_found);
  // PLA-I108-4: a route that is not there is the code's failure: the one kind that still sends the step back.
  if (lost) return failed(db, p, t, attempts, say(PROBADOR_WORDS).notFound(lost.error ?? ""), deps, false, lap, false, null, false, true);
  if (despues.ok === 0) {
    // PLA-327: a view whose own photo script found nothing to act on names that step first; it is the delivery's
    // mistake even when «antes» failed the same way (the same field is on both pages), so it never reads as the machine.
    const scripted = despues.stills.find((x) => x.script);
    const why = scripted?.error ?? despues.stills.find((x) => x.error)?.error ?? say(PROBADOR_WORDS).noView;
    const wrongAll = despues.stills.find((x) => x.wrong);
    // PLA-I108-4: the step goes back only when a view's route errored (a 5xx, the framework's error page) and no step
    // of the photo script is to blame; a selector that is not there or a page the account may not open leaves a note.
    const broke = !wrongAll && !scripted && despues.stills.some((x) => codeFailure(x));
    return failed(db, p, t, attempts, wrongAll ? say(PROBADOR_WORDS).wrongPage(wrongAll.error ?? "") : say(PROBADOR_WORDS).noPicture(why), deps, Boolean(wrongAll), lap, !wrongAll && !scripted && !broke && antesBlind(antes, antesError, sb?.phase === "live"), null, !wrongAll && !!scripted, broke);
  }
  const missing = despues.stills.filter((x) => x.status === "error");
  // PLA-I74-10: a wrong page says so first, and the card cannot be accepted until the delivery is photographed right.
  const wrong = despues.stills.find((x) => x.wrong);
  if (wrong) {
    const error = say(PROBADOR_WORDS).wrongPage(wrong.error ?? "");
    await passEvent(db, t, "probador.pass", { ok: false, wrong: true, error: error.slice(0, 300), phases: lap });
    return setState(db, t, { state: "lista", attempts, error, commit: e.commit ?? null, for_head: deps.forHead ?? t.probador?.for_head ?? null, wrong: true });
  }
  const error = [missing.length ? say(PROBADOR_WORDS).someMissing(missing.length, despues.stills.length, missing[0]!.error) : null, antesError].filter(Boolean).join(" · ") || null;
  // PLA-I101-2: every view the same as before, on a step that says it changes the screen (or did not say): the sample
  // never reached the change (35% of photographed deliveries in a week, among them a click on a disabled button). The
  // owner was asked to decide on pictures of nothing. The first such pass goes back to Taller with the views named;
  // a later one goes on without asking, marked so the module review lists it «sin foto del cambio».
  if (!error && t.cambio !== "no_se_ve") {
    const r = await probadorRead(db, slug, t.key);
    // A comparison Plania could not make (a picture it could not read) reads «igual» too: that is not the sample's fault.
    const compared = r ? !(await db.select({ id: captureStills.id }).from(captureStills).where(and(eq(captureStills.taskId, t.id), eq(captureStills.side, "despues"), sql`${captureStills.diff}->>'unreadable' = 'true'`, inArray(captureStills.runId, [despues.run_id, ...(vacios ? [vacios.run_id] : [])]))).limit(1)).length : false;
    if (r && compared && r.vistas.length > 0 && r.vistas.every((v) => v.kind === "igual")) {
      const blanks = (t.probador?.blanks ?? 0) + 1;
      const why = say(PROBADOR_WORDS).allSame(r.vistas.map((v) => v.label));
      const forHead = deps.forHead ?? t.probador?.for_head ?? null;
      // PLA-I108-4: a sample that shows no change is a note on the delivery (sin_foto, listed by the module review),
      // never a reason to send the step back: the builder redelivered the same code and nothing was gained.
      await passEvent(db, t, "probador.pass", { ok: false, blank: blanks, error: why.slice(0, 300), phases: lap, note: true });
      return setState(db, t, { state: "lista", attempts, error: null, commit: e.commit ?? null, for_head: forHead, blanks, sin_foto: true });
    }
  }
  await passEvent(db, t, "probador.pass", { ok: true, phases: lap, ...(error ? { partial: error.slice(0, 300) } : {}) });
  // PLA-I105-3: every view photographed: the visual items that waited for these photos are ticked by them.
  if (!missing.length) {
    const ids = despues.stills.filter((x) => x.status === "ok").map((x) => x.id);
    await settleWaitingPhotos(db, { project: slug, key: t.key, ok: true, still_ids: ids, commit: e.commit ?? null, cite: say(PROBADOR_WORDS).photosProve(ids.length) }, ctx()).catch((err) => console.log(`[probador] ${slug}/${t.key}: waiting visual items not settled: ${short(err)}`));
  }
  return setState(db, t, { state: "lista", attempts, error, commit: e.commit ?? null, for_head: deps.forHead ?? t.probador?.for_head ?? null, ...(missing.some((x) => x.script) ? { script: true } : {}) });
}

/** PLA-I92-3: the env file a copy's commands see (settings.maquinas.env_file, else the first of ENV_FILES there). */
function envFileIn(wt: string, s?: MaquinasSettings): string | null {
  if (!wt) return null;
  return s?.env_file ?? ENV_FILES.find((f) => existsSync(path.join(wt, f))) ?? null;
}

/** PLA-I92-3: the muestra's views, each path_command run in the copy's checkout (with the app's env file and the copy's
 * database) and its last printed line taken as the path. */
export async function resolvePaths(
  m: Muestra,
  wt: string,
  envFile: string | null,
  dbEnv: Record<string, string>,
  deps: Pick<ProbadorDeps, "exec">,
): Promise<{ ok: true; views: ViewPage[] } | { ok: false; error: string }> {
  const w = say(PROBADOR_WORDS);
  const views = viewsOf(m);
  for (const [i, v] of m.vistas.entries()) {
    if (!v.path_command) continue;
    // PLA-I92-3 (review): no checkout folder: cwd "" would run the command in the server's own folder.
    if (!wt.trim()) return { ok: false, error: w.noPathCommand(v.label, w.pathCommandNoFolder) };
    const r = await (deps.exec ?? shellExec)(v.path_command, { cwd: wt, timeoutMs: 60_000, env: copyCommandEnv(wt, envFile, dbEnv) }).catch((e) => ({ code: null, stdout: "", stderr: short(e) }));
    if (r.code !== 0) return { ok: false, error: w.noPathCommand(v.label, w.pathCommandCode(r.code)) };
    const got = r.stdout.trim().split("\n").pop()?.trim() ?? "";
    if (!/^\/[^\s]*$/.test(got) || got.length > 300) return { ok: false, error: w.noPathCommand(v.label, w.pathCommandOutput(got.slice(0, 80))) };
    views[i] = { ...views[i]!, path: got };
  }
  return { ok: true, views };
}

/** PLA-I105-4: two commit names are the same commit: equal when both are whole, else the shorter (7 characters or
 * more) is the start of the longer. */
export function sameSha(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = (a ?? "").trim().toLowerCase();
  const y = (b ?? "").trim().toLowerCase();
  if (x.length < 7 || y.length < 7) return false;
  return x.length === y.length ? x === y : x.length < y.length ? y.startsWith(x) : x.startsWith(y);
}

/** PLA-I105-4: the builder's own photos as the delivery's after side. Only when EVERY view of the muestra, at both
 * sizes the pass uses, has a stored look that is the same photo the pass would take: same ticket, view key, path and
 * size, taken with nothing uncommitted, at the commit being photographed, landed on the page the view declares. Then
 * each is copied as a «despues» row (same file) under one new run id, and the summary a capture would return comes
 * back. Anything else returns null and the pass photographs as always:
 *   - a view with acciones, follow, scroll, estado or path_command (the look may not have run the same script);
 *   - a muestra with datos, or an initiative whose earlier steps loaded rows (the look's copy never had them);
 *   - a still with uncommitted changes, of another commit, pasted from a file (no landed address) or whose file is gone. */
export async function looksAsAfter(
  db: Db,
  p: Project,
  t: Task & { muestra: NonNullable<Task["muestra"]> },
  views: ViewPage[],
  a: { commit: string | null; branch: string; base_url: string; actor: Ctx["actor"] },
): Promise<CaptureSummary | null> {
  const commit = a.commit?.trim() ?? "";
  if (commit.length < 7 || !views.length) return null;
  if (t.muestra.datos?.trim()) return null;
  if (t.muestra.vistas.some((v) => v.acciones?.length || v.follow || v.scroll || v.estado || v.path_command)) return null;
  if (views.some((v) => v.acciones?.length || v.follow || v.scroll)) return null;
  if ((await earlierDatos(db, t)).length) return null;
  const looks = await db
    .select()
    .from(captureStills)
    .where(and(eq(captureStills.taskId, t.id), eq(captureStills.side, "mira"), eq(captureStills.status, "ok"), eq(captureStills.dirty, false)))
    .orderBy(desc(captureStills.takenAt));
  const picked: { v: ViewPage; vp: ViewportName; row: (typeof looks)[number]; png: Buffer }[] = [];
  for (const v of views) {
    const want = landingOf(v);
    for (const vp of VIEWPORT_NAMES) {
      const row = looks.find((r) => r.pageKey === v.key && r.path === v.path && r.viewport === vp && r.width === VIEWPORTS[vp].width && !r.dirty && sameSha(r.commit, commit) && !!r.file && !!r.url && (!want || landsOn(want, r.url)));
      const png = row ? readFile(p.slug, row.file!) : null;
      if (!row || !png) return null;
      picked.push({ v, vp, row, png });
    }
  }
  const runId = randomUUID();
  const stills: CaptureSummary["stills"] = [];
  for (const { v, vp, row, png } of picked) {
    // The store names a file by its content, so the copy points at the look's own file.
    const made = await recordStill(db, p.slug, { projectId: p.id, taskId: t.id, runId, pageKey: v.key, pageLabel: v.label, path: v.path, viewport: vp, width: row.width, height: row.height, commit, branch: a.branch, actor: a.actor, side: "despues", ok: true, png, url: row.url });
    stills.push({ page: v.key, viewport: vp, status: "ok", id: made.id });
  }
  console.log(`[probador] ${p.slug}/${t.key}: the after side is the builder's own ${stills.length} photos of ${commit.slice(0, 7)} (clean, every view and size); the delivery was not photographed again`);
  return { run_id: runId, project: p.slug, task_key: t.key, commit, branch: a.branch, base_url: a.base_url, ok: stills.length, failed: 0, stills };
}

/** PLA-97: the datos of the initiative's earlier accepted steps (Merged, Released or Done), in step order; none for a
 * standalone ticket. PLA-I73-2: a step delivered and still In review counts too, since a stacked step carries its code. */
export async function earlierDatos(db: Db, t: Pick<Task, "id" | "parentId" | "projectId">): Promise<string[]> {
  if (!t.parentId) return [];
  const rows = await db
    .select({ key: tasks.key, phase: tasks.phase, muestra: tasks.muestra })
    .from(tasks)
    .where(and(eq(tasks.projectId, t.projectId), eq(tasks.parentId, t.parentId), ne(tasks.id, t.id), inArray(tasks.status, ["Merged", "Released", "Done", "In review"])));
  return rows
    .filter((r) => !!r.muestra?.datos?.trim())
    .sort((a, b) => (a.phase ?? 999) - (b.phase ?? 999) || a.key.localeCompare(b.key, "en", { numeric: true }))
    .map((r) => r.muestra!.datos!);
}

// The box on each después still against the newest antes of the same view and width.
export async function markDiffs(db: Db, p: Pick<Project, "slug">, t: Pick<Task, "id">, runId: string): Promise<void> {
  const after = await db.select().from(captureStills).where(and(eq(captureStills.runId, runId), eq(captureStills.status, "ok")));
  for (const a of after) {
    const [b] = await db
      .select()
      .from(captureStills)
      .where(and(eq(captureStills.taskId, t.id), eq(captureStills.side, "antes"), eq(captureStills.pageKey, a.pageKey), eq(captureStills.viewport, a.viewport)))
      .orderBy(desc(captureStills.takenAt))
      .limit(1);
    let diff: DiffBox | { nueva: true } | { unreadable: true } | null = null;
    if (b?.missing) diff = { nueva: true };
    else if (b?.status === "ok" && b.file && a.file) {
      const before = readFile(p.slug, b.file);
      const now = readFile(p.slug, a.file);
      const d = before && now ? pngDiff(before, now) : "unreadable";
      diff = d === "unreadable" ? { unreadable: true } : d;
    }
    if (diff) await db.update(captureStills).set({ diff }).where(eq(captureStills.id, a.id));
  }
}

// PLA-I87-19: the «antes» copy (the app without the change) gave no picture either: its capture threw, or every view
// that exists there failed. Then the delivery's empty pass says nothing about the delivery: in a real run both copies
// timed out on the login form while the machine was loaded, and the delivery went back to its builder for a rebuild that
// changed no code. A copy that never started (no antes at all) is not evidence either way.
export function antesBlind(antes: CaptureSummary | null, antesError: string | null, antesRan: boolean): boolean {
  if (!antesRan) return false;
  if (!antes) return !!antesError;
  const there = antes.stills.filter((x) => !x.missing);
  return antes.ok === 0 && there.length > 0 && there.every((x) => x.status === "error");
}

// ours (PLA-I87-12): the failure is Plania's or the machine's (its copy did not start, or never answered): the pass is
// retaken by the sweep and the ticket is never sent back to Taller, which would rebuild a delivery that was fine.
// PLA-I108-4: code: the failure is the delivery's code (a view's route answers not-found or errors). Only that sends
// the step back to its builder, and only once per step; every other failure that is not the machine's leaves its
// reason as a note on the delivery (state lista with the error) and never moves the ticket.
async function failed(db: Db, p: Project, t: Task, attempts: number, error: string, deps: ProbadorDeps, wrong = false, phases?: string[], ours = false, detail: string | null = null, script = false, code = false): Promise<ProbadorState> {
  const n = attempts + 1;
  // PLA-308: the copy's last lines and whose failure it was, kept on the event: before, only memory had them and a
  // copy that closed while starting could not be explained afterwards.
  const tail = detail?.trim() ? detail.slice(-4000) : null;
  // PLA-I101-4: machine is always written now (false: the delivery's own), so an unset flag only means a card saved
  // before PLA-308, read from its error by machineFailure.
  const extra = { ...(tail ? { detail: tail } : {}), machine: ours, ...(script ? { script: true } : {}) };
  // PLA-295: every failed pass leaves a [probador] line with its reason and the first line of its detail (a git or
  // copy error), so server.log explains a card without opening it.
  const first = tail?.split("\n").find((l) => l.trim());
  console.log(`[probador] ${p.slug}/${t.key}: no pictures: ${error.slice(0, 200)}${first ? ` (${first.trim().slice(0, 200)})` : ""}`);
  const goesBack = code && !ours && !(await returnedForCode(db, t));
  await passEvent(db, t, "probador.pass", { ok: false, error: error.slice(0, 300), ...(phases ? { phases } : {}), ...extra, ...(code ? { code: true } : {}), ...(!ours && !goesBack ? { note: true } : {}) });
  // PLA-I108-4: not the machine's and not the code's (or the code's a second time): the note stays, the step does too.
  if (!ours && !goesBack) return setState(db, t, { state: "lista", attempts: n, error, commit: null, ...(wrong ? { wrong: true } : {}), ...extra });
  if (n >= MAX_ATTEMPTS) {
    // Second failure: the owner sees the card with what there is and why the rest is missing.
    return setState(db, t, { state: "lista", attempts: n, error, commit: null, ...(wrong ? { wrong: true } : {}), ...extra });
  }
  const state = await setState(db, t, { state: "fallo", attempts: n, error, commit: null, ...extra });
  if (!ours && deps.returnToTaller !== false && !(await returnToTaller(db, p, t, script ? `${error}. ${say(PROBADOR_WORDS).scriptHint}` : error, code))) {
    // PLA-52: it could not go back to Taller: the owner sees the card with the reason, never a hidden delivery.
    return setState(db, t, { state: "lista", attempts: n, error, commit: null, ...(wrong ? { wrong: true } : {}), ...(script ? { script: true } : {}) });
  }
  return state;
}

// False when the ticket is still In review and could not be sent back.
// The seat whose work this delivery is: the agent of the ticket's newest work run, else the ticket's owner agent.
async function deliveringSeat(db: Db, projectId: string, t: Pick<Task, "key" | "ownerAgent">): Promise<string | null> {
  const [r] = await db
    .select({ agentId: agentRuns.agentId })
    .from(agentRuns)
    .where(and(eq(agentRuns.projectId, projectId), eq(agentRuns.taskKey, t.key), eq(agentRuns.lane, "work"), ne(agentRuns.role, "qa")))
    .orderBy(desc(agentRuns.queuedAt))
    .limit(1);
  return r?.agentId ?? t.ownerAgent ?? null;
}

/** PLA-I108-4: whether this step already went back once for a failure of its code. */
async function returnedForCode(db: Db, t: Pick<Task, "id">): Promise<boolean> {
  const [row] = await db.select({ id: events.id }).from(events).where(and(eq(events.taskId, t.id), eq(events.type, "probador.returned"), sql`${events.payload}->>'code' = 'true'`)).limit(1);
  return !!row;
}

async function returnToTaller(db: Db, p: Project, t0: Task, error: string, code = false): Promise<boolean> {
  const [t] = await db.select().from(tasks).where(eq(tasks.id, t0.id)).limit(1);
  if (!t || t.status !== "In review") return true;
  // PLA-I82-26: a mistake an approved lesson of this seat came from is reported on the lesson and named in the note.
  const broken = await lessonsBrokenBy(db, p, await deliveringSeat(db, p.id, t), t, error).catch(() => []);
  const text = `${say(PROBADOR_WORDS).returned(error)}${broken.length ? say(PROBADOR_WORDS).againstLesson(broken.map((l) => l.text)) : ""}`.slice(0, 2000);
  try {
    await setTask(db, { project: p.slug, key: t.key, status: "Ready", version: t.version, note: text } as never, ctx());
  } catch (e) {
    console.log(`[probador] ${p.slug}/${t.key} could not go back to Taller: ${short(e)}`);
    return false;
  }
  const at = new Date().toISOString();
  await db
    .update(threadMessages)
    .set({ actionState: { action: "cambios", at, result: { ticket: t.key, status: "Ready", text, by: "probador" } } as never })
    .where(
      and(
        isNull(threadMessages.actionState),
        sql`${threadMessages.links} @> ${JSON.stringify([{ kind: "ticket", ref: t.key }])}::jsonb`,
        sql`${threadMessages.threadId} in (select ${threads.id} from ${threads} where ${threads.projectId} = ${p.id})`,
      ),
    );
  await db.insert(events).values({ projectId: p.id, taskId: t.id, taskKey: t.key, type: "probador.returned", actor: ctx().actor, payload: { error, ...(code ? { code: true } : {}) } });
  // PLA-I105-3: the visual items that waited for these photos are plain open items again for the builder.
  await settleWaitingPhotos(db, { project: p.slug, key: t.key, ok: false, cite: error }, ctx()).catch(() => undefined);
  if (t.ownerAgent) {
    const [owner] = await db.select().from(agents).where(eq(agents.id, t.ownerAgent)).limit(1);
    if (owner) await enqueueWake(db, { agent: owner, project: { id: p.id, slug: p.slug }, taskKey: t.key, reason: "Plania could not photograph the delivery: read the note on the ticket" }).catch(() => undefined);
  }
  return true;
}

// ---- PLA-52: the sweep (each heartbeat tick)
// A pass lives in this process only. One an earlier server left «tomando», one that never started, one that failed
// and could not go back to Taller, and pictures of an older commit than the PR head are taken again here, so a
// delivery is never hidden for good. Bounded: a second miss on the same head, or a second failure, opens the card
// with the reason.

const sameCommit = (a: string, b: string) => a.startsWith(b.slice(0, 7)) || b.startsWith(a.slice(0, 7));
const ORPHAN_MS = WAIT_MS + 120_000; // a «tomando» older than a whole pass has nobody behind it
const SETTLE_MS = 120_000;
const sweeping = new Set<Promise<unknown>>();
/** Tests: resolves once every pass the sweep started in this process is done. */
export async function waitForProbador(): Promise<void> {
  while (sweeping.size) await Promise.all([...sweeping]);
}

export type ProbadorSweep = { restarted: number; opened: number };
/** PLA-308: a card left without pictures (lista, no commit) by a failure of the machine's, QUIET_RETRY_MS after it,
 * while the day's retries are under MAX_QUIET_RETRIES. */
// PLA-I101-4: a card saved before PLA-308 has no machine flag, so its machine failure never retried (one waited five
// days). Without the flag, the stored error says it: the copy did not start in time, never answered, closed while
// starting with code 0 or a signal, or found no free port. A copy that closed with another code may be the
// delivery's own crash, and an explicit machine: false is always the delivery's.
const MACHINE_ERROR = /no arranc[oó] a tiempo|did not start in time|no respondi[oó] en \d+ s|did not answer in \d+ s|se cerr[oó] al arrancar \((c[oó]digo 0|se[nñ]al \w+)\)|closed while starting \((code 0|signal \w+)\)|No hay un puerto libre|no free port/i;
export const machineFailure = (s: Pick<ProbadorState, "machine" | "error">): boolean => s.machine === true || (s.machine === undefined && !!s.error && MACHINE_ERROR.test(s.error));

export function quietRetryDue(s: ProbadorState, now: Date, quietMs = QUIET_RETRY_MS): boolean {
  if (s.state !== "lista" || !machineFailure(s) || s.commit || s.wrong) return false;
  if (now.getTime() - Date.parse(s.at) < quietMs) return false;
  const day = now.toISOString().slice(0, 10);
  return !(s.retries?.day === day && s.retries.n >= MAX_QUIET_RETRIES);
}

/** PLA-308: the project's newest check-up (newer than the failure) could not take its photo: the machine is still
 * broken for pictures, so a retake would fail the same way. */
async function checkupPhotoFails(db: Db, projectId: string, since: string): Promise<boolean> {
  const [row] = await db
    .select({ payload: events.payload, at: events.createdAt })
    .from(events)
    .where(and(eq(events.projectId, projectId), eq(events.type, REVISION_EVENT)))
    .orderBy(desc(events.createdAt), desc(events.id))
    .limit(1);
  if (!row || row.at.getTime() < Date.parse(since)) return false;
  const steps = ((row.payload ?? {}) as { steps?: { id?: string; estado?: string }[] }).steps ?? [];
  return steps.some((x) => x.id === "foto" && x.estado === "fallo");
}

export async function sweepProbador(db: Db, now = new Date(), deps: ProbadorDeps & { orphanMs?: number; settleMs?: number; quietMs?: number; force?: boolean } = {}): Promise<ProbadorSweep> {
  const out: ProbadorSweep = { restarted: 0, opened: 0 };
  // Off wherever background work is off (tests, a dev server on the same database), as afterFinish is (warmOn).
  if (!deps.force && (process.env.PLANIA_JOBS === "0" || process.env.PLANIA_WARM_ENTREGA === "0")) return out;
  const rows = await db
    .select({ t: tasks, p: projects })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(and(eq(tasks.status, "In review"), sql`${tasks.muestra} is not null`))
    .orderBy(tasks.statusChangedAt);
  const started = new Set<string>();
  for (const { t, p } of rows) {
    if (!p.settings.capture) continue;
    const s = t.probador;
    // PLA-I108-3: no pass per step of an initiative on one branch; a step delivered before this rule is marked once.
    if (s?.initiative) continue;
    if (await photosOnce(db, t)) {
      await setState(db, t, onceState((await stepRangeOf(db, t.id))?.to ?? null));
      continue;
    }
    const [pr] = await db.select({ head: pullRequests.headSha }).from(pullRequests).where(and(eq(pullRequests.taskId, t.id), eq(pullRequests.state, "open"))).orderBy(desc(pullRequests.updatedAt)).limit(1);
    // PLA-I99-11: a step on its initiative's one branch shares the PR: its pictures follow its own last commit, so a
    // later step's delivery does not retake them.
    const head = (await stepRangeOf(db, t.id))?.to ?? pr?.head ?? null;
    const age = now.getTime() - Date.parse(s?.at ?? (t.statusChangedAt ?? t.createdAt).toISOString());
    const moved = !!head && !!s?.commit && s.state === "lista" && !sameCommit(head, s.commit);
    // PLA-308: a card left without pictures because the machine failed is retaken on its own (quietRetry says when).
    const quiet = !moved && !!s && quietRetryDue(s, now, deps.quietMs ?? QUIET_RETRY_MS);
    const need = !s ? age > (deps.settleMs ?? SETTLE_MS) : s.state === "tomando" ? age > (deps.orphanMs ?? ORPHAN_MS) : s.state === "fallo" ? age > (deps.settleMs ?? SETTLE_MS) : moved || quiet;
    if (!need || probando(p.slug) || started.has(p.slug)) continue;
    if (quiet) {
      // Only while nothing else loads the project, and not while the latest check-up still fails its photo.
      if ((deps.qaBusy ?? qaChecking)(p.slug) || laneBusy(p.slug) || (await checkupPhotoFails(db, p.id, s!.at))) continue;
      const day = now.toISOString().slice(0, 10);
      const n = s!.retries?.day === day ? s!.retries.n : 0;
      // One try per retake (attempts at the last one): a failure goes straight back to the card, never to Taller.
      await setState(db, t, { ...s!, attempts: MAX_ATTEMPTS - 1, retries: { day, n: n + 1 } });
      await db.insert(events).values({ projectId: p.id, taskId: t.id, taskKey: t.key, type: "probador.retry", actor: ctx().actor, payload: { reason: "machine", day, n: n + 1, error: (s!.error ?? "").slice(0, 300) } });
    }
    if (moved && s!.for_head && sameCommit(s!.for_head, head!)) {
      // Asked once for this head already and the copy still shows another commit: show what there is and say so.
      await setState(db, t, { state: "lista", attempts: s!.attempts, error: say(PROBADOR_WORDS).olderCommit(s!.commit!.slice(0, 7)), commit: head, for_head: head });
      out.opened += 1;
      continue;
    }
    started.add(p.slug);
    console.log(`[probador] ${p.slug}/${t.key}: ${!s ? "never started" : s.state === "tomando" ? "left mid-pass by an earlier server" : s.state === "fallo" ? "failed and still In review" : quiet ? "the machine failed the last pass" : "the PR moved"}; taking the pictures again`);
    const job: Promise<unknown> = probar(db, p.slug, t.key, { ...deps, forHead: head, returnToTaller: s?.state === "fallo" || quiet ? false : deps.returnToTaller, ...(quiet ? { blankToTaller: deps.returnToTaller !== false } : {}) })
      .catch((e) => console.log(`[probador] ${p.slug}/${t.key} failed: ${short(e)}`))
      .finally(() => sweeping.delete(job));
    sweeping.add(job);
    out.restarted += 1;
  }
  return out;
}

export type ProbadorGate = { pending: boolean; hold: string | null };

// PLA-42: an error saved before the wording fix may still say sandbox; never on screen.
const onScreen = (e: string) => e.replace(/copia de sandbox/g, "copia de prueba").replace(/\bsandbox\b/g, "copia de prueba");

// Whether a delivery waits for its pictures (pending: the floor shows no card yet) or carries a note about them.
// Only deliveries with a muestra on a project Plania photographs; everything else is unchanged.
export function probadorGate(p: Project | null, t: Task | null, head: string | null): ProbadorGate {
  if (!p?.settings.capture || !t?.muestra) return { pending: false, hold: null };
  const s = t.probador;
  // PLA-I108-3: its before and after come with its initiative: nothing waits for a pass of its own.
  if (s?.initiative) return { pending: false, hold: null };
  // PLA-I2-4: no pictures can come on a system without Chrome or a test copy, so the card never waits for them.
  // A saved error still wins: the owner reads what happened, not only what this machine lacks.
  if (!supported("stills") || !supported("test_copy")) return { pending: false, hold: s?.error ? say(PROBADOR_WORDS).missing(onScreen(s.error)) : say(PROBADOR_WORDS).unavailable(say(SISTEMA).unavailable.toLowerCase()) };
  if (!s || s.state === "tomando" || s.state === "fallo") return { pending: true, hold: null };
  if (head && s.commit && !head.startsWith(s.commit.slice(0, 7)) && !s.commit.startsWith(head.slice(0, 7))) return { pending: true, hold: null };
  // PLA-I74-10: a wrong page holds with its own reason (already in the owner's words).
  if (s.wrong && s.error) return { pending: false, hold: onScreen(s.error) };
  return { pending: false, hold: s.error ? say(PROBADOR_WORDS).missing(onScreen(s.error)) : null };
}

// ---- The read El Probador draws (GET /api/projects/:slug/probador/:key)

export type ParShot = { id: string; image_url: string; width: number; height: number | null; taken_at: string } | null;
export type ParSide = { still: ParShot; error: string | null; missing: boolean };
export type ParVista = {
  key: string;
  label: string;
  path: string;
  estado: string | null;
  // PLA-76: «error» when the delivery's page showed a crash (framework overlay, 5xx) instead of the screen.
  kind: "nueva" | "cambio" | "igual" | "sin_antes" | "error";
} & Record<ViewportName, { antes: ParSide; despues: ParSide; diff: DiffBox | null }>;
// PLA-I105-4: a photo the builder took of its own copy while building (a look), the newest per view and size.
// current: taken with nothing uncommitted, at the step's last commit (when that commit is known).
export type MiraFoto = { id: string; key: string; label: string; path: string; viewport: string; image_url: string; width: number | null; height: number | null; part: { x: number; y: number; w: number; h: number } | null; commit: string | null; dirty: boolean; taken_at: string; current: boolean };
export type ProbadorRead = {
  key: string;
  muestra: Muestra | null;
  state: ProbadorState | null;
  vistas: ParVista[];
  entrega: ReturnType<typeof entregaRead>;
  preguntas: QA[]; // PLA-I52-6
  // PLA-I105-4: whether the step's own commits touch the screen (the stored kind of change, else its diff read from
  // the repo on this machine); null when nobody can tell. The step's page never says «no screen» on a guess.
  toca_pantalla: boolean | null;
  mira: MiraFoto[];
};

// ---- PLA-I105-4: does the step touch the screen, and where does its branch end

export type ProbadorReadDeps = { git?: GitFn; env?: NodeJS.ProcessEnv; now?: () => number; timeoutMs?: number };
type StepGit = { head: string | null; files: string[] | null };
// One answer per (step, last known commit): a page that polls does not run git again. An answer for a known commit
// with a diff that could be read stays; anything else (no commit recorded yet, an unreadable diff) is asked again
// after UNSURE_MS, since the builder may have committed since.
const stepGit = new Map<string, { v: StepGit; until: number }>();
const UNSURE_MS = 60_000;
const STEP_GIT_MAX = 500;
const STEP_GIT_TIMEOUT_MS = 5_000;

/** The step's last commit and the files its own commits change, read from the project's repo on this machine without
 * the network (the refs as they are: the run's worktree shares them, and a push updates origin's). Never throws. */
async function stepGitOf(db: Db, p: Project, t: Task, known: string | null, deps: ProbadorReadDeps): Promise<StepGit> {
  const now = (deps.now ?? Date.now)();
  const id = `${t.id}:${known ?? ""}`;
  const had = stepGit.get(id);
  if (had && had.until > now) return had.v;
  const work = async (): Promise<StepGit> => {
    const branch = (t.branch || t.workspace?.branch || "").trim();
    const repo = repoPathOf(p.slug, p.settings ?? null, deps.env);
    if (!branch || !existsSync(repo)) return { head: known, files: null };
    const real = deps.git ?? defaultGit;
    // changedFiles fetches first; a page read never waits on the network.
    const git: GitFn = (args, cwd) => (args[0] === "fetch" ? Promise.resolve({ code: 0, stdout: "", stderr: "" }) : real(args, cwd));
    const rev = async (ref: string) => {
      const r = await git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], repo).catch(() => null);
      const sha = r && r.code === 0 ? r.stdout.trim() : "";
      return /^[0-9a-f]{40}$/.test(sha) ? sha : null;
    };
    const head = known ?? (await rev(`refs/heads/${branch}`)) ?? (await rev(`refs/remotes/origin/${branch}`));
    let base = p.settings?.release?.from ?? "main";
    if (t.parentId) {
      const [parent] = await db.select({ base: tasks.baseBranch }).from(tasks).where(eq(tasks.id, t.parentId)).limit(1);
      if (parent?.base) base = parent.base;
    }
    // The step's own range, as finish reads it (muestraCheck): on an initiative's one branch, from where the last
    // delivery on it ended to this step's last commit; else the whole branch against its base.
    const range = await stepRangeOf(db, t.id);
    const one = range ? null : t.parentId ? await oneBranchOf(db, t.id) : null;
    const from = range ? (range.from ?? base) : one ? ((await branchEndOf(db, one.initiativeId)) ?? base) : base;
    const to = range ? range.to : one ? (head ?? one.branch) : branch;
    return { head, files: await changedFiles(git, repo, from, to) };
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<StepGit>((res) => {
    timer = setTimeout(() => res({ head: known, files: null }), deps.timeoutMs ?? STEP_GIT_TIMEOUT_MS);
  });
  const v = await Promise.race([work().catch((): StepGit => ({ head: known, files: null })), late]);
  clearTimeout(timer);
  if (stepGit.size >= STEP_GIT_MAX) stepGit.clear();
  stepGit.set(id, { v, until: known && v.files ? Number.POSITIVE_INFINITY : now + UNSURE_MS });
  return v;
}

/** The step's last commit as Plania's own records know it: the range finish wrote, else its open pull request's head. */
async function knownHead(db: Db, t: Task): Promise<string | null> {
  const to = (await stepRangeOf(db, t.id))?.to;
  if (to) return to;
  const [pr] = await db.select({ head: pullRequests.headSha }).from(pullRequests).where(and(eq(pullRequests.taskId, t.id), eq(pullRequests.state, "open"))).orderBy(desc(pullRequests.updatedAt)).limit(1);
  return pr?.head ?? null;
}

const VP_ORDER = (vp: string) => (vp === "desktop" ? 0 : vp === "phone" ? 1 : 2);

// PLA-76: the después page crashed (the framework's error overlay, read by run.ts, or a 5xx), as opposed to a picture
// that did not come out for another reason (the login, a missing link).
// PLA-I2-10: run.ts writes these in the install's language (RUN_WORDS crash and answered); both are read, so a
// still taken before a language change still counts.
export const crashed = (error: string | null): boolean => !!error && /muestra un error: |respondió 5\d\d\b|shows an error: |answered 5\d\d\b/.test(error);

export async function probadorRead(db: Db, slug: string, key: string, deps: ProbadorReadDeps = {}): Promise<ProbadorRead | null> {
  const got = await load(db, slug, key);
  if (!got) return null;
  const { t } = got;
  // PLA-I105-4: the builder's looks, and whether the step touches the screen. Git is read only when the stored kind
  // of change does not say, or when photos need the step's last commit and no record has it.
  const lookRows = await db
    .select()
    .from(captureStills)
    .where(and(eq(captureStills.taskId, t.id), eq(captureStills.side, "mira"), eq(captureStills.status, "ok")))
    .orderBy(desc(captureStills.takenAt))
    .catch(() => []);
  let toca: boolean | null = t.cambio ? t.cambio === "se_ve" : null;
  let head: string | null = null;
  try {
    head = await knownHead(db, t);
    if (toca === null || (!head && lookRows.length)) {
      const g = await stepGitOf(db, got.p, t, head, deps);
      head = g.head;
      if (toca === null && g.files) toca = uiFiles(g.files, got.p.settings?.capture?.ui_globs ?? DEFAULT_UI_GLOBS).length > 0;
    }
  } catch {
    // unknown stays unknown
  }
  // PLA-I109-1: after a join the step's head is the commit the join made on the initiative's branch; a clean look of
  // the step's own commit is current for it.
  const own = head ? await ownCommitOf(db, t.id, head).catch(() => null) : null;
  const isCurrent = (commit: string | null) => !head || sameSha(commit, head) || (!!own && sameSha(commit, own));
  const seen = new Set<string>();
  const mira: MiraFoto[] = lookRows
    .filter((r) => {
      const id = `${r.pageKey}\n${r.viewport}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .map((r) => ({ id: r.id, key: r.pageKey, label: r.pageLabel, path: r.path, viewport: r.viewport, image_url: imageUrl(slug, r.id), width: r.width, height: r.height, part: r.part ?? null, commit: r.commit, dirty: r.dirty, taken_at: r.takenAt.toISOString(), current: !r.dirty && isCurrent(r.commit) }))
    .sort((a, b) => a.key.localeCompare(b.key, "en") || VP_ORDER(a.viewport) - VP_ORDER(b.viewport) || a.viewport.localeCompare(b.viewport, "en"));
  const m = t.muestra ?? null;
  // PLA-I74-10: the empty-state cases show after the muestra's own views.
  const all = m ? [...m.vistas, ...(await emptyCases(db, t))] : [];
  const rows = m
    ? await db
        .select()
        .from(captureStills)
        .where(and(eq(captureStills.taskId, t.id), inArray(captureStills.side, ["antes", "despues"])))
        .orderBy(desc(captureStills.takenAt))
    : [];
  const pick = (vista: string, vp: ViewportName, side: "antes" | "despues") => rows.find((r) => r.pageKey === vista && r.viewport === vp && r.side === side) ?? null;
  const sideOf = (r: (typeof rows)[number] | null): ParSide => ({
    still: r && r.status === "ok" ? { id: r.id, image_url: imageUrl(slug, r.id), width: r.width, height: r.height, taken_at: r.takenAt.toISOString() } : null,
    error: r && r.status === "error" && !r.missing ? r.error : null,
    missing: Boolean(r?.missing),
  });
  const vistas: ParVista[] = all.map((v) => {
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
    return { key: v.key, label: v.label, path: v.path, estado: v.estado ?? null, kind, ...per };
  });
  return { key: t.key, muestra: m, state: t.probador ?? null, vistas, entrega: entregaRead(slug), preguntas: await preguntasOf(db, got.p, t), toca_pantalla: toca, mira };
}

// PLA-I52-7: the release card's reel. PLA-I109-2: for each ticket the release ships that changes the screen, its
// builder's newest clean photo of the change at desktop width, with the part that changed, so publishing to production
// also shows what users will see. A ticket that changes no screen has no picture.
export type ReelItem = { key: string; title: string; label: string; kind: "nueva" | "cambio"; image_url: string; part?: { x: number; y: number; w: number; h: number } | null; width?: number | null; height?: number | null };
export async function releaseReel(db: Db, projectId: string, slug: string, tickets: { key: string; title: string }[]): Promise<ReelItem[]> {
  const out: ReelItem[] = [];
  for (const tk of tickets.slice(0, 20)) {
    const [t] = await db.select({ id: tasks.id, cambio: tasks.cambio, muestra: tasks.muestra, seVe: tasks.seVe }).from(tasks).where(and(eq(tasks.projectId, projectId), eq(tasks.key, tk.key))).limit(1);
    if (!t?.muestra || t.seVe === false || t.cambio === "no_se_ve") continue;
    const rows = await db
      .select()
      .from(captureStills)
      .where(and(eq(captureStills.taskId, t.id), eq(captureStills.viewport, "desktop"), eq(captureStills.side, "mira"), eq(captureStills.status, "ok"), eq(captureStills.dirty, false)))
      .orderBy(desc(captureStills.takenAt));
    for (const v of t.muestra.vistas) {
      const d = rows.find((r) => r.pageKey === v.key || r.path === v.path);
      if (!d) continue;
      out.push({ key: tk.key, title: tk.title, label: v.label, kind: "cambio", image_url: imageUrl(slug, d.id), part: d.part ?? null, width: d.width, height: d.height });
      break;
    }
  }
  return out;
}

export function assertKey(key: string): string {
  if (!/^[A-Z][A-Z0-9]*-[A-Z0-9-]+$/.test(key)) throw new ToolError("INVALID_FILTER", { field: "key" });
  return key;
}
