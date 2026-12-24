// PLA-I125-1: one room per version, and one reader of its proof.
//   the reader   an initiative with five steps at five commits: the final review gets proof of the branch's head only; an
//                older photo comes apart, marked work, with its commit and its time; an unknown commit is never current;
//   the rooms    a real git repo and real databases (plania_test_*_sala only): each version has its own checkout and its
//                own clone, a second room does not see the first one's rows, a room ends when the branch moves on, and a
//                failure says why and whose it is;
//   migration    0113 runs twice, and holds the same two lists as src/captures/reasons.ts.
// No browser, no network, no real app.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import pg from "pg";
import { ADMIN_URL, PG_USER, resetTestDb, TEST_DB, useTestEnv } from "./helpers.js";
import { seedLooks } from "./look-photos.js";
import { needs } from "./platform.js";

useTestEnv();
const TMP = realpathSync(mkdtempSync(path.join(tmpdir(), "plania-i125-1-")));
process.env.PLANIA_CAPTURES_DIR = path.join(TMP, "captures");
const { makeDb } = await import("../src/db/client.js");
const { createTask } = await import("../src/mcp/writes.js");
const { findProject } = await import("../src/mcp/queries.js");
const one = await import("../src/runner/one-branch.js");
const { closePhotos, finalProof, stepProof } = await import("../src/captures/proof.js");
const { initiativeHead, sameCommit } = await import("../src/captures/version.js");
const { recordStill, StillWithoutCommit } = await import("../src/captures/store.js");
const reasons = await import("../src/captures/reasons.js");
const { holdRoom, prepareRoom, roomSuffix, stayInRoom, sweepRooms } = await import("../src/captures/rooms.js");
const { defaultGit } = await import("../src/runner/worktree.js");
const { deleteProject } = await import("../src/runner/delete-project.js");
const { resetPlantillasForTests } = await import("../src/captures/prueba.js");

type Json = Record<string, any>;
const A = { actor: { agent: "test-agent", session_id: "s-i125-1" } };
const sha = (c: string) => c.repeat(40);
const APP_DB = `${TEST_DB}_app`;
const REPO = path.join(TMP, "repo");
const ROOT = path.join(TMP, "worktrees");
let raw: pg.Client;
let admin: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd, stdio: "pipe" }).toString().trim();
const ev = (key: string, type: string, payload: Json) =>
  raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload) select project_id, id, key, $2, '{"agent":"t","session_id":"s"}'::jsonb, $3::jsonb from tasks where key = $1`, [key, type, JSON.stringify(payload)]);
const idOf = async (key: string) => (await raw.query("select id from tasks where key = $1", [key])).rows[0].id as string;
const databases = async () => (await admin.query("select datname from pg_database where datname like $1 order by 1", [`${APP_DB}%`])).rows.map((r) => r.datname as string);
async function onDb<T>(name: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: `postgres://${PG_USER}@localhost:5432/${name}` });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

let n = 0;
async function initiative(slug: string, steps: { view: string; path: string }[]): Promise<{ key: string; id: string; steps: string[] }> {
  n += 1;
  const i = (await createTask(db, { project: slug, kind: "initiative", title: `Módulo ${n}`, scope: "s" } as never, A as never)) as Json;
  await raw.query("update tasks set branch = $2, status = 'Active' where key = $1", [i.key, `plania/modulo-${n}`]);
  await ev(i.key, one.ONE_BRANCH_EVENT, { branch: `plania/modulo-${n}` });
  const keys: string[] = [];
  for (const [k, s] of steps.entries()) {
    const t = (await createTask(db, { project: slug, title: `Paso ${k + 1}`, scope: "s", checks: ["c"], work_type: "code", parent_key: i.key, phase: k + 1 } as never, A as never)) as Json;
    await raw.query("update tasks set status = 'In review', cambio = 'se_ve', muestra = $2::jsonb where key = $1", [t.key, JSON.stringify({ frase: `Se ve ${s.view}`, vistas: [{ key: s.view, label: s.view, path: s.path }] })]);
    keys.push(t.key);
  }
  return { key: i.key, id: await idOf(i.key), steps: keys };
}

before(async () => {
  raw = await resetTestDb();
  ({ db, close: closeDb } = makeDb());
  admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
});
after(async () => {
  await closeDb?.();
  await raw?.end();
  // Only ever this file's own databases: the test database's name, then _app.
  for (const d of await databases()) await admin.query(`drop database if exists "${d}" with (force)`);
  await admin?.end();
  rmSync(TMP, { recursive: true, force: true });
});

describe("the one reader", () => {
  test("five steps delivered at five commits: the final review's proof is of the head commit only", async () => {
    const commits = ["1", "2", "3", "4", "5"].map(sha);
    const i = await initiative("zigzag", ["uno", "dos", "tres", "cuatro", "cinco"].map((v) => ({ view: v, path: `/${v}` })));
    for (const [k, key] of i.steps.entries()) {
      await ev(key, one.STEP_COMMITS_EVENT, { from: k ? commits[k - 1] : null, to: commits[k], branch: `plania/modulo-${n}` });
      await seedLooks(db, "zigzag", key, [{ key: ["uno", "dos", "tres", "cuatro", "cinco"][k]!, path: `/${["uno", "dos", "tres", "cuatro", "cinco"][k]}` }], commits[k]!);
    }
    assert.equal(await initiativeHead(db, i.id), commits[4]);
    const f = (await finalProof(db, "zigzag", i.key))!;
    assert.equal(f.commit, commits[4]);
    assert.deepEqual(f.pasos.map((p) => p.fotos.map((x) => x.commit)), [[], [], [], [], [commits[4], commits[4]]]);
    // What is of an earlier version is not lost: it comes apart, and says so.
    assert.deepEqual(f.pasos.map((p) => p.trabajo.map((x) => [x.commit, x.proof])), [...commits.slice(0, 4).map((c) => [[c, "work"], [c, "work"]]), []]);
    assert.ok(f.pasos[0]!.trabajo.every((x) => !Number.isNaN(Date.parse(x.taken_at))), "with the time it was taken");

    // The close photographs the whole app at the head: each step's page has its proof, and no old photo is left over.
    const pages = ["uno", "dos", "tres", "cuatro", "cinco"].map((v) => ({ key: `pagina-${v}`, path: `/${v}` }));
    await seedLooks(db, "zigzag", i.key, pages, commits[4]!);
    await raw.query("update capture_stills set side = null where task_id = $1", [i.id]);
    const g = (await finalProof(db, "zigzag", i.key))!;
    for (const p of g.pasos) assert.deepEqual([p.fotos.map((x) => [x.viewport, x.commit, x.proof]), p.trabajo], [[["desktop", commits[4], "current"], ["phone", commits[4], "current"]], []], p.title);
    assert.equal((await closePhotos(db, "zigzag", i.id)).length, 10, "and the close's own photos are no longer dropped");
    // The branch moves on: none of them is of the version he would be asked about now.
    await ev(i.steps[4]!, one.STEP_COMMITS_EVENT, { from: commits[4], to: sha("6"), branch: `plania/modulo-${n}` });
    const h = (await finalProof(db, "zigzag", i.key))!;
    assert.deepEqual([h.commit, h.pasos.flatMap((p) => p.fotos), await closePhotos(db, "zigzag", i.id)], [sha("6"), [], []]);
  });

  test("a step's photo of an older commit, or of none, is labelled work, never current", async () => {
    const i = await initiative("zigzag", [{ view: "ficha", path: "/ficha" }]);
    const key = i.steps[0]!;
    await ev(key, one.STEP_COMMITS_EVENT, { from: null, to: sha("b"), branch: "x" });
    await seedLooks(db, "zigzag", key, [{ key: "ficha", path: "/ficha" }], sha("a"));
    const t = { id: await idOf(key), muestra: (await raw.query("select muestra from tasks where key = $1", [key])).rows[0].muestra };
    const old = await stepProof(db, "zigzag", t);
    assert.deepEqual([old.commit, old.fotos, old.trabajo.map((x) => [x.viewport, x.commit, x.proof])], [sha("b"), [], [["desktop", sha("a"), "work"], ["phone", sha("a"), "work"]]]);
    // One size photographed again: that one is current, and the other keeps its label.
    await seedLooks(db, "zigzag", key, [{ key: "ficha", path: "/ficha" }], sha("b"), { sizes: ["phone"] });
    const mixed = await stepProof(db, "zigzag", t);
    assert.deepEqual([mixed.fotos.map((x) => x.viewport), mixed.trabajo.map((x) => x.viewport)], [["phone"], ["desktop"]]);
    await raw.query("update capture_stills set commit = null where task_id = $1", [t.id]);
    const unknown = await stepProof(db, "zigzag", t);
    assert.deepEqual([unknown.fotos, unknown.trabajo.map((x) => x.commit)], [[], [null, null]]);
  });

  test("PLA-I125-7: a look from before rooms, of an earlier commit or of none, stays on an open card as a work photo", async () => {
    const i = await initiative("zigzag", [{ view: "vieja", path: "/vieja" }, { view: "suelta", path: "/suelta" }]);
    for (const [k, key] of i.steps.entries()) {
      await ev(key, one.STEP_COMMITS_EVENT, { from: null, to: sha(k ? "d" : "c"), branch: "x" });
      await seedLooks(db, "zigzag", key, [{ key: k ? "suelta" : "vieja", path: k ? "/suelta" : "/vieja" }], sha("c"));
    }
    await raw.query("update capture_stills set commit = null where task_id = $1", [await idOf(i.steps[1]!)]);
    const f = (await finalProof(db, "zigzag", i.key))!;
    assert.deepEqual(f.pasos.map((p) => [p.fotos.length, p.trabajo.length]), [[0, 2], [0, 2]]);
  });

  test("a pull request and a delivery seen in the same millisecond: the delivery's commit is the branch's end", async () => {
    const i = await initiative("zigzag", [{ view: "a", path: "/a" }]);
    await raw.query(
      `insert into pull_requests (project_id, repo, number, url, title, task_id, state, ci_state, head_sha, head_branch, base_branch, changed_files, updated_at) select project_id, 'a/z', 1, 'https://github.com/a/z/pull/1', 'pr', id, 'open', 'none', $2, branch, 'sandbox', 1, '2026-12-01T10:00:00.0001Z' from tasks where id = $1`,
      [i.id, sha("9")],
    );
    await ev(i.steps[0]!, one.STEP_COMMITS_EVENT, { from: null, to: sha("1"), branch: "x" });
    await raw.query("update events set created_at = '2026-12-01T10:00:00.0008Z' where task_key = $1 and type = $2", [i.steps[0], one.STEP_COMMITS_EVENT]);
    assert.equal(await initiativeHead(db, i.id), sha("1"));
    await raw.query("update pull_requests set updated_at = '2026-12-01T10:00:01Z' where task_id = $1", [i.id]);
    assert.equal(await initiativeHead(db, i.id), sha("9"), "seen later: the branch moved on");
  });

  test("PLA-I125-7: what a close read is as old as its start: a branch that moved during the close is not taken back", async () => {
    const i = await initiative("zigzag", [{ view: "a", path: "/a" }]);
    const at = (type: string, when: string) => raw.query("update events set created_at = $3 where task_key = $1 and type = $2", [i.key, type, when]);
    await ev(i.key, "close.started", { branch: "x" });
    await at("close.started", "2026-12-01T10:00:00Z");
    await raw.query("insert into branches (project_id, name, head_sha, head_at) select project_id, branch, $2, '2026-12-01T10:05:00Z' from tasks where id = $1", [i.id, sha("2")]);
    const room = async (commit: string, state: string, when: string) =>
      raw.query("insert into capture_rooms (project_id, task_id, commit, state, reason, owner, created_at) select project_id, id, $2, $3, $4, $5, $6 from tasks where id = $1", [i.id, commit, state, state === "failed" ? "setup_failed" : null, state === "failed" ? "setup" : null, when]);
    await room(sha("1"), "ready", "2026-12-01T10:06:00Z");
    assert.equal(await initiativeHead(db, i.id), sha("2"), "the room is of what the close read at its start");
    await ev(i.key, "close.checked", { commit: sha("1") });
    await at("close.checked", "2026-12-01T10:10:00Z");
    assert.equal(await initiativeHead(db, i.id), sha("2"));
    // The next close reads the branch again, at the commit it went back to.
    await ev(i.key, "close.started", { branch: "x" });
    await raw.query("update events set created_at = '2026-12-01T11:00:00Z' where id = (select max(id) from events where task_key = $1 and type = 'close.started')", [i.key]);
    await ev(i.key, "close.passed", { commit: sha("1") });
    await at("close.passed", "2026-12-01T11:10:00Z");
    assert.equal(await initiativeHead(db, i.id), sha("1"));
    // A room that could not be made says nothing about the branch.
    await room(sha("3"), "failed", "2026-12-01T12:00:00Z");
    assert.equal(await initiativeHead(db, i.id), sha("1"));
  });

  test("PLA-I125-7: a close says when it read the branch, which is not when it started", async () => {
    const i = await initiative("zigzag", [{ view: "a", path: "/a" }]);
    const put = async (key: string, type: string, payload: Json, when: string) => {
      await ev(key, type, payload);
      await raw.query("update events set created_at = $3 where id = (select max(id) from events where task_key = $1 and type = $2)", [key, type, when]);
    };
    // A step delivered between the close's start and its fetch, and one more push the fetch read.
    await put(i.steps[0]!, one.STEP_COMMITS_EVENT, { from: null, to: sha("1"), branch: "x" }, "2026-12-01T10:00:05Z");
    await put(i.key, "close.started", { branch: "x", commit: sha("2"), read_at: "2026-12-01T10:00:09Z" }, "2026-12-01T10:00:10Z");
    assert.equal(await initiativeHead(db, i.id), sha("2"));
    await raw.query("insert into capture_rooms (project_id, task_id, commit, state, created_at) select project_id, id, $2, 'ready', '2026-12-01T10:01:00Z' from tasks where id = $1", [i.id, sha("2")]);
    assert.equal(await initiativeHead(db, i.id), sha("2"), "so the sweep does not take away the room just made");
  });

  test("two names are one commit by a prefix of seven or more; an unknown one matches nothing", () => {
    assert.equal(sameCommit(sha("a"), sha("a").slice(0, 7)), true);
    assert.equal(sameCommit(sha("a"), sha("b")), false);
    for (const [a, b] of [[null, sha("a")], [sha("a"), null], [null, null], ["", ""], ["aaa", sha("a")]] as const) assert.equal(sameCommit(a, b), false);
  });

  test("a new still names its commit, or it is not kept", async () => {
    const p = await findProject(db, "zigzag");
    const still = { projectId: p.id, taskId: null, runId: crypto.randomUUID(), pageKey: "a", pageLabel: "A", path: "/", viewport: "desktop", width: 10, height: 10, branch: null, actor: A.actor, ok: false as const, error: "x", url: null };
    await assert.rejects(recordStill(db, "zigzag", { ...still, commit: null }), StillWithoutCommit);
    assert.equal((await recordStill(db, "zigzag", { ...still, commit: sha("a") })).commit, sha("a"));
  });

  test("a still keeps why it failed and what the camera saw, bounded and with no query in an address", async () => {
    const p = await findProject(db, "zigzag");
    const proof = { url: "http://localhost:1/a?token=x", http_status: 500, console_errors: Array.from({ length: 30 }, (_, k) => `e${k}`), failed_requests: [{ url: "http://localhost:1/api?key=y#z", status: null, error: "reset" }] };
    const still = { projectId: p.id, taskId: null, runId: crypto.randomUUID(), pageKey: "a", pageLabel: "A", path: "/", viewport: "desktop", width: 10, height: 10, branch: null, actor: A.actor, commit: sha("a"), url: null, proof };
    const bad = await recordStill(db, "zigzag", { ...still, ok: false, error: "x", reason: "page_error" });
    assert.deepEqual([bad.reason, bad.proof!.url, bad.proof!.console_errors.length, bad.proof!.failed_requests], ["page_error", "http://localhost:1/a", 20, [{ url: "http://localhost:1/api", status: null, error: "reset" }]]);
    const good = await recordStill(db, "zigzag", { ...still, ok: true, png: Buffer.from("png"), reason: "page_error" });
    assert.deepEqual([good.reason, good.proof!.http_status], [null, 500], "a good still has no reason");
    await assert.rejects(raw.query("update capture_stills set reason = 'otra' where id = $1", [bad.id]), /capture_stills_reason_check/);
  });
});

describe("migration 0113", () => {
  const sql = readFileSync(path.resolve(import.meta.dirname, "../drizzle/migrations/0113_capture_rooms.sql"), "utf8");
  test("it runs again on a database that has it, and changes nothing", async () => {
    const shape = async () => (await raw.query("select table_name, column_name, data_type, is_nullable from information_schema.columns where table_name in ('capture_rooms', 'capture_stills') order by 1, 2")).rows;
    const first = await shape();
    await raw.query(sql);
    await raw.query(sql);
    assert.deepEqual(await shape(), first);
    assert.ok(first.some((c) => c.table_name === "capture_stills" && c.column_name === "room_id"));
  });
  test("the reasons and their owners are the code's closed list", () => {
    const list = (name: string) => [...new RegExp(`${name} check \\([^\\n]*in \\(([^)]*)\\)`).exec(sql)![1]!.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
    assert.deepEqual(list("capture_rooms_reason_check").sort(), Object.keys(reasons.FAILURE_REASONS).sort());
    assert.deepEqual(list("capture_stills_reason_check").sort(), Object.keys(reasons.FAILURE_REASONS).sort());
    assert.deepEqual(list("capture_rooms_owner_check").sort(), [...reasons.FAILURE_OWNERS].sort());
  });
});

describe("the rooms", { skip: needs({ posix: true }) }, () => {
  const deps = () => ({ worktreeRoot: ROOT, footprints: false });
  const commits: string[] = [];
  const project = () => findProject(db, "salas");
  const rows = async (id: string) => (await raw.query("select state, commit, reason, owner, path, database, detail from capture_rooms where task_id = $1 order by created_at", [id])).rows as Json[];

  before(async () => {
    mkdirSync(path.join(REPO, "db"), { recursive: true });
    git(REPO, "init", "-q", "-b", "main");
    writeFileSync(path.join(REPO, ".gitignore"), ".env.local\nnode_modules\n");
    for (const v of ["uno", "dos", "tres"]) {
      writeFileSync(path.join(REPO, "pagina.txt"), v);
      git(REPO, "add", "-A");
      git(REPO, "commit", "-q", "-m", v);
      commits.push(git(REPO, "rev-parse", "HEAD"));
    }
    writeFileSync(path.join(REPO, ".env.local"), `DATABASE_URL=postgres://${PG_USER}@localhost:5432/${APP_DB}\n`);
    await admin.query(`create database "${APP_DB}"`);
    await onDb(APP_DB, (c) => c.query("create table pedidos (id int); insert into pedidos values (1), (2)"));
    resetPlantillasForTests();
    const capture = { start_command: "x --port {port}", port: 4100, pages: [], database: { env_var: "DATABASE_URL", migrate_command: "psql \"$DATABASE_URL\" -q -c 'alter table pedidos add column if not exists nota text'" } };
    await raw.query(`insert into projects (slug, title, key_prefix, runs_paused, settings) values ('salas', 'Salas', 'SAL', true, $1::jsonb)`, [JSON.stringify({ capture, local: { repo_path: REPO } })]);
  });

  test("each version has its own checkout and its own database: a second room does not see the first one's rows", async () => {
    const [i, j] = [await initiative("salas", []), await initiative("salas", [])];
    const a = await prepareRoom(db, { project: await project(), initiative: i, commit: commits[0]! }, deps());
    const b = await prepareRoom(db, { project: await project(), initiative: j, commit: commits[1]!.slice(0, 10) }, deps());
    assert.ok(a.ok && b.ok, JSON.stringify([a, b]));
    assert.equal(b.room.commit, commits[1], "a short name is resolved to the whole one");
    assert.notEqual(a.room.path, b.room.path);
    assert.deepEqual([a, b].map((r) => [readFileSync(path.join(r.room.path, "pagina.txt"), "utf8"), git(r.room.path, "rev-parse", "HEAD"), git(r.room.path, "rev-parse", "--abbrev-ref", "HEAD")]), [["uno", commits[0], "HEAD"], ["dos", commits[1], "HEAD"]]);
    assert.deepEqual([a.room.database, b.room.database], [a, b].map((r) => `${APP_DB}${roomSuffix(r.room.id)}`));
    assert.equal(a.env(1).DATABASE_URL, `postgres://${PG_USER}@localhost:5432/${a.room.database}`);
    await onDb(a.room.database!, (c) => c.query("insert into pedidos (id, nota) values (3, 'de la primera')"));
    const count = (name: string) => onDb(name, async (c) => Number((await c.query("select count(*)::int as n from pedidos")).rows[0].n));
    assert.deepEqual([await count(a.room.database!), await count(b.room.database!), await count(APP_DB)], [3, 2, 2]);
    assert.equal(a.room.data, b.room.data, "both started from the same rows");
    assert.ok((a.room.timings.total ?? 0) > 0 && a.room.timings.database !== undefined);

    // The same version again is the same room, with what is in it.
    const again = await prepareRoom(db, { project: await project(), initiative: i, commit: commits[0]! }, deps());
    assert.ok(again.ok && again.reused);
    assert.equal(again.room.id, a.room.id);
    assert.equal(again.env(1).DATABASE_URL, a.env(1).DATABASE_URL);
  });

  test("a room ends when the branch moves on or the initiative closes: folder and database go, the row stays", async () => {
    const i = await initiative("salas", [{ view: "a", path: "/a" }]);
    const first = await prepareRoom(db, { project: await project(), initiative: i, commit: commits[0]! }, deps());
    assert.ok(first.ok);
    await sweepRooms(db, deps());
    assert.equal((await rows(i.id))[0]!.state, "ready", "still the head: it stays");
    await ev(i.steps[0]!, one.STEP_COMMITS_EVENT, { from: null, to: commits[1], branch: "x" });
    await holdRoom(first.room.id, async () => {
      await sweepRooms(db, deps());
      assert.equal(existsSync(first.room.path), true, "never from under what is running in it");
    });
    assert.equal(await sweepRooms(db, deps()), 1);
    assert.deepEqual((await rows(i.id)).map((r) => [r.state, r.path, r.database]), [["expired", null, null]]);
    assert.equal(existsSync(first.room.path), false);
    assert.equal((await databases()).includes(first.room.database!), false);

    const second = await prepareRoom(db, { project: await project(), initiative: i, commit: commits[1]! }, deps());
    const third = await prepareRoom(db, { project: await project(), initiative: i, commit: commits[2]! }, deps());
    assert.ok(second.ok && third.ok);
    assert.deepEqual((await rows(i.id)).map((r) => r.state), ["expired", "expired", "ready"], "a new version's room ends the one before");
    await raw.query("update tasks set status = 'Done' where id = $1", [i.id]);
    assert.equal(await sweepRooms(db, deps()), 1);
    assert.equal(existsSync(third.room.path), false);
  });

  test("two calls at once for one version make one room", async () => {
    const i = await initiative("salas", []);
    const p = await project();
    const [a, b] = await Promise.all([prepareRoom(db, { project: p, initiative: i, commit: commits[2]! }, deps()), prepareRoom(db, { project: p, initiative: i, commit: commits[2]! }, deps())]);
    assert.ok(a.ok && b.ok);
    assert.equal(a.room.id, b.room.id);
    assert.equal((await rows(i.id)).length, 1);
  });

  test("a room that could not be made says why and whose failure it is, and leaves nothing behind", async () => {
    const i = await initiative("salas", []);
    const p = await project();
    const missing = await prepareRoom(db, { project: p, initiative: i, commit: sha("e") }, deps());
    assert.ok(!missing.ok);
    assert.deepEqual([missing.reason, missing.owner], ["setup_failed", "setup"]);
    const settings = structuredClone(p.settings);
    settings.capture!.database!.migrate_command = "echo 'the column exists' >&2; exit 1";
    const data = await prepareRoom(db, { project: { ...p, settings }, initiative: i, commit: commits[0]! }, deps());
    assert.ok(!data.ok);
    assert.deepEqual([data.reason, data.owner], ["data_failed", "data"]);
    const all = await rows(i.id);
    assert.deepEqual(all.map((r) => [r.state, r.reason, r.owner, r.path, r.database]), [["failed", "setup_failed", "setup", null, null], ["failed", "data_failed", "data", null, null]]);
    assert.match(all[1]!.detail, /the column exists/);
    assert.equal(git(REPO, "worktree", "list").split("\n").some((l) => l.includes(roomSuffix(data.room!.id))), false);
    assert.equal((await databases()).some((d) => d.endsWith(roomSuffix(data.room!.id))), false);
    assert.ok((await prepareRoom(db, { project: p, initiative: i, commit: commits[0]! }, deps())).ok, "and it can be made again");
  });

  test("a room the server was making when it stopped is closed at the next sweep", async () => {
    const i = await initiative("salas", []);
    await raw.query("insert into capture_rooms (project_id, task_id, commit) select project_id, id, $2 from tasks where id = $1", [i.id, commits[0]]);
    await sweepRooms(db, deps());
    assert.deepEqual((await rows(i.id)).map((r) => [r.state, r.reason, r.owner]), [["failed", "setup_failed", "setup"]]);
  });

  const appDb = `postgres://${PG_USER}@localhost:5432/${APP_DB}`;
  const count = (name: string) => onDb(name, async (c) => Number((await c.query("select count(*)::int as n from pedidos")).rows[0].n));

  test("PLA-I125-7: a room is handed back only at its commit, with the commit's own files", async () => {
    const i = await initiative("salas", []);
    const ask = async (clean: boolean) => {
      const r = await prepareRoom(db, { project: await project(), initiative: i, commit: commits[0]!, clean }, deps());
      assert.ok(r.ok, JSON.stringify(r));
      return r;
    };
    const a = await ask(true);
    writeFileSync(path.join(a.room.path, "pagina.txt"), "otra cosa");
    writeFileSync(path.join(a.room.path, "suelta.txt"), "de nadie");
    const b = await ask(true);
    assert.deepEqual([b.room.id, b.reused, readFileSync(path.join(b.room.path, "pagina.txt"), "utf8"), existsSync(path.join(b.room.path, "suelta.txt")), existsSync(path.join(b.room.path, ".env.local"))], [a.room.id, true, "uno", false, true]);
    git(b.room.path, "checkout", "-q", "--detach", commits[1]!);
    const c = await ask(true);
    assert.notEqual(c.room.id, a.room.id, "at another commit it is another version's");
    assert.equal(git(c.room.path, "rev-parse", "HEAD"), commits[0]);
    assert.equal(existsSync(a.room.path), false);
  });

  test("PLA-I125-7: what the setup made stays in a room handed back; what the app added goes; a room that lost it is made again", async () => {
    const i = await initiative("salas", []);
    const before = await project();
    const migrate = { ...before.settings.capture!.database!, migrate_command: `${before.settings.capture!.database!.migrate_command} && mkdir -p generado && echo cliente > generado/cliente.js` };
    const p = { ...before, settings: { ...before.settings, capture: { ...before.settings.capture!, database: migrate } } };
    const ask = async () => {
      const r = await prepareRoom(db, { project: p, initiative: i, commit: commits[0]!, clean: true }, deps());
      assert.ok(r.ok, JSON.stringify(r));
      return r.room;
    };
    const a = await ask();
    const at = (f: string) => path.join(a.path, f);
    assert.equal(existsSync(at("generado/cliente.js")), true);
    writeFileSync(at("generado/de-la-app.txt"), "x");
    writeFileSync(at("suelta con espacio.txt"), "x");
    assert.equal((await ask()).id, a.id);
    assert.deepEqual(["generado/cliente.js", "generado/de-la-app.txt", "suelta con espacio.txt"].map((f) => existsSync(at(f))), [true, false, false]);
    rmSync(at("generado/cliente.js"));
    const b = await ask();
    assert.notEqual(b.id, a.id);
    assert.equal(existsSync(path.join(b.path, "generado/cliente.js")), true);
  });

  test("PLA-398: a room whose own files could not be listed is made again, never emptied and handed back", async () => {
    const i = await initiative("salas", []);
    const before = await project();
    const migrate = { ...before.settings.capture!.database!, migrate_command: `${before.settings.capture!.database!.migrate_command} && mkdir -p generado && echo cliente > generado/cliente.js` };
    const p = { ...before, settings: { ...before.settings, capture: { ...before.settings.capture!, database: migrate } } };
    let blind = true;
    const own = async (args: string[], cwd: string) => {
      if (blind && args[0] === "ls-files") return { code: 128, stdout: "", stderr: "fatal" };
      return defaultGit(args, cwd);
    };
    const ask = async () => {
      const r = await prepareRoom(db, { project: p, initiative: i, commit: commits[0]!, clean: true }, { ...deps(), git: own });
      assert.ok(r.ok, JSON.stringify(r));
      return r;
    };
    const a = await ask();
    blind = false;
    const b = await ask();
    assert.deepEqual([b.reused, b.room.id === a.room.id, existsSync(path.join(b.room.path, "generado/cliente.js"))], [false, false, true]);
  });

  test("PLA-I125-7: once the live app has used its data, Plania's own test gets a new room; the owner's next visit gets theirs", async () => {
    const i = await initiative("salas", []);
    const ask = async (clean?: boolean) => {
      const r = await prepareRoom(db, { project: await project(), initiative: i, commit: commits[0]!, ...(clean ? { clean } : {}) }, deps());
      assert.ok(r.ok, JSON.stringify(r));
      return r;
    };
    const tested = await ask(true);
    assert.equal((await ask(true)).room.id, tested.room.id, "untouched: the same one");
    const live = await ask();
    assert.equal(live.room.id, tested.room.id, "the live app opens where the photos were taken");
    await onDb(live.room.database!, (c) => c.query("insert into pedidos (id) values (9)"));
    assert.equal((await ask()).room.id, live.room.id);
    let left = false;
    const release = stayInRoom(live.room.id, async () => {
      left = true;
      release?.();
    });
    assert.ok(release);
    const again = await ask(true);
    assert.deepEqual([again.room.id === live.room.id, left, await count(again.room.database!)], [false, true, 2]);
    assert.equal((await databases()).includes(live.room.database!), false);
    assert.equal(stayInRoom(live.room.id, async () => undefined), null, "nobody starts anything in one that was taken away");
    await assert.rejects(holdRoom(live.room.id, async () => undefined), /taken away/);
  });

  test("PLA-I125-7: asked for by the live app while Plania's own test is in it, the room counts as used from then on", async () => {
    const i = await initiative("salas", []);
    const p = await project();
    const tested = await prepareRoom(db, { project: p, initiative: i, commit: commits[0]!, clean: true }, deps());
    assert.ok(tested.ok);
    await holdRoom(tested.room.id, async () => {
      const live = await prepareRoom(db, { project: p, initiative: i, commit: commits[0]! }, deps());
      assert.ok(live.ok);
      assert.equal(live.room.id, tested.room.id);
    });
    const again = await prepareRoom(db, { project: p, initiative: i, commit: commits[0]!, clean: true }, deps());
    assert.ok(again.ok);
    assert.notEqual(again.room.id, tested.room.id);
  });

  test("PLA-I125-7: a room somebody starts using while the sweep looks at its branch is left alone", async () => {
    const i = await initiative("salas", [{ view: "a", path: "/a" }]);
    const r = await prepareRoom(db, { project: await project(), initiative: i, commit: commits[0]! }, deps());
    assert.ok(r.ok);
    await ev(i.steps[0]!, one.STEP_COMMITS_EVENT, { from: null, to: commits[1], branch: "x" });
    let used = false;
    const work = (async () => {
      for (let k = 0; k < 3; k++) await Promise.resolve();
      await raw.query("select 1");
      await holdRoom(r.room.id, async () => {
        await new Promise((ok) => setTimeout(ok, 1500));
        used = existsSync(r.room.path);
      }).catch((e: Error) => (used = /taken away/.test(e.message)));
    })();
    await Promise.all([sweepRooms(db, deps()), work]);
    assert.equal(used, true, "either it kept its folder to the end, or it was told before it started");
  });

  test("PLA-I125-7: the row names the database before it is made, Plania's own too, so one left half made is removed", async () => {
    const i = await initiative("salas", []);
    let seen: string | null = null;
    const nameOf = async () => (await raw.query("select database from capture_rooms where task_id = $1 order by created_at desc limit 1", [i.id])).rows[0].database as string | null;
    const other = await prepareRoom(db, { project: await project(), initiative: i, commit: commits[0]! }, { ...deps(), copyDatabase: async () => ((seen = await nameOf()), { ok: false, error: "se cortó", tail: [] }) });
    assert.ok(!other.ok);
    assert.equal(seen, `${APP_DB}${roomSuffix(other.room!.id)}`);
    const self = await prepareRoom(
      db,
      { project: await project(), initiative: i, commit: commits[0]! },
      { ...deps(), serverRoot: REPO, env: { ...process.env, DATABASE_URL: appDb }, selfDb: async (_url, name) => (await admin.query(`create database "${name}"`), { ok: false, error: "a migration failed" }) },
    );
    assert.ok(!self.ok);
    assert.equal(self.reason, "data_failed");
    assert.deepEqual([(await databases()).some((d) => d.endsWith(roomSuffix(self.room!.id))), await nameOf()], [false, null]);
  });

  test("PLA-I125-7: deleting a project takes its rooms' folders and databases with it", async () => {
    await raw.query("insert into projects (slug, title, key_prefix, runs_paused, settings) select 'borrar', 'Borrar', 'BOR', true, settings from projects where slug = 'salas'");
    const i = await initiative("borrar", []);
    const p = await findProject(db, "borrar");
    const r = await prepareRoom(db, { project: p, initiative: i, commit: commits[0]! }, deps());
    assert.ok(r.ok);
    await deleteProject(db, p, { stop: async () => 0, worktreeRoot: ROOT });
    assert.deepEqual([existsSync(r.room.path), (await databases()).includes(r.room.database!)], [false, false]);
    assert.equal(git(REPO, "worktree", "list").includes(roomSuffix(r.room.id)), false);
  });
});
