// PLA-I83-8 (fork PLA-I3-20), extended by PLA-I84-5: a branch starts on a database main's code filled.
// test/fixtures/plania1-db.sql holds the rows main wrote (test/fixtures/plania1-db.gen.ts, run on main); this file
// builds the schema main had (plania1-db.files.json), loads those rows, runs this branch's migrations on top, and checks
// that nothing main wrote changed, that the new parts start empty or at their defaults, and that the screen and the MCP
// tools read and write that data. PLA-I84-5: the fixture was regenerated from main after Cimientos merged (117aa434),
// so the pending files are El mundo's; El mundo then writes through its own paths (the switches, a behaviour, a
// scenario, Plania's results, a walk with replays and a repair, a clip).
// With PLANIA_KEEP_P1_DUMP=1 it leaves test/fixtures/plania1-back.sql, the migrated database, for
// test/fixtures/plania1-back.check.ts (main's code reading a database this branch migrated: the way back).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { crc32, deflateSync } from "node:zlib";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import pg from "pg";
import { ADMIN_URL, TEST_DATABASE_URL, TEST_DB, useTestEnv } from "./helpers.js";

process.env.PLANIA_CAPTURES_DIR = mkdtempSync(path.join(tmpdir(), "p1-clips-"));
useTestEnv();
const { app } = await import("../src/app.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth/session.js");
const { makeDb, resetPool } = await import("../src/db/client.js");
const { createMcpServer } = await import("../src/mcp/register.js");
const { migrate, migrationStatus, readMigrations, startupProblem } = await import("../src/db/migrate.js");
const { shadowPass, resetShadowForTests, LOOP_DIFF_EVENT } = await import("../src/runner/loop/shadow.js");
const { loopPass, loopSettled } = await import("../src/runner/loop/act.js");
const { sweepTurns } = await import("../src/jobs/turns.js");
const { runSession } = await import("../src/runner/run-session.js");

type Json = Record<string, any>;
const FIX = path.resolve(import.meta.dirname, "fixtures");
const meta = JSON.parse(readFileSync(path.join(FIX, "plania1-db.files.json"), "utf8")) as { main: string; keys: Record<string, string>; files: string[] };
const K = meta.keys;
// PLA-I84-5: El mundo's files, the only ones main does not have.
const MUNDO = ["0082_world.sql", "0084_world_checks.sql", "0086_walks.sql", "0087_scenario_clips.sql"];
// El resto's own (PLA-I86-1 function runs, PLA-I86-10 level landings, PLA-I86-4 night missions, PLA-I86-3 sketches,
// PLA-I86-5 deliberations): each new El resto migration is added here, so the fixture's main still has exactly these
// pending.
const RESTO = ["0083_agent_run_function.sql", "0088_level_landings.sql", "0089_night_missions.sql", "0090_sketches.sql", "0091_owner_screen.sql", "0092_deliberations.sql", "0093_simulated_users.sql"];
// Migrations added after Plania 2 (PLA-264's warning window, PLA-I87-1's request-id index, PLA-I60-8's remote workers): pending on main's data too.
const LATER = ["0094_plan_reading_warning_window.sql", "0095_write_requests_created_at.sql", "0096_remote_workers.sql"];
const PENDING = [...MUNDO, ...RESTO, ...LATER].sort();
// PLA-I86-9: El resto's tables (Plania 2 D), empty on main's data until its parts write.
const RESTO_TABLES = ["level_landings", "night_missions", "sketch_rounds", "sketches", "what_happens", "deliberations", "deliberation_runs", "simulated_users", "simulated_user_results"];
const WORLD_TABLES = ["behaviours", "scenarios", "scenario_results", "walks", "walk_replays", "walk_repairs", "scenario_clips"];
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
  await loopSettled();
  await client?.close();
  await closeDb?.();
  await raw?.end();
});

test("PLA-I84-5: on main's database, only El mundo's migrations are pending; they apply, twice is a no-op, nothing main wrote changes", async () => {
  const s = await migrationStatus(raw);
  assert.deepEqual(s.pending, PENDING);
  assert.deepEqual(s.changed, []);
  assert.match((await startupProblem(TEST_DATABASE_URL)) ?? "", new RegExp(` ${PENDING.length} .*\\(\\S+ 0082_world\\.sql\\)`));

  const first = await migrate(raw, { named: true });
  assert.deepEqual(first.applied, PENDING);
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

test("PLA-I84-5: El mundo's tables start empty and no project has the world on", async () => {
  for (const t of WORLD_TABLES) assert.equal((await raw.query(`select count(*)::int as n from "${t}"`)).rows[0].n, 0, t);
  const on = await raw.query(`select slug from projects where settings ? 'world'`);
  assert.deepEqual(on.rows, []);
  const cols = await raw.query(`select table_name, column_default from information_schema.columns where column_name in ('by', 'source') and table_name in ('scenario_results', 'walk_replays', 'scenario_clips') order by table_name`);
  assert.deepEqual(cols.rows.map((r) => [r.table_name, r.column_default]), [["scenario_clips", "'plania'::text"], ["scenario_results", "'verifier'::text"], ["walk_replays", "'plania'::text"]]);
});

test("PLA-I86-9: El resto's tables start empty, its new columns read as defaults, and the screen setting is Compañía", async () => {
  for (const t of RESTO_TABLES) assert.equal((await raw.query(`select count(*)::int as n from "${t}"`)).rows[0].n, 0, t);
  assert.equal((await raw.query(`select count(*)::int as n from agent_runs where "function" is not null`)).rows[0].n, 0, "no run has a function");
  assert.ok((await raw.query(`select count(*)::int as n from agent_runs`)).rows[0].n > 0, "main's runs are there");
  assert.equal((await raw.query(`select count(*)::int as n from owner_profile where screen is not null`)).rows[0].n, 0);
  assert.equal((await raw.query(`select count(*)::int as n from projects where settings ? 'crew' or settings ? 'asking'`)).rows[0].n, 0, "no project on the functions or the asking levels");
  const r = await get("/api/screen/setting");
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { screen: "compania" });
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

test("PLA-I84-5: the MCP tools write on main's data: start takes the next fence, finish writes change.delivered, the loop in shadow reads it", async () => {
  const fence0 = (await raw.query(`select fence from tasks where key = $1`, [K.ready])).rows[0].fence as number;
  const seq0 = (await raw.query(`select coalesce(max(seq), 0)::bigint as s from domain_events`)).rows[0].s;
  const s = await call("start", { project: "workia", key: K.ready, workspace: { branch: "plania/pedidos", worktree_path: "/tmp/p2-ready" } });
  assert.equal(s.__error, undefined, JSON.stringify(s));
  assert.equal((await raw.query(`select fence from tasks where key = $1`, [K.ready])).rows[0].fence, fence0 + 1);
  const f = await call("finish", { project: "workia", key: K.ready, branch: "plania/pedidos", no_pr_reason: "test", result: { kind: "test", verdict: "pass", cite: "pnpm test: 3 pass", commit: "abcdef2", check_ns: [1, 2] } });
  assert.equal(f.__error, undefined, JSON.stringify(f));
  const de = await raw.query(`select type, task_key from domain_events where seq > $1 and type = 'change.delivered' order by seq`, [seq0]);
  assert.deepEqual(de.rows, [{ type: "change.delivered", task_key: K.ready }]);

  // The loop: off reads nothing; in shadow it reads main's plan and changes no run.
  const { db, close } = makeDb();
  try {
    resetShadowForTests();
    const runsBefore = (await raw.query(`select id, status from agent_runs order by id`)).rows;
    assert.deepEqual(await shadowPass(db, new Date(), { env: { PLANIA_LOOP: "off" } as NodeJS.ProcessEnv }), { mode: "off", differences: [], recorded: [] });
    const pass = await shadowPass(db, new Date(), { env: { PLANIA_LOOP: "shadow" } as NodeJS.ProcessEnv });
    assert.equal(pass.mode, "shadow");
    const diffs = (await raw.query(`select count(*)::int as n from events where type = $1`, [LOOP_DIFF_EVENT])).rows[0].n;
    assert.equal(diffs, pass.recorded.length);
    assert.deepEqual((await raw.query(`select id, status from agent_runs order by id`)).rows, runsBefore);
  } finally {
    await close();
  }
});


// PLA-I84-5: a small PNG, for the clip's frames.
function png(shade: number): Buffer {
  const w = 8;
  const h = 6;
  const raw = Buffer.alloc((w * 3 + 1) * h, shade);
  for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
  const chunk = (t: string, d: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(d.length);
    const td = Buffer.concat([Buffer.from(t), d]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

test("PLA-I84-5: El mundo works on main's data: the switches, a behaviour, a scenario, Plania's proof, a walk and a clip", async () => {
  const records = await import("../src/world/records.js");
  const walks = await import("../src/world/walks.js");
  const clips = await import("../src/world/clips.js");
  const { CHECKS_CTX } = await import("../src/world/checks.js");
  const OWNER = { actor: { agent: "owner", session_id: "p1-owner" }, human: true };
  const P = "workia";
  const KEY = K.working!;
  const OLD = "a".repeat(40);
  const NEW = "b".repeat(40);

  // The switches are the owner's: an agent's set_project gets INVALID_FILTER; the owner turns sealed runs, then the world, on.
  const proj = await call("get_project", { project: P });
  assert.equal((await call("set_project", { project: P, version: proj.version, settings: { world: { on: true } } })).__error, "INVALID_FILTER");
  await raw.query(`update projects set settings = settings || $1::jsonb where slug = $2`, [JSON.stringify({ sealed: { runs: "all" }, world: { on: true } }), P]);

  const { db, close } = makeDb();
  try {
    const p = (await raw.query(`select * from projects where slug = $1`, [P])).rows[0];
    const project = { ...p, id: p.id, slug: p.slug, settings: p.settings } as never;
    // An agent records the owner's words; the owner approves them.
    const proposed = (await records.proposeBehaviour(db, { project: P, key: KEY, text: "Cuando guardo un pedido veo «Guardado»" }, { actor: A })) as Json;
    const bid = proposed.behaviour.id as string;
    await records.decideBehaviour(db, { project: P, key: KEY, id: bid, state: "approved" }, OWNER);
    // A verifier run writes the hidden scenario.
    const agent = (await raw.query(`select id from agents order by created_at limit 1`)).rows[0].id;
    const run = (await raw.query(`insert into agent_runs (agent_id, project_id, role, status, summary, task_key, work_key, trigger, lane) values ($1, $2, 'qa', 'running', 'v', $3, $4, 'qa', 'work') returning id`, [agent, p.id, KEY, `task:${KEY}`])).rows[0].id;
    const verifier = await records.callerOf(db, { identity: { runId: run } });
    assert.equal(verifier.kind, "verifier");
    const written = (await records.writeScenario(db, { project: P, key: KEY, behaviour_id: bid, steps: ["abre el pedido", "pulsa Guardar"], check: "test -f guardado" }, verifier, { actor: A })) as Json;
    const sid = written.scenario.id as string;
    // Plania's own results: fails on old, passes on new. The domain events land with them.
    for (const [version, commit, outcome] of [["old", OLD, "failed"], ["new", NEW, "passed"]] as const)
      await records.recordPlaniaResult(db, project, { key: KEY }, { id: sid, behaviourId: bid }, { version, commit, outcome, exitCode: outcome === "passed" ? 0 : 1, durationMs: 9, tail: "", lane: version === "old" ? "sandbox" : "entrega" }, CHECKS_CTX);
    const de = await raw.query(`select type from domain_events where type like 'scenario.%' order by seq`);
    assert.deepEqual(de.rows.map((r) => r.type), ["scenario.failed", "scenario.passed"]);
    // Plania's clip from its own pass.
    const clip = (await clips.recordPlaniaClip(db, { project: (await (await import("../src/mcp/queries.js")).findProject(db, P)) as never, task: { id: (await raw.query(`select id from tasks where key = $1`, [KEY])).rows[0].id, key: KEY }, scenarioId: sid, versions: { old: OLD, new: NEW }, old: [png(40), png(60)], new: [png(90), png(120)] }, CHECKS_CTX)) as Json;
    assert.ok(clip.clip, JSON.stringify(clip));
    // The owner's walk: recorded, saved as a second scenario, replayed by Plania on old and new, a verifier's replay as a
    // note, and a repair.
    const b2 = ((await records.proposeBehaviour(db, { project: P, key: KEY, text: "Cuando busco un cliente lo encuentro" }, { actor: A })) as Json).behaviour.id as string;
    await records.decideBehaviour(db, { project: P, key: KEY, id: b2, state: "approved" }, OWNER);
    const walk = ((await walks.startWalk(db, { project: P, key: KEY, behaviour_id: b2 }, OWNER)) as Json).walk.id as string;
    await walks.appendWalkEvents(db, { project: P, key: KEY, walk_id: walk, events: [{ action: "type", role: "textbox", name: "Buscar", text: "Ana" }, { action: "see", text: "Ana Pérez" }] }, OWNER);
    const saved = (await walks.approveWalk(db, { project: P, key: KEY, walk_id: walk }, OWNER)) as Json;
    const wsid = (saved.scenario?.id ?? (await raw.query(`select scenario_id from walks where id = $1`, [walk])).rows[0].scenario_id) as string;
    await walks.recordWalkReplay(db, { project: P, scenario_id: wsid, version: "old", commit: OLD, outcome: "failed" }, { source: "plania", lane: "sandbox" }, CHECKS_CTX);
    await walks.recordWalkReplay(db, { project: P, scenario_id: wsid, version: "new", commit: NEW, outcome: "target_not_found", step: 1 }, { source: "plania", lane: "entrega" }, CHECKS_CTX);
    await walks.recordWalkReplay(db, { project: P, scenario_id: wsid, version: "new", commit: NEW, outcome: "passed" }, { source: "verifier", caller: verifier, versionsOf: async () => ({ old: OLD, new: NEW }) }, { actor: A });
    await walks.repairWalkStep(db, { project: P, scenario_id: wsid, step: 1, after: { action: "see", text: "Ana P." } } as never, verifier, { actor: A });
    const counts: Record<string, number> = {};
    for (const t of WORLD_TABLES) counts[t] = (await raw.query(`select count(*)::int as n from "${t}"`)).rows[0].n;
    // A replay that stops at a missing step writes no result: the walk turns «sin revisar» instead.
    assert.deepEqual(counts, { behaviours: 2, scenarios: 2, scenario_results: 3, walks: 1, walk_replays: 3, walk_repairs: 1, scenario_clips: 1 });
    assert.deepEqual((await raw.query(`select source, count(*)::int as n from walk_replays group by source order by source`)).rows, [{ source: "plania", n: 2 }, { source: "verifier", n: 1 }]);
  } finally {
    await close();
  }

});

// PLA-I85-2: El bucle manda adds no migration, so its way back is about rows: what only the loop writes, on main's data,
// goes into the dump the back check restores under main's code (test/fixtures/plania1-back.check.ts reads each kind).
test("PLA-I85-2: the loop writes its rows on main's data: a run it queued, run.wanted, wake.queued from the loop, a hold it released, a ticket it handed to Taller, a gap the watchdog left to it", async () => {
  const ON = { PLANIA_LOOP: "on", PLANIA_EVENT_WAKES: "1" } as NodeJS.ProcessEnv;
  const { db, close } = makeDb();
  try {
    await loopSettled();
    const pid = (await raw.query(`select id from projects where slug = 'workia'`)).rows[0].id as string;
    await raw.query(`update runner_settings set company_paused = false`);
    await raw.query(`update projects set runs_paused = (id <> $1)`, [pid]);
    const taller = (await raw.query(`select id from agents where slug = 'taller-workia'`)).rows[0].id as string;
    const po = (
      await raw.query(
        `insert into agents (slug, name, role, kind, adapter, project_id, role_template) values ('po-workia', 'PO Workia', 'product-owner', 'bot', 'claude_code', $1, 'product-owner') returning id`,
        [pid],
      )
    ).rows[0].id as string;
    const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);

    // po-scoped-code: a Ready code ticket the PO owns and already ran on.
    await raw.query(
      `insert into tasks (project_id, kind, key, title, work_type, status, status_changed_at, owner_agent) values ($1, 'ticket', 'WRK-L1', 'Loop L1', 'code', 'Ready', $2, $3)`,
      [pid, minutesAgo(1), po],
    );
    await raw.query(
      `insert into agent_runs (agent_id, project_id, role, status, task_key, work_key, trigger, queued_at, started_at, ended_at)
       values ($1, $2, 'product-owner', 'ok', 'WRK-L1', 'task:WRK-L1', 'event', now() - interval '10 minutes', now() - interval '10 minutes', now() - interval '9 minutes')`,
      [po, pid],
    );
    // held-by-ended-run: a ticket In progress held by a Taller run that ended (queued before it claimed, as a real run).
    const run = (
      await raw.query(
        `insert into agent_runs (agent_id, project_id, role, status, summary, task_key, work_key, trigger, queued_at, started_at, ended_at)
         values ($1, $2, 'taller', 'ok', 'listo', 'WRK-L2', 'task:WRK-L2', 'event', now() - interval '6 minutes', now() - interval '5 minutes', now() - interval '1 minute') returning id`,
        [taller, pid],
      )
    ).rows[0].id as string;
    await raw.query(
      `insert into tasks (project_id, kind, key, title, work_type, status, status_changed_at, owner, claimed_at, lease_until)
       values ($1, 'ticket', 'WRK-L2', 'Loop L2', 'code', 'In progress', $2, $3::jsonb, $2, $4)`,
      [pid, minutesAgo(5), JSON.stringify({ agent: "taller-workia", session_id: runSession(run) }), new Date(Date.now() + 25 * 60_000)],
    );

    // The watchdog sees the held step as nobody's and, two minutes on, logs it as the loop's: it wakes nobody.
    const t0 = new Date();
    await sweepTurns(db, t0, ON);
    await sweepTurns(db, new Date(t0.getTime() + 3 * 60_000), ON);
    const healed = (await raw.query(`select payload from events where type = 'turn.healed' and task_key = 'WRK-L2'`)).rows;
    assert.equal(healed.length, 1);
    assert.deepEqual([healed[0].payload.heal, healed[0].payload.woke, healed[0].payload.skipped], ["loop", false, "the loop queues it"]);

    const pass = await loopPass(db, new Date(), { env: ON, source: "test" });
    const queued = pass.queued.map((q) => `${q.agent}:${q.taskKey}:${q.rule}`);
    assert.ok(queued.includes("taller-workia:WRK-L1:po-scoped-code"), queued.join(", "));
    assert.ok(queued.includes("taller-workia:WRK-L2:held-by-ended-run"), queued.join(", "));

    const runs = (await raw.query(`select task_key, trigger, reason from agent_runs where status = 'queued' and task_key in ('WRK-L1', 'WRK-L2') order by task_key`)).rows;
    assert.deepEqual(
      runs.map((r) => [r.task_key, r.trigger]),
      [
        ["WRK-L1", "event"],
        ["WRK-L2", "event"],
      ],
    );
    assert.ok(runs.every((r) => typeof r.reason === "string" && r.reason.length > 0), "each run carries the reason the loop wrote");
    const wanted = (await raw.query(`select task_key from domain_events where type = 'run.wanted' and task_key in ('WRK-L1', 'WRK-L2') order by task_key`)).rows;
    assert.deepEqual(
      wanted.map((r) => r.task_key),
      ["WRK-L1", "WRK-L2"],
    );
    const woke = (await raw.query(`select task_key, payload from events where type = 'wake.queued' and task_key in ('WRK-L1', 'WRK-L2') order by task_key`)).rows;
    assert.deepEqual(
      woke.map((r) => [r.task_key, r.payload.from_event, r.payload.rule, r.payload.source]),
      [
        ["WRK-L1", "loop", "po-scoped-code", "test"],
        ["WRK-L2", "loop", "held-by-ended-run", "test"],
      ],
    );
    assert.equal((await raw.query(`select owner_agent from tasks where key = 'WRK-L1'`)).rows[0].owner_agent, taller, "handed to Taller");
    assert.equal((await raw.query(`select count(*)::int as n from events where type = 'task.assigned' and task_key = 'WRK-L1'`)).rows[0].n, 1);
    const l2 = (await raw.query(`select status, owner from tasks where key = 'WRK-L2'`)).rows[0];
    assert.deepEqual([l2.status, l2.owner], ["Ready", null]);
    const released = (await raw.query(`select actor from events where type = 'claim.released' and task_key = 'WRK-L2'`)).rows;
    assert.deepEqual(
      released.map((r) => r.actor),
      [{ agent: "plania", session_id: "loop" }],
    );
  } finally {
    await close();
  }
});

// PLA-I86-9: one row of each kind only El resto writes, on main's data, before the dump: the back check reads them
// under main's code (test/fixtures/plania1-back.check.ts, «El resto's rows»).
test("PLA-I86-9: El resto writes its rows on main's data: a function run, a sketch run and round, a simulated user, a night mission, a deliberation, a landing, the new screen", async () => {
  const p = (await raw.query(`select id from projects where slug = 'workia'`)).rows[0].id as string;
  const t = (await raw.query(`select id, key from tasks where key = $1`, [K.working])).rows[0] as { id: string; key: string };
  const agent = (await raw.query(`select id from agents order by created_at limit 1`)).rows[0].id as string;
  const run = async (lane: string, work: string, fn: string | null) =>
    (
      await raw.query(
        `insert into agent_runs (agent_id, project_id, role, status, summary, task_key, work_key, trigger, lane, "function", queued_at, started_at, ended_at)
         values ($1, $2, 'taller', 'ok', 'r', $3, $4, 'event', $5, $6, now() - interval '9 minutes', now() - interval '8 minutes', now() - interval '7 minutes') returning id`,
        [agent, p, t.key, work, lane, fn],
      )
    ).rows[0].id as string;
  await run("work", `task:${t.key}`, "worker");
  // A sketch run still queued when the owner goes back: main's admission must not start it (the back check).
  await raw.query(
    `insert into agent_runs (agent_id, project_id, role, status, summary, task_key, work_key, trigger, lane, "function", reason) values ($1, $2, 'taller', 'queued', 'r', null, 'sketch:p1-queued:a', 'event', 'sketch', 'worker', 'sketch a')`,
    [agent, p],
  );
  const sketchRun = await run("sketch", `sketch:${t.key}:1`, "worker");
  const round = (await raw.query(`insert into sketch_rounds (project_id, task_id, task_key, count) values ($1, $2, $3, 1) returning id`, [p, t.id, t.key])).rows[0].id;
  await raw.query(`insert into sketches (project_id, round_id, task_key, n, angle, branch, run_id) values ($1, $2, $3, 1, 'a', 'plania/sketch-a', $4)`, [p, round, t.key, sketchRun]);
  await raw.query(`insert into what_happens (project_id, task_id, task_key, kind, changes, worst_case, undo) values ($1, $2, $3, 'code', 'Cambia el total.', 'Un total mal sumado.', 'Revertir el cambio.')`, [p, t.id, t.key]);
  const user = (await raw.query(`insert into simulated_users (project_id, task_id, goal, steps) values ($1, $2, 'Guardar un pedido', '["abre","guarda"]') returning id`, [p, t.id])).rows[0].id;
  const simRun = await run("work", `simuser:${user}`, "verifier");
  await raw.query(`insert into simulated_user_results (project_id, user_id, run_id, reached) values ($1, $2, $3, true)`, [p, user, simRun]);
  await raw.query(`insert into night_missions (project_id, task_id, task_key) values ($1, $2, $3)`, [p, t.id, t.key]);
  await raw.query(
    `insert into deliberations (project_id, task_id, task_key, question, via, requested_by, status) values ($1, $2, $3, '¿Cobramos antes?', 'screen', '{"agent":"owner","session_id":"p1"}', 'failed')`,
    [p, t.id, t.key],
  );
  await raw.query(`insert into level_landings (project_id, task_id, task_key, kind, pr_url) values ($1, $2, $3, 'code', 'https://example.com/pull/1')`, [p, t.id, t.key]);
  await raw.query(`insert into owner_profile (id, screen) values (1, 'nueva') on conflict (id) do update set screen = 'nueva'`);
  for (const tb of RESTO_TABLES.filter((x) => x !== "deliberation_runs")) assert.ok((await raw.query(`select count(*)::int as n from "${tb}"`)).rows[0].n > 0, tb);
  // This branch's own reads keep working on them.
  for (const path of ["/api/projects/workia", `/api/projects/workia/tasks/${t.key}`, "/api/screen/setting"]) assert.equal((await get(path)).status, 200, path);
  assert.equal((await call("get_task", { project: "workia", key: t.key })).__error, undefined);
});

test("PLA-I83-8: the dump for the back check (PLANIA_KEEP_P1_DUMP=1)", () => {
  if (process.env.PLANIA_KEEP_P1_DUMP === "1") {
    const dump = execFileSync("pg_dump", ["--no-owner", "--no-privileges", TEST_DATABASE_URL], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
      .split("\n")
      .filter((l) => !l.startsWith("\\restrict") && !l.startsWith("\\unrestrict"))
      .join("\n");
    writeFileSync(path.join(FIX, "plania1-back.sql"), dump);
  }
});
