// PLA-I83-8: the way back; PLA-I84-5: El mundo's turn. Main's code on a database this branch migrated and worked: the owner who
// goes back to the old build keeps his database as it is. Run on main's code, from a detached worktree of main, never
// from this branch and never against the plania database:
//   PLANIA_KEEP_P1_DUMP=1 node --import tsx --test test/plania1-db.test.ts      (here: writes test/fixtures/plania1-back.sql)
//   git worktree add --detach ~/Developer/Projects/plania-wt-p1 origin/main
//   cp test/fixtures/plania1-back.check.ts test/fixtures/plania1-back.sql test/fixtures/plania1-db.files.json ~/Developer/Projects/plania-wt-p1/test/fixtures/
//   cd ~/Developer/Projects/plania-wt-p1 && pnpm install --frozen-lockfile && node --import tsx test/fixtures/plania1-back.check.ts
// It restores the dump into that worktree's own plania_test_<hash> database and checks that main's start-up check lets
// the server start, that the screen and the MCP tools read the plan, that a ticket can be started and delivered, and
// that Cimientos' row triggers keep writing domain_events under main's code (nothing reads them there; they are
// harmless, and the owner can drop them: docs/upgrading.md). plania1-back.sql is not committed: it is made on demand.
// PLA-I85-2: the dump also holds the rows only El bucle manda writes; the check reads them under main's code and lets
// main's admission start a run the loop queued. PLA-I86-9: and El resto's rows, read and written past.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import pg from "pg";
import { ADMIN_URL, TEST_DATABASE_URL, TEST_DB, useTestEnv } from "../helpers.js";

if (!/^plania_test_[0-9a-f]{6}$/.test(TEST_DB)) throw new Error(`refused: ${TEST_DB} is not a throwaway test database`);
useTestEnv();
const { app } = await import("../../src/app.js");
const { createSession, SESSION_COOKIE } = await import("../../src/auth/session.js");
const { makeDb } = await import("../../src/db/client.js");
const { createMcpServer } = await import("../../src/mcp/register.js");
const { migrate, startupProblem } = await import("../../src/db/migrate.js");

const FIX = import.meta.dirname;
const K = (JSON.parse(readFileSync(path.join(FIX, "plania1-db.files.json"), "utf8")) as { keys: Record<string, string> }).keys;
type Json = Record<string, any>;
const A = { agent: "Claude Code", session_id: "back-session", machine: "mac", model: "check" };

const admin = new pg.Client({ connectionString: ADMIN_URL });
await admin.connect();
await admin.query(`drop database if exists ${TEST_DB} with (force)`);
await admin.query(`create database ${TEST_DB}`);
await admin.end();
execFileSync("psql", ["-q", "-v", "ON_ERROR_STOP=1", "-d", TEST_DATABASE_URL, "-f", path.join(FIX, "plania1-back.sql")], { stdio: ["ignore", "ignore", "inherit"] });

const raw = new pg.Client({ connectionString: TEST_DATABASE_URL });
await raw.connect();
const ok: string[] = [];
const pass = (what: string) => {
  ok.push(what);
  console.log(`ok  ${what}`);
};

// Start-up: main knows every file it has as applied; the ones it does not know (El mundo's four) stay recorded and are
// never touched.
const MUNDO = ["0082_world.sql", "0084_world_checks.sql", "0086_walks.sql", "0087_scenario_clips.sql"];
assert.equal(await startupProblem(TEST_DATABASE_URL), null);
assert.deepEqual((await migrate(raw, { named: true })).applied, []);
const extra = (await raw.query(`select name from plania_migrations where name = any($1) order by name`, [MUNDO])).rows.map((r) => r.name);
assert.deepEqual(extra, MUNDO);
pass("main's start-up check passes and its migrate has nothing to apply");

const cookie = `${SESSION_COOKIE}=${createSession()}`;
const get = (p: string) => app.request(p, { headers: { Cookie: cookie } });
for (const p of ["/api/projects", "/api/projects/workia", `/api/projects/workia/tasks/${K.working}`, "/api/inbox"]) {
  const r = await get(p);
  assert.equal(r.status, 200, `${p}: ${r.status}`);
}
pass("the screen reads the plan");

const { db, close } = makeDb();
const [ct, st] = InMemoryTransport.createLinkedPair();
await createMcpServer(db).connect(st);
const client = new Client({ name: "back", version: "0" });
await client.connect(ct);
async function call(name: string, args: Json): Promise<Json> {
  const r = (await client.callTool({ name, arguments: { actor: A, ...args } })) as { isError?: boolean; content: { text: string }[] };
  const data = JSON.parse(r.content[0]!.text) as Json;
  if (r.isError) throw new Error(`${name}: ${r.content[0]!.text}`);
  return data;
}
assert.equal((await call("get_task", { project: "workia", key: K.ready })).status, "In review", "the ticket the branch delivered");
const world = await call("get_task", { project: "workia", key: K.working });
assert.equal(world.key, K.working, "the ticket with El mundo's behaviours reads");
const settings = (await call("get_project", { project: "workia" })).settings as Json;
assert.equal(settings.world?.on, true, "settings.world is kept as an unknown key");
await call("list_tasks", { project: "workia" });
await call("list_events", { project: "workia", key: K.working });
assert.equal((await call("get_task", { project: "workia", key: K.merged })).status, "Merged");
await call("get_resume", { project: "workia" });
pass("the MCP tools read the plan, El mundo's own writes included (settings.world kept, its events readable)");

const before = (await raw.query(`select count(*)::int as n from domain_events`)).rows[0].n as number;
await call("set_task", { project: "workia", key: K.backlog, status: "Ready", version: (await call("get_task", { project: "workia", key: K.backlog })).version });
await call("start", { project: "workia", key: K.backlog, workspace: { branch: "plania/pedidos", worktree_path: "/tmp/back" } });
await call("finish", { project: "workia", key: K.backlog, branch: "plania/pedidos", no_pr_reason: "check", result: { kind: "test", verdict: "pass", cite: "pnpm test: 1 pass", commit: "abcdef3", check_ns: [1, 2] } });
assert.equal((await call("get_task", { project: "workia", key: K.backlog })).status, "In review");
const de = await raw.query(`select type, task_key from domain_events order by seq offset $1`, [before]);
assert.deepEqual(de.rows.filter((r) => r.type === "change.delivered"), [{ type: "change.delivered", task_key: K.backlog }]);
pass("main's start and finish work on a ticket of a world-on project (main does not hold In review on hidden scenarios)");

// PLA-I85-2: El bucle manda's rows (test/plania1-db.test.ts writes them before the dump). Main's code reads them as
// ordinary rows: its tools list them, its watchdog sweeps past a turn.healed with heal "loop", and its admission starts
// the run the loop queued. A dump made before El bucle manda has none of them: then this part is skipped.
if ((await raw.query(`select 1 from tasks where key = 'WRK-L1'`)).rowCount) {
  const types = ["wake.queued", "turn.healed", "claim.released", "task.assigned"];
  const listed = (await call("list_events", { project: "workia", types, limit: 200 })) as Json;
  const rows = (listed.events ?? listed.items ?? []) as Json[];
  const seen = (type: string, key: string) => rows.some((e) => e.type === type && (e.task_key ?? e.taskKey) === key);
  assert.ok(seen("wake.queued", "WRK-L1") && seen("wake.queued", "WRK-L2"), `wake.queued from the loop: ${JSON.stringify(rows).slice(0, 400)}`);
  assert.ok(seen("turn.healed", "WRK-L2") && seen("claim.released", "WRK-L2") && seen("task.assigned", "WRK-L1"));
  assert.equal((await call("get_task", { project: "workia", key: "WRK-L2" })).status, "Ready");
  await call("get_inbox", { project: "workia" });
  await call("get_resume", { project: "workia" });
  for (const p of ["/api/projects/workia", "/api/projects/workia/tasks/WRK-L2"]) assert.equal((await get(p)).status, 200, p);
  pass("main's tools and screen read the loop's rows (wake.queued from the loop, turn.healed heal loop, its release and hand-over)");

  const { sweepTurns } = await import("../../src/jobs/turns.js");
  await sweepTurns(db, new Date(), { PLANIA_JOBS: "1" } as NodeJS.ProcessEnv);
  pass("main's turn watchdog sweeps a plan holding turn.healed with heal loop");

  // Main's admission starts the run the loop queued (spawn injected; nothing real starts).
  const { EventEmitter } = await import("node:events");
  const { PassThrough } = await import("node:stream");
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const runner = await import("../../src/runner/runner.js");
  class FakeChild extends EventEmitter {
    stdout = new PassThrough();
    stderr = new PassThrough();
    constructor(readonly pid: number) {
      super();
      setTimeout(() => {
        this.stdout.write(`${JSON.stringify({ type: "result", subtype: "success", is_error: false, num_turns: 1, session_id: "s", result: "OK" })}\n`);
        this.stdout.end();
        setImmediate(() => this.emit("exit", 0, null));
      }, 20);
    }
  }
  const scratch = mkdtempSync(path.join(tmpdir(), "plania-back-"));
  const repo = mkdtempSync(path.join(tmpdir(), "plania-back-repo-"));
  await raw.query(`update runner_settings set company_paused = false, max_concurrent = 20, cooldown_minutes = 0, max_starts_per_minute = 600, est_pct_per_run = 0, guard_override = true`); // usage is unknown here: the plan guard would skip
  await raw.query(`update projects set runs_paused = (slug <> 'workia')`);
  // The role's prompt, as a project's Context holds it.
  await raw.query(
    `insert into docs (project_id, title, markdown, actor) select id, 'Prompt: Taller', 'Work the ticket.', '{"agent":"check","session_id":"back"}' from projects where slug = 'workia'
     and not exists (select 1 from docs d join projects p on p.id = d.project_id where p.slug = 'workia' and d.title = 'Prompt: Taller')`,
  );
  // The fixture's project has no checkout; a scratch folder stands in (git is injected, nothing is cloned).
  await raw.query(`update projects set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{local}', $1::jsonb) where slug = 'workia'`, [JSON.stringify({ repo_path: repo })]);
  const queued = (await raw.query(`select id, task_key from agent_runs where status = 'queued' and task_key in ('WRK-L1', 'WRK-L2')`)).rows;
  assert.equal(queued.length, 2, "the two runs the loop queued are in the dump");
  let pid = 300_000;
  const admitted = await runner.admit(db, new Date(), {
    env: { HOME: scratch, PATH: "/usr/bin:/bin", PLANIA_RUNNER_TOKEN: "t", PLANIA_PROMPTS_PROJECT: "workia", CLAUDE_CODE_BIN: "/fake/claude", PLANIA_EVENT_WAKES: "1", PLANIA_WORKER_ID: "back", PLANIA_WORKER_MAX_RUNS: "10" } as NodeJS.ProcessEnv,
    logDir: path.join(scratch, "logs"),
    tmpDir: path.join(scratch, "tmp"),
    worktreeRoot: path.join(scratch, "worktrees"),
    graceMs: 10,
    footprints: false,
    git: async () => ({ code: 0, stdout: "", stderr: "" }),
    spawn: () => new FakeChild(++pid),
    kill: () => undefined,
    reportTokens: async () => undefined,
    probeUsage: async () => null,
    machine: () => ({ freeMb: 99_999, freeDiskGb: 999 }),
  } as never);
  if (typeof (runner as Json).waitForAllRuns === "function") await (runner as Json).waitForAllRuns();
  const after = (await raw.query(`select task_key, status, stop_reason from agent_runs where id = any($1::uuid[]) order by task_key`, [queued.map((r) => r.id)])).rows;
  assert.ok(admitted.started >= 1 && after.some((r) => r.status !== "queued"), `main's admission took a loop-queued run: ${JSON.stringify({ admitted, after })}`);
  pass(`main's admission starts a run the loop queued (${after.map((r) => `${r.task_key} ${r.status}`).join(", ")})`);
}

// PLA-I86-9: El resto's rows (test/plania1-db.test.ts writes them before the dump): a run with a function, a sketch
// lane and its round, a simuser: work key, a night mission, a deliberation, a landing and the new screen. Main's code
// never wrote any of them; it reads and writes the plan past them. A dump made before El resto has none: skipped.
if ((await raw.query(`select to_regclass('night_missions') as t`)).rows[0].t) {
  const runs = (await raw.query(`select lane, split_part(work_key, ':', 1) as wk from agent_runs where "function" is not null`)).rows;
  assert.ok(runs.some((r) => r.lane === "sketch") && runs.some((r) => r.wk === "simuser"), JSON.stringify(runs));
  assert.equal((await raw.query(`select screen from owner_profile where id = 1`)).rows[0]?.screen, "nueva");
  // The sketch run left queued: main's admission (run above) did not start it.
  const sk = (await raw.query(`select status, pid, started_at from agent_runs where work_key = 'sketch:p1-queued:a'`)).rows[0];
  assert.ok(sk && sk.status !== "running" && sk.status !== "ok" && !sk.pid, `main's admission left the sketch run alone: ${JSON.stringify(sk)}`);
  console.log(`    the queued sketch run under main's code: ${sk.status}`);
  for (const p of ["/api/projects", "/api/projects/workia", `/api/projects/workia/tasks/${K.working}`, "/api/inbox"]) assert.equal((await get(p)).status, 200, p);
  await call("get_task", { project: "workia", key: K.working });
  await call("list_tasks", { project: "workia" });
  await call("get_memory", { project: "workia" });
  await call("list_events", { project: "workia", key: K.working });
  await call("get_resume", { project: "workia" });
  await call("set_task", { project: "workia", key: K.working, note: "Nota escrita por el código de main." });
  const made = await call("create_task", { project: "workia", title: "Paso nuevo tras volver", scope: "s", checks: ["c"], work_type: "code" });
  assert.ok(made.key, JSON.stringify(made));
  pass("main's code reads and writes the plan past El resto's rows (function runs, sketch lane, simulated users, night missions, deliberations, landings, the new screen)");
}

// The world's rows go with their project: the foreign keys are in the database, not in main's code.
const counts = async () => (await raw.query(`select (select count(*) from behaviours) + (select count(*) from scenarios) + (select count(*) from scenario_results) + (select count(*) from walks) + (select count(*) from walk_replays) + (select count(*) from walk_repairs) + (select count(*) from scenario_clips) as n`)).rows[0].n as string;
assert.notEqual(await counts(), "0", "the dump holds El mundo's rows");
await raw.query(`delete from projects where slug = 'workia'`);
assert.equal(await counts(), "0");
pass("deleting the project removes El mundo's rows with it");

await client.close();
await close();
await raw.end();
console.log(`plania1-back: ${ok.length} checks passed on main's code`);
