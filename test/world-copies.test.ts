// PLA-I84-1: El mundo on the copies Plania already has. Old is the start copy pinned to the merge base (<db>_prueba),
// new the delivery copy at the branch head (<db>_entrega), or the initiative's copy for a ticket on its initiative's
// branch. No world-only worktree or database. A blank copy is created through the server's `postgres` database, never
// the app's, built by the version's migrations and filled with the invented people over stdin; one world copy runs on
// the machine at a time, held by a runner_reservations row. Fake git, processes and psql; one real-Postgres check that
// skips when no local Postgres answers. Test DB only.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const TMP = mkdtempSync(path.join(tmpdir(), "plania-world-copies-"));
process.env.PLANIA_CAPTURES_DIR = path.join(TMP, "captures");
const WT_ROOT = path.join(TMP, "worktrees");
const { makeDb } = await import("../src/db/client.js");
const prueba = await import("../src/captures/prueba.js");
const world = await import("../src/world/world.js");
type Deps = import("../src/captures/prueba.js").PruebaDeps;
type Json = Record<string, any>;

let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];

// Git: three commits. OLD is where the change branched from sandbox, NEW its head, MAIN sandbox's head today.
const OLD = "0ld0ld0ld0ld0ld0ld0ld0ld0ld0ld0ld0ld0ld0".replace(/l/g, "1");
const NEW = "ae5ae5ae5ae5ae5ae5ae5ae5ae5ae5ae5ae5ae5a";
const MAIN = "c0ffeec0ffeec0ffeec0ffeec0ffeec0ffeec0ff";
const resolve = (ref: string): string => {
  const r = ref.replace(/\^\{commit\}$/, "");
  if (/^[0-9a-f]{40}$/.test(r)) return r;
  if (r === "origin/sandbox" || r === "sandbox") return MAIN;
  return NEW; // origin/<branch>
};
const heads = new Map<string, string>();
let gitCalls: string[][] = [];
const fakeGit = async (args: string[], cwd?: string) => {
  gitCalls.push(args);
  const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
  if (args[0] === "worktree" && args[1] === "add") {
    mkdirSync(args[3]!, { recursive: true });
    heads.set(args[3]!, resolve(args[4]!));
    return ok();
  }
  if (args[0] === "checkout" && args[1] === "--detach") {
    heads.set(cwd!, resolve(args[2]!));
    return ok();
  }
  if (args[0] === "merge-base") return ok(`${OLD}\n`);
  if (args[0] === "rev-parse" && args[1] === "--abbrev-ref") return ok("HEAD\n");
  if (args[0] === "rev-parse" && args[1] === "HEAD") return ok(`${heads.get(cwd!) ?? ""}\n`);
  if (args[0] === "rev-parse") return ok(`${resolve(args[args.length - 1]!)}\n`);
  return ok();
};

// Processes: each spawn answers on its PORT at once; the most ever alive together is kept.
type Child = { pid: number; port: number; env: NodeJS.ProcessEnv; cwd: string };
let children: Child[] = [];
let alive = new Set<number>();
let maxAlive = 0;
let events: string[] = [];
let nextPid = 31000;
let upPorts = new Set<number>();
const fakeSpawn: Deps["spawn"] = (_command, { cwd, env }) => {
  const c = { pid: nextPid++, stdout: { on: () => undefined }, stderr: { on: () => undefined }, once: () => undefined };
  const port = Number(env.PORT);
  children.push({ pid: c.pid, port, env, cwd });
  alive.add(c.pid);
  maxAlive = Math.max(maxAlive, alive.size);
  events.push(`spawn ${path.basename(cwd)}`);
  upPorts.add(port);
  return c as any;
};
const fakeKill = (pid: number) => {
  const ch = children.find((c) => c.pid === pid);
  if (ch && alive.delete(pid)) {
    events.push(`kill ${path.basename(ch.cwd)}`);
    upPorts.delete(ch.port);
  }
};

// psql: every command is kept with its environment; databases are a set of names.
type Exec = { command: string; env: Record<string, string>; stdin?: string };
let execs: Exec[] = [];
let bases = new Set<string>();
const fakeExec: Deps["exec"] = async (command, opts) => {
  const env = (opts?.env ?? {}) as Record<string, string>;
  execs.push({ command, env, stdin: (opts as { stdin?: string } | undefined)?.stdin });
  const listQ = /datname in \('([^']+)', '([^']+)'\)/.exec(command);
  if (listQ) return { code: 0, stdout: [listQ[1], listQ[2]].filter((n) => bases.has(n!)).join("\n"), stderr: "" };
  for (const m of command.matchAll(/drop database if exists ([A-Za-z0-9_]+)/g)) bases.delete(m[1]!);
  for (const m of command.matchAll(/create database ([A-Za-z0-9_]+)/g)) bases.add(m[1]!);
  return { code: 0, stdout: "", stderr: "" };
};

const deps = (over: Partial<Deps> = {}): Deps => ({
  git: fakeGit,
  spawn: fakeSpawn,
  kill: fakeKill,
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
  readPg: async () => ({ ok: false }),
  ...over,
});
let machine: Awaited<ReturnType<NonNullable<import("../src/world/world.js").WorldDeps["machine"]>>> = null;
const worldDeps = () => world.setWorldDeps({ git: fakeGit, env: { ...process.env, PLANIA_WORKTREES_ROOT: WT_ROOT }, machine: async () => machine, waitMs: 3_000, pollMs: 5 });

const REPO = path.join(TMP, "repos", "zigzag");
const APP_URL = "postgres://zz@localhost:5432/zz_dev";
let pid = "";
const capture = { start_command: "npm run dev -- --port {port}", port: 3300, pages: [{ key: "inicio", path: "/", label: "Inicio" }], database: { env_var: "DATABASE_URL", migrate_command: "npm run db:migrate" } };
const setWorld = (w: Json) => raw.query(`update projects set settings = settings || $1::jsonb where slug = 'zigzag'`, [JSON.stringify({ world: w, sealed: { runs: "all" } })]);
const ticket = (key: string, branch: string | null, parent: string | null = null) =>
  raw.query(`insert into tasks (project_id, key, title, kind, status, scope, branch, parent_id) values ($1, $2, $3, 'ticket', 'In progress', 's', $4, $5)`, [pid, key, `Cambio ${key}`, branch, parent]);

before(async () => {
  raw = await resetTestDb();
  ({ db } = makeDb());
  mkdirSync(REPO, { recursive: true });
  writeFileSync(path.join(REPO, ".env.local"), `DATABASE_URL=${APP_URL}\n`);
  pid = (await raw.query(`select id from projects where slug = 'zigzag'`)).rows[0].id;
  await raw.query(`update projects set settings = settings || $1::jsonb where slug = 'zigzag'`, [JSON.stringify({ capture, local: { repo_path: REPO } })]);
  await setWorld({ on: true });
  await ticket("ZZ-901", "jl/zz-carrito");
  await ticket("ZZ-902", "jl/zz-pagos");
  const ini = await raw.query(`insert into tasks (project_id, key, title, kind, status, scope, branch, base_branch) values ($1, 'ZZ-I9', 'Iniciativa', 'initiative', 'Active', 's', 'jl/zz-ini', 'main') returning id`, [pid]);
  await ticket("ZZ-I9-1", "jl/zz-ini", ini.rows[0].id);
});

after(async () => {
  prueba.stopAll();
  world.resetWorld();
  world.setWorldDeps(null);
  await raw.end();
  rmSync(TMP, { recursive: true, force: true });
});

beforeEach(async () => {
  prueba.stopAll();
  prueba.resetPrueba();
  world.resetWorld();
  prueba.setPruebaDeps(deps());
  worldDeps();
  machine = null;
  await setWorld({ on: true });
  await raw.query(`delete from runner_reservations`);
  rmSync(WT_ROOT, { recursive: true, force: true });
  heads.clear();
  bases = new Set(["zz_dev"]);
  gitCalls = [];
  children = [];
  alive = new Set();
  maxAlive = 0;
  events = [];
  execs = [];
  upPorts = new Set();
});

const reservations = async () => (await raw.query(`select holder, label from runner_reservations order by holder`)).rows as { holder: string; label: string }[];
const reason = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; detail?: Json };
    return { code: err.code, ...(err.detail ?? {}) } as Json;
  }
  throw new Error("expected a refusal");
};
const live = (lane: "sandbox" | "entrega" | "iniciativa", key?: string) => prueba.copyWorldInfo("zigzag", lane, key)?.phase === "live";
const until = async (f: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!f()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
};

test("I84-1: old is the start copy pinned to the merge base, on a blank <db>_prueba made through the server's postgres database", async () => {
  const r = await world.openWorld(db, { project: "zigzag", key: "ZZ-901", version: "old" });
  assert.equal(r.version, "old");
  assert.deepEqual(r.versions, { old: OLD, new: NEW });
  assert.equal(r.copy.lane, "sandbox");
  assert.equal(r.copy.commit, OLD);
  assert.equal(r.copy.database, "zz_dev_prueba");
  assert.ok(r.copy.worktree!.endsWith(path.join("zigzag", "_prueba")));
  assert.equal(r.data!.real_data, false);
  assert.equal(r.data!.people, 12);
  assert.ok(gitCalls.some((g) => g[0] === "worktree" && g[1] === "add" && g[4] === OLD), "the worktree is checked out at the merge base");
  // Blank: no dump, no template; created and dropped through /postgres; the app's URL is in no environment.
  assert.ok(!execs.some((e) => /pg_dump|template/.test(e.command)));
  const made = execs.find((e) => /create database zz_dev_prueba/.test(e.command))!;
  assert.equal(new URL(made.env.PLANIA_BASE_URL!).pathname, "/postgres");
  assert.ok(!execs.some((e) => Object.values(e.env).includes(APP_URL)), "the app's database URL is never handed to a command");
  // The version's own migrations build it, then the people go in over stdin.
  const migrate = execs.findIndex((e) => e.command === "npm run db:migrate");
  assert.ok(migrate > execs.indexOf(made));
  assert.equal(execs[migrate]!.env.DATABASE_URL, "postgres://zz@localhost:5432/zz_dev_prueba");
  const people = execs.filter((e) => e.stdin);
  assert.equal(people.length, 1);
  assert.match(people[0]!.command, /psql "\$PLANIA_COPY_URL" .*-f -/);
  assert.equal((people[0]!.stdin!.match(/insert into plania_people/g) ?? []).length, 12);
  assert.ok(!people[0]!.command.includes("plania_people"), "the SQL is never on the command line");
  // No world-only copy.
  assert.ok(![...gitCalls.flat(), ...execs.map((e) => e.command)].some((s) => /_mundo/.test(s)));
  assert.deepEqual(await reservations(), [{ holder: "world:zigzag:ZZ-901", label: "Copia del mundo ZZ-901" }]);
  const fp = (await raw.query(`select purpose, details from footprints where kind = 'server' and released_at is null`)).rows;
  assert.equal(fp.length, 1);
  assert.equal(fp[0].details.world, true);
  assert.equal(fp[0].details.version, "old");
});

test("I84-1: a second open of the same version reuses the copy and does not load the people again", async () => {
  await world.openWorld(db, { project: "zigzag", key: "ZZ-901", version: "old" });
  const spawns = children.length;
  const r = await world.openWorld(db, { project: "zigzag", key: "ZZ-901", version: "old" });
  assert.equal(children.length, spawns);
  assert.equal(execs.filter((e) => e.stdin).length, 1);
  assert.equal(r.copy.commit, OLD);
});

test("I84-1: new is the delivery copy at the head; old goes off before new starts and the two are never alive together", async () => {
  await world.openWorld(db, { project: "zigzag", key: "ZZ-901", version: "old" });
  const r = await world.openWorld(db, { project: "zigzag", key: "ZZ-901", version: "new" });
  assert.equal(r.copy.lane, "entrega");
  assert.equal(r.copy.commit, NEW);
  assert.equal(r.copy.database, "zz_dev_entrega");
  assert.deepEqual(events, ["spawn _prueba", "kill _prueba", "spawn _entrega"]);
  assert.equal(maxAlive, 1);
  assert.deepEqual(world.worldSlot(), { project: "zigzag", key: "ZZ-901", version: "new", lane: "entrega" });
  assert.equal((await reservations()).length, 1);
  const closed = await world.closeWorld(db, { project: "zigzag", key: "ZZ-901" });
  assert.deepEqual(closed.removed, ["zigzag::entrega"]);
  assert.equal(alive.size, 0);
  assert.equal(world.worldSlot(), null);
  assert.deepEqual(await reservations(), []);
});

test("I84-1: old and new asked at once are served one after the other", async () => {
  const [a, b] = await Promise.all([
    world.openWorld(db, { project: "zigzag", key: "ZZ-901", version: "old" }),
    world.openWorld(db, { project: "zigzag", key: "ZZ-901", version: "new" }),
  ]);
  assert.equal(a.copy.commit, OLD);
  assert.equal(b.copy.commit, NEW);
  assert.equal(maxAlive, 1);
});

test("I84-1: a ticket on its initiative's branch gets new on the initiative's copy", async () => {
  const r = await world.openWorld(db, { project: "zigzag", key: "ZZ-I9-1", version: "new" });
  assert.equal(r.copy.lane, "iniciativa");
  assert.equal(r.copy.database, "zz_dev_ini_zz_i9");
  const made = execs.find((e) => /create database zz_dev_ini_zz_i9/.test(e.command))!;
  assert.ok(!/pg_dump/.test(made.command));
  assert.equal(new URL(made.env.PLANIA_BASE_URL!).pathname, "/postgres");
  assert.ok(r.warnings.some((w) => /initiative's copy/.test(w)));
  await world.closeWorld(db, { project: "zigzag", key: "ZZ-I9-1" });
});

test("I84-1: one world on the machine: another change is refused with world_busy; a short machine with machine_short", async () => {
  await world.openWorld(db, { project: "zigzag", key: "ZZ-901", version: "new" });
  const busy = await reason(world.openWorld(db, { project: "zigzag", key: "ZZ-902", version: "new" }));
  assert.equal(busy.code, "WORLD_UNAVAILABLE");
  assert.equal(busy.reason, "world_busy");
  assert.deepEqual(busy.held_by, { project: "zigzag", key: "ZZ-901" });
  await world.closeWorld(db, { project: "zigzag", key: "ZZ-901" });
  machine = { freeMb: 300, freeDiskGb: 50 };
  const short = await reason(world.openWorld(db, { project: "zigzag", key: "ZZ-902", version: "new" }));
  assert.equal(short.reason, "machine_short");
  assert.equal(short.free_mb, 300);
  assert.equal(world.worldSlot(), null);
  assert.deepEqual(await reservations(), []);
  assert.equal(children.length, 1, "nothing started for the refused change");
});

test("I84-1: the world copy turned off from outside gives the slot and its reservation back", async () => {
  await world.openWorld(db, { project: "zigzag", key: "ZZ-901", version: "new" });
  await prueba.apagarEntrega(db, "zigzag");
  await until(() => world.worldSlot() === null);
  for (let i = 0; i < 50 && (await reservations()).length; i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(await reservations(), []);
  // A reservation left by an earlier server is swept at the first open.
  world.resetWorld();
  await raw.query(`insert into runner_reservations (label, slots, holder, expires_at) values ('Copia del mundo X', 1, 'world:zigzag:ZZ-OLD', now() + interval '1 hour')`);
  await world.openWorld(db, { project: "zigzag", key: "ZZ-902", version: "new" });
  assert.deepEqual((await reservations()).map((r) => r.holder), ["world:zigzag:ZZ-902"]);
  await world.closeWorld(db, { project: "zigzag", key: "ZZ-902" });
});

test("I84-1: the owner's start copy, live at its head, is live there again after close_world", async () => {
  await prueba.encender(db, "zigzag", { stills: false });
  await until(() => live("sandbox"));
  prueba.setKeep("zigzag", "sandbox", null, true);
  assert.equal(prueba.copyWorldInfo("zigzag", "sandbox")!.commit, MAIN);
  const r = await world.openWorld(db, { project: "zigzag", key: "ZZ-901", version: "old" });
  assert.equal(r.copy.commit, OLD);
  await world.closeWorld(db, { project: "zigzag", key: "ZZ-901" });
  await until(() => live("sandbox"));
  const back = prueba.copyWorldInfo("zigzag", "sandbox")!;
  assert.equal(back.commit, MAIN);
  assert.equal(back.at, null);
  assert.equal(back.blank, false);
  assert.equal(back.keep, true);
  assert.equal(world.worldSlot(), null);
});

test("I84-1: with real_data on the copy is today's copy of the app's database, and no people are loaded", async () => {
  await setWorld({ on: true, real_data: true });
  const r = await world.openWorld(db, { project: "zigzag", key: "ZZ-901", version: "new" });
  assert.equal(r.data!.real_data, true);
  assert.equal(r.data!.people, 0);
  // Made from the app's database, as every copy is (through its refreshed template).
  assert.ok(execs.some((e) => /create database zz_dev_entrega template|pg_dump/.test(e.command) && e.env.PLANIA_BASE_URL === APP_URL));
  assert.equal(execs.filter((e) => e.stdin).length, 0);
  await world.closeWorld(db, { project: "zigzag", key: "ZZ-901" });
});

test("I84-1: with no database of its own the copy runs and says so, with no data", async () => {
  await raw.query(`update projects set settings = jsonb_set(settings, '{capture}', (settings->'capture') - 'database') where slug = 'zigzag'`);
  try {
    const r = await world.openWorld(db, { project: "zigzag", key: "ZZ-901", version: "new" });
    assert.equal(r.data, null);
    assert.ok(r.warnings.some((w) => /no database of its own/.test(w)));
    await world.closeWorld(db, { project: "zigzag", key: "ZZ-901" });
  } finally {
    await raw.query(`update projects set settings = settings || $1::jsonb where slug = 'zigzag'`, [JSON.stringify({ capture })]);
  }
});

// A real Postgres: the blank copy is made with the app's database absent, so nothing can have read it.
const PG_USER = process.env.PLANIA_TEST_PGUSER ?? (process.platform === "win32" ? "postgres" : userInfo().username);
const pgAnswers = (() => {
  try {
    execFileSync("psql", ["-X", "-tA", "-c", "select 1", `postgres://${PG_USER}@localhost:5432/postgres`], { stdio: "pipe", timeout: 5000 });
    return true;
  } catch {
    return false;
  }
})();

test("I84-1: on a real Postgres a blank copy is built while the app's database does not even exist", { skip: pgAnswers ? false : "no local Postgres answers" }, async () => {
  const app = `worldapp_${process.pid}`;
  const url = `postgres://${PG_USER}@localhost:5432/${app}`;
  const wt = path.join(TMP, "real-wt");
  mkdirSync(wt, { recursive: true });
  writeFileSync(path.join(wt, ".env.local"), `DATABASE_URL=${url}\n`);
  const q = (sql: string, on = "postgres") => execFileSync("psql", ["-X", "-tA", "-c", sql, `postgres://${PG_USER}@localhost:5432/${on}`], { stdio: "pipe" }).toString().trim();
  prueba.setPruebaDeps({ ...deps(), exec: undefined });
  try {
    const made = await prueba.makeCopyDatabase(db, {
      slug: "zigzag",
      wt,
      envFile: ".env.local",
      cfg: { env_var: "DATABASE_URL", migrate_command: `psql "$DATABASE_URL" -X -q -c 'create table migrated (x int)'` },
      suffix: "_prueba",
      purpose: "test",
      footprints: false,
      source: "blank",
    });
    assert.ok(made.ok, JSON.stringify(made));
    assert.equal(q(`select count(*) from pg_database where datname = '${app}'`), "0", "the app's database was never made or read");
    assert.equal(q(`select count(*) from information_schema.tables where table_name = 'migrated'`, `${app}_prueba`), "1");
    if (made.ok) await made.drop();
    assert.equal(q(`select count(*) from pg_database where datname = '${app}_prueba'`), "0");
  } finally {
    try {
      q(`drop database if exists ${app}_prueba with (force)`);
    } catch {
      /* gone */
    }
  }
});
