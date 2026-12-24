// PLA-I125-2: the camera, driven by Playwright (free, Apache-2.0; its Chromium too). A throwaway browser with no
// profile of the owner's. What decides that a page is ready is src/captures/camara/lista.ts, and how a whole page is
// photographed src/captures/camara/entera.ts; this file only connects them to a real browser.
import { createHash } from "node:crypto";
import { chromium, type BrowserContext, type Page, type Request } from "playwright-core";
import { runEnv } from "../../runner/run-env.js";
import { within } from "./esperar.js";
import { tallFor, walkScript, wholePage, type Measured } from "./entera.js";
import { readyPhoto, untilQuiet, waitingScript, type Frame } from "./lista.js";
import { cameraBrowser } from "./navegador.js";
import { CameraFailure, NAV_TIMEOUT_MS, READY_TIMEOUT_MS, type BrowserPage, type LaunchBrowser, type Nav, type Proof, type SavedCookie, type Viewport, type Waiting } from "./tipos.js";

// A cold browser on a loaded machine takes 2 to 10 s to answer (PLA-I46-16 measured it); this is only an upper bound.
const LAUNCH_TIMEOUT_MS = 45_000;
/** One question to the page: a script that never yields answers none. */
const ANSWER_TIMEOUT_MS = 15_000;
const MAX_KEPT = 20;
const DESKTOP: Viewport = { width: 1440, height: 800, mobile: false, scale: 1 };

const line = (s: string) => s.split("\n")[0]!.slice(0, 300);
const bare = (url: string) => (url.startsWith("data:") ? "data:" : url.split(/[?#]/)[0]!.slice(0, 300));
// A stream stays open for as long as the page does, so it never counts as loading.
const isStream = (r: Request, type = "") => r.resourceType() === "eventsource" || r.resourceType() === "websocket" || r.resourceType() === "ping" || type.includes("text/event-stream");

/** What one page asks the network for: what is still under way, and what went wrong. */
class Traffic {
  private open = new Set<Request>();
  private started = 0;
  private read = 0;
  crashed = false;
  status: number | null = null;
  errors: string[] = [];
  failed: Proof["failed_requests"] = [];

  constructor(page: Page) {
    page.on("request", (r) => {
      if (isStream(r)) return;
      this.open.add(r);
      this.started++;
    });
    page.on("requestfinished", (r) => this.open.delete(r));
    page.on("requestfailed", (r) => {
      this.open.delete(r);
      const why = r.failure()?.errorText ?? "failed";
      // The page itself gave it up (a prefetch, a navigation): nothing failed.
      if (!why.includes("ERR_ABORTED")) this.fail({ url: bare(r.url()), status: null, error: why });
    });
    page.on("response", (r) => {
      if (isStream(r.request(), r.headers()["content-type"])) this.open.delete(r.request());
      if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) {
        if (r.status() < 300 || r.status() >= 400) this.status = r.status();
      }
      if (r.status() >= 400) this.fail({ url: bare(r.url()), status: r.status(), error: null });
    });
    page.on("console", (m) => m.type() === "error" && this.say(m.text()));
    page.on("pageerror", (e) => this.say(`Uncaught ${e instanceof Error ? e.message : String(e)}`));
    page.on("crash", () => (this.crashed = true));
  }
  private say(s: string) {
    if (this.errors.length < MAX_KEPT) this.errors.push(line(s));
  }
  private fail(f: Proof["failed_requests"][number]) {
    if (this.failed.length < MAX_KEPT) this.failed.push(f);
  }
  /** A new page: what the last one did is not this one's. */
  reset() {
    this.open.clear();
    this.status = null;
    this.errors = [];
    this.failed = [];
  }
  waiting(): Waiting[] {
    const open = [...this.open].slice(0, 5).map((r): Waiting => ({ kind: "network", detail: bare(r.url()) }));
    // One that started and ended since the last look is activity too.
    const moved = this.started !== this.read;
    this.read = this.started;
    return open.length || !moved ? open : [{ kind: "network" }];
  }
}

class PlaywrightPage implements BrowserPage {
  private size = DESKTOP;
  // PLA-I125-6: how the page now open went: what each part took, and what a whole page measured.
  private took: NonNullable<Proof["timings"]> = {};
  private whole: Measured | null = null;
  private constructor(
    private readonly open: (v: Viewport, state?: Awaited<ReturnType<BrowserContext["storageState"]>>) => Promise<BrowserContext>,
    private context: BrowserContext,
    private page: Page,
    private traffic: Traffic,
  ) {}
  static async start(open: PlaywrightPage["open"]): Promise<PlaywrightPage> {
    const context = await open(DESKTOP);
    const page = await context.newPage();
    return new PlaywrightPage(open, context, page, new Traffic(page));
  }

  // A phone is another kind of window (touch, pixel density), which a browser context fixes when it is made: changing to
  // one opens a new context with the same signed-in state, and what the old tab kept for itself.
  async setViewport(v: Viewport): Promise<void> {
    const same = v.mobile === this.size.mobile && v.scale === this.size.scale;
    this.size = v;
    if (same) return this.page.setViewportSize({ width: v.width, height: v.height });
    const old = this.context;
    const state = await old.storageState({ indexedDB: true }).catch(() => old.storageState());
    const tab = await this.page.evaluate(() => ({ origin: location.origin, kept: Object.entries(sessionStorage) })).catch(() => null);
    const context = await this.open(v, state);
    if (tab?.kept.length)
      await context.addInitScript((t) => {
        if (location.origin === t.origin && sessionStorage.length === 0) for (const [k, x] of t.kept) sessionStorage.setItem(k, x);
      }, tab);
    this.page = await context.newPage();
    this.traffic = new Traffic(this.page);
    this.context = context;
    await old.close();
  }

  async goto(url: string, timeoutMs: number = NAV_TIMEOUT_MS): Promise<Nav> {
    this.alive();
    this.traffic.reset();
    this.took = {};
    this.whole = null;
    const from = Date.now();
    try {
      await this.page.goto(url, { waitUntil: "load", timeout: timeoutMs });
    } catch (e) {
      this.alive();
      const why = line(e instanceof Error ? e.message : String(e));
      if (/Timeout .* exceeded/.test(why)) throw new CameraFailure("camera_not_ready", `opening ${url}: no answer after ${Math.round(timeoutMs / 1000)} s`, this.traffic.waiting());
      // The app sent the browser elsewhere while it was opening: where it ended is read below, not a failure.
      if (!/interrupted by another navigation|ERR_ABORTED/.test(why)) throw new CameraFailure("setup_failed", `could not open ${url}: ${/net::\w+/.exec(why)?.[0] ?? why}`);
    }
    this.took.open = Date.now() - from;
    return { status: this.traffic.status, url: this.page.url() };
  }

  async evaluate<T>(expression: string): Promise<T> {
    this.alive();
    return within(this.page.evaluate<T>(expression), ANSWER_TIMEOUT_MS, () => new CameraFailure("camera_not_ready", "the page does not answer", [{ kind: "page" }]));
  }

  private alive() {
    if (this.traffic.crashed || this.page.isClosed()) throw new CameraFailure("camera_crashed", "the browser's page crashed");
  }

  private async waiting(tall: number | null): Promise<Waiting[]> {
    const network = this.traffic.waiting();
    try {
      return [...network, ...(await this.evaluate<Waiting[]>(waitingScript(tall)))];
    } catch (e) {
      if (e instanceof CameraFailure) throw e;
      this.alive();
      return [...network, { kind: "page" }]; // between two pages
    }
  }

  private shot(): Promise<Buffer> {
    // Animations that end are taken to their end, and endless ones to where they start.
    return this.page.screenshot({ animations: "disabled", caret: "hide", timeout: ANSWER_TIMEOUT_MS });
  }

  async settle(timeoutMs: number = READY_TIMEOUT_MS): Promise<void> {
    const from = Date.now();
    await untilQuiet(() => this.waiting(null), timeoutMs);
    this.took.ready = (this.took.ready ?? 0) + Date.now() - from;
  }

  async screenshot(fullPage: boolean, timeoutMs: number = READY_TIMEOUT_MS, downTo?: number): Promise<Buffer> {
    const from = Date.now();
    const max = tallFor(downTo);
    const tall = fullPage ? max : null;
    if (fullPage) await this.evaluate(walkScript(max));
    const shot = () => this.shot();
    const frame = async (): Promise<Frame> => {
      if (fullPage) return wholePage({ evaluate: (js) => this.evaluate(js), shot }, this.size, { max, measured: (m) => (this.whole = m) });
      const png = await shot();
      return { key: createHash("sha256").update(png).digest("hex"), png: async () => png };
    };
    try {
      const png = await readyPhoto({ waiting: () => this.waiting(tall), frame }, timeoutMs);
      this.took.photo = Date.now() - from;
      return png;
    } catch (e) {
      if (e instanceof CameraFailure) throw e;
      this.alive();
      throw new CameraFailure("camera_crashed", line(e instanceof Error ? e.message : String(e)));
    }
  }

  proof(): Proof {
    return { url: bare(this.page.url()), http_status: this.traffic.status, console_errors: [...this.traffic.errors], failed_requests: [...this.traffic.failed], ...(this.whole ? { bars: this.whole.bars, ...(this.whole.full > this.whole.tall ? { full_height: this.whole.full } : {}) } : {}), timings: { ...this.took } };
  }

  async cookies(): Promise<{ name: string; value: string }[]> {
    return (await this.context.cookies(this.page.url())).map((c) => ({ name: c.name, value: c.value }));
  }

  // PLA-346
  async session(): Promise<SavedCookie[]> {
    return (await this.context.cookies(this.page.url())).map((c) => ({
      name: c.name,
      value: c.value,
      domain: c.domain,
      path: c.path,
      ...(c.expires > 0 ? { expires: c.expires } : {}),
      ...(c.httpOnly ? { httpOnly: true } : {}),
      ...(c.secure ? { secure: true } : {}),
      ...(c.sameSite ? { sameSite: c.sameSite } : {}),
    }));
  }

  async restore(cookies: SavedCookie[]): Promise<void> {
    if (cookies.length) await this.context.addCookies(cookies as Parameters<BrowserContext["addCookies"]>[0]);
  }

  // PLA-398
  async signedOut<T>(url: string, expression: string, timeoutMs: number = READY_TIMEOUT_MS): Promise<T | null> {
    const other = await PlaywrightPage.start(this.open);
    try {
      await other.setViewport(this.size);
      await other.goto(url, timeoutMs);
      await other.settle(timeoutMs).catch(() => undefined); // still loading: what it shows by now is what it says
      return await other.evaluate<T>(expression);
    } catch {
      return null;
    } finally {
      await other.context.close().catch(() => undefined);
    }
  }

  async beside(v: Viewport): Promise<{ page: BrowserPage; close(): Promise<void> }> {
    const state = await this.context.storageState({ indexedDB: true }).catch(() => this.context.storageState());
    const context = await this.open(v, state);
    const page = await context.newPage();
    const other = new PlaywrightPage(this.open, context, page, new Traffic(page));
    other.size = v;
    return { page: other, close: () => other.context.close() };
  }

  watch(): (keep?: boolean) => number[] {
    const seen: number[] = [];
    const page = this.page;
    const note = (r: { status(): number }) => void seen.push(r.status());
    page.on("response", note);
    return (keep) => (keep || page.off("response", note), seen);
  }
}

/** Opens a browser of its own, with no cookies and no history. */
export const launchCamera: LaunchBrowser = async () => {
  const bin = cameraBrowser();
  if (!bin) throw new CameraFailure("camera_not_ready", "No Chrome on this machine (run pnpm camera:install, or set PLANIA_CHROME_PATH)");
  const browser = await chromium.launch({
    executablePath: bin,
    headless: true,
    args: ["--disable-gpu"],
    timeout: LAUNCH_TIMEOUT_MS,
    // PLA-I2-13: the basics only, never the server's tokens.
    env: Object.fromEntries(Object.entries(runEnv(process.env, { claude: false })).filter((e): e is [string, string] => e[1] !== undefined)),
    // The server decides what happens on a signal; Playwright's own handlers would end the process.
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
  });
  try {
    // colorScheme null: light or dark as this machine is, like the browser the owner looks at the app with. Playwright's
    // own default is always light.
    const page = await PlaywrightPage.start((v, storageState) => browser.newContext({ viewport: { width: v.width, height: v.height }, deviceScaleFactor: v.scale, isMobile: v.mobile, hasTouch: v.mobile, colorScheme: null, ...(storageState ? { storageState } : {}) }));
    return { page, close: () => browser.close() };
  } catch (e) {
    await browser.close().catch(() => undefined);
    throw e;
  }
};
