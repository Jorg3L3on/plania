// PLA-I92-3 and PLA-I92-4 (guided test 7). Two deliveries reached the owner with «después» photos of the app's
// «Página no encontrada» while El Probador recorded a pass, and QA's photos of a copy whose database did not hold the
// capture user landed on /login. Here: a view that answers 404, or answers 200 with the app's not-found page, is a
// failed photo with its reason and never probador.pass ok; a view's path_command makes its path in the copy; every
// copy database (delivery, test, QA, initiative) runs capture.database.seed_command after its migrations, and a seed
// that fails is the copy's reason and no pass. Fake git, processes, psql and browser. Test DB only.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const TMP = mkdtempSync(path.join(tmpdir(), "plania-i92-"));
process.env.PLANIA_CAPTURES_DIR = path.join(TMP, "captures");
const WT_ROOT = path.join(TMP, "worktrees");
const { makeDb } = await import("../src/db/client.js");
const writes = await import("../src/mcp/writes.js");
const probador = await import("../src/captures/probador.js");
const store = await import("../src/captures/store.js");
const prueba = await import("../src/captures/prueba.js");
const { runCapture } = await import("../src/captures/run.js");
const { notFoundOf, notFoundInHtml } = await import("../src/captures/not-found.js");
type Deps = import("../src/captures/prueba.js").PruebaDeps;
type Browser = Awaited<ReturnType<import("../src/captures/chrome.js").LaunchBrowser>>;
type Json = Record<string, any>;

const until = async (f: () => boolean | Promise<boolean>, ms = 5000) => {
  const end = Date.now() + ms;
  while (!(await f())) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
};

let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];

const HEAD = "5a4db0c5a4db0c5a4db0c5a4db0c5a4db0c5a4db";
const fakeGit = async (args: string[]) => {
  if (args[0] === "worktree" && args[1] === "add") mkdirSync(args[3]!, { recursive: true });
  if (args[0] === "rev-parse" && args[1] === "--abbrev-ref") return { code: 0, stdout: "HEAD\n", stderr: "" };
  if (args[0] === "rev-parse") return { code: 0, stdout: `${HEAD}\n`, stderr: "" };
  return { code: 0, stdout: "", stderr: "" };
};
let nextPid = 9200;
const fakeSpawn: Deps["spawn"] = () => ({ pid: nextPid++, stdout: { on: () => undefined }, stderr: { on: () => undefined }, once: () => undefined }) as any;

// psql, migrate and seed: every command is kept with its env; the seed's exit code is the test's.
let execs: { command: string; cwd: string; env: Record<string, string> }[] = [];
let seedCode = 0;
const SEED = "npm run db:seed:capture";
const MIGRATE = "npm run db:migrate";
const fakeExec: Deps["exec"] = async (command, opts) => {
  execs.push({ command, cwd: opts.cwd, env: (opts.env ?? {}) as Record<string, string> });
  if (command === SEED) return seedCode === 0 ? { code: 0, stdout: "seeded\n", stderr: "" } : { code: seedCode, stdout: "", stderr: "Error: duplicate key value violates unique constraint\n" };
  if (/datname in/.test(command)) return { code: 0, stdout: "", stderr: "" };
  return { code: 0, stdout: "", stderr: "" };
};
let upPorts = new Set<number>();
const deps = (over: Partial<Deps> = {}): Deps => ({
  git: fakeGit,
  spawn: fakeSpawn,
  kill: () => undefined,
  alive: () => false,
  exec: fakeExec,
  up: async (url) => upPorts.has(Number(new URL(url).port)),
  portBusy: async () => false,
  env: { ...process.env, PLANIA_WORKTREES_ROOT: WT_ROOT },
  pollMs: 5,
  readyMs: 2_000,
  stopGraceMs: 10,
  sweep: false,
  signals: false,
  footprints: false,
  readPg: async () => ({ ok: false }) as never,
  ...over,
});

const REPO = path.join(TMP, "repo");
const APP_URL = "postgres://zz@localhost:5432/zz_dev";
const DB_CFG = { env_var: "DATABASE_URL", migrate_command: MIGRATE, seed_command: SEED };
const SETTINGS = (extra: Json = {}) => ({
  start_command: "npm run dev -- --port {port}",
  port: 3000,
  ready_path: "/",
  pages: [{ key: "inicio", path: "/", label: "Inicio" }],
  ...extra,
});
const setCapture = (capture: Json) =>
  raw.query(`update projects set settings = settings || jsonb_build_object('capture', $1::jsonb, 'local', jsonb_build_object('repo_path', $2::text)) where slug = 'zigzag'`, [JSON.stringify(capture), REPO]);

before(async () => {
  raw = await resetTestDb();
  ({ db } = makeDb());
  mkdirSync(REPO, { recursive: true });
  writeFileSync(path.join(REPO, ".env.local"), `DATABASE_URL=${APP_URL}\nAUTH_SECRET=from-the-app-file\n`);
  await setCapture(SETTINGS());
});
after(async () => {
  prueba.stopAll();
  await raw.end();
  rmSync(TMP, { recursive: true, force: true });
});
beforeEach(async () => {
  prueba.resetPrueba();
  prueba.resetPlantillasForTests();
  prueba.setPruebaDeps(deps());
  execs = [];
  seedCode = 0;
  upPorts = new Set();
  await setCapture(SETTINGS());
});

const ctx = { actor: { agent: "t", session_id: "s-i92", machine: "ci" } };
async function delivery(title: string, muestra: Json): Promise<string> {
  const t = await writes.createTask(db, { project: "zigzag", title, scope: "s", checks: ["ok"] } as never, ctx as never);
  await raw.query(`update tasks set muestra = $1::jsonb, branch = $2, status = 'In review' where key = $3`, [JSON.stringify(muestra), `jl/${t.key.toLowerCase()}`, t.key]);
  return t.key;
}
const taskRow = async (key: string) => (await raw.query(`select * from tasks where key = $1`, [key])).rows[0];
const passEvents = async (key: string) => (await raw.query(`select payload from events where task_key = $1 and type = 'probador.pass' order by id`, [key])).rows.map((r) => r.payload as Json);

// ---------------------------------------------------------------- PLA-I92-3: the not-found page

describe("PLA-I92-3: reading the not-found page", () => {
  test("a title that says not found, or Next's 404 heading, is the not-found page; the body never counts", () => {
    assert.equal(notFoundOf({ title: "404: This page could not be found.", heads: "" }), "404: This page could not be found.");
    assert.equal(notFoundOf({ title: "Página no encontrada · Filmia", heads: "Página no encontrada" }), "Página no encontrada");
    assert.equal(notFoundOf({ title: "", heads: "", next404: true }), "404");
    assert.equal(notFoundOf({ title: "Matrix (1999) · Filmia", heads: "Matrix\nReparto" }), null);
    assert.equal(notFoundOf({ title: "Citas", heads: "¿No encuentras tu cita?" }), null);
    assert.equal(notFoundOf(null), null);
    assert.equal(notFoundInHtml(`<html><head><title>404: This page could not be found.</title></head><body><h1 class="next-error-h1">404</h1></body></html>`), "404");
    assert.equal(notFoundInHtml(`<title>No encontrada</title><h1 class="x">Página <b>no encontrada</b></h1>`), "Página no encontrada");
    assert.equal(notFoundInHtml(`<title>Matrix</title><h1>Matrix</h1><p>No se encontraron reseñas</p>`), null, "a sentence in the body is the page's own data");
  });

  test("PLA-I92-3 (review): a heading alone is a real empty state, not the not-found page; estado and empty-state views are never read so", async () => {
    assert.equal(notFoundOf({ title: "Filmia", heads: "No se encontraron películas" }), null, "an empty search");
    assert.equal(notFoundOf({ title: "Filmia", heads: "Página no encontrada" }), null, "a heading counts only with the title");
    assert.equal(notFoundInHtml(`<title>Buscar · Filmia</title><h2>No se encontró la película</h2>`), null);
    const { viewsOf } = await import("../src/captures/probador.js");
    const { caseViews } = await import("../src/captures/vacios.js");
    const vs = viewsOf({ frase: "f", vistas: [{ key: "a", label: "A", path: "/a" }, { key: "b", label: "B", path: "/b", estado: "sin resultados" }], pasos: ["1", "2", "3"] } as never);
    assert.equal(vs[0]!.empty_ok, undefined);
    assert.equal(vs[1]!.empty_ok, true);
    assert.equal(caseViews([{ key: "v", label: "V", path: "/v" }] as never)[0]!.empty_ok, true);
  });
});

// A browser over a pretend app: /titulos/tmdb/pelicula/603 exists; /titulos/tmdb/movie/603 answers 404;
// /compartir/titulo/x answers 200 with the app's own «Página no encontrada».
const BASE = "http://localhost:3999";
const fakeBrowser = (): (() => Promise<Browser>) => async () => {
  let at = `${BASE}/`;
  return {
    page: {
      async setViewport() {},
      async goto(url: string) {
        at = url;
        const p = new URL(url).pathname;
        return { status: p.startsWith("/titulos/tmdb/movie/") ? 404 : 200, url };
      },
      async evaluate<T>(js: string): Promise<T> {
        if (js === "location.href") return at as T;
        if (js === "location.pathname") return new URL(at).pathname as T;
        if (js.includes("__planiaHeads")) {
          const p = new URL(at).pathname;
          return (p.startsWith("/compartir/titulo/<") || p === "/compartir/titulo/%3Cenlace%3E" ? { title: "Página no encontrada · Filmia", heads: "Página no encontrada", next404: false } : p === "/buscar" ? { title: "Filmia", heads: "No se encontraron películas", next404: false } : { title: "Filmia", heads: "Matrix", next404: false }) as T;
        }
        if (js.includes("overlay")) return { overlay: "", body: "ok" } as T;
        throw new Error(`unexpected script ${js.slice(0, 40)}`);
      },
      async screenshot() {
        return Buffer.from("png");
      },
    },
    async close() {},
  } as unknown as Browser;
};

describe("PLA-I92-3: a view on the not-found page is a failed photo", () => {
  test("404 and a 200 that shows «Página no encontrada» are errors with their reason, marked not_found; the antes side calls them new screens", async () => {
    const t = await writes.createTask(db, { project: "zigzag", title: "Compartir un título", scope: "s", checks: ["ok"] } as never, ctx as never);
    const views = [
      { key: "ficha", label: "Ficha", path: "/titulos/tmdb/pelicula/603" },
      { key: "mal", label: "Ficha mal escrita", path: "/titulos/tmdb/movie/603" },
      { key: "compartir", label: "Compartir", path: "/compartir/titulo/<enlace>" },
      // PLA-I92-3 (review): an empty search is a real page; a view with estado is never read as the not-found page.
      { key: "buscar", label: "Buscar", path: "/buscar" },
      { key: "estado", label: "Estado", path: "/compartir/titulo/<enlace>", empty_ok: true },
    ];
    const despues = await runCapture(db, { project: "zigzag", checkout: TMP, base_url: BASE, commit: HEAD, branch: "jl/x", task_key: t.key, views, side: "despues", viewports: ["desktop"], actor: ctx.actor }, { launch: fakeBrowser(), fetch: (async () => new Response("ok")) as never, exec: fakeExec as never });
    const by = Object.fromEntries(despues.stills.map((s) => [s.page, s]));
    assert.equal(by.ficha!.status, "ok");
    assert.equal(by.mal!.status, "error");
    assert.equal(by.mal!.not_found, true);
    assert.match(by.mal!.error!, /\/titulos\/tmdb\/movie\/603 muestra la página de «no encontrada» \(404\)/);
    assert.equal(by.compartir!.status, "error");
    assert.equal(by.compartir!.not_found, true);
    assert.match(by.compartir!.error!, /«no encontrada» \(Página no encontrada\)/);
    assert.equal(by.buscar!.status, "ok", "«No se encontraron películas» as a heading is the page's own empty state");
    assert.equal(by.estado!.status, "ok", "empty_ok: the 200 page is never read as not-found");
    const antes = await runCapture(db, { project: "zigzag", checkout: TMP, base_url: BASE, commit: HEAD, branch: "sandbox", task_key: t.key, views, side: "antes", allow_missing: true, viewports: ["desktop"], actor: ctx.actor }, { launch: fakeBrowser(), fetch: (async () => new Response("ok")) as never, exec: fakeExec as never });
    const a = Object.fromEntries(antes.stills.map((s) => [s.page, s]));
    assert.equal(a.mal!.missing, true);
    assert.equal(a.compartir!.missing, true, "on the antes side the not-found page is a screen not there yet");
    assert.ok(!a.compartir!.not_found);
  });

  test("El Probador: one view on the not-found page fails the pass with its reason, even when the other view came out; never probador.pass ok", async () => {
    const muestra = { frase: "Se puede compartir un título.", vistas: [{ key: "ficha", label: "Ficha", path: "/titulos/tmdb/pelicula/603" }, { key: "mal", label: "Ficha mal escrita", path: "/titulos/tmdb/pelicula/604" }], pasos: ["a", "b", "c"] };
    const key = await delivery("Ficha con botón de compartir", muestra);
    upPorts.add(3000);
    upPorts.add(3001);
    const capture = async (d: typeof db, input: Json) => {
      const [p] = (await raw.query(`select id from projects where slug = 'zigzag'`)).rows;
      const [t] = (await raw.query(`select id from tasks where key = $1`, [input.task_key])).rows;
      const runId = crypto.randomUUID();
      const stills: Json[] = [];
      for (const vp of ["desktop", "phone"] as const)
        for (const v of input.views) {
          const base = { projectId: p.id, taskId: t.id, runId, pageKey: v.key, pageLabel: v.label, path: v.path, viewport: vp, width: 1280, height: 10, commit: null, branch: input.branch, actor: input.actor, side: input.side };
          const lost = input.side === "despues" && v.key === "mal";
          const row = lost
            ? await store.recordStill(d, "zigzag", { ...base, ok: false, error: `${v.path} muestra la página de «no encontrada» (404): esa ruta no existe en la copia`, url: null })
            : await store.recordStill(d, "zigzag", { ...base, ok: true, png: Buffer.from("png"), url: null });
          stills.push({ page: v.key, viewport: vp, status: row.status, id: row.id, ...(row.error ? { error: row.error } : {}), ...(lost ? { not_found: true } : {}) });
        }
      const ok = stills.filter((s) => s.status === "ok").length;
      return { run_id: runId, project: "zigzag", task_key: input.task_key, commit: null, branch: input.branch, base_url: input.base_url, ok, failed: stills.length - ok, stills } as never;
    };
    const s = await probador.probar(db, "zigzag", key, { capture: capture as never, pollMs: 5, waitMs: 3000, returnToTaller: false });
    assert.equal(s?.state, "fallo");
    assert.match(s!.error!, /Una vista salió como página no encontrada: \/titulos\/tmdb\/pelicula\/604 muestra la página de «no encontrada» \(404\)/);
    const events = await passEvents(key);
    assert.deepEqual(events.map((e) => e.ok), [false], "no probador.pass ok:true for a delivery photographed on the not-found page");
    assert.match(events[0]!.error, /no encontrada/);
  });
});

describe("PLA-I92-3: a view's path_command", () => {
  const MUESTRA = {
    frase: "Se puede compartir un título por enlace.",
    vistas: [{ key: "compartir", label: "Enlace para compartir", path: "/compartir/titulo/", path_command: "npx tsx scripts/share-link.ts --title i92" }],
    pasos: ["a", "b", "c"],
  };

  test("runs in the delivery copy with the app's env file and the copy's database, and the photo opens the path it printed", async () => {
    await setCapture(SETTINGS({ database: DB_CFG }));
    const key = await delivery("Enlace firmado", MUESTRA);
    upPorts.add(3000);
    upPorts.add(3001);
    const ran: Json[] = [];
    const seen: Json[] = [];
    const s = await probador.probar(db, "zigzag", key, {
      pollMs: 5,
      waitMs: 3000,
      returnToTaller: false,
      exec: async (command, opts) => {
        ran.push({ command, cwd: opts.cwd, env: opts.env });
        return { code: 0, stdout: "building…\n/compartir/titulo/i92.firma-abc\n", stderr: "" };
      },
      capture: (async (_d: unknown, input: Json) => {
        seen.push(input);
        return { run_id: crypto.randomUUID(), project: "zigzag", task_key: key, commit: null, branch: null, base_url: input.base_url, ok: 2, failed: 0, stills: [] };
      }) as never,
    });
    assert.equal(s?.state, "lista", JSON.stringify(s));
    const after = seen.find((x) => x.side === "despues")!;
    assert.equal(after.views[0].path, "/compartir/titulo/i92.firma-abc");
    const inDelivery = ran.find((r) => String(r.cwd).endsWith("entrega"))!;
    assert.ok(inDelivery, JSON.stringify(ran.map((r) => r.cwd)));
    assert.equal(inDelivery.command, MUESTRA.vistas[0]!.path_command);
    assert.equal(inDelivery.env.AUTH_SECRET, "from-the-app-file", "the app's env file");
    assert.equal(inDelivery.env.DATABASE_URL, "postgres://zz@localhost:5432/zz_dev_entrega", "the copy's database wins over the file's");
  });

  test("a command that fails or prints no path fails the pass with its reason", async () => {
    const key = await delivery("Enlace que no sale", MUESTRA);
    upPorts.add(3000);
    upPorts.add(3001);
    let shot = false;
    const s = await probador.probar(db, "zigzag", key, {
      pollMs: 5,
      waitMs: 3000,
      returnToTaller: false,
      exec: async () => ({ code: 0, stdout: "https://filmia.example.com/x\n", stderr: "" }),
      capture: (async () => ((shot = true), null)) as never,
    });
    assert.equal(s?.state, "fallo");
    assert.match(s!.error!, /No se pudo sacar la ruta de la vista «Enlace para compartir» con su comando: no imprimió una ruta que empiece con \//);
    assert.equal(shot, false, "no photo of a guessed path");
    assert.deepEqual((await passEvents(key)).map((e) => e.ok), [false]);
  });

  test("PLA-I92-3 (review): a copy with no working folder fails the pass with a plain reason; the command never runs in the server's folder", async () => {
    let ran = 0;
    const r = await probador.resolvePaths(MUESTRA as never, "", null, {}, { exec: (async () => (ran++, { code: 0, stdout: "/compartir/titulo/abc\n", stderr: "" })) as never });
    assert.equal(r.ok, false);
    assert.match((r as { error: string }).error, /No se pudo sacar la ruta de la vista «Enlace para compartir» con su comando: la copia de la entrega no tiene carpeta de trabajo/);
    assert.equal(ran, 0);
  });
});

// ---------------------------------------------------------------- PLA-I92-4: the seed on every copy

describe("PLA-I92-4: copy databases run the project's seed after their migrations", () => {
  const wtWithEnv = (name: string) => {
    const wt = path.join(TMP, name);
    mkdirSync(wt, { recursive: true });
    writeFileSync(path.join(wt, ".env.local"), `DATABASE_URL=${APP_URL}\nAUTH_SECRET=from-the-app-file\n`);
    return wt;
  };

  for (const suffix of ["_entrega", "_prueba", "_qa"] as const) {
    test(`${suffix}: migrate, then seed_command, in the checkout, on the copy's database with the app's env file`, async () => {
      const wt = wtWithEnv(`wt${suffix}`);
      const made = await prueba.makeCopyDatabase(db, { slug: "zigzag", wt, envFile: ".env.local", cfg: DB_CFG, suffix, purpose: "test", footprints: false });
      assert.ok(made.ok, JSON.stringify(made));
      const order = execs.map((e) => e.command).filter((c) => c === MIGRATE || c === SEED);
      assert.deepEqual(order, [MIGRATE, SEED]);
      const seed = execs.find((e) => e.command === SEED)!;
      assert.equal(seed.cwd, wt);
      assert.equal(seed.env.DATABASE_URL, `postgres://zz@localhost:5432/zz_dev${suffix}`);
      assert.equal(seed.env.AUTH_SECRET, "from-the-app-file");
    });
  }

  test("no seed_command: nothing is guessed; El mundo's blank copy never seeds", async () => {
    const wt = wtWithEnv("wt-noseed");
    const plain = await prueba.makeCopyDatabase(db, { slug: "zigzag", wt, envFile: ".env.local", cfg: { env_var: "DATABASE_URL", migrate_command: MIGRATE }, suffix: "_entrega", purpose: "t", footprints: false });
    assert.ok(plain.ok);
    const blank = await prueba.makeCopyDatabase(db, { slug: "zigzag", wt, envFile: ".env.local", cfg: DB_CFG, suffix: "_prueba", purpose: "t", footprints: false, source: "blank" });
    assert.ok(blank.ok);
    assert.equal(execs.filter((e) => e.command === SEED).length, 0);
  });

  test("a failing seed fails the copy with a plain reason and drops its database", async () => {
    seedCode = 1;
    const wt = wtWithEnv("wt-badseed");
    const made = await prueba.makeCopyDatabase(db, { slug: "zigzag", wt, envFile: ".env.local", cfg: DB_CFG, suffix: "_qa", purpose: "t", footprints: false });
    assert.equal(made.ok, false);
    assert.ok(!made.ok && made.error === `No se pudieron cargar los datos de prueba en la base de la copia (${SEED}); sin ellos el usuario de prueba no puede entrar`, JSON.stringify(made));
    assert.ok(!made.ok && made.tail.some((l) => /duplicate key/.test(l)));
    const seedAt = execs.findIndex((e) => e.command === SEED);
    assert.ok(execs.slice(seedAt).some((e) => /drop database if exists zz_dev_qa/.test(e.command)), "the half-made copy is dropped");
  });

  test("an initiative's copy seeds after its migrations on every start", async () => {
    await setCapture(SETTINGS({ database: DB_CFG }));
    upPorts.add(3000);
    upPorts.add(3001);
    await prueba.encenderIni(db, "zigzag", { key: "ZZ-I9", branch: "jl/zz-i9" });
    await until(() => prueba.iniRead("zigzag", "ZZ-I9")?.phase === "live");
    const order = execs.map((e) => e.command).filter((c) => c === MIGRATE || c === SEED);
    assert.deepEqual(order, [MIGRATE, SEED]);
    assert.equal(execs.find((e) => e.command === SEED)!.env.DATABASE_URL, "postgres://zz@localhost:5432/zz_dev_ini_zz_i9");
  });

  test("a failing seed: the initiative's copy fails with the reason", async () => {
    await setCapture(SETTINGS({ database: DB_CFG }));
    seedCode = 1;
    await prueba.encenderIni(db, "zigzag", { key: "ZZ-I8", branch: "jl/zz-i8" });
    await until(() => prueba.iniRead("zigzag", "ZZ-I8")?.phase === "failed");
    assert.match(prueba.iniRead("zigzag", "ZZ-I8")!.error ?? "", /No se pudieron cargar los datos de prueba/);
  });

  test("El Probador: a delivery copy whose seed fails is a failed pass with that reason, never probador.pass ok", async () => {
    await setCapture(SETTINGS({ database: DB_CFG }));
    seedCode = 1;
    const key = await delivery("Fotos con sesión", { frase: "Panel nuevo.", vistas: [{ key: "panel", label: "Panel", path: "/panel", session: true }], pasos: ["a", "b", "c"] });
    upPorts.add(3000);
    upPorts.add(3001);
    let shot = false;
    const s = await probador.probar(db, "zigzag", key, { pollMs: 5, waitMs: 3000, returnToTaller: false, capture: (async () => ((shot = true), null)) as never });
    assert.equal(s?.state, "fallo");
    assert.match(s!.error!, /No se pudieron cargar los datos de prueba en la base de la copia/);
    assert.equal(shot, false);
    const events = await passEvents(key);
    assert.deepEqual(events.map((e) => e.ok), [false]);
    assert.ok((await taskRow(key)).probador.error.includes(SEED));
  });
});
