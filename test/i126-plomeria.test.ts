// PLA-I126: what Plomería reads of each project, and «Limpiar tu Mac»: which copies it offers and that it deletes only
// those. Git is real, on repositories made here; the process list, the disk, the clock and the kill are injected.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import type pg from "pg";
import { TEST_BEARER, resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { app } = await import("../src/app.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth/session.js");
const { machineTotals } = await import("../src/jobs/machine/index.js");
const { isClaudeSession } = await import("../src/jobs/machine/infer.js");
const { openFolders, setLimpiezaDeps } = await import("../src/maquinas/limpieza.js");

type Json = Record<string, any>;
let raw: pg.Client;
let cookie = "";
let TMP = "";
let repo = "";
let open: { command: string; cwd: string }[] | null = [];
let sessions = new Map<string, Date>();
let killed: number[] = [];
let commands = new Map<number, string>();
const ids: Record<string, string> = {};

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const req = (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) =>
  app.request(url, { method, headers: { Cookie: cookie, ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
const read = async () => (await (await req("GET", "/api/machine/limpieza")).json()) as Json;
const copy = async (name: string) => (await read()).copies.find((c: Json) => c.name === name) as Json;
const del = async (id: string, stamp: string) => (await (await req("POST", `/api/machine/limpieza/${id}/borrar`, { stamp })).json()) as Json;

async function footprint(kind: string, locator: string, details: Json, over: { project?: string | null; first?: string; state?: string } = {}) {
  return (
    await raw.query(
      `insert into footprints (machine, kind, locator, project_id, source, state, details, first_seen_at, last_seen_at)
       values ($1, $2, $3, (select id from projects where slug = $4), 'observed', $5, $6, now() - $7::interval, now()) returning id`,
      [hostname(), kind, locator, over.project === undefined ? "zigzag" : over.project, over.state ?? "live", JSON.stringify(details), over.first ?? "9 days"],
    )
  ).rows[0].id as string;
}

/** A linked copy with a branch (null: detached), registered as the machine job would. */
async function make(name: string, o: { branch?: string | null; commit?: boolean; push?: boolean; dirty?: boolean; at?: string; first?: string } = {}) {
  const at = o.at ?? path.join(TMP, "copies", name);
  mkdirSync(path.dirname(at), { recursive: true });
  const branch = o.branch === undefined ? name : o.branch;
  git(repo, "worktree", "add", ...(branch ? ["-b", branch] : ["--detach"]), at, "main");
  if (o.commit) {
    writeFileSync(path.join(at, `${name}.txt`), name);
    git(at, "add", ".");
    git(at, "commit", "-m", name);
  }
  if (o.push) git(at, "push", "origin", `HEAD:refs/heads/${name}`);
  if (o.push) git(repo, "fetch", "origin");
  if (o.dirty) writeFileSync(path.join(at, "suelto.txt"), "x");
  const details = { path: at, repo: "zigzag", branch, head: git(at, "rev-parse", "HEAD"), missing: false, locked: false, dirty_count: o.dirty ? 1 : 0, merged: !o.commit, ahead: o.commit ? 1 : 0, pushed: !o.commit || !!o.push, size_kb: 1024 };
  ids[name] = await footprint("worktree", at, details, { first: o.first });
  return at;
}

before(async () => {
  raw = await resetTestDb();
  cookie = `${SESSION_COOKIE}=${createSession()}`;
  TMP = realpathSync(mkdtempSync(path.join(tmpdir(), "i126-")));
  const remote = path.join(TMP, "remote.git");
  repo = path.join(TMP, "zigzag");
  execFileSync("git", ["init", "--bare", "-b", "main", remote]);
  execFileSync("git", ["init", "-b", "main", repo]);
  writeFileSync(path.join(repo, "a.txt"), "a");
  git(repo, "add", ".");
  git(repo, "commit", "-m", "first");
  git(repo, "remote", "add", "origin", remote);
  git(repo, "push", "-u", "origin", "main");
});
after(async () => {
  setLimpiezaDeps(null);
  await raw?.end();
  rmSync(TMP, { recursive: true, force: true });
});
beforeEach(() => {
  open = [];
  sessions = new Map();
  killed = [];
  commands = new Map();
  let free = 10_000_000;
  setLimpiezaDeps({
    open: async () => open,
    sessionAt: (p) => sessions.get(path.basename(p)) ?? null,
    freeBytes: () => (free += 1_000_000),
    root: () => path.join(TMP, "plania"),
    commandOf: async (pid) => commands.get(pid) ?? null,
    kill: (pid) => (killed.push(pid), void commands.delete(pid)),
    sleep: async () => undefined,
  });
});

describe("which copies are offered", () => {
  test("joined and pushed work is free; everything that could be lost, or that somebody uses, is not", async () => {
    await make("unida");
    await make("en-github", { commit: true, push: true });
    await make("solo-aqui", { commit: true });
    await make("sin-rama", { branch: null, commit: true });
    await make("sucia", { dirty: true });
    await make("nueva", { first: "1 hour" });
    await make("de-plania", { at: path.join(TMP, "plania", "zigzag", "_prueba") });
    const rows = Object.fromEntries((await read()).copies.map((c: Json) => [c.name, [c.group, c.why, c.lost, c.stamp !== null]]));
    assert.deepEqual(rows, {
      unida: ["free", "joined", false, true],
      "en-github": ["free", "github", false, true],
      "solo-aqui": ["look", "local", false, true],
      "sin-rama": ["look", "lost", true, true],
      sucia: ["look", "dirty", false, false],
      nueva: ["look", "new", false, true],
      _prueba: ["plania", "plania", false, false],
    });
    const m = (await (await req("GET", "/api/machine")).json()) as Json;
    assert.deepEqual(m.plumbing.cleanup, { kb: 2048, copies: 2 });
  });

  test("a program in it, a step held in it or a recent session takes it out of the free ones", async () => {
    open = [{ command: "node", cwd: path.join(TMP, "copies", "unida", "ui") }];
    assert.deepEqual([(await copy("unida")).group, (await copy("unida")).who, (await copy("unida")).stamp], ["use", "node", null]);
    // A folder that only starts with the same letters is another folder.
    open = [{ command: "node", cwd: path.join(TMP, "copies", "unida-2") }];
    assert.equal((await copy("unida")).group, "free");
    open = [];
    sessions.set("unida", new Date(Date.now() - 3600_000));
    assert.deepEqual([(await copy("unida")).group, (await copy("unida")).why], ["look", "recent"]);
    sessions.clear();
    const { rows } = await raw.query(
      `insert into tasks (project_id, key, title, kind, status, scope, work_type, owner, lease_until, workspace)
       select id, 'ZZ-9', 'Un paso', 'ticket', 'In progress', 's', 'code', '{"agent":"Claude Code","session_id":"x"}', now() + interval '1 hour', $1 from projects where slug = 'zigzag' returning id`,
      [JSON.stringify({ worktree_path: path.join(TMP, "copies", "unida") })],
    );
    assert.deepEqual([(await copy("unida")).group, (await copy("unida")).why, (await copy("unida")).who], ["use", "claim", "Claude Code"]);
    await raw.query("delete from tasks where id = $1", [rows[0].id]);
  });

  test("when nobody can say which folders are open, nothing is offered", async () => {
    open = null;
    assert.ok((await read()).copies.every((c: Json) => c.stamp === null));
  });

  test("a copy with another copy inside is never offered: deleting it would take both", async () => {
    await make("dentro", { at: path.join(TMP, "copies", "en-github", "dentro") });
    assert.deepEqual([(await copy("en-github")).why, (await copy("en-github")).stamp], ["nested", null]);
    git(repo, "worktree", "remove", path.join(TMP, "copies", "en-github", "dentro"));
    await raw.query("delete from footprints where id = $1", [ids.dentro]);
  });
});

test("Plania's own git in a copy is nobody working there", { skip: process.platform === "linux" ? "reads /proc there" : false }, async () => {
  const out = "p10\nR500\ncgit\nfcwd\nn/copias/a\np11\nR1\ncclaude\nfcwd\nn/copias/b\n";
  assert.deepEqual(await openFolders(async () => ({ ok: true, stdout: out }), 500), [{ command: "claude", cwd: "/copias/b" }]);
  assert.equal(await openFolders(async () => ({ ok: false, reason: "timeout", stdout: "" }), 500), null);
});

describe("deleting a copy", () => {
  test("only the owner's screen: a Bearer is refused with the cookie too, and no cookie is 401", async () => {
    const url = `/api/machine/limpieza/${ids.unida}/borrar`;
    const bot = await req("POST", url, { stamp: "x" }, { Authorization: `Bearer ${TEST_BEARER}` });
    assert.equal(bot.status, 403);
    assert.equal(((await bot.json()) as Json).error, "HUMAN_ONLY");
    assert.equal((await req("POST", url, { stamp: "x" }, { Cookie: "" })).status, 401);
    assert.equal((await req("POST", `/api/machine/limpieza/${ids.unida}/detener`, {}, { Authorization: `Bearer ${TEST_BEARER}` })).status, 403);
    assert.ok(existsSync(path.join(TMP, "copies", "unida")));
  });

  test("what changed after the owner looked is not deleted: a new file, a new commit, a program that opened it", async () => {
    const at = path.join(TMP, "copies", "unida");
    const { id, stamp } = await copy("unida");
    writeFileSync(path.join(at, "nuevo.txt"), "trabajo");
    assert.deepEqual([(await del(id, stamp)).reason, existsSync(path.join(at, "nuevo.txt"))], ["changed", true]);
    git(at, "add", ".");
    git(at, "commit", "-m", "trabajo");
    assert.equal((await del(id, stamp)).reason, "changed");
    git(at, "reset", "--hard", "main");
    open = [{ command: "claude", cwd: at }];
    const busy = await del(id, stamp);
    assert.deepEqual([busy.reason, busy.copy.who], ["changed", "Claude Code"]);
    open = null;
    assert.equal((await del(id, stamp)).reason, "changed");
    assert.ok(existsSync(at));
  });

  test("a copy that cannot be deleted stays, whatever stamp is sent", async () => {
    const c = await copy("sucia");
    for (const s of ["dirty:1:x", `joined:0:${git(path.join(TMP, "copies", "sucia"), "rev-parse", "HEAD")}`]) assert.equal((await del(c.id, s)).deleted, false);
    assert.equal((await del(ids["de-plania"]!, "joined:0:x")).deleted, false);
    assert.ok(existsSync(path.join(TMP, "copies", "sucia", "suelto.txt")));
    assert.ok(existsSync(path.join(TMP, "plania", "zigzag", "_prueba")));
  });

  test("deletes the folder, keeps the branch with its commits, takes it off the list and says what the disk got back", async () => {
    const { id, stamp } = await copy("solo-aqui");
    const head = git(repo, "rev-parse", "solo-aqui");
    const out = await del(id, stamp);
    assert.equal(out.deleted, true);
    assert.equal(out.free_after - out.free_before, 1_000_000);
    assert.equal(existsSync(path.join(TMP, "copies", "solo-aqui")), false);
    assert.equal(git(repo, "rev-parse", "solo-aqui"), head);
    assert.equal(await copy("solo-aqui"), undefined);
    assert.equal((await del(id, stamp)).reason, "gone");
    assert.ok(existsSync(path.join(repo, "a.txt")), "the project's own folder is untouched");
  });
});

describe("servers", () => {
  test("one program is one server, and only the program that was listed is stopped", async () => {
    const d = { pid: 4242, command: "node vite", cwd: "/x" };
    const a = await footprint("server", "port:5001", { ...d, port: 5001 });
    await footprint("server", "port:5002", { ...d, port: 5002 });
    const own = await footprint("server", "port:3737", { pid: 7, command: "plania", port: 3737 }, { state: "self" });
    const app = await footprint("server", "port:3290", { pid: 8, command: "next dev", port: 3290, cwd: path.join(TMP, "plania", "zigzag", "_prueba") });
    const list = (await read()).servers as Json[];
    assert.deepEqual(list.map((s) => [s.ports, s.kind, s.stoppable]).sort((a, b) => a[0][0] - b[0][0]), [[[3290], "app", false], [[3737], "plania", false], [[5001, 5002], "other", true]]);
    const stop = async (id: string) => (await (await req("POST", `/api/machine/limpieza/${id}/detener`)).json()) as Json;
    assert.equal((await stop(own)).reason, "protected");
    assert.equal((await stop(app)).reason, "protected");
    commands.set(4242, "postgres"); // the pid now belongs to another program
    assert.equal((await stop(a)).reason, "changed");
    assert.deepEqual(killed, []);
    commands.set(4242, "node vite");
    assert.deepEqual(await stop(a), { stopped: true });
    assert.deepEqual(killed, [4242]);
    assert.equal((await read()).servers.length, 2, "both of its ports leave the list");
  });

  test("PLA-412: an open Claude Code session is not a server, and is never stopped", async () => {
    const before = (await read()).servers.length;
    const app = "/Users/x/Library/Application Support/Claude/claude-code-fixed/a/claude.app/Contents/MacOS/claude --arg";
    const session = await footprint("server", "port:5301", { pid: 5301, port: 5301, command: app, process: "claude", cwd: "/x" });
    const reused = await footprint("server", "port:5302", { pid: 5302, port: 5302, command: "node vite", process: "node", cwd: "/x" });
    commands.set(5301, app);
    commands.set(5302, app); // the pid of a server that closed is now a session
    assert.equal((await read()).servers.length, before + 1, "only the real server is listed");
    const n = killed.length;
    for (const id of [session, reused]) assert.deepEqual(await (await req("POST", `/api/machine/limpieza/${id}/detener`)).json(), { stopped: false, reason: "protected" });
    assert.equal(killed.length, n);
  });

  test("PLA-412: how a Claude Code session is told from a program that only mentions it", () => {
    for (const c of ["claude", "claude --resume", "/Users/x/.local/bin/claude -p hola", "/Users/x/.local/share/claude/versions/2.1.352 --arg", "node /opt/homebrew/bin/claude", "node /x/node_modules/@anthropic-ai/claude-code/cli.js"]) assert.ok(isClaudeSession(c), c);
    assert.ok(isClaudeSession("anything", "claude"));
    for (const c of ["node vite", "node /x/.claude/worktrees/a/node_modules/.bin/next dev", "node /x/claude-demo/server.js", "next-server (v16.5.1)"]) assert.ok(!isClaudeSession(c, "node"), c);
  });

  test("the totals count programs, not ports", () => {
    const s = (pid: number | null) => ({ kind: "server", state: "live", details: pid ? { pid } : {} });
    assert.equal(machineTotals([s(1), s(1), s(1), s(2), s(null), s(null)]).servers, 4);
  });
});

describe("each project now", () => {
  const now = async () => ((await (await req("GET", "/api/machine")).json()) as Json).plumbing.now as Json;
  test("who works on what, what waits a turn, and failed starts counted as one", async () => {
    const pid = (await raw.query("select id from projects where slug = 'zigzag'")).rows[0].id;
    await raw.query("update projects set runs_paused = false where slug = 'zigzag'"); // a new project starts paused
    const agent = (await raw.query(`insert into agents (slug, name, role, kind, adapter, project_id) values ('taller-zz', 'Taller', 'builder', 'bot', 'claude_code', $1) returning id`, [pid])).rows[0].id;
    const task = (key: string, status: string, owner: string | null) =>
      raw.query(`insert into tasks (project_id, key, title, kind, status, scope, work_type, owner, lease_until) values ($1, $2, $3, 'ticket', $4, 's', 'code', $5::jsonb, case when $5::jsonb is null then null else now() + interval '1 hour' end)`, [pid, key, `Paso ${key}`, status, owner && JSON.stringify({ agent: owner, session_id: "s" })]);
    await task("ZZ-1", "In progress", "Claude Code");
    await task("ZZ-2", "In progress", "taller-zz");
    await task("ZZ-3", "Ready", null);
    await task("ZZ-4", "Merged", null);
    const run = (key: string, status: string, summary: string, ago: string, started = true) =>
      raw.query(`insert into agent_runs (agent_id, project_id, task_key, work_key, role, status, summary, queued_at, started_at, input_tokens) values ($1, $2, $3, $3, 'taller', $4, $5, now() - $6::interval, case when $7 then now() - $6::interval end, 10)`, [agent, pid, key, status, summary, ago, started]);
    await run("ZZ-2", "running", "", "1 minute");
    await run("ZZ-3", "queued", "", "1 minute", false);
    const held = "fail: branch in another folder";
    await run("ZZ-1", "ok", "listo", "5 hours");
    await run("ZZ-1", "fail", held, "6 hours");
    for (const ago of ["4 hours", "3 hours", "2 hours"]) await run("ZZ-1", "fail", held, ago);
    await run("ZZ-1", "queued", "", "1 minute", false);
    await run("ZZ-4", "fail", held, "1 hour"); // its step is finished: nothing to tell
    const n = await now();
    const p = n.projects.find((x: Json) => x.slug === "zigzag");
    assert.deepEqual(p.working, [
      { who: "Taller", role: "taller", steps: [{ key: "ZZ-2", title: "Paso ZZ-2", kind: "ticket" }] },
      { who: "Claude Code", role: null, steps: [{ key: "ZZ-1", title: "Paso ZZ-1", kind: "ticket" }] },
    ]);
    assert.deepEqual([p.queued, p.saved, p.spent.map((s: Json) => s.role)], [2, 1, ["taller"]]);
    assert.deepEqual(n.notices, [{ project: "zigzag", title: n.notices[0].title, agent: "Taller", step: { key: "ZZ-1", title: "Paso ZZ-1" }, reason: "branch in another folder", times: 3, held_by: "Claude Code" }]);
    await raw.query("update agents set name = 'Taller ' || $1 where name = 'Taller'", [n.notices[0]!.title]);
    assert.equal((await now()).notices[0]!.agent, "Taller", "the project is said once");
    await raw.query("delete from agent_runs where task_key = 'ZZ-1' and status = 'queued'");
    await run("ZZ-1", "running", "", "10 seconds");
    assert.deepEqual((await now()).notices, [], "the start that got through ends the notice");
    await raw.query("update agent_runs set status = 'fail', summary = $1 where task_key = 'ZZ-1' and status = 'running'", [held]);
    await raw.query("update projects set runs_paused = true where slug = 'zigzag'");
    assert.deepEqual((await now()).notices, [], "a paused project asks for nothing");
  });
});
