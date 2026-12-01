// PLA-I82-31 (guided test 4): free disk fell from 35 GB to 12 GB in two hours of builds; merged tickets' worktrees stayed
// because git refuses to remove a worktree with leftovers. A merged ticket's build folder is removed (forced, else from
// disk inside the worktree root) and its footprint released. Fake folders in a temp dir, a fake git, the test database.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import type pg from "pg";
import { resetTestDb, useOwnerCode, useTestEnv } from "./helpers.js";

useTestEnv();
await useOwnerCode();
process.env.PLANIA_HOME_PROJECT = "zigzag";
process.env.PLANIA_PROMPTS_PROJECT = "micasa";
const { makeDb } = await import("../src/db/client.js");
const { seedOrg } = await import("../scripts/seed-org.js");
const writes = await import("../src/mcp/writes.js");
const { registerFootprint } = await import("../src/mcp/footprint.js");
const { cleanupWorktrees, removeBuildFolder } = await import("../src/runner/runner.js");

type Json = Record<string, any>;
const scratch = mkdtempSync(path.join(tmpdir(), "plania-i82-31-"));
const root = path.join(scratch, "worktrees");
const repo = path.join(scratch, "repo");
mkdirSync(repo, { recursive: true });
let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
const ME = { actor: { agent: "test", session_id: "i82-31", machine: hostname() } };

before(async () => {
  raw = await resetTestDb();
  const made = makeDb();
  db = made.db;
  closeDb = made.close;
  await seedOrg(made.db);
  await raw.query(`update projects set settings = coalesce(settings, '{}'::jsonb) || $1::jsonb where slug = 'micasa'`, [JSON.stringify({ local: { repo_path: repo } })]);
});
after(async () => {
  await closeDb?.();
  await raw?.end();
  rmSync(scratch, { recursive: true, force: true });
});

// A build folder with what a build leaves: modules, a .next and an uncommitted file.
function buildFolder(key: string): string {
  const wt = path.join(root, "micasa", key);
  for (const d of ["node_modules/pkg", ".next/cache"]) mkdirSync(path.join(wt, d), { recursive: true });
  writeFileSync(path.join(wt, ".git"), "gitdir: /nowhere\n");
  writeFileSync(path.join(wt, "notas.txt"), "sin commit\n");
  return wt;
}
async function ticketWithRun(title: string, status: string): Promise<{ key: string; wt: string }> {
  const key = ((await writes.createTask(db, { project: "micasa", title, scope: "s", checks: ["c"], status: "Ready", work_type: "code" } as never, ME as never)) as Json).key as string;
  const wt = buildFolder(key);
  const taller = (await raw.query(`select id from agents where role_template = 'taller' order by project_id nulls last limit 1`)).rows[0].id;
  await raw.query(
    `insert into agent_runs (agent_id, project_id, task_key, role, status, work_key, started_at, ended_at, worktree_path)
     values ($1, (select id from projects where slug = 'micasa'), $2, 'taller', 'ok', 'task:' || $2, now(), now(), $3)`,
    [taller, key, wt],
  );
  await registerFootprint(db, { project: "micasa", kind: "worktree", locator: wt, purpose: `Runner worktree for ${key}`, teardown: `git -C ${repo} worktree remove ${wt}`, task_key: key } as never, ME as never);
  await raw.query(`update tasks set status = $2 where key = $1`, [key, status]);
  return { key, wt };
}
const footprintState = async (wt: string) => (await raw.query(`select state from footprints where locator = $1`, [wt])).rows[0]?.state as string | undefined;

test("PLA-I82-31: a merged ticket's build folder goes even when git refuses; an open ticket's stays", async () => {
  const calls: string[][] = [];
  // git refuses: the folder holds changes, and git no longer knows it as a worktree.
  const git = async (args: string[]) => {
    calls.push(args);
    return args[1] === "remove" ? { code: 128, stdout: "", stderr: "fatal: contains modified or untracked files" } : { code: 0, stdout: "", stderr: "" };
  };
  const merged = await ticketWithRun("Agenda lista", "Merged");
  const open = await ticketWithRun("Catálogo en revisión", "In review");
  assert.equal(await footprintState(merged.wt), "live");

  const n = await cleanupWorktrees(db, { git, worktreeRoot: root });
  assert.equal(n, 1);
  assert.equal(existsSync(merged.wt), false, "the merged ticket's folder is gone, modules and all");
  assert.equal(await footprintState(merged.wt), "released");
  assert.ok(calls.some((c) => c.join(" ") === `worktree remove --force --force ${merged.wt}`));
  assert.ok(calls.some((c) => c.join(" ") === "worktree prune"));
  assert.equal(existsSync(open.wt), true, "a ticket still in review keeps its folder");
  assert.equal(await footprintState(open.wt), "live");
});

test("PLA-I82-31: a folder outside the worktree root is never removed by hand", async () => {
  const outside = path.join(scratch, "otra-carpeta");
  mkdirSync(outside, { recursive: true });
  const refuse = async () => ({ code: 128, stdout: "", stderr: "fatal: not a working tree" });
  assert.equal(await removeBuildFolder({ repo, path: outside, root }, refuse), false);
  assert.equal(existsSync(outside), true);
});
