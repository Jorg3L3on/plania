// PLA-I84-4 (Video de prueba): Plania takes a proof clip's frames itself, during its own pass of the checks
// (src/world/checks.ts), while each version's copy is the one live (00-macbook M4: old and new one after the other,
// never together). The pass calls onVersionMeasured for every scenario it measured on a version, and for a cached
// scenario whose clip is still to take. El Probador's machinery takes the pictures: the Mac's Chrome over DevTools
// (launchChrome), the same sign-in (logIn with a fresh password on the test user) and the same way of opening a view
// (shoot: follow, acciones, scroll). Nothing goes into capture_stills, so El Probador's pairs and the project's
// stills never see these pictures.
//
//   walk-made scenario  one frame per step of the replay (onStep, 1440×900, the viewport only), and the tab as it
//                       stopped when a target was not found (onStop). A cached walk is replayed again for its frames.
//   command scenario    right after its check, one frame per view of the delivery (its muestra), narrowed to the
//                       paths the scenario's steps name when they name any. On old, a view the version does not have
//                       is photographed as it answers (that is the before). No view: no clip.
//
// Frames are held in memory per scenario and version until the pass ends; finish pairs them (recordPlaniaClip), only
// for a scenario Plania's own results prove: old failed, new passed. A version that never reached its copy has none.
import { randomBytes } from "node:crypto";
import type { Db } from "../db/client.js";
import type { Project, ScenarioRow, ScenarioVersion, Task, WalkRow } from "../db/schema.js";
import { launchChrome, type LaunchBrowser } from "../captures/chrome.js";
import { checkoutEnv, logIn, shellExec, shoot, type Exec, type ViewPage } from "../captures/run.js";
import { VIEWPORTS, type CaptureSettings } from "../captures/settings.js";
import { DEFAULT_WAITS } from "../captures/waits.js";
import type { Ctx } from "../mcp/tx.js";
import { clippedNow, recordPlaniaClip, type PlaniaClipOut } from "./clips.js";
import { replayWalk, type ReplayDeps, type ReplayInput, type ReplayResult } from "./replay.js";
import { realDataOn } from "./settings.js";
import type { OpenWorld } from "./world.js";
import type { Versions } from "./records.js";

export type ShootInput = { base: string; checkout: string | null; env: Record<string, string>; settings: CaptureSettings; views: ViewPage[]; version: ScenarioVersion };
/** The pictures of the views on one live copy, in order; a view that could not be photographed is left out. */
export type ShootViews = (input: ShootInput) => Promise<Buffer[]>;

export type ClipFrameDeps = {
  /** Command scenarios: the views on the open copy (a fake in tests). */
  shoot?: ShootViews;
  /** Cached walks: the replayer (a fake in tests). */
  replay?: (input: ReplayInput, deps?: ReplayDeps) => Promise<ReplayResult>;
  /** El Probador's lane (one Chrome per project at a time). */
  lane?: <T>(slug: string, work: () => Promise<T>) => Promise<T>;
};

export type Measured = {
  version: ScenarioVersion;
  world: OpenWorld;
  scenario: ScenarioRow;
  walk: WalkRow | null;
  /** How the check ended on this version (or how it ended when it was cached). */
  outcome: "passed" | "failed" | "error" | "target_not_found" | "needs_review";
};

// A path in a step line: after a space, a quote, an opening guillemet (\u00ab) or a parenthesis.
const PATH = /(?:^|[\s"'\u00ab(])(\/[^\s"'\u00bb),;]*)/g;
const bare = (p: string) => p.split(/[?#]/)[0]!.replace(/(.)\/+$/, "$1");

/** The views a command scenario's frames show: the delivery's views as viewport stills, narrowed to the paths its steps
 * name when they name any of them. Pure. */
export function viewsFor(muestra: Task["muestra"], steps: string[]): ViewPage[] {
  if (!muestra?.vistas?.length) return [];
  // El Probador's viewsOf (src/captures/probador.ts, not imported: it would close an import cycle through finish), as
  // viewport stills instead of whole pages.
  const all: ViewPage[] = muestra.vistas.map((v) => ({ key: v.key, label: v.label, path: v.path, full_page: false, ...(v.session ? { session: true } : {}), ...(v.follow ? { follow: v.follow } : {}), ...(v.acciones ? { acciones: v.acciones } : {}), ...(v.url ? { url: v.url } : {}), ...(v.scroll ? { scroll: v.scroll } : {}) }));
  const named = new Set<string>();
  for (const line of steps) for (const m of line.matchAll(PATH)) named.add(bare(m[1]!));
  const narrowed = all.filter((v) => named.has(bare(v.path)));
  return narrowed.length ? narrowed : all;
}

/** The real frame taker: one headless Chrome on the live copy, signed in when a view needs it, a viewport still per view. */
export function shootViewsWith(deps: { launch?: LaunchBrowser; exec?: Exec; password?: () => string } = {}): ShootViews {
  return async (input) => {
    const out: Buffer[] = [];
    let browser: Awaited<ReturnType<LaunchBrowser>>;
    try {
      browser = await (deps.launch ?? launchChrome)();
    } catch {
      return out;
    }
    const base = input.base.replace(/\/$/, "");
    try {
      await browser.page.setViewport(VIEWPORTS.desktop);
      const s = input.settings.session;
      let signedIn = false;
      if (s && input.checkout && input.views.some((v) => v.session)) {
        // A fresh password on the test user, used once, never kept (El Probador's rule).
        const pw = (deps.password ?? (() => randomBytes(18).toString("base64url")))();
        const r = await (deps.exec ?? shellExec)(s.password_command.replaceAll("{user}", s.user), { cwd: input.checkout, stdin: `${pw}\n${pw}\n`, timeoutMs: 120_000, env: checkoutEnv(input.env) });
        if (r.code === 0) signedIn = (await logIn(browser.page, base, s, pw, DEFAULT_WAITS.login_ms, DEFAULT_WAITS.form_ms).catch(() => "failed")) === null;
      }
      for (const v of input.views) {
        if (v.session && !signedIn) continue;
        try {
          out.push((await shoot(browser.page, base, v, input.settings, input.version === "old")).png);
        } catch {
          // On old, the page as it answers is the before (a screen the change adds is not there yet); on new, no frame.
          if (input.version === "old") {
            const png = await browser.page.screenshot(false).catch(() => null);
            if (png?.length) out.push(png);
          }
        }
      }
    } finally {
      await browser.close().catch(() => undefined);
    }
    return out;
  };
}

const usable = (version: ScenarioVersion, outcome: Measured["outcome"]) => (version === "old" ? outcome === "failed" || outcome === "target_not_found" : outcome === "passed");

/** One pass's clip work: which scenarios still need a clip, the frames taken so far, and the clips at the end. */
export class ClipPass {
  private frames = new Map<string, Partial<Record<ScenarioVersion, Buffer[]>>>();
  private live = new Map<string, Buffer[]>();
  constructor(
    private readonly db: Db,
    private readonly p: Project,
    private readonly t: Task,
    private readonly versions: Versions,
    private readonly wanted: Set<string>,
    private readonly deps: ClipFrameDeps,
  ) {}

  wants(scenarioId: string): boolean {
    return this.wanted.has(scenarioId);
  }

  /** The replay hooks for a walk this pass replays anyway: its frames are taken during that very replay. */
  replayDeps(scenarioId: string, version: ScenarioVersion): ReplayDeps {
    if (!this.wants(scenarioId)) return {};
    const key = `${scenarioId}/${version}`;
    const list: Buffer[] = [];
    this.live.set(key, list);
    const keep = (_i: number, png: Buffer) => {
      if (png.length) list.push(png);
    };
    return { onStep: keep, onStop: keep };
  }

  private drop(scenarioId: string): void {
    this.wanted.delete(scenarioId);
    this.frames.delete(scenarioId);
  }

  /** The hook: called while that version's copy is still live. Never throws (a picture problem costs the clip only). */
  async onVersionMeasured(m: Measured): Promise<void> {
    const id = m.scenario.id;
    const key = `${id}/${m.version}`;
    const taken = this.live.get(key);
    this.live.delete(key);
    if (!this.wants(id)) return;
    if (!usable(m.version, m.outcome)) return this.drop(id);
    let pngs: Buffer[] = taken ?? [];
    try {
      if (m.walk && !taken) pngs = await this.replayForFrames(m);
      else if (!m.walk) pngs = await this.shootViews(m);
    } catch {
      pngs = [];
    }
    if (!pngs.length) return this.drop(id);
    this.frames.set(id, { ...this.frames.get(id), [m.version]: pngs });
  }

  private lane<T>(work: () => Promise<T>): Promise<T> {
    return this.deps.lane ? this.deps.lane(this.p.slug, work) : import("../captures/probador.js").then((x) => x.onLane(this.p.slug, work));
  }

  private async replayForFrames(m: Measured): Promise<Buffer[]> {
    const list: Buffer[] = [];
    const keep = (_i: number, png: Buffer) => {
      if (png.length) list.push(png);
    };
    const input: ReplayInput = { steps: m.walk!.steps, base: m.world.copy.url, checkout: m.world.copy.worktree, env: m.world.data?.env ?? {}, session: this.p.settings.capture?.session };
    await this.lane(() => (this.deps.replay ?? replayWalk)(input, { onStep: keep, onStop: keep }));
    return list;
  }

  private async shootViews(m: Measured): Promise<Buffer[]> {
    const settings = this.p.settings.capture;
    const views = viewsFor(this.t.muestra, m.scenario.steps);
    if (!settings || !views.length) return [];
    const input: ShootInput = { base: m.world.copy.url, checkout: m.world.copy.worktree, env: m.world.data?.env ?? {}, settings, views, version: m.version };
    return this.lane(() => (this.deps.shoot ?? shootViewsWith())(input));
  }

  /** The clips: one per scenario with frames on both sides that Plania's own results prove. */
  async finish(ctx: Ctx): Promise<PlaniaClipOut[]> {
    const out: PlaniaClipOut[] = [];
    for (const [scenarioId, f] of this.frames) {
      if (!f.old?.length || !f.new?.length) continue;
      out.push(await recordPlaniaClip(this.db, { project: this.p, task: this.t, scenarioId, versions: this.versions, old: f.old, new: f.new }, ctx).catch(() => ({ skipped: "write_failed" })));
    }
    this.frames.clear();
    return out;
  }
}

type Cached = Map<string, Measured["outcome"]>;

/** A pass's clip work, or null when there is none: the pass must cover both versions, the world must not copy real
 * data, and a scenario is wanted only when it can still give a clip (not passing on old, not failing on new, not
 * already clipped at its current proof, and with something to photograph). */
export async function startClipPass(
  db: Db,
  p: Project,
  t: Task,
  list: { s: ScenarioRow; walk: WalkRow | null }[],
  versions: Versions,
  cached: Record<ScenarioVersion, Cached>,
  deps: ClipFrameDeps,
): Promise<ClipPass | null> {
  if (realDataOn(p.settings)) return null;
  const hasViews = Boolean(p.settings.capture && t.muestra?.vistas?.length);
  const candidates = list.filter(({ s, walk }) => {
    if (!walk && !hasViews) return false;
    if (cached.old.get(s.id) === "passed") return false;
    const n = cached.new.get(s.id);
    if (n !== undefined && n !== "passed") return false;
    return true;
  });
  if (!candidates.length) return null;
  const both = candidates.filter(({ s }) => cached.old.has(s.id) && cached.new.has(s.id)).map(({ s }) => s.id);
  const done = await clippedNow(db, t.id, both, versions);
  const wanted = new Set(candidates.map(({ s }) => s.id).filter((id) => !done.has(id)));
  return wanted.size ? new ClipPass(db, p, t, versions, wanted, deps) : null;
}
