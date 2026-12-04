// PLA-I83-8: the way back. Main's code (before Cimientos) on a database Cimientos migrated and worked: the owner who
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

// Start-up: main knows every file it has as applied; the three it does not know stay recorded and are never touched.
assert.equal(await startupProblem(TEST_DATABASE_URL), null);
assert.deepEqual((await migrate(raw, { named: true })).applied, []);
const extra = (await raw.query(`select name from plania_migrations where name in ('0080_domain_events.sql', '0081_task_fence.sql', '0085_events_type_index.sql') order by name`)).rows.map((r) => r.name);
assert.equal(extra.length, 3);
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
assert.equal((await call("get_task", { project: "workia", key: K.ready })).status, "In review", "the ticket Cimientos delivered");
assert.equal((await call("get_task", { project: "workia", key: K.merged })).status, "Merged");
await call("get_resume", { project: "workia" });
pass("the MCP tools read the plan, Cimientos' own writes included");

const before = (await raw.query(`select count(*)::int as n from domain_events`)).rows[0].n as number;
await call("set_task", { project: "workia", key: K.backlog, status: "Ready", version: (await call("get_task", { project: "workia", key: K.backlog })).version });
await call("start", { project: "workia", key: K.backlog, workspace: { branch: "plania/pedidos", worktree_path: "/tmp/back" } });
await call("finish", { project: "workia", key: K.backlog, branch: "plania/pedidos", no_pr_reason: "check", result: { kind: "test", verdict: "pass", cite: "pnpm test: 1 pass", commit: "abcdef3", check_ns: [1, 2] } });
assert.equal((await call("get_task", { project: "workia", key: K.backlog })).status, "In review");
const fence = (await raw.query(`select fence from tasks where key = $1`, [K.backlog])).rows[0].fence as number;
assert.equal(fence, 0, "main's code never moves the fence: the column keeps its default");
const de = await raw.query(`select type, task_key from domain_events order by seq offset $1`, [before]);
assert.deepEqual(de.rows, [{ type: "change.delivered", task_key: K.backlog }]);
pass("main's start and finish work; the fence stays 0; the triggers keep writing domain_events");

await client.close();
await close();
await raw.end();
console.log(`plania1-back: ${ok.length} checks passed on main's code`);
