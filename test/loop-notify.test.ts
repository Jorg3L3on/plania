// PLA-I85-1: the loop hears writes made by other processes. A committed writeTx that emits a type the plan's wants read
// sends NOTIFY plania_loop with its process token, inside its transaction (so a rollback sends nothing); the admission
// loop's LISTEN client skips its own process's token (that write already nudged in process) and runs one pass for any
// other. Against a throwaway Postgres database; no claude, no spawn.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
process.env.PLANIA_EVENT_WAKES = "1";
const { makeDb } = await import("../src/db/client.js");
const { writeTx } = await import("../src/mcp/tx.js");
const { LOOP_CHANNEL, LOOP_PROCESS, loopNotified, loopSettled } = await import("../src/runner/loop/act.js");

let raw: pg.Client;
let listener: pg.Client;
let dbi: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
let project: { id: string; slug: string };
let tallerId: string;
const heard: string[] = [];
const ON = { PLANIA_LOOP: "on", PLANIA_EVENT_WAKES: "1" } as NodeJS.ProcessEnv;
const A = { actor: { agent: "test", session_id: "loop-notify" } };

before(async () => {
  raw = await resetTestDb();
  ({ db: dbi, close: closeDb } = makeDb());
  project = (await raw.query(`select id, slug from projects where slug = 'zigzag'`)).rows[0];
  listener = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await listener.connect();
  listener.on("notification", (msg) => {
    if (msg.channel === LOOP_CHANNEL) heard.push(msg.payload ?? "");
  });
  await listener.query(`LISTEN ${LOOP_CHANNEL}`);
});
after(async () => {
  await loopSettled();
  await listener?.end();
  await closeDb?.();
  await raw?.end();
});

beforeEach(async () => {
  await loopSettled();
  heard.length = 0;
  await raw.query(`update runner_settings set company_paused = false`);
  await raw.query(`update projects set runs_paused = (id <> $1)`, [project.id]);
  await raw.query(`delete from agent_runs`);
  await raw.query(`delete from events where project_id = $1`, [project.id]);
  await raw.query(`delete from tasks where project_id = $1`, [project.id]);
  await raw.query(`delete from agents where slug = 'notify-taller'`);
  await raw.query(`update agents set adapter = 'none' where adapter = 'claude_code'`);
  tallerId = (
    await raw.query(
      `insert into agents (slug, name, role, kind, adapter, project_id, role_template) values ('notify-taller', 'Taller', 'taller', 'coder', 'claude_code', $1, 'taller') returning id`,
      [project.id],
    )
  ).rows[0].id;
});

// NOTIFY is delivered after the commit, on another connection: give it a moment.
const settle = () => new Promise((r) => setTimeout(r, 300));
const readyTicket = async (key: string) => {
  await raw.query(`insert into tasks (project_id, kind, key, title, status, work_type, status_changed_at) values ($1, 'ticket', $2, $3, 'Ready', 'code', now() - interval '1 minute')`, [
    project.id,
    key,
    `Ticket ${key}`,
  ]);
};
const queued = async () => (await raw.query(`select task_key from agent_runs where status = 'queued' and agent_id = $1 order by task_key`, [tallerId])).rows.map((r) => r.task_key as string);
// A write as writeTx makes it: one event of the given type on the project.
const write = (type: string, ctx: Record<string, unknown> = A, fail = false) =>
  writeTx(dbi, project, ctx as never, async (_tx, emit) => {
    await emit(type as never, null, {});
    if (fail) throw new Error("rolled back on purpose");
  });

test("a committed write that changes what the plan wants sends NOTIFY plania_loop with this process's token; a note sends none", async () => {
  await write("task.status");
  await settle();
  assert.deepEqual(heard, [LOOP_PROCESS]);
  heard.length = 0;
  await write("note");
  await settle();
  assert.deepEqual(heard, [], "a type no want reads sends nothing");
});

test("a rolled-back write sends nothing, and a write marked noNudge sends nothing", async () => {
  await assert.rejects(write("task.status", A, true), /rolled back on purpose/);
  await write("task.status", { ...A, noNudge: true });
  await settle();
  assert.deepEqual(heard, []);
});

test("the LISTEN handler skips this process's own token and runs one pass for another process's", async () => {
  // Written straight: no writeTx, so nothing nudged in process; only a notification can start the pass.
  await readyTicket("ZIG-N1");
  assert.equal(loopNotified(dbi, LOOP_PROCESS, ON), null, "its own write already nudged in process");
  await loopSettled();
  assert.deepEqual(await queued(), []);
  const pass = loopNotified(dbi, "another-process", ON);
  assert.ok(pass, "another process's write starts a pass");
  await pass;
  assert.deepEqual(await queued(), ["ZIG-N1"]);
  const logged = (await raw.query(`select payload from events where type = 'wake.queued' and task_key = 'ZIG-N1'`)).rows;
  assert.equal(logged[0].payload.source, "notify");
});
