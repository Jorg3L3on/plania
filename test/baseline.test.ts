// PLA-I83-3 (fork PLA-I3-2): the baseline script on a fixture database. Every measure is checked against a hand-built
// history (the fork's expected numbers, unchanged); the script, run as the owner runs it, leaves the database as it found
// it; its connection refuses a write; and a database that is missing or bare is refused, never created.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { promisify } from "node:util";
import pg from "pg";
import { ADMIN_URL, TEST_DATABASE_URL, TEST_DB, resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();

const { readBaseline, deliveriesOf, maxLive, openReadOnly } = await import("../scripts/baseline.js");
const { WEB_ACTOR } = await import("../src/mcp/tx.js");
const { makeDb } = await import("../src/db/client.js");
const { bus } = await import("../src/events.js");

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, "..");
const T0 = Date.parse("2026-01-01T00:00:00.000Z");
const H = 3_600_000;
const at = (h: number) => new Date(T0 + h * H);
const AGENT = { agent: "Claude Code", session_id: "baseline-fixture" };

let raw: pg.Client;

async function fixture(): Promise<void> {
  const pid = async (slug: string) => (await raw.query(`select id from projects where slug = $1`, [slug])).rows[0].id as string;
  const M = await pid("micasa");
  const W = await pid("workia");
  const agent = (await raw.query(`insert into agents (slug, name, role, kind) values ('baseline-taller', 'Taller', 'taller', 'coder') returning id`)).rows[0].id as string;
  const task = async (projectId: string, key: string, kind: string, status: string, h: number, more: { stage?: string; promotedTo?: string; parentId?: string } = {}) =>
    (
      await raw.query(
        `insert into tasks (project_id, key, kind, status, title, created_at, stage, promoted_to, parent_id) values ($1, $2, $3, $4, $2, $5, $6, $7, $8) returning id`,
        [projectId, key, kind, status, at(h), more.stage ?? null, more.promotedTo ?? null, more.parentId ?? null],
      )
    ).rows[0].id as string;
  // micasa: three ideas, an initiative with two landed steps, one delivery still open, one ticket not started.
  await task(M, "MIC-IDEA1", "idea", "Done", 0, { stage: "ready", promotedTo: "MIC-I1" });
  await task(M, "MIC-IDEA2", "idea", "Done", 2, { stage: "ready", promotedTo: "MIC-3" });
  await task(M, "MIC-IDEA3", "idea", "Done", 2, { stage: "ready", promotedTo: "MIC-4" });
  const init = await task(M, "MIC-I1", "initiative", "Active", 1);
  await task(M, "MIC-I1-1", "ticket", "Merged", 1, { parentId: init });
  await task(M, "MIC-I1-2", "ticket", "Done", 1, { parentId: init });
  await task(M, "MIC-3", "ticket", "In review", 3);
  await task(M, "MIC-4", "ticket", "Backlog", 3);
  await task(W, "WRK-1", "ticket", "Merged", 0);

  const ev = (projectId: string, taskKey: string | null, type: string, h: number, payload: Record<string, unknown> = {}, actor: object = AGENT) =>
    raw.query(`insert into events (project_id, task_key, type, actor, payload, created_at) values ($1, $2, $3, $4, $5, $6)`, [projectId, taskKey, type, actor, payload, at(h)]);
  const move = (projectId: string, key: string, from: string, to: string, h: number, actor: object = AGENT) => ev(projectId, key, "task.status", h, { from, to }, actor);
  // MIC-I1-1: delivered, sent back by the owner, delivered again, merged.
  await move(M, "MIC-I1-1", "In progress", "In review", 5);
  await move(M, "MIC-I1-1", "In review", "Ready", 6, WEB_ACTOR);
  await move(M, "MIC-I1-1", "In progress", "In review", 8);
  await move(M, "MIC-I1-1", "In review", "Merged", 9);
  // MIC-I1-2: El Probador returns it (one send-back, though the status moves too), then it lands.
  await move(M, "MIC-I1-2", "In progress", "In review", 10);
  await ev(M, "MIC-I1-2", "probador.returned", 10.5);
  await move(M, "MIC-I1-2", "In review", "Ready", 11);
  await move(M, "MIC-I1-2", "In progress", "In review", 12);
  await move(M, "MIC-I1-2", "In review", "Needs owner", 12.5);
  await move(M, "MIC-I1-2", "Needs owner", "In review", 12.7);
  await move(M, "MIC-I1-2", "In review", "Done", 13);
  // MIC-3: one delivery, still waiting.
  await move(M, "MIC-3", "In progress", "In review", 20);
  // The owner's clicks in micasa.
  const click = (key: string | null, decision: string | null, h: number) => ev(M, key, "owner.click", h, { control: decision ?? "otro", decision }, WEB_ACTOR);
  await click("MIC-I1-1", "aceptar", 9);
  await click("MIC-I1-2", "aceptar", 13);
  await click("MIC-I1-1", "ajuste", 6);
  await click("MIC-I1-2", "respuesta", 12.7);
  await click("MIC-I1", "construyelo", 1);
  await click(null, "pedir", 0);
  await click(null, null, 0.5);
  // workia: a database from before owner.click; the screen's own writes stand in for the clicks.
  await move(W, "WRK-1", "In progress", "In review", 1);
  await move(W, "WRK-1", "In review", "Merged", 2);
  await ev(W, "WRK-1", "question.answered", 1.5, {}, WEB_ACTOR);
  await ev(W, "WRK-1", "pedido.construir", 0.5, {}, WEB_ACTOR);
  await ev(W, "WRK-1", "question.answered", 1.6, {}, AGENT);

  // Runs: three live at once in micasa (3.5 h), a fourth in workia makes four overall (3.6 h).
  const runRow = (projectId: string, taskKey: string | null, role: string, from: number | null, to: number | null, status: string) =>
    raw.query(`insert into agent_runs (agent_id, project_id, task_key, role, status, work_key, started_at, ended_at) values ($1, $2, $3, $4, $5, $6, $7, $8)`, [
      agent,
      projectId,
      taskKey,
      role,
      status,
      `${taskKey ?? "general"}-${from}`,
      from === null ? null : at(from),
      to === null ? null : at(to),
    ]);
  await runRow(M, "MIC-I1-1", "taller", 2, 4, "ok");
  await runRow(M, "MIC-I1-1", "taller", 6.5, 7.5, "ok");
  await runRow(M, "MIC-I1-2", "qa", 3, 5, "ok");
  await runRow(M, null, "po", 3.5, 3.75, "ok");
  await runRow(M, "MIC-3", "taller", 15, 16, "fail");
  await runRow(M, "MIC-4", "taller", null, null, "queued");
  await runRow(W, null, "po", 3.6, 3.7, "ok");

  const tok = (projectId: string, taskKey: string, input: number, output: number, cacheRead = 0, cacheCreate = 0) =>
    raw.query(`insert into token_usage (project_id, agent, task_key, run_id, model, input, output, cache_read, cache_create, at) values ($1, 'taller', $2, $3, 'm', $4, $5, $6, $7, $8)`, [
      projectId,
      taskKey,
      `${taskKey}-${input}`,
      input,
      output,
      cacheRead,
      cacheCreate,
      at(1),
    ]);
  await tok(M, "MIC-I1-1", 1000, 200, 50, 10);
  await tok(M, "MIC-I1-2", 500, 100);
  await tok(M, "MIC-3", 1000, 0);
}

before(async () => {
  raw = await resetTestDb();
  await fixture();
});
after(async () => {
  await raw?.end();
});

const read = (now = new Date(T0 + 100 * H)) => makeDb().db.transaction((tx) => readBaseline(tx, now), { isolationLevel: "repeatable read", accessMode: "read only" });

// Every table the script reads, plus the ones a write would most likely touch, as counts and a hash of every row, read
// with a raw client so the check does not go through the code under test.
const FINGERPRINTED = ["projects", "tasks", "events", "agent_runs", "token_usage", "agents", "machine_state", "domain_events"];
async function fingerprint(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const t of FINGERPRINTED) {
    const { rows } = await raw.query(`select count(*)::int as n, md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as h from ${t} x`);
    out[t] = `${rows[0].n}:${rows[0].h}`;
  }
  out.max_event = String((await raw.query(`select max(id) as m from events`)).rows[0].m);
  return out;
}

const script = (args: string[], database = TEST_DB) =>
  run(process.execPath, ["--import", "tsx", path.join("scripts", "baseline.ts"), "--database", database, ...args], { cwd: ROOT, env: process.env, maxBuffer: 10 * 1024 * 1024 });

async function databaseExists(name: string): Promise<boolean> {
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  try {
    return (await admin.query(`select 1 from pg_database where datname = $1`, [name])).rowCount === 1;
  } finally {
    await admin.end();
  }
}

describe("PLA-I83-3 baseline", () => {
  it("prints every measure for each project and overall", async () => {
    const b = await read();
    const mic = b.projects.find((p) => p.slug === "micasa")!;
    const wrk = b.projects.find((p) => p.slug === "workia")!;
    assert.ok(b.projects.some((p) => p.slug === "filmia" && p.accepted === 0 && p.runs.per_accepted === null));

    assert.equal(mic.accepted, 2);
    assert.deepEqual(mic.runs, { total: 5, on_accepted: 3, per_accepted: 2.5, on_accepted_per_accepted: 1.5, by_role: { taller: 3, qa: 1, po: 1 } });
    assert.deepEqual(mic.deliveries, { total: 5, sent_back: 2, accepted: 2, open: 1, sent_back_share: 0.4 });
    assert.deepEqual(mic.idea_to_delivery, { count: 2, waiting: 1, median_ms: 11.5 * H, mean_ms: 11.5 * H });
    assert.deepEqual(mic.owner, { approvals: 1, answers: 1, accepts: 2, sends_back: 1, requests: 1, per_accepted: 2, estimated: false });
    assert.deepEqual(mic.tokens, { reported_total: 2860, on_accepted: 1860, per_accepted: 930, all_per_accepted: 1430 });
    assert.deepEqual(mic.concurrency, { max_live: 3, at: at(3.5).toISOString() });

    assert.equal(wrk.accepted, 1);
    assert.deepEqual(wrk.deliveries, { total: 1, sent_back: 0, accepted: 1, open: 0, sent_back_share: 0 });
    assert.deepEqual(wrk.owner, { approvals: 1, answers: 1, accepts: 0, sends_back: 0, requests: 0, per_accepted: 2, estimated: true });
    assert.deepEqual(wrk.concurrency, { max_live: 1, at: at(3.6).toISOString() });

    const all = b.overall;
    assert.equal(all.accepted, 3);
    assert.equal(all.runs.total, 6);
    assert.equal(all.runs.per_accepted, 2);
    assert.deepEqual(all.deliveries, { total: 6, sent_back: 2, accepted: 3, open: 1, sent_back_share: 0.33 });
    assert.deepEqual(all.idea_to_delivery, mic.idea_to_delivery);
    assert.deepEqual(all.owner, { approvals: 2, answers: 2, accepts: 2, sends_back: 1, requests: 1, per_accepted: 2, estimated: true });
    assert.deepEqual(all.tokens, { reported_total: 2860, on_accepted: 1860, per_accepted: 620, all_per_accepted: 953.33 });
    assert.deepEqual(all.concurrency, { max_live: 4, at: at(3.6).toISOString() });
  });

  it("counts a delivery once however it is sent back, and back-to-back runs as not live together", () => {
    const e = (type: string, to?: string) => ({ projectId: "p", taskKey: "K", type, at: new Date(T0), payload: to ? { to } : {}, screen: false });
    assert.deepEqual(deliveriesOf([e("task.status", "In review"), e("qa.returned"), e("task.status", "Ready")]), { total: 1, sentBack: 1, accepted: 0, open: 0, first: new Date(T0) });
    assert.equal(deliveriesOf([e("task.status", "In review"), e("task.status", "Won't do")]).sentBack, 0);
    assert.deepEqual(maxLive([{ from: 0, to: 10 }, { from: 10, to: 20 }]), { max: 1, at: 0 });
  });

  it("the script reads the database as the owner runs it and writes nothing to it", async () => {
    const before = await fingerprint();
    const seen: unknown[] = [];
    const off = bus.subscribe((e) => seen.push(e));
    try {
      // --json: the JSON on the terminal, the same measures the in-process read gives.
      const { stdout } = await script(["--json"]);
      const printed = JSON.parse(stdout);
      const direct = JSON.parse(JSON.stringify(await read(new Date())));
      assert.deepEqual({ ...printed, generated_at: null }, { ...direct, generated_at: null });

      // Default: a table on the terminal and the JSON in the --out file.
      const dir = mkdtempSync(path.join(tmpdir(), "plania-baseline-"));
      try {
        const out = path.join(dir, "baseline.json");
        const { stdout: tableOut } = await script(["--out", out]);
        assert.match(tableOut, /^project\s+accepted\s+runs\/acc/m);
        assert.match(tableOut, /^micasa\s+2\s+2\.5\s+40% of 5/m);
        assert.match(tableOut, /^overall\s+3\s+2\s+33% of 6/m);
        assert.ok(tableOut.includes(`JSON: ${out}`));
        assert.equal(JSON.parse(readFileSync(out, "utf8")).overall.accepted, 3);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }

      // In-process too: reading publishes nothing and writes nothing.
      await read();
    } finally {
      off();
    }
    assert.equal(seen.length, 0, "nothing published on the bus");
    assert.deepEqual(await fingerprint(), before, "every row as it was");
  });

  it("refuses an unknown argument and an unknown project", async () => {
    await assert.rejects(script(["--bogus"]), /unknown argument --bogus/);
    await assert.rejects(script(["--project", "nope", "--json"]), /no project nope/);
  });

  it("its connection is read-only: a write is refused with 25006 and leaves no row", async () => {
    const { client, db } = await openReadOnly(TEST_DATABASE_URL);
    try {
      await assert.rejects(client.query(`insert into machine_state (key, value) values ('baseline-probe', '{}'::jsonb)`), (e: { code?: string }) => e.code === "25006");
      await assert.rejects(client.query(`create table baseline_probe (x int)`), (e: { code?: string }) => e.code === "25006");
      const { sql } = await import("drizzle-orm");
      await assert.rejects(db.execute(sql`update projects set title = 'x'`), (e: { code?: string; cause?: { code?: string } }) => (e.cause?.code ?? e.code) === "25006");
    } finally {
      await client.end();
    }
    assert.equal((await raw.query(`select 1 from machine_state where key = 'baseline-probe'`)).rowCount, 0);
    assert.equal((await raw.query(`select to_regclass('public.baseline_probe') as t`)).rows[0].t, null);
    assert.equal((await raw.query(`select count(*)::int as n from projects where title = 'x'`)).rows[0].n, 0);
  });

  it("a database that does not exist is refused and not created", async () => {
    const none = `${TEST_DB}_none`;
    assert.equal(await databaseExists(none), false);
    await assert.rejects(script(["--json"], none), /cannot open database plania_test_[0-9a-f]+_none/);
    assert.equal(await databaseExists(none), false, "the script never creates a database");
  });

  it("an empty database with no migration record is refused, and nothing is created in it", async () => {
    const bare = `${TEST_DB}_bare`;
    const admin = new pg.Client({ connectionString: ADMIN_URL });
    await admin.connect();
    await admin.query(`drop database if exists ${bare} with (force)`);
    await admin.query(`create database ${bare}`);
    try {
      await assert.rejects(script(["--json"], bare), /has no migration record/);
      const c = new pg.Client({ connectionString: TEST_DATABASE_URL.replace(TEST_DB, bare) });
      await c.connect();
      try {
        const { rows } = await c.query(`select count(*)::int as n from information_schema.tables where table_schema = 'public'`);
        assert.equal(rows[0].n, 0, "no table appears in it");
      } finally {
        await c.end();
      }
    } finally {
      await admin.query(`drop database if exists ${bare} with (force)`);
      await admin.end();
    }
  });
  // PLA-268: the owner measures Plania 1 before `pnpm db:migrate`, so the script must read a database without the
  // columns later migrations add to the tables it reads. Last in the file: it drops those columns from this file's copy.
  it("reads a Plania 1 database, before the Plania 2 migrations, with the same numbers", async () => {
    const { stdout: full } = await script(["--json"]);
    const READ = new Set(["projects", "tasks", "events", "agent_runs", "token_usage"]);
    const dir = path.join(ROOT, "drizzle", "migrations");
    const added: [string, string][] = [];
    for (const f of readdirSync(dir).filter((n) => /^\d{4}_.*\.sql$/.test(n) && Number(n.slice(0, 4)) >= 80)) {
      for (const m of readFileSync(path.join(dir, f), "utf8").matchAll(/alter table "?(\w+)"? add column if not exists "?(\w+)"?/gi)) {
        if (READ.has(m[1]!.toLowerCase())) added.push([m[1]!.toLowerCase(), m[2]!]);
      }
    }
    assert.ok(added.some(([t, c]) => t === "tasks" && c === "fence"), "the migrations still add tasks.fence");
    for (const [t, c] of added) await raw.query(`alter table ${t} drop column "${c}" cascade`);

    // A whole-row read through the current schema fails there: that was the bug.
    const { tasks } = await import("../src/db/schema.js");
    await assert.rejects(makeDb().db.select().from(tasks).limit(1), (e: { message?: string; cause?: { message?: string } }) => /fence/.test(e.cause?.message ?? e.message ?? ""));

    const { stdout: old } = await script(["--json"]);
    assert.deepEqual({ ...JSON.parse(old), generated_at: null }, { ...JSON.parse(full), generated_at: null });
  });
});
