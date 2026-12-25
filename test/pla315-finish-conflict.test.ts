// PLA-315: finish refuses a delivery whose branch no longer merges into its PR's base (BRANCH_CONFLICTS_BASE), naming
// the files. Seen in a guided initiative: a step went back to Taller for a clash, the next run saw nothing to do (it
// never fetched) and called finish on the same commit. Real git in temp folders: an "origin" repo, a workspace clone.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { makeDb } = await import("../src/db/client.js");
const { seedOrg } = await import("../scripts/seed-org.js");
const writes = await import("../src/mcp/writes.js");
const surface = await import("../src/mcp/agent-surface.js");

type Json = Record<string, any>;
const scratch = mkdtempSync(path.join(tmpdir(), "plania-pla315-"));
const me = { actor: { agent: "taller", session_id: "s-pla315", machine: hostname() } };
const exec = async () => ({ code: 0, stdout: "", stderr: "" });
const deps = { exec, appEnv: () => new Map<string, string>(), load: () => 0 };
let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
let pid = "";
let n = 0;

before(async () => {
  raw = await resetTestDb();
  ({ db, close: closeDb } = makeDb());
  await seedOrg(db);
  await raw.query(`update projects set runs_paused = true`);
  pid = (await raw.query(`select id from projects where slug = 'micasa'`)).rows[0].id;
  await raw.query(`update projects set settings = coalesce(settings, '{}'::jsonb) || $2::jsonb where id = $1`, [pid, JSON.stringify({ qa: { verify: [{ name: "test", command: "pnpm test" }] } })]);
});
after(async () => {
  await closeDb?.();
  await raw?.end();
  rmSync(scratch, { recursive: true, force: true });
});

const run = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...a], { cwd, encoding: "utf8" }).trim();

/** origin with base "sandbox"; a workspace on a step branch that changes a.txt; then origin's sandbox changes a.txt too. */
function clash(): { origin: string; ws: string } {
  const i = n++;
  const origin = path.join(scratch, `origin-${i}`);
  const ws = path.join(scratch, `ws-${i}`);
  mkdirSync(origin, { recursive: true });
  run(origin, "init", "-q", "-b", "sandbox");
  writeFileSync(path.join(origin, "a.txt"), "one\n");
  run(origin, "add", ".");
  run(origin, "commit", "-q", "-m", "base");
  run(scratch, "clone", "-q", origin, ws);
  run(ws, "checkout", "-q", "-b", "step");
  writeFileSync(path.join(ws, "a.txt"), "step\n");
  run(ws, "commit", "-qam", "step");
  writeFileSync(path.join(origin, "a.txt"), "accepted\n");
  run(origin, "commit", "-qam", "accepted");
  return { origin, ws };
}
async function delivered(dir: string, withPr = true): Promise<{ key: string; url: string }> {
  const key = ((await writes.createTask(db, { project: "micasa", title: `Paso ${n}`, scope: "s", checks: ["c"], status: "Ready", work_type: "code" } as never, me as never)) as Json).key as string;
  await surface.start(db, { project: "micasa", key, workspace: { worktree_path: dir, branch: "step" } } as never, me as never);
  const num = 950 + n++;
  const url = `https://github.com/o/micasa/pull/${num}`;
  if (withPr) {
    const tid = (await raw.query(`select id from tasks where key = $1`, [key])).rows[0].id;
    await raw.query(`insert into pull_requests (project_id, repo, number, url, title, task_id, state, base_branch, head_branch) values ($1, 'o/micasa', $2, $3, 't', $4, 'open', 'sandbox', 'step')`, [pid, num, url, tid]);
  }
  return { key, url };
}
const input = (key: string, url: string) => ({ project: "micasa", key, result: { kind: "unit", verdict: "pass", cite: "ok", check_ns: [1] }, pr_url: url, branch: "step" });
const status = async (key: string) => (await raw.query(`select status from tasks where key = $1`, [key])).rows[0].status as string;

test("PLA-315 #1: a branch that clashes with its PR's base is refused with BRANCH_CONFLICTS_BASE naming the files; nothing is written", async () => {
  const { ws } = clash();
  const { key, url } = await delivered(ws);
  await assert.rejects(surface.finish(db, input(key, url) as never, me as never, deps), (e: { code: string; detail: Json }) => {
    assert.equal(e.code, "BRANCH_CONFLICTS_BASE");
    assert.equal(e.detail.base, "sandbox");
    assert.deepEqual(e.detail.files, ["a.txt"]);
    assert.match(e.detail.hint, /git fetch origin sandbox/);
    return true;
  });
  assert.equal(await status(key), "In progress");
});

test("PLA-315 #2: once the base is merged in and the clash resolved, the same finish goes through", async () => {
  const { ws } = clash();
  const { key, url } = await delivered(ws);
  await assert.rejects(surface.finish(db, input(key, url) as never, me as never, deps));
  try {
    run(ws, "merge", "-q", "origin/sandbox");
  } catch {
    // the clash: resolve it keeping both
  }
  writeFileSync(path.join(ws, "a.txt"), "accepted\nstep\n");
  run(ws, "commit", "-qam", "merge sandbox");
  await surface.finish(db, input(key, url) as never, me as never, deps);
  assert.equal(await status(key), "In review");
});

test("PLA-315 #3: no open PR row yet (a first delivery) and a branch that merges cleanly both go through", async () => {
  const a = clash();
  const first = await delivered(a.ws, false);
  await surface.finish(db, input(first.key, first.url) as never, me as never, deps);
  assert.equal(await status(first.key), "In review");
  const i = n++;
  const origin = path.join(scratch, `origin-${i}`);
  const ws = path.join(scratch, `ws-${i}`);
  mkdirSync(origin, { recursive: true });
  run(origin, "init", "-q", "-b", "sandbox");
  writeFileSync(path.join(origin, "a.txt"), "one\n");
  run(origin, "add", ".");
  run(origin, "commit", "-q", "-m", "base");
  run(scratch, "clone", "-q", origin, ws);
  run(ws, "checkout", "-q", "-b", "step");
  writeFileSync(path.join(ws, "b.txt"), "new\n");
  run(ws, "add", ".");
  run(ws, "commit", "-qm", "step");
  writeFileSync(path.join(origin, "c.txt"), "other\n");
  run(origin, "add", ".");
  run(origin, "commit", "-qm", "accepted");
  const clean = await delivered(ws);
  await surface.finish(db, input(clean.key, clean.url) as never, me as never, deps);
  assert.equal(await status(clean.key), "In review");
});

/** Finish with real git, counting its fetches; repo is the project's checkout. */
async function fetchesOf(ws: string, repo: string, key: string, url: string): Promise<string[][]> {
  const { defaultGit } = await import("../src/runner/worktree.js");
  const fetches: string[][] = [];
  const git = async (args: string[], cwd: string) => {
    if (args[0] === "fetch") fetches.push(args.slice(3));
    return defaultGit(args, cwd);
  };
  await raw.query(`update projects set settings = settings || jsonb_build_object('local', jsonb_build_object('repo_path', $2::text), 'release', jsonb_build_object('from', 'sandbox')) where id = $1`, [pid, repo]);
  try {
    await surface.finish(db, input(key, url) as never, me as never, { ...deps, git } as never);
  } finally {
    await raw.query(`update projects set settings = settings - 'local' - 'release' where id = $1`, [pid]);
  }
  return fetches;
}
/** origin with sandbox and a pushed step branch; ws is a worktree of repo, as a run's copy is. */
function pushed(push = true): { repo: string; ws: string } {
  const i = n++;
  const [origin, repo, ws] = ["origin", "repo", "copy"].map((x) => path.join(scratch, `${x}-${i}`)) as [string, string, string];
  mkdirSync(origin, { recursive: true });
  run(origin, "init", "-q", "-b", "sandbox");
  writeFileSync(path.join(origin, "a.txt"), "one\n");
  run(origin, "add", ".");
  run(origin, "commit", "-q", "-m", "base");
  run(scratch, "clone", "-q", origin, repo);
  run(repo, "worktree", "add", "-q", "-b", "step", ws);
  writeFileSync(path.join(ws, "b.txt"), "new\n");
  run(ws, "add", ".");
  run(ws, "commit", "-qm", "step");
  if (push) run(ws, "push", "-q", "origin", "step");
  return { repo, ws };
}

test("finish asks GitHub once for both checks when the copy shares the project's repository", async () => {
  const { repo, ws } = pushed();
  const { key, url } = await delivered(ws);
  assert.deepEqual(await fetchesOf(ws, repo, key, url), [["sandbox", "step"]]);
  assert.equal(await status(key), "In review");
});

test("a branch GitHub does not have, or a copy with a repository of its own: each check asks for itself", async () => {
  const a = pushed(false);
  const one = await delivered(a.ws);
  assert.deepEqual(await fetchesOf(a.ws, a.repo, one.key, one.url), [["sandbox", "step"], ["sandbox"], ["sandbox", "step"]]);
  const b = pushed();
  const apart = pushed();
  const two = await delivered(b.ws);
  assert.deepEqual(await fetchesOf(b.ws, apart.repo, two.key, two.url), [["sandbox", "step"], ["sandbox", "step"]]);
});
