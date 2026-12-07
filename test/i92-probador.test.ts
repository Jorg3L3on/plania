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
const prueba = await import("../src/captures/prueba.js");
type Deps = import("../src/captures/prueba.js").PruebaDeps;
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
