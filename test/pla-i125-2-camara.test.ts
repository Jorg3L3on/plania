// PLA-I125-2: the camera's rules without a browser: when a page is ready, what is never stored as a good photo and why
// it failed, what is kept of each photo, and the nightly rehearsal reaching the Brief. The real browser is only in the
// rehearsal (pnpm camera:rehearse, test/ensayo/).
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import vm from "node:vm";
import type pg from "pg";
import type { Browser, Proof, Waiting } from "../src/captures/camara/tipos.js";
import type { MergeInput } from "../src/brief/merge.js";
import type { BriefSettings } from "../src/brief/types.js";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const STORE = mkdtempSync(path.join(tmpdir(), "plania-camara-test-"));
process.env.PLANIA_CAPTURES_DIR = STORE;
const { makeDb } = await import("../src/db/client.js");
const { setProject } = await import("../src/mcp/project.js");
const { findProject } = await import("../src/mcp/queries.js");
const { runCapture } = await import("../src/captures/run.js");
const { QUIET_MS, readyPhoto, untilQuiet, waitingScript } = await import("../src/captures/camara/lista.js");
const { CameraFailure } = await import("../src/captures/camara/tipos.js");
const { pageSaysNotFound } = await import("../src/captures/not-found.js");
const { lastRehearsal, runRehearsal } = await import("../src/jobs/ensayo.js");
const { buildFacts } = await import("../src/brief/facts.js");
const { mergeBrief } = await import("../src/brief/merge.js");
const { briefProjects, DEFAULT_SETTINGS, resolveBriefSettings } = await import("../src/brief/settings.js");
const { CASOS } = await import("./ensayo/casos.js");

/** A clock that only moves when somebody waits. */
const clock = () => {
  let at = 0;
  return { now: () => at, pause: async (ms: number) => void (at += ms) };
};
const missing = (e: unknown): string[] => (assert.ok(e instanceof CameraFailure), assert.equal(e.reason, "camera_not_ready"), e.waiting.map((w) => w.kind));

describe("when a page is ready", () => {
  test("nothing missing for the whole quiet spell; a request in the middle starts it again", async () => {
    const c = clock();
    const busyAt = 300;
    await untilQuiet(async (): Promise<Waiting[]> => (c.now() === busyAt ? [{ kind: "network" }] : []), 5_000, c);
    assert.ok(c.now() >= busyAt + QUIET_MS, `ended at ${c.now()}`);
  });
  test("the photo is the second of two identical frames", async () => {
    const c = clock();
    const keys = ["a", "b", "c", "c", "d"];
    let n = 0;
    const png = await readyPhoto({ waiting: async () => [], frame: async () => ((k) => ({ key: k, png: async () => Buffer.from(k) }))(keys[n++]!) }, 30_000, c);
    assert.deepEqual([String(png), n], ["c", 4]);
  });
  test("a page that never ends gives no photo and says what it was missing", async () => {
    const never = (waiting: Waiting[]) => {
      let n = 0;
      return readyPhoto({ waiting: async () => waiting, frame: async () => ({ key: String(n++), png: async () => assert.fail("no photo") }) }, 3_000, clock());
    };
    await assert.rejects(never([{ kind: "fonts" }, { kind: "busy", detail: "main" }]), (e) => (assert.deepEqual(missing(e), ["fonts", "busy"]), true));
    await assert.rejects(never([]), (e) => (assert.deepEqual(missing(e), ["moving"]), true), "two frames are never the same");
  });
  test("what the page is asked: load, fonts, aria-busy and pictures, only in what the photo shows", () => {
    const el = (top: number, o: object = {}) => ({ tagName: "MAIN", id: "", getBoundingClientRect: () => ({ width: 100, height: 40, top, bottom: top + 40, left: 0, right: 100 }), checkVisibility: () => true, ...o });
    const ask = (o: { state?: string; fonts?: string; busy?: object[]; images?: object[] }, tall: number | null = null) => {
      const document = { readyState: o.state ?? "complete", fonts: { status: o.fonts ?? "loaded" }, images: o.images ?? [], querySelectorAll: () => o.busy ?? [] };
      const window = {};
      return (vm.runInNewContext(waitingScript(tall), { document, window, innerHeight: 800, innerWidth: 1440, scrollY: 0 }) as Waiting[]).map((w) => w.kind).join(" ");
    };
    assert.equal(ask({}), "");
    assert.equal(ask({ state: "interactive", fonts: "loading" }), "page fonts");
    assert.equal(ask({ busy: [el(0)] }), "busy");
    assert.equal(ask({ busy: [el(0, { checkVisibility: () => false })] }), "", "hidden");
    assert.equal(ask({ busy: [el(2000)] }), "", "below the window");
    assert.equal(ask({ busy: [el(2000)] }, 8000), "busy", "but in a whole-page photo");
    const img = (o: object) => el(0, { src: "/a.png", decode: async () => undefined, ...o });
    assert.equal(ask({ images: [img({ complete: false })] }), "image");
    assert.equal(ask({ images: [img({ complete: true, naturalWidth: 10 })] }), "image", "loaded, not decoded yet");
    assert.equal(ask({ images: [img({ complete: true, naturalWidth: 0 })] }), "", "a broken one is not waited for");
  });
  test("no fixed sleep in the capture path", () => {
    const dir = new URL("../src/captures/camara/", import.meta.url);
    const files = [new URL("../src/captures/run.ts", import.meta.url), ...readdirSync(dir).map((f) => new URL(f, dir))];
    const found = files.flatMap((f) => readFileSync(f, "utf8").split("\n").filter((l) => /\bsleep\b|setTimeout|waitForTimeout/.test(l.replace(/\/\/.*/, ""))).map((l) => `${path.basename(f.pathname)}: ${l.trim()}`));
    // Two upper bounds and the one pause between two looks (esperar.ts); the other is the kill timer of a command.
    assert.deepEqual([...new Set(found.map((l) => l.split(":")[0]))].sort((a, b) => a!.localeCompare(b!)), ["esperar.ts", "run.ts"], found.join("\n"));
    assert.deepEqual(found.filter((l) => l.startsWith("run.ts")).length, 1, found.join("\n"));
  });
  test("a heading that says the page is not there; an empty list is content", () => {
    for (const h of ["Página no encontrada", "404", "Error 404", "Page not found", "Esta página no existe"]) assert.ok(pageSaysNotFound({ heads: h }), h);
    for (const h of ["No se encontraron películas", "404 canciones", "Inicio", ""]) assert.equal(pageSaysNotFound({ heads: h }), null, h);
  });
});

describe("what is stored", () => {
  const BASE = "http://localhost:3999";
  const ctx = { actor: { agent: "t", session_id: "s1", machine: "ci" } };
  let raw: pg.Client;
  let handle: ReturnType<typeof makeDb>;
  before(async () => {
    raw = await resetTestDb();
    handle = makeDb();
    const zig = await findProject(handle.db, "zigzag");
    await setProject(handle.db, { project: "zigzag", version: zig.version, settings: { capture: { start_command: "pnpm dev --port {port}", port: 3999, pages: [{ key: "inicio", label: "Inicio", path: "/inicio" }], session: { login_path: "/entrar", user: "prueba@example.com", user_field: "correo", password_field: "clave", password_command: "true" } } } } as never, ctx as never);
  });
  after(async () => {
    await handle.close();
    await raw.end();
    rmSync(STORE, { recursive: true, force: true });
  });
  beforeEach(() => raw.query("delete from capture_stills"));

  type Screen = { status?: number; at?: string; heads?: string; asksPassword?: boolean; blank?: boolean; errors?: string[]; never?: Waiting[] };
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from("IHDR"), Buffer.from([0, 0, 5, 160, 0, 0, 3, 32]), Buffer.alloc(9)]);
  const take = async (s: Screen, view: object = {}) => {
    const url = BASE + (s.at ?? "/inicio");
    const proof: Proof = { url, http_status: s.status ?? 200, console_errors: s.errors ?? [], failed_requests: [{ url: `${BASE}/a.png`, status: 404, error: null }] };
    const never = async () => {
      if (s.never) throw new CameraFailure("camera_not_ready", "never", s.never);
    };
    const browser = {
      page: {
        setViewport: async () => undefined,
        goto: async () => ({ status: s.status ?? 200, url }),
        settle: never,
        proof: () => proof,
        evaluate: async (js: string) => {
          if (js.includes("__planiaHeads")) return { title: "Tienda", heads: s.heads ?? "Inicio", next404: false };
          if (js === "location.href") return url;
          if (js.includes("input[type=password]")) return Boolean(s.asksPassword);
          if (js.includes("img, svg, canvas")) return Boolean(s.blank);
          return null;
        },
        screenshot: async () => PNG,
      },
      close: async () => undefined,
    } as unknown as Browser;
    const r = await runCapture(handle.db, { project: "zigzag", checkout: "/x", commit: "abc1234", branch: "main", base_url: BASE, viewports: ["desktop"], views: [{ key: "inicio", label: "Inicio", path: "/inicio", ...view }], actor: ctx.actor } as never, { launch: async () => browser, fetch: (async () => new Response("ok")) as never });
    const { rows } = await raw.query("select status, error, reason, proof from capture_stills order by taken_at");
    return { still: r.stills[0]!, rows, proof };
  };

  test("a good photo is stored with where it ended, what was answered and what broke on the way", async () => {
    const { still, rows, proof } = await take({ errors: ["Warning: key"] });
    assert.deepEqual([still.status, still.reason, rows.length, rows[0].status], ["ok", undefined, 1, "ok"]);
    assert.deepEqual([still.proof, rows[0].proof, rows[0].reason], [proof, { ...proof, account: null, state: null, whole: false, timings: {} }, null]);
  });

  const refusals: [string, Screen, string, string, RegExp, object?][] = [
    ["a page that never ends loading", { never: [{ kind: "network", detail: `${BASE}/api/datos?token=x` }] }, "camera_not_ready", "camera", /\/inicio/],
    ["an error answer", { status: 500 }, "page_error", "change", /500/],
    ["a page whose script broke before it drew", { errors: ["Uncaught no se pudo dibujar"], blank: true }, "page_error", "change", /no se pudo dibujar/],
    ["the app's login", { at: "/entrar" }, "login_required", "setup", /\/inicio/],
    ["a page that asks for a password at another address", { at: "/acceso", asksPassword: true }, "login_required", "setup", /\/inicio/],
    ["a 404", { status: 404 }, "page_not_found", "change", /404/],
    ["a not-found page answered 200", { heads: "Página no encontrada" }, "page_not_found", "change", /Página no encontrada/],
    ["another page", { at: "/otra" }, "wrong_address", "change", /\/otra/],
  ];
  for (const [name, screen, reason, owner, says, view] of refusals)
    test(`${name} is a failure with its reason and owner, never a good photo`, async () => {
      const { still, rows } = await take(screen, view);
      assert.deepEqual([still.status, still.reason, still.owner], ["error", reason, owner], still.error ?? "");
      assert.match(still.error ?? "", says);
      assert.doesNotMatch(still.error ?? "", /token/);
      assert.deepEqual(rows.map((r) => [r.status, r.reason, r.proof?.http_status]), [["error", reason, screen.status ?? 200]]);
      assert.equal(still.proof?.http_status, screen.status ?? 200);
    });
});

describe("the nightly rehearsal", () => {
  let raw: pg.Client;
  let handle: ReturnType<typeof makeDb>;
  before(async () => {
    raw = await resetTestDb();
    handle = makeDb();
  });
  after(async () => {
    await handle.close();
    await raw.end();
  });
  const TZ = "America/Mexico_City";
  const at = (iso: string) => new Date(iso); // UTC-6
  const W = { from: at("2026-12-22T13:00:00Z"), to: at("2026-12-23T13:00:00Z") };
  const cases = (bad?: string) => JSON.stringify(CASOS.map((c) => ({ key: c.key, name: c.name, ok: c.key !== bad, ms: 10, reason: c.key === bad ? "camera_not_ready" : null, detail: c.key === bad ? "nunca" : null })));
  const items = async () => {
    const stored: BriefSettings = { ...structuredClone(DEFAULT_SETTINGS), language: "es" };
    const facts = await buildFacts(handle.db, W);
    return mergeBrief({
      settings: resolveBriefSettings(stored, { PLANIA_TZ: TZ }),
      projects: briefProjects([], stored),
      facts: { projects: [], source_errors: [], camera_rehearsal: facts.camera_rehearsal },
      generatedAt: "2026-12-23T07:00:00-06:00",
      window: { from: "2026-12-22T07:00:00-06:00", to: "2026-12-23T07:00:00-06:00" },
      brief: { ok: true, data: { items: [] } },
      ideas: null,
    } as MergeInput).items.filter((i) => i.title.includes("cámara"));
  };

  test("there is a case for each of the eleven failures and the poster colour, each saying what a correct photo is", () => {
    assert.equal(CASOS.length, 15);
    assert.equal(new Set(CASOS.map((c) => c.key)).size, CASOS.length);
    for (const c of CASOS) assert.ok(c.correct.length > 20 && c.from, c.key);
  });
  test("once a night, from one o'clock; a good one adds nothing to the Brief", async () => {
    let runs = 0;
    const run = async () => (runs++, cases());
    assert.deepEqual(await runRehearsal(handle.db, at("2026-12-22T06:30:00Z"), { run, tz: TZ }), {});
    assert.equal((await buildFacts(handle.db, W)).camera_rehearsal, null);
    assert.deepEqual(await runRehearsal(handle.db, at("2026-12-22T07:10:00Z"), { run, tz: TZ }), { rehearsed: 15, failed: 0 });
    assert.deepEqual(await runRehearsal(handle.db, at("2026-12-22T07:20:00Z"), { run, tz: TZ }), {});
    assert.equal(runs, 1);
    assert.equal((await lastRehearsal(handle.db))?.ok, true);
    assert.deepEqual(await items(), []);
  });
  test("a case that fails is in the Brief's data and is an item of its own", async () => {
    await runRehearsal(handle.db, at("2026-12-23T07:10:00Z"), { run: async () => cases("barra-fija"), tz: TZ });
    const { camera_rehearsal: r } = await buildFacts(handle.db, W);
    assert.deepEqual([r?.cases, r?.failed.map((c) => [c.key, c.reason, c.detail]), r?.error], [15, [["barra-fija", "camera_not_ready", "nunca"]], null]);
    const [item] = await items();
    assert.equal(item?.status, "needs_you");
    assert.match(item?.detail ?? "", /1 de 15 pruebas: Barra fija/);
  });
  test("one that could not run says so; an install without the rehearsal app is left alone", async () => {
    await runRehearsal(handle.db, at("2026-12-24T07:10:00Z"), { run: async () => Promise.reject(new Error("stopped by SIGTERM")), tz: TZ });
    assert.equal((await lastRehearsal(handle.db))?.error, "stopped by SIGTERM");
    assert.match((await items())[0]?.title ?? "", /no pudo ensayar/);
    assert.deepEqual(await runRehearsal(handle.db, at("2026-12-25T07:10:00Z"), { run: async () => assert.fail("nothing to run"), exists: () => false, tz: TZ }), {});
  });
});
