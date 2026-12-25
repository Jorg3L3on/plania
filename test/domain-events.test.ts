// PLA-I83-4 (fork PLA-I3-3): domain events. An event and the rows it explains commit together, row triggers derive
// the facts row changes already say for every writer, and a cursor reader resumes at (xid, seq) below the safe
// horizon without skipping a late commit. Throwaway DB (test/helpers.ts).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import pg from "pg";
import { ADMIN_URL, PG_USER, TEST_DATABASE_URL, TEST_DB, resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { makeDb } = await import("../src/db/client.js");
const { agentRuns, machineState, tasks } = await import("../src/db/schema.js");
const { writeTx } = await import("../src/mcp/tx.js");
const { ST } = await import("../src/state/status.js");
const { readMigrations } = await import("../src/db/migrate.js");
const { DOMAIN_EVENT_TYPES, emitDomainEvent, readDomainEvents, readDomainEventsSince } = await import("../src/store/domain-events.js");
const { eq } = await import("drizzle-orm");

type Db = ReturnType<typeof makeDb>["db"];
const MIGRATION = "0080_domain_events.sql";
const writer = path.resolve(import.meta.dirname, "fixtures", "domain-events-writer.ts");
const ctx = { actor: { agent: "test-agent", session_id: "s-domain" } };
let raw: pg.Client;
let db: Db;
let P: string; // micasa
let Z: string; // zigzag, for the horizon tests
let agentId: string;

const lastSeq = async () => Number((await raw.query("select coalesce(max(seq), 0) as s from domain_events")).rows[0].s);
// Each run its own work key: one live run per (agent, project, work key).
let workN = 0;
const newRun = async (extra: Record<string, unknown> = {}) =>
  (await db.insert(agentRuns).values({ agentId, projectId: P, role: "taller", status: "queued", workKey: `w${++workN}`, ...extra } as never).returning())[0]!;
const newTask = async (key: string, status: string, projectId = P) =>
  (await db.insert(tasks).values({ projectId, key, kind: "ticket", title: "t", status } as never).returning())[0]!;

describe("domain events", () => {
  before(async () => {
    raw = await resetTestDb();
    db = makeDb().db;
    P = (await raw.query("select id from projects where slug = 'micasa'")).rows[0].id;
    Z = (await raw.query("select id from projects where slug = 'zigzag'")).rows[0].id;
    agentId = (await raw.query("insert into agents (slug, name, role, kind) values ('taller-d', 'Taller', 'taller', 'bot') returning id")).rows[0].id;
  });
  after(async () => {
    await raw.end();
  });

  test("the type list is the seven left once the scenario events went (PLA-I93), in order", () => {
    assert.deepEqual([...DOMAIN_EVENT_TYPES], ["change.approved", "run.wanted", "run.started", "run.ended", "change.delivered", "change.accepted", "change.landed"]);
  });

  test("an event and its row go out in one writeTx, and readDomainEvents filters by after, types and project", async () => {
    const from = await lastSeq();
    await writeTx(db, { id: P, slug: "micasa" }, ctx, async (tx) => {
      await tx.insert(machineState).values({ key: "approved.1", value: {} });
      await emitDomainEvent(tx, { type: "change.approved", projectId: P, taskKey: "MIC-1", payload: { by: "owner" } });
    });
    await writeTx(db, { id: P, slug: "micasa" }, ctx, (tx) => emitDomainEvent(tx, { type: "change.accepted", projectId: P, taskKey: "MIC-1" }));
    const events = await readDomainEvents(db, { after: from });
    assert.deepEqual(events.map((e) => [e.type, e.taskKey]), [["change.approved", "MIC-1"], ["change.accepted", "MIC-1"]]);
    assert.ok(events[1]!.seq > events[0]!.seq);
    assert.deepEqual((await readDomainEvents(db, { after: events[0]!.seq })).map((e) => e.type), ["change.accepted"]);
    assert.equal((await readDomainEvents(db, { types: ["change.approved"], projectId: P })).length, 1);
    assert.equal((await readDomainEvents(db, { types: ["change.approved"], projectId: Z })).length, 0);
    assert.equal((await readDomainEvents(db, { after: from, limit: 1 })).length, 1);
    assert.deepEqual(events[0]!.payload, { by: "owner" });
    assert.ok(events[0]!.at instanceof Date);
    assert.match(events[0]!.xid, /^\d+$/);
  });

  test("a write that fails after emitting commits neither the event nor its row; an unknown type is refused before any insert", async () => {
    const count = await lastSeq();
    await assert.rejects(
      writeTx(db, { id: P, slug: "micasa" }, ctx, async (tx) => {
        await emitDomainEvent(tx, { type: "change.approved", projectId: P });
        await tx.insert(machineState).values({ key: "never", value: {} });
        throw new Error("boom");
      }),
      /boom/,
    );
    await assert.rejects(writeTx(db, { id: P, slug: "micasa" }, ctx, (tx) => emitDomainEvent(tx, { type: "run.flew" as never, projectId: P })), /unknown domain event run.flew/);
    assert.equal((await raw.query("select count(*)::int as n from domain_events where seq > $1", [count])).rows[0].n, 0);
    assert.equal((await raw.query("select count(*)::int as n from machine_state where key = 'never'")).rows[0].n, 0);
  });

  test("the triggers derive run.started, run.ended, change.delivered and change.landed from row changes", async () => {
    const run = await newRun();
    const t = await newTask("MIC-2", ST.inProgress);
    const from = await lastSeq();
    await db.update(agentRuns).set({ status: "starting", startedAt: new Date() } as never).where(eq(agentRuns.id, run.id));
    await db.update(agentRuns).set({ status: "running" }).where(eq(agentRuns.id, run.id));
    await db.update(agentRuns).set({ status: "ok", endedAt: new Date() }).where(eq(agentRuns.id, run.id));
    await db.update(agentRuns).set({ summary: "again" }).where(eq(agentRuns.id, run.id));
    // A queued run stopped before it started: it ended, and never started.
    const r2 = await newRun({ role: "qa" });
    await db.update(agentRuns).set({ status: "stopped", stopReason: "owner" } as never).where(eq(agentRuns.id, r2.id));
    await db.update(tasks).set({ status: ST.inReview, prUrl: "https://example.com/pr/1", branch: "plania/mic-2" }).where(eq(tasks.id, t.id));
    await db.update(tasks).set({ title: "renamed" }).where(eq(tasks.id, t.id));
    await db.update(tasks).set({ status: ST.merged }).where(eq(tasks.id, t.id));
    await db.delete(tasks).where(eq(tasks.id, t.id));
    const got = await readDomainEvents(db, { after: from });
    assert.deepEqual(
      got.map((e) => [e.type, e.runId ?? e.taskKey]),
      [
        ["run.started", run.id],
        ["run.ended", run.id],
        ["run.ended", r2.id],
        ["change.delivered", "MIC-2"],
        ["change.landed", "MIC-2"],
      ],
    );
    assert.deepEqual(got[0]!.payload, { role: "taller", agent_id: agentId, trigger: "owner" });
    assert.deepEqual(got[1]!.payload, { status: "ok", started: true, stop_reason: null });
    assert.deepEqual(got[2]!.payload, { status: "stopped", started: false, stop_reason: "owner" });
    assert.deepEqual(got[3]!.payload, { from: "In progress", pr_url: "https://example.com/pr/1", branch: "plania/mic-2" });
    assert.deepEqual(got[4]!.payload, { from: "In review", pr_url: "https://example.com/pr/1" });
    assert.ok(got.every((e) => e.projectId === P));
  });

  test("edge cases: a run inserted already started counts, insert-then-update in one transaction gives both, a task inserted In review gives nothing", async () => {
    let from = await lastSeq();
    const started = await newRun({ status: "running", startedAt: new Date() });
    assert.deepEqual((await readDomainEvents(db, { after: from })).map((e) => [e.type, e.runId]), [["run.started", started.id]]);
    from = await lastSeq();
    await db.transaction(async (tx) => {
      const [r] = await tx.insert(agentRuns).values({ agentId, projectId: P, role: "taller", status: "queued", workKey: `w${++workN}` } as never).returning();
      await tx.update(agentRuns).set({ status: "ok", startedAt: new Date() } as never).where(eq(agentRuns.id, r!.id));
    });
    assert.deepEqual((await readDomainEvents(db, { after: from })).map((e) => e.type), ["run.started", "run.ended"]);
    from = await lastSeq();
    await newTask("MIC-3", ST.inReview);
    // A queued insert says nothing either.
    await newRun();
    assert.deepEqual(await readDomainEvents(db, { after: from }), []);
  });

  test("a process that dies before its commit leaves neither the row nor the event", async () => {
    const run = await newRun();
    const from = await lastSeq();
    const p = spawn(process.execPath, ["--import", "tsx", writer, TEST_DATABASE_URL, run.id, P], { env: process.env });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    const exit = await new Promise<number | null>((resolve) => p.on("close", resolve));
    assert.equal(exit, 137, out);
    assert.doesNotMatch(out, /ACK/);
    assert.equal((await raw.query("select count(*)::int as n from machine_state where key = 'domain.died'")).rows[0].n, 0);
    assert.deepEqual(await readDomainEvents(db, { after: from }), []);
    assert.equal((await raw.query("select status from agent_runs where id = $1", [run.id])).rows[0].status, "queued");
  });

  test("writers outside writeTx are covered: a bulk reap of two starting runs and a bare update each give their events", async () => {
    const a = await newRun({ status: "starting", startedAt: new Date() });
    const b = await newRun({ status: "starting", startedAt: new Date(), role: "qa" });
    const from = await lastSeq();
    // As reapLostStarts does: one statement ends every run stuck in starting.
    await raw.query("update agent_runs set status = 'fail', ended_at = now(), summary = 'lost' where status = 'starting' and id = any($1::uuid[])", [[a.id, b.id]]);
    const reaped = await readDomainEvents(db, { after: from });
    assert.deepEqual(reaped.map((e) => e.type), ["run.ended", "run.ended"]);
    assert.deepEqual(new Set(reaped.map((e) => e.runId)), new Set([a.id, b.id]));
    const c = await newRun();
    const mid = await lastSeq();
    await db.update(agentRuns).set({ status: "running", startedAt: new Date() } as never).where(eq(agentRuns.id, c.id));
    assert.deepEqual((await readDomainEvents(db, { after: mid })).map((e) => [e.type, e.runId]), [["run.started", c.id]]);
  });

  test("the migration spells the statuses ST names", () => {
    const text = readFileSync(path.resolve(import.meta.dirname, "..", "drizzle", "migrations", MIGRATION), "utf8");
    assert.ok(text.includes(`'${ST.inReview}'`));
    assert.ok(text.includes(`'${ST.merged}'`));
  });

  /** The horizon is the oldest transaction open anywhere on this Postgres, another suite's database included, so an event
   *  just committed may be held back for a moment: read again until it is there. */
  async function readSince(cursor: Awaited<ReturnType<typeof readDomainEventsSince>>["cursor"] | null, has: (e: { type: string; runId: string | null }) => boolean = () => true) {
    for (let i = 0; ; i++) {
      const read = await readDomainEventsSince(db, { cursor, projectId: Z });
      if (read.events.some((e) => has(e)) || i === 400) return read;
      await new Promise((r) => setTimeout(r, 25));
    }
  }

  test("safe horizon: a reader resuming at (xid, seq) never skips an event a concurrent transaction commits late", async () => {
    const a = new pg.Client({ connectionString: TEST_DATABASE_URL });
    const b = new pg.Client({ connectionString: TEST_DATABASE_URL });
    await a.connect();
    await b.connect();
    try {
      const zRun = (await raw.query("insert into agent_runs (agent_id, project_id, role, status, started_at) values ($1, $2, 'taller', 'running', now()) returning id", [agentId, Z])).rows[0].id as string;
      const start = await readSince(null, (e) => e.runId === zRun);
      // A takes its xid first: the lower one.
      await a.query("begin");
      await a.query("select pg_current_xact_id()");
      // B, newer, takes the lower seq through the trigger and stays open.
      await b.query("begin");
      await b.query("update agent_runs set status = 'fail' where id = $1", [zRun]);
      // A emits the higher seq and commits.
      await a.query("insert into domain_events (project_id, type) values ($1, 'change.approved')", [Z]);
      await a.query("commit");
      const first = await readSince(start.cursor);
      assert.deepEqual(first.events.map((e) => e.type), ["change.approved"]);
      const aSeq = first.events[0]!.seq;
      await b.query("commit");
      const second = await readSince(first.cursor);
      assert.deepEqual(second.events.map((e) => [e.type, e.runId]), [["run.ended", zRun]]);
      assert.ok(second.events[0]!.seq < aSeq, "B's row has the lower seq");
      // A seq cursor would have moved past B's row for good.
      assert.deepEqual(await readDomainEvents(db, { after: aSeq, projectId: Z }), []);
    } finally {
      await a.query("rollback").catch(() => {});
      await b.query("rollback").catch(() => {});
      await a.end();
      await b.end();
    }
  });

  test("the horizon reader honours limit, types and project, and a cursor read twice returns nothing new", async () => {
    await writeTx(db, { id: Z, slug: "zigzag" }, ctx, async (tx) => {
      for (const type of ["change.accepted", "run.wanted", "change.accepted"] as const) await emitDomainEvent(tx, { type, projectId: Z, taskKey: "ZIG-9" });
      await emitDomainEvent(tx, { type: "change.accepted", projectId: P, taskKey: "MIC-9" });
    });
    await readSince(null, (e) => e.type === "run.wanted");
    const all = await readDomainEventsSince(db, { cursor: null, projectId: Z, types: ["change.accepted", "run.wanted"] });
    assert.deepEqual(all.events.map((e) => e.type), ["change.accepted", "run.wanted", "change.accepted"]);
    assert.ok(all.events.every((e) => e.projectId === Z));
    const one = await readDomainEventsSince(db, { cursor: null, projectId: Z, types: ["change.accepted", "run.wanted"], limit: 1 });
    assert.equal(one.events.length, 1);
    const rest = await readDomainEventsSince(db, { cursor: one.cursor, projectId: Z, types: ["change.accepted", "run.wanted"] });
    assert.deepEqual(rest.events.map((e) => e.seq), all.events.slice(1).map((e) => e.seq));
    const passed = await readDomainEventsSince(db, { cursor: null, projectId: Z, types: ["change.accepted"] });
    assert.equal(passed.events.length, 2);
    const again = await readDomainEventsSince(db, { cursor: all.cursor, projectId: Z, types: ["change.accepted", "run.wanted"] });
    assert.deepEqual(again.events, []);
    assert.deepEqual(again.cursor, all.cursor);
  });

  test("the migration applies twice on a database built from the earlier migrations with rows in it, changing no row", async () => {
    const name = `${TEST_DB}_m80`;
    const admin = new pg.Client({ connectionString: ADMIN_URL });
    await admin.connect();
    await admin.query(`drop database if exists ${name} with (force)`);
    await admin.query(`create database ${name}`);
    const c = new pg.Client({ connectionString: `postgres://${PG_USER}@localhost:5432/${name}` });
    await c.connect();
    try {
      const files = readMigrations();
      const ours = files.find((f) => f.name === MIGRATION)!;
      for (const f of files.filter((f) => f.name < MIGRATION)) await c.query(f.sql);
      const p = (await c.query("insert into projects (slug, title, key_prefix) values ('uno', 'Uno', 'UNO') returning id")).rows[0].id;
      const ag = (await c.query("insert into agents (slug, name, role, kind) values ('t', 'T', 'taller', 'bot') returning id")).rows[0].id;
      await c.query("insert into tasks (project_id, key, kind, title, status) values ($1, 'UNO-1', 'ticket', 'a', 'In progress'), ($1, 'UNO-2', 'ticket', 'b', 'In review')", [p]);
      await c.query("insert into agent_runs (agent_id, project_id, role, status, started_at) values ($1, $2, 'taller', 'running', now()), ($1, $2, 'qa', 'ok', now())", [ag, p]);
      await c.query(`insert into events (project_id, type, actor) values ($1, 'task.created', '{"agent":"t","session_id":"s"}')`, [p]);
      const hash = async () =>
        (
          await c.query(
            `select (select md5(coalesce(string_agg(t::text, '' order by t.id), '')) from tasks t) as tasks,
                    (select md5(coalesce(string_agg(r::text, '' order by r.id), '')) from agent_runs r) as runs,
                    (select md5(coalesce(string_agg(e::text, '' order by e.id), '')) from events e) as events`,
          )
        ).rows[0];
      const before = await hash();
      await c.query(ours.sql);
      await c.query(ours.sql);
      assert.deepEqual(await hash(), before);
      assert.equal((await c.query("select count(*)::int as n from domain_events")).rows[0].n, 0);
      // The triggers are live once, not twice.
      assert.equal((await c.query("select count(*)::int as n from pg_trigger where tgname in ('agent_runs_domain_events', 'tasks_domain_events')")).rows[0].n, 2);
      await c.query("update tasks set status = 'In review' where key = 'UNO-1'");
      assert.deepEqual((await c.query("select type from domain_events")).rows.map((r) => r.type), ["change.delivered"]);
    } finally {
      await c.end();
      await admin.query(`drop database if exists ${name} with (force)`);
      await admin.end();
    }
  });
});

