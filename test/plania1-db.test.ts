// PLA-I83-8 (fork PLA-I3-20): Cimientos starts on a database main's code filled. test/fixtures/plania1-db.sql holds the
// rows main wrote (test/fixtures/plania1-db.gen.ts, run on main); this file builds the schema main had
// (plania1-db.files.json), loads those rows, runs this branch's migrations on top, and checks that nothing main wrote
// changed, that the new parts start at their defaults, and that the screen and the MCP tools read and write that data.
// With PLANIA_KEEP_P1_DUMP=1 it leaves test/fixtures/plania1-back.sql, the migrated database, for
// test/fixtures/plania1-back.check.ts (main's code reading a database Cimientos migrated: the way back).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import pg from "pg";
import { ADMIN_URL, TEST_DATABASE_URL, TEST_DB, useTestEnv } from "./helpers.js";

useTestEnv();
const { app } = await import("../src/app.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth/session.js");
const { makeDb, resetPool } = await import("../src/db/client.js");
const { createMcpServer } = await import("../src/mcp/register.js");
const { migrate, migrationStatus, readMigrations, startupProblem } = await import("../src/db/migrate.js");
const { shadowPass, resetShadowForTests, LOOP_DIFF_EVENT } = await import("../src/runner/loop/shadow.js");

type Json = Record<string, any>;
const FIX = path.resolve(import.meta.dirname, "fixtures");
const meta = JSON.parse(readFileSync(path.join(FIX, "plania1-db.files.json"), "utf8")) as { main: string; keys: Record<string, string>; files: string[] };
const K = meta.keys;
const CIMIENTOS = ["0080_domain_events.sql", "0081_task_fence.sql", "0085_events_type_index.sql"];
const A = { agent: "Claude Code", session_id: "p2-session", machine: "mac", model: "test" };

let raw: pg.Client;
let client: Client;
let closeDb: () => Promise<void>;
let cookie: string;
let before1: Map<string, string>;

async function call(name: string, args: Json, actor: Json = A): Promise<Json> {
  const r = (await client.callTool({ name, arguments: { actor, ...args } })) as { isError?: boolean; content: { text: string }[] };
  const data = JSON.parse(r.content[0]!.text) as Json;
  return r.isError ? { __error: data.error, ...data } : data;
}
const get = (p: string) => app.request(p, { headers: { Cookie: cookie } });

// Every table main had, digested on the columns main had: a column Cimientos adds (tasks.fence) is left out, so a
// change in any value main wrote shows, and a new column does not.
async function digests(c: pg.Client, columns: Map<string, string[]>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const [t, cols] of columns) {
    const list = cols.map((c) => `"${c}"`).join(", ");
    const { rows } = await c.query(`select count(*)::int as n, coalesce(md5(string_agg(r::text, '|' order by r::text)), '') as d from (select row(${list}) as r from "${t}") x`);
    out.set(t, `${rows[0].n}:${rows[0].d}`);
  }
  return out;
}
async function mainColumns(c: pg.Client): Promise<Map<string, string[]>> {
  const { rows } = await c.query(
    `select table_name as t, array_agg(column_name::text order by ordinal_position) as cols from information_schema.columns
     where table_schema = 'public' and table_name <> 'plania_migrations' group by table_name order by table_name`,
  );
  return new Map(rows.map((r) => [r.t as string, r.cols as string[]]));
}
let columns: Map<string, string[]>;

before(async () => {
  await resetPool();
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`drop database if exists ${TEST_DB} with (force)`);
  await admin.query(`create database ${TEST_DB}`);
  await admin.end();

  // The schema main had: exactly its migration files, from this checkout (they are byte for byte the same here).
  const all = readMigrations();
  const mainFiles = all.filter((f) => meta.files.includes(f.name));
  assert.equal(mainFiles.length, meta.files.length, "every migration main had is still here, unchanged in name");
  raw = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await raw.connect();
  await migrate(raw, { named: true, files: mainFiles });

  // Main's rows. The dump sets an empty search_path for its session, so it gets a connection of its own; replica
  // mode lets the rows of tables with circular keys go in in the dump's order.
  const load = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await load.connect();
  await load.query(`set session_replication_role = replica`);
  // The migrations seed rows of their own (puestos, runner_settings); the dump holds them as main left them.
  const seeded = await load.query(`select tablename from pg_tables where schemaname = 'public' and tablename <> 'plania_migrations'`);
  await load.query(`truncate ${seeded.rows.map((r) => `public."${r.tablename}"`).join(", ")}`);
  await load.query(readFileSync(path.join(FIX, "plania1-db.sql"), "utf8"));
  await load.end();

  columns = await mainColumns(raw);
  before1 = await digests(raw, columns);
  cookie = `${SESSION_COOKIE}=${createSession()}`;
});

after(async () => {
  await client?.close();
  await closeDb?.();
  await raw?.end();
});

test("PLA-I83-8: on main's database, only Cimientos' three migrations are pending; they apply, twice is a no-op, nothing main wrote changes", async () => {
  const s = await migrationStatus(raw);
  assert.deepEqual(s.pending, CIMIENTOS);
  assert.deepEqual(s.changed, []);
  assert.match((await startupProblem(TEST_DATABASE_URL)) ?? "", / 3 .*\(\S+ 0080_domain_events\.sql\)/);

  const first = await migrate(raw, { named: true });
  assert.deepEqual(first.applied, CIMIENTOS);
  const second = await migrate(raw, { named: true });
  assert.deepEqual(second.applied, []);
  assert.equal(await startupProblem(TEST_DATABASE_URL), null);

  const after1 = await digests(raw, columns);
  for (const [t, d] of before1) assert.equal(after1.get(t), d, `${t}: a row main wrote changed`);
  assert.ok(Number(before1.get("tasks")!.split(":")[0]) >= 10 && Number(before1.get("events")!.split(":")[0]) > 0, "the fixture holds main's plan");

  const { db, close } = makeDb();
  closeDb = close;
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await createMcpServer(db).connect(st);
  client = new Client({ name: "p1", version: "0" });
  await client.connect(ct);
});

test("PLA-I83-8: the new parts start at their defaults: every fence 0, no domain event for what main did", async () => {
  const fences = await raw.query(`select distinct fence from tasks`);
  assert.deepEqual(fences.rows, [{ fence: 0 }]);
  assert.equal((await raw.query(`select count(*)::int as n from domain_events`)).rows[0].n, 0);
  const idx = await raw.query(`select 1 from pg_indexes where indexname = 'events_type_created_at_idx'`);
  assert.equal(idx.rowCount, 1);
});

test("PLA-I83-8: the screen reads main's data", async () => {
  const list = await get("/api/projects");
  assert.equal(list.status, 200);
  assert.ok(JSON.stringify(await list.json()).includes("workia"));
  const p = await get("/api/projects/workia");
  assert.equal(p.status, 200);
  assert.ok(JSON.stringify(await p.json()).includes(K.initiative!));
  const item = await get(`/api/projects/workia/tasks/${K.working}`);
  assert.equal(item.status, 200);
  assert.ok(JSON.stringify(await item.json()).includes("«comillas»"), "the note main wrote, accents and quotes intact");
  const inbox = await get("/api/inbox");
  assert.equal(inbox.status, 200);
  assert.ok(JSON.stringify(await inbox.json()).includes("¿Mostramos el total con impuestos?"));
});

test("PLA-I83-8: the MCP tools read main's data", async () => {
  const want: Record<string, string> = { backlog: "Backlog", ready: "Ready", working: "In progress", review: "In review", merged: "Merged", asking: "Needs owner" };
  for (const [k, status] of Object.entries(want)) {
    const t = await call("get_task", { project: "workia", key: K[k] });
    assert.equal(t.__error, undefined, `${k}: ${JSON.stringify(t)}`);
    assert.equal(t.status, status, k);
  }
  const resume = await call("get_resume", { project: "workia" });
  assert.equal(resume.__error, undefined, JSON.stringify(resume));
  const memory = await call("get_memory", { project: "workia" });
  assert.ok(JSON.stringify(memory).includes("never scraped"), "the pinned decision main wrote");
});

test("PLA-I83-8: the MCP tools write on main's data: start takes fence 1, finish writes change.delivered, the loop in shadow reads it", async () => {
  const s = await call("start", { project: "workia", key: K.ready, workspace: { branch: "plania/pedidos", worktree_path: "/tmp/p2-ready" } });
  assert.equal(s.__error, undefined, JSON.stringify(s));
  assert.equal((await raw.query(`select fence from tasks where key = $1`, [K.ready])).rows[0].fence, 1);
  const f = await call("finish", { project: "workia", key: K.ready, branch: "plania/pedidos", no_pr_reason: "test", result: { kind: "test", verdict: "pass", cite: "pnpm test: 3 pass", commit: "abcdef2", check_ns: [1, 2] } });
  assert.equal(f.__error, undefined, JSON.stringify(f));
  const de = await raw.query(`select type, task_key from domain_events order by seq`);
  assert.deepEqual(de.rows, [{ type: "change.delivered", task_key: K.ready }]);

  // The loop: off by default reads nothing; in shadow it reads main's plan and changes no run.
  const { db, close } = makeDb();
  try {
    resetShadowForTests();
    const runsBefore = (await raw.query(`select id, status from agent_runs order by id`)).rows;
    assert.deepEqual(await shadowPass(db, new Date(), { env: {} as NodeJS.ProcessEnv }), { mode: "off", differences: [], recorded: [] });
    const pass = await shadowPass(db, new Date(), { env: { PLANIA_LOOP: "shadow" } as NodeJS.ProcessEnv });
    assert.equal(pass.mode, "shadow");
    const diffs = (await raw.query(`select count(*)::int as n from events where type = $1`, [LOOP_DIFF_EVENT])).rows[0].n;
    assert.equal(diffs, pass.recorded.length);
    assert.deepEqual((await raw.query(`select id, status from agent_runs order by id`)).rows, runsBefore);
  } finally {
    await close();
  }

  if (process.env.PLANIA_KEEP_P1_DUMP === "1") {
    const dump = execFileSync("pg_dump", ["--no-owner", "--no-privileges", TEST_DATABASE_URL], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
      .split("\n")
      .filter((l) => !l.startsWith("\\restrict") && !l.startsWith("\\unrestrict"))
      .join("\n");
    writeFileSync(path.join(FIX, "plania1-back.sql"), dump);
  }
});
