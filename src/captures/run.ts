// PLA-I46-6: one capture run. Given a checkout whose app is already running (settings.capture.port), take a
// still of each page at 1440 and at 390 with headless Chrome and keep them in Plania (src/captures/store.ts),
// tied to the ticket or delivery when there is one, with the commit and the time. Nothing is written to the
// checkout. A page that fails gets an error row; its last good still stays and the read shows both.
import { spawn } from "node:child_process";
import path from "node:path";
import { killTree, shellCommand } from "../lib/proc-tree.js";
import { randomBytes, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { projects, tasks, type Actor } from "../db/schema.js";
import { ToolError } from "../mcp/errors.js";
import { until } from "./camara/esperar.js";
import { FIXED_JS, MAX_TALL, UNROLL_JS } from "./camara/entera.js";
import { ownerOf, type FailureReason } from "./reasons.js";
import { launchCamera } from "./camara/playwright.js";
import { CameraFailure, READY_TIMEOUT_MS, type Browser, type BrowserPage, type LaunchBrowser, type Nav, type Proof, type SavedCookie, type Waiting } from "./camara/tipos.js";
import { accountOf, baseUrl, landingOf, landsOn, VIEWPORT_NAMES, VIEWPORTS, viewportsOf, type CapturePage, type CaptureSettings } from "./settings.js";
import { prune, recordStill } from "./store.js";
import { notFoundOf, notFoundUnder, PAGE_HEADS_SCRIPT, pageSaysNotFound, type PageHeads } from "./not-found.js";
import { DEFAULT_WAITS, measuredWaits } from "./waits.js";
import { runEnv } from "../runner/run-env.js";
import { defineWords, say } from "../words.js";

// PLA-I2-10: why a still did not come out, in the install's language; the Spanish is unchanged. crashed() in
// src/captures/probador.ts reads `crash` and `answered` back in both languages: keep them in step.
export const RUN_WORDS = defineWords({
  es: {
    noFields: (page: string, user: string, pass: string) => `La página ${page} no tiene los campos ${user} y ${pass}`,
    noForm: (page: string) => `Los campos de ${page} no están en un formulario`,
    noLogin: (user: string, page: string) => `No se pudo entrar con ${user} (seguía en ${page})`,
    // PLA-I92-3: probador.ts notFound() reads this back.
    notFound: (path: string, what: string) => `${path} muestra la página de «no encontrada» (${what}): esa ruta no existe en la copia`,
    answered: (path: string, status: number) => `${path} respondió ${status}`,
    // PLA-383, PLA-I125-2: what: the kinds of thing it was still missing (src/captures/camara/lista.ts).
    stillLoading: (path: string, what: string) => `${path} seguía cargando cuando tocaba tomar la foto${what ? ` (faltaba: ${what})` : ""}`,
    waiting: {
      page: "que terminara de abrir",
      network: "una respuesta del servidor",
      fonts: "las letras",
      image: "una imagen",
      busy: "una parte que avisa que está ocupada",
      transition: "el paso de una pantalla a otra",
      moving: "que dejara de moverse",
    } as Record<Waiting["kind"], string>,
    blank: (error: string) => `la pantalla quedó en blanco (${error})`,
    asksLogin: (path: string) => `${path} pidió entrar`,
    loginAgain: (path: string) => `${path} pidió entrar otra vez`,
    noMatch: (path: string, follow: string) => `En ${path} no hay nada que coincida con ${follow}`,
    leaves: (follow: string) => `${follow} lleva fuera de la copia de prueba`,
    noClick: (path: string, click: string) => `En ${path} no encontré «${click}»`,
    // PLA-I101-2
    disabledClick: (path: string, click: string) => `En ${path}, «${click}» está desactivado: falta un paso antes de pulsarlo`,
    noFill: (path: string, fill: string) => `En ${path} no hay ${fill}`,
    noScroll: (path: string, target: string) => `En ${path} no está ${target} para bajar hasta ahí`,
    noOption: (path: string, fill: string, value: string) => `En ${path}, ${fill} no tiene la opción «${value}»`,
    crash: (path: string, crash: string) => `${path} muestra un error: ${crash}`,
    noUserCode: (code: number | null) => `No se pudo preparar el usuario de prueba (código ${code})`,
    copyAnswered: (status: number, base: string) => `La copia de prueba respondió ${status} en ${base}`,
    copyDown: (base: string) => `La copia de prueba no responde en ${base}`,
    noChrome: (why: string) => `No se pudo abrir Chrome: ${why}`,
    code: (code: number | null) => `código ${code}`,
    noUser: (why: string) => `No se pudo preparar el usuario de prueba: ${why}`,
    ownDatabase: "Para entrar hace falta una copia con su propia base: en la base de la app no se cambia ninguna contraseña",
    noSignIn: (why: string) => `No se pudo entrar: ${why}`,
    // PLA-346: src/captures/access.ts reads both back (a failure of the machine, never of the account).
    tooMany: (user: string) => `No se pudo entrar con ${user}: la app respondió que hubo demasiados intentos de entrar (429); espera unos minutos y vuelve a mirar`,
    signedBefore: (error: string) => `${error}. Esta cuenta ya había entrado en esta copia: es un fallo de la máquina, no de tu cambio`,
    // PLA-I108-4
    noAccount: (as: string) => `El proyecto no tiene una cuenta de prueba «${as}»`,
    noSeed: (as: string, why: string) => `No se pudo preparar la cuenta de prueba «${as}»: ${why}`,
    noPages: "El proyecto no tiene páginas para fotografiar",
    // PLA-I74-10: crashed() and wrongPage() in probador.ts read this back.
    wrongPage: (label: string, at: string, want: string) => `Foto equivocada: «${label}» salió en ${at} y debía salir en ${want}`,
  },
  en: {
    noFields: (page: string, user: string, pass: string) => `The page ${page} has no ${user} and ${pass} fields`,
    noForm: (page: string) => `The fields on ${page} are not in a form`,
    noLogin: (user: string, page: string) => `Could not sign in as ${user} (still on ${page})`,
    notFound: (path: string, what: string) => `${path} shows the «not found» page (${what}): that path does not exist in the copy`,
    answered: (path: string, status: number) => `${path} answered ${status}`,
    stillLoading: (path: string, what: string) => `${path} was still loading when it was time for the photo${what ? ` (missing: ${what})` : ""}`,
    waiting: {
      page: "for it to finish opening",
      network: "an answer from the server",
      fonts: "its fonts",
      image: "an image",
      busy: "a part that says it is busy",
      transition: "the change from one screen to another",
      moving: "for it to stop moving",
    } as Record<Waiting["kind"], string>,
    blank: (error: string) => `the screen came out blank (${error})`,
    asksLogin: (path: string) => `${path} asked to sign in`,
    loginAgain: (path: string) => `${path} asked to sign in again`,
    noMatch: (path: string, follow: string) => `On ${path} nothing matches ${follow}`,
    leaves: (follow: string) => `${follow} leads outside the test copy`,
    noClick: (path: string, click: string) => `On ${path} I did not find «${click}»`,
    disabledClick: (path: string, click: string) => `On ${path}, «${click}» is disabled: a step is missing before pressing it`,
    noFill: (path: string, fill: string) => `On ${path} there is no ${fill}`,
    noScroll: (path: string, target: string) => `On ${path} there is no ${target} to scroll to`,
    noOption: (path: string, fill: string, value: string) => `On ${path}, ${fill} has no option «${value}»`,
    crash: (path: string, crash: string) => `${path} shows an error: ${crash}`,
    noUserCode: (code: number | null) => `Could not prepare the test user (code ${code})`,
    copyAnswered: (status: number, base: string) => `The test copy answered ${status} at ${base}`,
    copyDown: (base: string) => `The test copy does not answer at ${base}`,
    noChrome: (why: string) => `Could not open Chrome: ${why}`,
    code: (code: number | null) => `code ${code}`,
    noUser: (why: string) => `Could not prepare the test user: ${why}`,
    ownDatabase: "Signing in needs a copy with its own database: no password is changed in the app's",
    noSignIn: (why: string) => `Could not sign in: ${why}`,
    tooMany: (user: string) => `Could not sign in as ${user}: the app answered that there were too many sign-in attempts (429); wait a few minutes and look again`,
    signedBefore: (error: string) => `${error}. This account had signed in on this copy before: a failure of the machine, not of your change`,
    noAccount: (as: string) => `The project has no test account «${as}»`,
    noSeed: (as: string, why: string) => `Could not prepare the test account «${as}»: ${why}`,
    noPages: "The project has no pages to photograph",
    wrongPage: (label: string, at: string, want: string) => `Wrong picture: «${label}» landed on ${at} and should have been on ${want}`,
  },
});

export type Exec = (
  command: string,
  opts: { cwd: string; stdin?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv },
) => Promise<{ code: number | null; stdout: string; stderr: string }>;

// What a command run in the app's checkout inherits: the shell basics only. Plania's own environment
// (DATABASE_URL, tokens, secrets) never reaches the app: its tools read their own .env.local, and Node's
// --env-file does not override a variable that is already set.
// PLA-I2-13: the same allow-list as a run (src/runner/run-env.ts), without Claude's variables: an app needs no
// Claude sign-in. extra (PORT, a test copy's own database URL) goes in as given.
// PLA-319: what tells an app it runs under an AI agent. Next.js >= 16.4 (@vercel/detect-agent) writes a managed block
// into the app's AGENTS.md on every `next dev` when one of these is set; Plania inherits CLAUDECODE from the session
// that started it, so its own copies came out dirty (PLA-309) and the block landed in product repos. Plania's app
// processes are not agents: none of these reach them.
export const AGENT_DETECTION_VARS = [
  "AI_AGENT",
  "ANTIGRAVITY_AGENT",
  "AUGMENT_AGENT",
  "CLAUDECODE",
  "CLAUDE_CODE",
  "CLAUDE_CODE_IS_COWORK",
  "CODEX_CI",
  "CODEX_SANDBOX",
  "CODEX_THREAD_ID",
  "COPILOT_ALLOW_ALL",
  "COPILOT_GITHUB_TOKEN",
  "COPILOT_MODEL",
  "CURSOR_AGENT",
  "CURSOR_EXTENSION_HOST_ROLE",
  "CURSOR_TRACE_ID",
  "GEMINI_CLI",
  "OPENCODE_CLIENT",
  "REPL_ID",
] as const;

export function checkoutEnv(extra: Record<string, string> = {}, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env = runEnv(base, { claude: false });
  for (const k of AGENT_DETECTION_VARS) delete env[k];
  env.PATH = toolPath(base.PATH, process.execPath);
  return { ...env, ...extra };
}

// PLA-39: under launchd Plania's PATH is the bare system one, so npm and node are not found. The running node's own
// folder (where npm lives for nvm and Homebrew) and the usual tool folders go first; what PATH had stays, once each.
export const TOOL_DIRS = ["/opt/homebrew/bin", "/usr/local/bin"];
// PLA-I2-4: joined with the system's separator (path.delimiter).
export function toolPath(current: string | undefined, execPath: string, sep: string = path.delimiter): string {
  const parts = [path.dirname(execPath), ...TOOL_DIRS, ...(current ?? "").split(sep)].filter(Boolean);
  return [...new Set(parts)].join(sep);
}

export type CaptureDeps = {
  launch?: LaunchBrowser;
  exec?: Exec;
  password?: () => string;
  fetch?: typeof fetch;
  loginWaitMs?: number;
  /** PLA-383: how long a page may take to be ready for its photo. */
  loadWaitMs?: number;
  formWaitMs?: number; // PLA-I74-7
  // PLA-I108-10: browsers a caller keeps between captures of the same copy (a builder's looks). One per slot: «anon»
  // for the pages without a session, «as:<role>» for each test account («as:» is the session's own user). A browser
  // from here is never closed by the capture, and a slot named in signed is already signed in: no password is set and
  // no login form is filled again.
  kept?: KeptBrowsers;
  /** PLA-I125-3: called with the page still open, right after its good photo is stored: the verdict reads it there. */
  onPage?: (at: { page: BrowserPage; view: ViewPage; viewport: string; still: string }) => Promise<void>;
};
// PLA-346: state is each slot's signed-in cookies, kept by the copy: a browser opened anew for the slot gets them
// instead of a sign-in. ever names the slots that signed in on this copy at some point.
export type KeptBrowsers = { browser(slot: string, launch: LaunchBrowser): Promise<Awaited<ReturnType<LaunchBrowser>>>; signed: Set<string>; state?: Map<string, SavedCookie[]>; ever?: Set<string> };

export type CaptureInput = {
  project: string;
  checkout: string; // where password_command runs and the commit is read; never written
  base_url?: string; // default http://localhost:<settings.capture.port>
  commit?: string;
  branch?: string;
  task_key?: string;
  pages?: string[]; // page keys; default every page
  // PLA-I52-3: El Probador. The delivery's own views (its muestra) instead of the project's pages, which side of
  // the pair this run is, and whether a path that is not there yet (404) is a new screen rather than an error.
  views?: ViewPage[];
  // PLA-I105-1: mira is a builder's own look at its worktree while it builds (src/captures/look.ts).
  side?: "mira"; // PLA-I109-4: a builder's look; the old before/after sides are written by nothing
  // Names from viewportsOf(settings): the built-in two by default; a look also asks for the project's own.
  viewports?: string[];
  // PLA-I105-1: the checkout had uncommitted changes when the photo was taken (a look), so it is not the commit's photo.
  dirty?: boolean;
  actor: Actor;
  // PLA-75: extra variables for commands run in the checkout (the delivery copy's own database URL).
  env?: Record<string, string>;
  // PLA-I82-2 (guided test 4): a retake on a slow copy. nav_ms is how long each page may take to load (default 30 s);
  // warm asks every page once (and the login) before Chrome opens, so a dev server compiles them first.
  nav_ms?: number;
  warm?: boolean;
  // The sizes are photographed side by side, each in a window of its own, instead of one after another: most of a photo's
  // time is waiting for the page to be quiet. A capture whose views act on the app (acciones) or that reads each page
  // (deps.onPage) still goes one size at a time: there the order matters.
  together?: boolean;
};

// A muestra's view as a page to shoot: the page fields plus what to do on it before the still.
// PLA-I82-4: scroll, a CSS selector of the part to bring into view before the photo.
// PLA-I92-3 (review): empty_ok: the view shows a state on purpose (a muestra view with estado, an empty-state still),
// so its words for an empty list are never read as the not-found page. The app's own not-found page still is, unless
// that is the state the view shows (PLA-I125-7, notFoundUnder).
// PLA-I114-5: not_found_heading: a short first heading that says not-found also fails the photo (the Mapa's photos).
// PLA-383: must_load: kept for the callers that send it; since PLA-I125-2 no page still loading is photographed.
export type ViewPage = CapturePage & { acciones?: ({ click: string } | { fill: string; value: string })[]; scroll?: string; empty_ok?: boolean; not_found_heading?: boolean; must_load?: boolean; estado?: string };
// PLA-327: a step of the delivery's own photo script (follow, acciones, scroll) found nothing to act on. That is the
// muestra's mistake, not the machine's: probador.ts sends it back to the builder even when «antes» failed the same way.
class ScriptStep extends CameraFailure {
  constructor(message: string) {
    super("change_broke_page", message);
  }
}

// PLA-327: «input[type=text]» misses <input> written with no type, which is a text box all the same (a real delivery's
// name field). A fill that names [type=text] also tries the same selector with no type attribute.
const TYPE_TEXT = /\[type=(["']?)text\1\]/gi;
export function fillFallback(selector: string): string | null {
  if (!TYPE_TEXT.test(selector)) return null;
  TYPE_TEXT.lastIndex = 0;
  return selector.replace(TYPE_TEXT, ":not([type])");
}
// PLA-I92-3: the view opened the app's not-found page (a 404, or a 200 that shows it): a failed photo, never a pass.
class NotFound extends CameraFailure {
  constructor(message: string) {
    super("page_not_found", message);
  }
}
// PLA-346: a view behind the session landed on the login page.
class LoginAgain extends CameraFailure {
  constructor(message: string) {
    super("login_required", message);
  }
}
/** A session the app no longer knows (401) is signed in once more; an account without the right (403) is not. */
const refusedLogin = (pg: ViewPage, message: string, again: boolean): CameraFailure => (pg.session && again ? new LoginAgain(message) : new CameraFailure("login_required", message));
// PLA-I74-10: the photo was of another page than the one the view declares.
class WrongPage extends CameraFailure {
  constructor(
    message: string,
    readonly at: string,
    reason: FailureReason = "wrong_address",
  ) {
    super(reason, message);
  }
}
// PLA-I125-2: a failure nobody named is the camera's: it is never put on whoever made the change.
const reasonOf = (e: unknown): FailureReason => (e instanceof CameraFailure ? e.reason : "camera_crashed");

// PLA-I114-7: url: where a wrong photo landed.
// PLA-I115-1: links: the paths a good photo's page links to.
// PLA-I125-2: reason: why there is no photo; proof: what the browser saw (address, status, errors), photo or not.
export type CaptureOutcome = { page: string; viewport: string; status: "ok" | "error"; id: string; error?: string; wrong?: boolean; url?: string; not_found?: boolean; script?: boolean; unread?: string; links?: string[]; reason?: FailureReason; owner?: ReturnType<typeof ownerOf>; proof?: Proof };
export type CaptureSummary = {
  run_id: string;
  project: string;
  task_key: string | null;
  commit: string | null;
  branch: string | null;
  base_url: string;
  ok: number;
  failed: number;
  stills: CaptureOutcome[];
};

// PLA-168: a dev server compiles the login and its auth route on first use; on a copy that just started that took
// longer than 15 s and the pass gave up on a correct password. Wait longer, and try once more before giving up.
// PLA-I74-7: today's value; runCapture waits twice the last check-up's cold start instead (src/captures/waits.ts).
const LOGIN_WAIT_MS: number = DEFAULT_WAITS.login_ms;

// sh -c in the checkout, with stdin, killed after timeoutMs.
// PLA-I2-19 (audit B5): cmd.exe on Windows, and the timeout stops the whole tree there (taskkill /T): killing cmd.exe
// alone would leave the command running.
export const shellExec: Exec = (command, { cwd, stdin, timeoutMs = 120_000, env }) =>
  new Promise((resolve) => {
    const e = env ?? checkoutEnv();
    const sh = shellCommand(command, process.platform, e);
    const child = spawn(sh.file, sh.args, { ...sh.options, cwd, env: e, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => (process.platform === "win32" && child.pid ? killTree(child.pid, "SIGKILL") : child.kill("SIGKILL")), timeoutMs);
    child.stdout.on("data", (d) => (stdout += String(d)));
    child.stderr.on("data", (d) => (stderr += String(d)));
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: null, stdout, stderr: stderr + e.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    // PLA-I2-19: a command that exits without reading its stdin closes the pipe first; on Linux the write then fails
    // with EPIPE, which must not escape as an uncaught error. The exit code still says how the command ended.
    child.stdin.on("error", () => undefined);
    child.stdin.end(stdin ?? "");
  });

const short = (e: unknown) => (e instanceof Error ? e.message : String(e)).split("\n")[0]!.slice(0, 300);

async function gitLine(exec: Exec, cwd: string, args: string): Promise<string | null> {
  const r = await exec(`git ${args}`, { cwd, timeoutMs: 10_000 });
  const line = r.stdout.trim();
  return r.code === 0 && line ? line : null;
}

// Logs in on the page with the test user and the password just set. Returns null or what went wrong.
// PLA-166 (guided test 2026-11-22): on a React login (Next.js app router, onSubmit + signIn) the fields were filled
// and requestSubmit()ed as soon as goto resolved, before React attached to the form: the submit never reached the
// app and the page stayed on the login. The form is live once the page is complete and, on a React page, the password
// field carries React's props. A page without React is live on load. Waits at most FORM_WAIT_MS, then fills anyway.
export const FORM_WAIT_MS: number = DEFAULT_WAITS.form_ms;
export const formReadyScript = (passwordField: string) => `(() => { /* __planiaFormReady */
  if (document.readyState !== 'complete') return false;
  const pass = document.querySelector('input[name=' + ${JSON.stringify(JSON.stringify(passwordField))} + ']');
  if (!pass) return false;
  const react = !!(window.__next_f || window.__NEXT_DATA__ || window.next || document.querySelector('[data-reactroot]'));
  return !react || Object.keys(pass).some((k) => k.startsWith('__react'));
})()`;

export async function logIn(page: BrowserPage, base: string, s: NonNullable<CaptureSettings["session"]>, password: string, waitMs: number, formWaitMs = FORM_WAIT_MS): Promise<string | null> {
  const first = await logInOnce(page, base, s, password, waitMs, formWaitMs);
  const w = say(RUN_WORDS);
  // PLA-168: still on the login after the wait: once more, now that the app has compiled what it needed.
  // PLA-I87-26: the same for a login page that had no fields (or no form) yet. A dev server under load compiled the
  // login page past the form wait, and QA's whole photo pass failed on it while El Probador's pass of the same commit,
  // a minute earlier, logged in.
  const again = [w.noLogin(s.user, s.login_path), w.noFields(s.login_path, s.user_field, s.password_field), w.noForm(s.login_path)];
  if (first === null || !again.includes(first)) return first;
  return logInOnce(page, base, s, password, waitMs, formWaitMs);
}

async function logInOnce(page: BrowserPage, base: string, s: NonNullable<CaptureSettings["session"]>, password: string, waitMs: number, formWaitMs: number): Promise<string | null> {
  await page.goto(base + s.login_path);
  // A read that fails is one between two pages: asked again.
  await until(async () => (await page.evaluate<boolean>(formReadyScript(s.password_field)).catch(() => false)) || undefined, Math.min(formWaitMs, waitMs), ACTION_POLL_MS);
  // PLA-346: what the app answers to the sign-in itself; a 429 is its own throttle, said in plain words.
  const seen = page.watch?.();
  const filled = await page.evaluate<string>(`(() => {
    const byName = (n) => document.querySelector('input[name=' + JSON.stringify(n) + ']');
    const user = byName(${JSON.stringify(s.user_field)});
    const pass = byName(${JSON.stringify(s.password_field)});
    if (!user || !pass) return 'missing';
    const set = (el, v) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    set(user, ${JSON.stringify(s.user)});
    set(pass, ${JSON.stringify(password)});
    if (!pass.form) return 'noform';
    pass.form.requestSubmit();
    return 'ok';
  })()`);
  if (filled !== "ok") seen?.();
  if (filled === "missing") return say(RUN_WORDS).noFields(s.login_path, s.user_field, s.password_field);
  if (filled === "noform") return say(RUN_WORDS).noForm(s.login_path);
  const prefix = s.after_login_prefix;
  const left = await until(
    async () => {
      const at = await page.evaluate<string>("location.pathname").catch(() => null); // null: between two pages
      if (at !== null && at !== s.login_path && (!prefix || at.startsWith(prefix))) return "in";
      // Throttled: the page will not leave the login however long it is waited for.
      return seen?.(true).includes(429) ? "throttled" : undefined;
    },
    waitMs,
    ACTION_POLL_MS,
  );
  if (left === "in") return (seen?.(), null);
  if (seen?.().includes(429)) return say(RUN_WORDS).tooMany(s.user);
  return say(RUN_WORDS).noLogin(s.user, s.login_path);
}

// Opens one page (and its follow), checks it is the page and not an error or the login, and takes the still.
export async function shoot(page: BrowserPage, base: string, pg: ViewPage, settings: CaptureSettings, loadWaitMs?: number): Promise<{ png: Buffer; url: string; part?: Part | null; links?: string[] }> {
  // PLA-I82-4 (guided test 4): a #anchor in the path is not navigated to (a view with one timed out): the page opens
  // without it and the element is scrolled to before the photo. A hash route («#/x», «#!/x») is kept.
  const [bare, anchor] = splitAnchor(pg.path);
  const readyMs = loadWaitMs ?? READY_TIMEOUT_MS;
  const w = say(RUN_WORDS);
  // PLA-I125-2: a page that is never ready says what it was missing; the details (addresses, tags) stay in the error's
  // own waiting list, never in what the owner reads.
  const ready = <T>(work: Promise<T>): Promise<T> =>
    work.catch((e: unknown) => {
      if (!(e instanceof CameraFailure) || e.reason !== "camera_not_ready") throw e;
      throw new CameraFailure(e.reason, w.stillLoading(pg.path, [...new Set(e.waiting.map((x) => w.waiting[x.kind]))].join(", ")), e.waiting);
    });
  const login = settings.session?.login_path;
  // Opens an address and waits until the page has nothing left to load, then refuses what is not the page: an error
  // answer, the not-found page, the app's login.
  const open = async (url: string) => {
    nav = await ready(page.goto(url));
    const answered = (status: number | null) => {
      // PLA-I92-3: a 404 is the not-found page, a failed photo with its own reason.
      if (status === 404) throw new NotFound(w.notFound(pg.path, "404"));
      // PLA-I125-7: refused to the account that opened it: the setup's, which redelivering the same code never fixes.
      if (status === 401 || status === 403) throw refusedLogin(pg, w.answered(pg.path, status), status === 401);
      if (status !== null && status >= 400) throw new CameraFailure("page_error", w.answered(pg.path, status));
      if (pg.session && login && new URL(nav.url).pathname === login) throw new LoginAgain(w.loginAgain(pg.path));
    };
    answered(nav.status);
    if (!page.settle) return real();
    await ready(page.settle(readyMs));
    // The page's own script may have taken the browser on (a sign-in, an error page) once it had opened.
    const now = page.proof?.();
    if (now) {
      nav = { status: now.http_status, url: await page.evaluate<string>("location.href") };
      answered(nav.status);
    }
    await real();
  };
  const real = async () => {
    await lost();
    // PLA-I125-7: some apps draw the sign-in in place, at the address that was asked for.
    if (pg.session && (await drewSignIn(page, nav.url, login, readyMs))) throw new LoginAgain(w.asksLogin(pg.path));
  };
  // PLA-I92-3 (guided test 7): an app answers 200 with its not-found page too (Next's notFound() once streaming began);
  // its title or heading says so.
  const lost = async () => {
    const heads = await page.evaluate<PageHeads>(PAGE_HEADS_SCRIPT).catch(() => null);
    const nf = pg.empty_ok ? notFoundUnder(pg.estado, heads) : (notFoundOf(heads, { heading: !!pg.not_found_heading }) ?? pageSaysNotFound(heads));
    if (nf) throw new NotFound(w.notFound(pg.path, nf));
  };
  let nav: Nav = { status: null, url: base + bare };
  await open(base + bare);
  if (pg.follow) {
    // PLA-73: a follow that is a path («/panel/novias/») means the first link whose href starts with it; anything else
    // is a CSS selector, as before. Taller was told to give the prefix and the photo pass threw on it.
    const sel = followSelector(pg.follow);
    const href = await page.evaluate<string | null>(`(() => { const a = document.querySelector(${JSON.stringify(sel)}); return a ? a.href : null; })()`);
    if (!href) throw new ScriptStep(say(RUN_WORDS).noMatch(pg.path, pg.follow));
    if (new URL(href).origin !== new URL(base).origin) throw new ScriptStep(say(RUN_WORDS).leaves(pg.follow));
    await open(href);
  }
  // PLA-I101-2: a disabled target is waited for like a missing one (it may enable after a load), then fails the view.
  const found = async (look: () => Promise<string>): Promise<string> => {
    let last = "missing";
    await until(async () => ((last = await look()) === "missing" || last === "disabled" ? undefined : last), ACTION_WAIT_MS, ACTION_POLL_MS);
    return last;
  };
  for (const a of pg.acciones ?? []) {
    // PLA-105: a target that is not there yet (shown after an async load, e.g. the free times of a day) is looked for
    // again every ACTION_POLL_MS for up to ACTION_WAIT_MS; a fixed 400 ms missed it on a slow dev copy.
    const act = () =>
      page.evaluate<string>(
      "click" in a
        ? clickScript(a.click)
        : `(() => {
            const el = document.querySelector(${JSON.stringify(a.fill)}) || ${fillFallback(a.fill) ? `document.querySelector(${JSON.stringify(fillFallback(a.fill))})` : "null"};
            if (!el) return 'missing';
            // PLA-80: a <select> has its own value setter (the input one threw «Illegal invocation»), and its value
            // may be given as the option's visible text.
            let v = ${JSON.stringify(a.value)};
            if (el instanceof HTMLSelectElement) {
              const opt = [...el.options].find((o) => o.value === v) || [...el.options].find((o) => o.text.trim().toLowerCase() === v.trim().toLowerCase());
              if (!opt) return 'nooption';
              v = opt.value;
            }
            const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            return 'ok';
          })()`,
      );
    const done = await found(act);
    if (done === "missing") throw new ScriptStep("click" in a ? say(RUN_WORDS).noClick(pg.path, a.click) : say(RUN_WORDS).noFill(pg.path, a.fill));
    if (done === "disabled" && "click" in a) throw new ScriptStep(say(RUN_WORDS).disabledClick(pg.path, a.click));
    if (done === "nooption") throw new ScriptStep(say(RUN_WORDS).noOption(pg.path, "fill" in a ? a.fill : "", "fill" in a ? a.value : ""));
    if (page.settle) await ready(page.settle(readyMs));
  }
  // PLA-76 (F-24): a page that answered 200 but shows the framework's error (Next's overlay, «Application error»)
  // is not a picture of the delivery: it becomes an error with the error's first line, so the card says «error»
  // and holds Aceptar back instead of calling it «cambió».
  // PLA-I82-4: the part the view names (or its #anchor) is brought into view; it may show after an async load.
  const target = pg.scroll ?? (anchor ? `#${anchor}` : null);
  if (target) {
    const done = await found(() => page.evaluate<string>(scrollScript(target, !pg.scroll)));
    if (done === "missing") throw new ScriptStep(say(RUN_WORDS).noScroll(pg.path, target));
  }
  const crash = pageError(await page.evaluate<PageText>(PAGE_TEXT_SCRIPT).catch(() => null)) ?? (await whiteScreen(page));
  if (crash) throw new CameraFailure("page_error", w.crash(pg.path, crash));
  // PLA-I92-3: an action may have led to the not-found page.
  if (pg.acciones?.length) await lost();
  // PLA-I74-10: the page the browser is on now (after the follow and the actions) must be the declared one; a photo of
  // another page is wrong, never shown as the delivery.
  const at = await page.evaluate<string>("location.href").catch(() => nav.url);
  const want = landingOf(pg);
  if (want && !landsOn(want, at)) {
    let shown = at;
    try {
      const u = new URL(at);
      shown = u.origin === new URL(base).origin ? u.pathname + u.search : at;
    } catch {
      // keep the raw value
    }
    // PLA-I125-2: the app's login, or a page that asks for a password at another address, is the sign-in's failure.
    const asks = page.proof ? await page.evaluate<boolean>(ASKS_PASSWORD_SCRIPT).catch(() => false) : false;
    const toLogin = asks || (login !== undefined && new URL(at).pathname === login);
    throw new WrongPage(toLogin ? w.asksLogin(pg.path) : w.wrongPage(pg.label, shown, want), at, toLogin ? "login_required" : undefined);
  }
  // PLA-I109-2: where the part the change is in sits on the page, measured now (after the actions and the scroll), in
  // CSS pixels from the document's top, so the owner's review frames that part on the whole-page photo. A page that cannot
  // be measured gives no photo: it used to give one of the whole page with no word of the part (PLA-I125-6).
  const part = target ? await page.evaluate<Part | null>(partScript(target, !pg.scroll, Boolean(pg.full_page))) : null;
  // PLA-I115-1: the addresses this page links to, on its own site, so a Mapa pass can find a real address for a screen
  // whose route has a value (/quinielas/[ceremonia]) from a page that leads there.
  const links = await page.evaluate<string[]>(LINKS_SCRIPT).catch(() => []);
  return { png: await ready(page.screenshot(Boolean(pg.full_page), readyMs, endOf(part))), url: at || nav.url, part: validPart(part), links: Array.isArray(links) ? links.slice(0, MAX_LINKS) : [] };
}

/** Where a part ends on the page: as far down as its photo has to reach. */
const endOf = (p: Part | null): number | undefined => (validPart(p) ? p!.y + p!.h : undefined);

/** PLA-I125-2: a page whose script broke before it drew anything: an uncaught error and nothing to see. */
async function whiteScreen(page: BrowserPage): Promise<string | null> {
  const error = page.proof?.().console_errors.find((x) => x.startsWith("Uncaught "));
  if (!error || !(await page.evaluate<boolean>(BLANK_SCRIPT).catch(() => false))) return null;
  return say(RUN_WORDS).blank(error.slice(0, 160));
}
const BLANK_SCRIPT = `!((document.body && document.body.innerText) || '').trim() && !document.querySelector('img, svg, canvas, video, iframe')`;
/** PLA-I125-7, PLA-398: the app drew its sign-in at the address that was asked for. Who you are and one password is also
 *  how a signed-in page asks to change an address or to connect an account, and no list of button words tells them apart.
 *  What does is whether the session made a difference: a visitor with none is shown the very same form there. A way to
 *  sign out on the page, or a password asked for as a new one, means the session was accepted. */
async function drewSignIn(page: BrowserPage, url: string, login: string | undefined, limitMs: number): Promise<boolean> {
  const read = signInFormScript(login);
  const form = await page.evaluate<SignInForm | null>(read).catch(() => null);
  if (!form || typeof form !== "object" || form.out) return false;
  if (form.login) return true;
  const other = await page.signedOut?.<SignInForm | null>(url, read, limitMs);
  return !!other && other.path === form.path && other.says === form.says;
}
type SignInForm = { path: string; says: string; login: boolean; out: boolean };
const signInFormScript = (login: string | undefined) => `(() => { /* __planiaSignIn */
  const seen = (e) => !e.checkVisibility || e.checkVisibility();
  const plain = (s) => (s || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/\\s+/g, ' ').trim().toLowerCase();
  const says = (e) => plain(e.innerText || e.value || e.getAttribute('aria-label') || e.title);
  const OUT = /^(cerrar (la )?sesion|salir|log ?out|sign ?out)\\b/;
  const typed = (root) => [...root.querySelectorAll('input, select, textarea')].filter((e) => seen(e) && !['hidden', 'submit', 'button', 'reset', 'image', 'checkbox'].includes(e.type));
  const form = [...document.querySelectorAll('input[type=password]')].filter(seen).map((p) => {
    const f = p.form && typed(p.form);
    return f && f.length === 2 && f[1] === p && ['text', 'email', 'tel'].includes(f[0].type) && !f[0].readOnly && !f[0].disabled && p.autocomplete !== 'new-password' ? p.form : null;
  }).find(Boolean);
  if (!form) return null;
  const login = ${JSON.stringify(login ?? null)};
  return {
    path: location.pathname,
    says: JSON.stringify([[...document.querySelectorAll('h1, h2')].filter(seen).map(says), says(form), [...form.querySelectorAll('button, input')].filter(seen).map((e) => [e.type, e.name, e.placeholder || '', e.type === 'submit' ? says(e) : ''])]),
    login: !!login && !!form.getAttribute('action') && new URL(form.getAttribute('action'), location.href).pathname === login,
    out: [...document.querySelectorAll('a, button, [role=button], [role=menuitem], input[type=submit]')].some((e) => OUT.test(says(e))),
  };
})()`;
const ASKS_PASSWORD_SCRIPT = `[...document.querySelectorAll('input[type=password]')].some((e) => !e.checkVisibility || e.checkVisibility())`;

/** PLA-I115-1: the paths of the page's links on its own origin, without repeats. */
const MAX_LINKS = 400;
const LINKS_SCRIPT = `(() => { const seen = new Set(); for (const a of document.querySelectorAll('a[href]')) { try { const u = new URL(a.href, location.href); if (u.origin === location.origin) seen.add(u.pathname); } catch {} } return [...seen]; })()`;

/** PLA-I109-2: the part of the page a change is in, in CSS pixels of the whole page. */
export type Part = { x: number; y: number; w: number; h: number };
const validPart = (p: unknown): Part | null => {
  if (!p || typeof p !== "object") return null;
  const { x, y, w, h } = p as Record<string, unknown>;
  if (![x, y, w, h].every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  if ((w as number) < 1 || (h as number) < 1) return null;
  return { x: Math.max(0, Math.round(x as number)), y: Math.max(0, Math.round(y as number)), w: Math.round(w as number), h: Math.round(h as number) };
};

/** PLA-I109-2: the box of the element the change is in (as scrollScript finds it), relative to the document's top.
 *  PLA-I125-2: on a whole-page photo a fixed or sticky part is where that photo puts it (src/captures/camara/entera.ts). */
export const partScript = (target: string, byId: boolean, wholePage = false): string => `(() => { /* __planiaPart */
  const raw = ${JSON.stringify(target)};
  let el = null;
  if (${byId}) el = document.getElementById(decodeURIComponent(raw.slice(1))) || document.getElementsByName(decodeURIComponent(raw.slice(1)))[0] || null;
  else { try { el = document.querySelector(raw); } catch { el = null; } }
  if (!el) return null;
  let shift = window.scrollY;
  let stuck = [];
  let back = () => {};
  if (${wholePage}) {
    ${FIXED_JS}
    ${UNROLL_JS}
    back = unroll();
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const side = fixedSide(e);
      if (side) shift = side === 'bottom' ? Math.max(0, Math.min(document.documentElement.scrollHeight, ${MAX_TALL}) - innerHeight) : 0;
      if (getComputedStyle(e).position === 'sticky') { stuck.push([e, e.getAttribute('style')]); e.style.setProperty('position', 'relative', 'important'); e.style.setProperty('inset', 'auto', 'important'); }
    }
  }
  const r = el.getBoundingClientRect();
  for (const [e, was] of stuck) was === null ? e.removeAttribute('style') : e.setAttribute('style', was);
  back();
  return { x: r.left + window.scrollX, y: r.top + shift, w: r.width, h: r.height };
})()`;

// PLA-I52-5: sign the test user in on a running copy and return the session cookies, for El Probador's live copy.
// A fresh password every time (never kept), the same login as the stills. Throws with the reason in the install's language.
export async function sessionCookies(
  input: { base_url: string; checkout: string; settings: CaptureSettings; env?: Record<string, string> },
  deps: CaptureDeps = {},
): Promise<{ name: string; value: string }[]> {
  const s = input.settings.session;
  if (!s) return [];
  if (writesOwnDatabase(input.settings, input.env)) throw new Error(say(RUN_WORDS).ownDatabase);
  const exec = deps.exec ?? shellExec;
  const password = (deps.password ?? (() => randomBytes(18).toString("base64url")))();
  const r = await exec(s.password_command.replaceAll("{user}", s.user), { cwd: input.checkout, stdin: `${password}\n${password}\n`, timeoutMs: 120_000, env: checkoutEnv(input.env ?? {}) });
  if (r.code !== 0) throw new Error(say(RUN_WORDS).noUserCode(r.code));
  const browser = await (deps.launch ?? launchCamera)();
  try {
    await browser.page.setViewport(VIEWPORTS.desktop);
    const err = await logIn(browser.page, input.base_url.replace(/\/$/, ""), s, password, deps.loginWaitMs ?? LOGIN_WAIT_MS);
    if (err) throw new Error(err);
    return (await browser.page.cookies?.()) ?? [];
  } finally {
    await browser.close().catch(() => {});
  }
}

// PLA-I74-6: the check-up's sixth step. Sign the capture user in (when the project has one), take one photo of the
// first page behind the login (else the first page) and check it landed on its declared URL. Nothing is stored.
export type PhotoCheck = { ok: true; page: string; url: string } | { ok: false; page: string | null; error: string };
export async function photoCheck(input: { base_url: string; checkout: string; settings: CaptureSettings; env?: Record<string, string> }, deps: CaptureDeps = {}): Promise<PhotoCheck> {
  const s = input.settings;
  const pg = (s.session ? s.pages.find((x) => x.session) : null) ?? s.pages[0];
  if (!pg) return { ok: false, page: null, error: say(RUN_WORDS).noPages };
  const base = input.base_url.replace(/\/$/, "");
  let browser: Awaited<ReturnType<LaunchBrowser>>;
  try {
    browser = await (deps.launch ?? launchCamera)();
  } catch (e) {
    return { ok: false, page: pg.key, error: say(RUN_WORDS).noChrome(short(e)) };
  }
  try {
    await browser.page.setViewport(VIEWPORTS.desktop);
    if (pg.session && s.session) {
      if (writesOwnDatabase(s, input.env)) return { ok: false, page: pg.key, error: say(RUN_WORDS).ownDatabase };
      const exec = deps.exec ?? shellExec;
      const password = (deps.password ?? (() => randomBytes(18).toString("base64url")))();
      const r = await exec(s.session.password_command.replaceAll("{user}", s.session.user), { cwd: input.checkout, stdin: `${password}\n${password}\n`, timeoutMs: 120_000, env: checkoutEnv(input.env ?? {}) });
      if (r.code !== 0) return { ok: false, page: pg.key, error: say(RUN_WORDS).noUser((r.stderr || r.stdout).trim().split("\n").pop()?.slice(0, 200) || say(RUN_WORDS).code(r.code)) };
      const err = await logIn(browser.page, base, s.session, password, deps.loginWaitMs ?? LOGIN_WAIT_MS, deps.formWaitMs);
      if (err) return { ok: false, page: pg.key, error: err };
    }
    const shot = await shoot(browser.page, base, pg, s);
    return { ok: true, page: pg.key, url: shot.url };
  } catch (e) {
    return { ok: false, page: pg.key, error: short(e) };
  } finally {
    await browser.close().catch(() => {});
  }
}

/** A view that was never opened, and why. */
type Refused = { error: string; reason: FailureReason };

/** The copies of this project have a database of their own, and what was asked would run on the app's. */
const writesOwnDatabase = (s: Pick<CaptureSettings, "database">, env?: Record<string, string>): boolean => Boolean(s.database && !env?.[s.database.env_var]);

/** PLA-I108-4: a test account made ready to sign in: its rows (a role's own seed) and a fresh password, never stored. */
export async function prepareAccount(
  exec: Exec,
  acct: NonNullable<ReturnType<typeof accountOf>>,
  at: { checkout: string; env?: Record<string, string>; settings?: Pick<CaptureSettings, "database"> },
  makePassword: () => string = () => randomBytes(18).toString("base64url"),
): Promise<{ password: string } | Refused> {
  const w = say(RUN_WORDS);
  const lastLine = (r: { code: number | null; stdout: string; stderr: string }) => (r.stderr || r.stdout).trim().split("\n").pop()?.slice(0, 200) ?? w.code(r.code);
  // PLA-I125-6: preparing an account writes to the app's database. On a project whose copies have one of their own, a
  // capture without it was changing the password in the database the developer works on: nobody is signed in instead.
  if (at.settings && writesOwnDatabase(at.settings, at.env)) return { error: w.ownDatabase, reason: "data_failed" };
  const opts = { cwd: at.checkout, timeoutMs: 120_000, env: checkoutEnv(at.env ?? {}) };
  if (acct.seed_command) {
    const made = await exec(acct.seed_command.replaceAll("{user}", acct.user).replaceAll("{as}", acct.as ?? ""), opts);
    if (made.code !== 0) return { error: w.noSeed(acct.as ?? "", lastLine(made)), reason: "data_failed" };
  }
  const password = makePassword();
  const r = await exec(acct.password_command.replaceAll("{user}", acct.user), { ...opts, stdin: `${password}\n${password}\n` });
  return r.code === 0 ? { password } : { error: w.noUser(lastLine(r)), reason: "setup_failed" };
}

/** Windows open at once when a capture takes its sizes together: each one is a page of the app being drawn. */
const SIZES_AT_ONCE = 3;

export async function runCapture(db: Db, input: CaptureInput, deps: CaptureDeps = {}): Promise<CaptureSummary> {
  const exec = deps.exec ?? shellExec;
  const launch = deps.launch ?? launchCamera;
  const doFetch = deps.fetch ?? fetch;
  const [p] = await db.select().from(projects).where(eq(projects.slug, input.project));
  if (!p) throw new ToolError("PROJECT_NOT_FOUND", { project: input.project });
  const settings = p.settings.capture;
  if (!settings) throw new ToolError("INVALID_FILTER", { field: "settings.capture", hint: "the project has no capture settings (set_project settings.capture)" });
  let taskId: string | null = null;
  if (input.task_key) {
    const [t] = await db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.projectId, p.id), eq(tasks.key, input.task_key)));
    if (!t) throw new ToolError("TASK_NOT_FOUND", { key: input.task_key });
    taskId = t.id;
  }
  let pages: ViewPage[] = input.views?.length ? input.views : input.pages?.length ? settings.pages.filter((x) => input.pages!.includes(x.key)) : settings.pages;
  if (!pages.length) throw new ToolError("INVALID_FILTER", { field: "pages", allowed: settings.pages.map((x) => x.key) });
  // PLA-I108-4: a view that names an account is behind that account's login.
  pages = pages.map((pg) => (pg.as && !pg.session ? { ...pg, session: true } : pg));
  const sizes = viewportsOf(settings);
  const viewports: string[] = input.viewports?.length ? input.viewports.filter((v) => v in sizes) : VIEWPORT_NAMES;
  const base = (input.base_url ?? baseUrl(settings)).replace(/\/$/, "");
  const commit = input.commit ?? (await gitLine(exec, input.checkout, "rev-parse HEAD"));
  const branch = input.branch ?? (await gitLine(exec, input.checkout, "branch --show-current"));
  const runId = randomUUID();
  const stills: CaptureOutcome[] = [];

  const signed = new Map<string, number>(); // how long signing in as each account took
  const save = async (pg: CapturePage, vp: string, r: { png: Buffer; url: string; part?: Part | null; links?: string[] } | { error: string; reason: FailureReason; url?: string; notFound?: boolean; script?: boolean }, proof?: Proof) => {
    const v = sizes[vp]!;
    const account = pg.session ? (accountOf(settings, pg.as ?? null)?.user ?? null) : null;
    // PLA-I125-6: what «Detalles» says of it: as whom, in which state, how much of the page, and what each part took.
    const taken = proof ? { ...proof, account, state: (pg as ViewPage).estado ?? null, whole: Boolean(pg.full_page), timings: { ...(signed.has(account ?? "") ? { sign_in: signed.get(account ?? "")! } : {}), ...proof.timings } } : proof;
    const common = {
      projectId: p.id,
      taskId,
      runId,
      pageKey: pg.key,
      pageLabel: pg.label,
      path: pg.path,
      viewport: vp,
      width: v.width,
      commit,
      branch,
      actor: input.actor,
      side: input.side ?? null,
      dirty: Boolean(input.dirty),
    };
    const row =
      "png" in r
        ? await recordStill(db, p.slug, { ...common, height: pngHeight(r.png, v.scale), ok: true, png: r.png, url: r.url, part: r.part ?? null, proof: taken })
        : await recordStill(db, p.slug, { ...common, height: null, ok: false, error: r.error, url: r.url ?? null, reason: r.reason, proof: taken });
    stills.push({ page: pg.key, viewport: vp, status: row.status as "ok" | "error", id: row.id, ...(row.error ? { error: row.error } : {}), ...("error" in r && r.url ? { wrong: true, url: r.url } : {}), ...("error" in r && r.notFound ? { not_found: true } : {}), ...("error" in r && r.script ? { script: true } : {}), ...("png" in r && r.links?.length ? { links: r.links } : {}), ...("error" in r ? { reason: r.reason, owner: ownerOf(r.reason) } : {}), ...(proof ? { proof } : {}) });
  };
  const failAll = async (list: CapturePage[], error: string, reason: FailureReason) => {
    for (const vp of viewports) for (const pg of list) await save(pg, vp, { error, reason });
  };

  // Is the test copy up? If not, every page records why and keeps its last good still.
  let up: string | null = null;
  try {
    const r = await doFetch(base + (settings.ready_path ?? "/"), { redirect: "manual", signal: AbortSignal.timeout(input.nav_ms ?? 10_000) });
    if (r.status >= 500) up = say(RUN_WORDS).copyAnswered(r.status, base);
  } catch {
    up = say(RUN_WORDS).copyDown(base);
  }
  if (up) {
    await failAll(pages, up, "setup_failed");
    return finish();
  }

  // PLA-153 (guided test 3): a view the muestra did not mark session but that the app sends to its login page is
  // photographed signed in. Taller forgot session on three panel views and every still was the sign-in form.
  const loginPath = settings.session?.login_path;
  if (loginPath) {
    pages = await Promise.all(
      pages.map(async (pg) => {
        if (pg.session) return pg;
        try {
          const r = await doFetch(base + pg.path, { redirect: "manual", signal: AbortSignal.timeout(10_000) });
          const to = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null;
          return to && new URL(to, base).pathname === loginPath ? { ...pg, session: true } : pg;
        } catch {
          return pg;
        }
      }),
    );
  }

  // PLA-I82-2: the warm-up. Each page (and the login) asked once, its answer ignored: a dev server compiles a route on
  // its first request, and that first compile is what ran past Chrome's wait.
  if (input.warm) {
    const paths = [...new Set([...(loginPath ? [loginPath] : []), ...pages.map((pg) => pg.path.split("#")[0]!)])];
    for (const path of paths) {
      try {
        const r = await doFetch(base + path, { redirect: "manual", signal: AbortSignal.timeout(input.nav_ms ?? 90_000) });
        await r.arrayBuffer?.().catch(() => undefined);
      } catch {
        // a page that still does not answer is tried by Chrome anyway
      }
    }
  }

  // PLA-I108-10: with kept browsers, each group of pages is shot in its own slot's browser, which stays open.
  const kept = deps.kept ?? null;
  const roleSlot = (role: string) => `as:${role}`;
  const firstSlot = pages.some((x) => x.session) && Boolean(settings.session) && !pages.some((x) => !x.session) ? roleSlot([...new Set(pages.filter((x) => x.session).map((x) => x.as ?? ""))].sort((a, b) => (a === "" ? -1 : b === "" ? 1 : 0))[0] ?? "") : "anon";
  let slot = firstSlot;
  const open = (name: string) => (kept ? kept.browser(name, launch) : launch());
  let opened: Awaited<ReturnType<LaunchBrowser>>;
  try {
    opened = await open(firstSlot);
  } catch (e) {
    await failAll(pages, say(RUN_WORDS).noChrome(short(e)), "camera_not_ready");
    return finish();
  }
  // PLA-I82-2: a retake gives every page (and the login) nav_ms to load instead of Chrome's usual 30 s.
  const navMs = input.nav_ms;
  const wrap = (b: typeof opened) => (kept ? { page: navMs ? longerNav(b.page, navMs) : b.page, close: async () => undefined } : navMs ? { page: longerNav(b.page, navMs), close: () => b.close() } : b);
  let browser = wrap(opened);
  try {
    // PLA-311: the pages without a session are photographed signed out, before the login. They were shot in the
    // signed-in browser, and an app that sends a signed-in visitor away from its login page made «Entrar» a wrong
    // photo on every pass.
    // PLA-346: held collects the views a reused session was sent back to the login on, unsaved: the caller signs in
    // once and takes them again.
    type Taken = { pg: ViewPage; vp: string; again?: true; shot?: Awaited<ReturnType<typeof shoot>>; failed?: unknown; proof?: Proof };
    const notTaken = (e: unknown) => ({ error: short(e), reason: reasonOf(e), ...(e instanceof WrongPage ? { url: e.at } : {}), ...(e instanceof NotFound ? { notFound: true } : {}), ...(e instanceof ScriptStep ? { script: true } : {}) });
    /** One size's views in its own window, nothing saved yet. */
    const takeSize = async (page: BrowserPage, vp: string, list: ViewPage[], held: boolean): Promise<Taken[]> => {
      const out: Taken[] = [];
      for (const pg of list) {
        try {
          const shot = await shoot(page, base, pg, settings, deps.loadWaitMs);
          out.push({ pg, vp, shot, proof: page.proof?.() });
        } catch (e) {
          out.push(held && e instanceof LoginAgain ? { pg, vp, again: true } : { pg, vp, failed: e, proof: page.proof?.() });
        }
      }
      return out;
    };
    const shootTogether = async (list: ViewPage[], held?: { pg: ViewPage; vp: string }[]) => {
      const windows = await Promise.allSettled(viewports.map(async (vp, i): Promise<Browser> => (i === 0 ? (await browser.page.setViewport(sizes[vp]!), { page: browser.page, close: async () => undefined }) : browser.page.beside!(sizes[vp]!))));
      try {
        const taken = await Promise.all(
          viewports.map(async (vp, i): Promise<Taken[]> => {
            const w = windows[i]!;
            return w.status === "fulfilled" ? takeSize(w.value.page, vp, list, !!held) : list.map((pg): Taken => ({ pg, vp, failed: w.reason }));
          }),
        );
        // Saved in the order they always were: size by size, each in the order of its views.
        for (const t of taken.flat()) {
          if (t.again) held!.push({ pg: t.pg, vp: t.vp });
          else await save(t.pg, t.vp, t.shot ?? notTaken(t.failed), t.proof);
        }
      } finally {
        for (const w of windows) if (w.status === "fulfilled") await w.value.close().catch(() => undefined);
      }
    };
    const shootAll = async (list: typeof pages, sessionError: Refused | null, held?: { pg: ViewPage; vp: string }[], only?: { pg: ViewPage; vp: string }[]) => {
      if (input.together && !deps.onPage && !only && !sessionError && list.length && viewports.length > 1 && viewports.length <= SIZES_AT_ONCE && browser.page.beside && !list.some((pg) => pg.acciones?.length)) return shootTogether(list, held);
      for (const vp of viewports) {
        if (only && !only.some((h) => h.vp === vp)) continue;
        await browser.page.setViewport(sizes[vp]!);
        for (const pg of list) {
          if (only && !only.some((h) => h.vp === vp && h.pg === pg)) continue;
          if (pg.session && sessionError) {
            await save(pg, vp, sessionError);
            continue;
          }
          try {
            const shot = await shoot(browser.page, base, pg, settings, deps.loadWaitMs);
            await save(pg, vp, shot, browser.page.proof?.());
            await deps.onPage?.({ page: browser.page, view: pg, viewport: vp, still: stills.at(-1)!.id }).catch((e) => (stills.at(-1)!.unread = short(e)));
          } catch (e) {
            if (held && e instanceof LoginAgain) {
              held.push({ pg, vp });
              continue;
            }
            await save(pg, vp, notTaken(e), browser.page.proof?.());
          }
        }
      }
    };
    const signsIn = pages.some((x) => x.session) && Boolean(settings.session);
    if (signsIn) await shootAll(pages.filter((x) => !x.session), null);
    // Behind the session: a fresh password on the seed's test user, then the login form. Never stored.
    // PLA-I108-4: one sign-in per account the views name (the session's own test user first); each other account gets
    // a browser of its own, so no cookie of one reaches the next.
    const signIn = async (as: string | null): Promise<Refused | null> => {
      const from = Date.now();
      const acct = accountOf(settings, as);
      if (!acct) return { error: say(RUN_WORDS).noAccount(as ?? ""), reason: "setup_failed" };
      const ready = await prepareAccount(exec, acct, { ...input, settings }, deps.password);
      if ("error" in ready) return ready;
      try {
        await browser.page.setViewport(VIEWPORTS.desktop);
        // PLA-I74-7: the project's measured waits, unless a caller (a test) gives its own.
        const waits = deps.loginWaitMs != null && deps.formWaitMs != null ? null : await measuredWaits(db, p.slug);
        const error = await logIn(browser.page, base, { ...settings.session!, user: acct.user }, ready.password, deps.loginWaitMs ?? waits!.login_ms, deps.formWaitMs ?? waits!.form_ms);
        signed.set(acct.user, Date.now() - from);
        return error === null ? null : { error, reason: "login_required" };
      } catch (e) {
        return { error: say(RUN_WORDS).noSignIn(short(e)), reason: reasonOf(e) };
      }
    };
    if (!signsIn) await shootAll(pages, null);
    else {
      const behind = pages.filter((x) => x.session);
      const roles = [...new Set(behind.map((x) => x.as ?? ""))].sort((a, b) => (a === "" ? -1 : b === "" ? 1 : 0));
      for (const [i, role] of roles.entries()) {
        const list = behind.filter((x) => (x.as ?? "") === role);
        if (i > 0 || (kept && slot !== roleSlot(role))) {
          await browser.close().catch(() => {});
          try {
            slot = roleSlot(role);
            browser = wrap(await open(slot));
          } catch (e) {
            for (const vp of viewports) for (const pg of list) await save(pg, vp, { error: say(RUN_WORDS).noChrome(short(e)), reason: "camera_not_ready" });
            continue;
          }
        }
        // PLA-I108-10: a kept browser that already signed in as this account is not signed in again. A photo that was
        // sent back to the login says the session ended: the next capture signs in anew.
        // PLA-346: nor is a browser opened anew for an account the copy holds the signed-in state of: it gets the
        // state. Only a view that lands on the login ends a session: then one sign-in, in this same capture, and the
        // views it was refused are taken again. Any other failed photo leaves the session as it is.
        const name = roleSlot(role);
        let had = kept?.signed.has(name) ?? false;
        const saved = kept?.state?.get(name);
        if (kept && !had && saved?.length && browser.page.restore) {
          had = await browser.page.restore(saved).then(
            () => true,
            () => false,
          );
          if (had) kept.signed.add(name);
        }
        const fresh = async (): Promise<Refused | null> => {
          const refused = await signIn(role || null);
          if (!kept) return refused;
          if (refused) {
            kept.signed.delete(name);
            // A sign-in that worked on this copy before and fails now is the machine's (the app's own throttle, a
            // server that is busy), said so for the builder and for finish (src/captures/access.ts).
            return kept.ever?.has(name) ? { ...refused, error: say(RUN_WORDS).signedBefore(refused.error) } : refused;
          }
          kept.signed.add(name);
          kept.ever?.add(name);
          const state = await browser.page.session?.().catch(() => null);
          if (state?.length) kept.state?.set(name, state);
          return null;
        };
        const signError = had ? null : await fresh();
        const held: { pg: ViewPage; vp: string }[] = [];
        await shootAll(list, signError, kept && had ? held : undefined);
        if (kept && held.length) {
          kept.signed.delete(name);
          kept.state?.delete(name);
          await shootAll(list, await fresh(), undefined, held);
        }
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }
  return finish();

  async function finish(): Promise<CaptureSummary> {
    await prune(db, p!.id, p!.slug);
    const ok = stills.filter((s) => s.status === "ok").length;
    return { run_id: runId, project: p!.slug, task_key: input.task_key ?? null, commit, branch, base_url: base, ok, failed: stills.length - ok, stills };
  }
}

// The image's height in CSS pixels, from the PNG header (IHDR), so the floor can reserve the box.
export function pngHeight(png: Buffer, scale: number): number | null {
  if (png.length < 24 || png.readUInt32BE(12) !== 0x49484452) return null;
  return Math.round(png.readUInt32BE(20) / scale);
}

/** PLA-105: how long an action's target is waited for, and how often it is looked for. */
export const ACTION_WAIT_MS = 8_000;
export const ACTION_POLL_MS = 250;

/** PLA-73: «/panel/novias/» → a[href^="/panel/novias/"]; a CSS selector stays as it is. */
export const followSelector = (follow: string): string => (follow.startsWith("/") ? `a[href^=${JSON.stringify(follow)}]` : follow);

/** PLA-I82-4: «/x#bloque» → ["/x", "bloque"]; a hash route («/#/x», «/#!/x») and a path without one stay whole. */
export function splitAnchor(path: string): [string, string | null] {
  const i = path.indexOf("#");
  if (i < 0) return [path, null];
  const hash = path.slice(i + 1);
  if (!hash || hash.startsWith("/") || hash.startsWith("!")) return [path, null];
  return [path.slice(0, i), hash];
}

/** PLA-I82-4: scroll the element into view; byId reads target as «#id» (an anchor, any characters). */
export const scrollScript = (target: string, byId: boolean): string => `(() => { /* __planiaScroll */
  const raw = ${JSON.stringify(target)};
  let el = null;
  if (${byId}) el = document.getElementById(decodeURIComponent(raw.slice(1))) || document.getElementsByName(decodeURIComponent(raw.slice(1)))[0] || null;
  else { try { el = document.querySelector(raw); } catch { el = null; } }
  if (!el) return 'missing';
  el.scrollIntoView({ block: 'start' });
  return 'ok';
})()`;

/** PLA-I82-2: the same tab, each page given ms to load. */
export function longerNav(page: BrowserPage, ms: number): BrowserPage {
  return {
    setViewport: (v) => page.setViewport(v),
    goto: (url) => page.goto(url, ms),
    evaluate: <T>(e: string) => page.evaluate<T>(e),
    screenshot: (full, limit, downTo) => page.screenshot(full, Math.max(ms, limit ?? 0), downTo),
    ...(page.settle ? { settle: (limit?: number) => page.settle!(Math.max(ms, limit ?? 0)) } : {}),
    ...(page.proof ? { proof: () => page.proof!() } : {}),
    ...(page.cookies ? { cookies: () => page.cookies!() } : {}),
    ...(page.session ? { session: () => page.session!() } : {}),
    ...(page.restore ? { restore: (c: SavedCookie[]) => page.restore!(c) } : {}),
    ...(page.watch ? { watch: () => page.watch!() } : {}),
    ...(page.signedOut ? { signedOut: <T>(url: string, js: string, limit?: number) => page.signedOut!<T>(url, js, limit) } : {}),
  };
}

/** PLA-76 (F-22): click a button, link, tab or label by its visible text (exact first), else by a CSS selector, else by
 * a text that contains it. Taller believed it needed a selector; both now work. */
export const clickScript = (click: string): string => `(() => {
  const raw = ${JSON.stringify(click)};
  const want = raw.trim().toLowerCase();
  const all = [...document.querySelectorAll('button, a, [role=button], [role=tab], [role=menuitem], label, summary, input[type=submit], input[type=button]')];
  const text = (e) => (e.innerText || e.textContent || e.value || e.getAttribute && e.getAttribute('aria-label') || '').trim().toLowerCase();
  let el = all.find((e) => text(e) === want) || null;
  if (!el) {
    try {
      el = document.querySelector(raw);
    } catch {
      el = null;
    }
  }
  if (!el && want) el = all.find((e) => text(e).includes(want)) || null;
  if (!el) return 'missing';
  // PLA-I101-2: a click on a disabled control does nothing, and the pass took the unchanged screen as the delivery
  // (a «Siguiente» disabled until a name was added). A disabled one with an enabled twin of the same text uses the twin.
  const off = (e) => !!(e.disabled || (e.getAttribute && e.getAttribute('aria-disabled') === 'true') || (e.closest && e.closest('fieldset[disabled]')) || (e.control && e.control.disabled));
  if (off(el)) {
    const twin = all.find((e) => e !== el && text(e) === text(el) && !off(e));
    if (!twin) return 'disabled';
    el = twin;
  }
  el.click();
  return 'ok';
})()`;

// What the page says, read before the still: the text inside Next's dev overlay (a shadow root on <nextjs-portal>),
// Vite's overlay, and the start of the body.
export type PageText = { overlay: string; body: string };
export const PAGE_TEXT_SCRIPT = `(() => {
  const words = (root) => [...root.children].filter((c) => c.tagName !== 'STYLE' && c.tagName !== 'SCRIPT').map((c) => c.innerText || c.textContent || '').join('\\n');
  const shadow = (sel) => [...document.querySelectorAll(sel)].map((e) => words(e.shadowRoot || e)).join('\\n');
  const overlay = [shadow('nextjs-portal'), shadow('vite-error-overlay')].join('\\n').slice(0, 4000);
  const body = ((document.body && document.body.innerText) || '').slice(0, 4000);
  return { overlay, body };
})()`;

const OVERLAY_HEADS = [/Unhandled Runtime Error/i, /Runtime Error/i, /Build Error/i, /Server Error/i, /Failed to compile/i, /\[plugin:[^\]]+\]/i];
const BODY_HEADS = [/Application error: a (client|server)-side exception has occurred[^\n]*/i, /^\s*Internal Server Error\s*$/im, /^\s*500\s*[|:-]?\s*Internal Server Error/im];

/** PLA-76: the framework error a page shows, as one short line, or null when the page looks like the app. A dev
 * overlay that only holds Next's badge (no error heading) is not an error. */
export function pageError(t: PageText | null): string | null {
  if (!t) return null;
  const line = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 200);
  for (const re of OVERLAY_HEADS) {
    const m = re.exec(t.overlay);
    if (!m) continue;
    const after = t.overlay.slice(m.index + m[0].length).split("\n").map((x) => x.trim()).find((x) => x && !/^(Call Stack|Next\.js|Source|\d+ of \d+|Close)/i.test(x));
    return line(after ? `${m[0]}: ${after}` : m[0]);
  }
  for (const re of BODY_HEADS) {
    const m = re.exec(t.body);
    if (m) return line(m[0]);
  }
  return null;
}
