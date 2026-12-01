// PLA-I82-6 (guided test 4): a Taller run worked past its ticket's lease; the lease expired, the ticket went back to Ready
// with nobody on it. The runner keeps the claim of a live run's ticket; a dead run's claim still expires.
// Throwaway DB; the clock is the injected `now` plus leases shifted back to stand for time passing.
import assert from "node:assert/strict";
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
const { runSession } = await import("../src/runner/run-session.js");
const { keepRunClaims, CLAIM_KEEP_MS } = await import("../src/runner/runner.js");

type Json = Record<string, any>;
let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
const ME = { actor: { agent: "test", session_id: "i82-6" } };

before(async () => {
  raw = await resetTestDb();
  const made = makeDb();
  db = made.db;
  closeDb = made.close;
  await seedOrg(made.db);
});
after(async () => {
  await closeDb?.();
  await raw?.end();
});

async function runRow(key: string, status: string): Promise<string> {
  const taller = (await raw.query(`select id from agents where role_template = 'taller' order by project_id nulls last limit 1`)).rows[0].id;
  return (
    await raw.query(
      `insert into agent_runs (agent_id, project_id, task_key, role, status, work_key, started_at)
       values ($1, (select id from projects where slug = 'micasa'), $2, 'taller', $3, 'task:' || $2, now()) returning id`,
      [taller, key, status],
    )
  ).rows[0].id as string;
}
async function claimedBy(runId: string, title: string): Promise<string> {
  const key = ((await writes.createTask(db, { project: "micasa", title, scope: "s", checks: ["c"], status: "Ready", work_type: "code" } as never, ME as never)) as Json).key as string;
  await writes.claim(db, { project: "micasa", key, ttl_minutes: 5 } as never, { actor: { agent: "taller", session_id: runSession(runId) } } as never);
  return key;
}
const row = async (key: string) => (await raw.query(`select status, owner, lease_until from tasks where key = $1`, [key])).rows[0];
// Time passes: every lease moves back by this much.
const pass = async (minutes: number) => raw.query(`update tasks set lease_until = lease_until - make_interval(mins => $1) where lease_until is not null`, [minutes]);
// Any write runs the reaper.
const anyWrite = () => writes.createTask(db, { project: "micasa", title: "Otra cosa", scope: "s", checks: ["c"], status: "Backlog" } as never, ME as never);

test("PLA-I82-6: a live run keeps its ticket past the lease; a dead run's claim still expires", async () => {
  const liveId = await runRow("MIC-VIVO", "running");
  const deadId = await runRow("MIC-MUERTO", "running");
  const live = await claimedBy(liveId, "Ticket de un run vivo");
  const dead = await claimedBy(deadId, "Ticket de un run que murió");
  await raw.query(`update agent_runs set status = 'fail', ended_at = now() where id = $1`, [deadId]);

  // Four minutes in (one left on the 5-minute lease) the worker beats for the runs it supervises.
  await pass(4);
  const now = new Date();
  const kept = await keepRunClaims(db, [liveId, deadId], now);
  assert.deepEqual(kept, [live]);
  const kept0 = await row(live);
  assert.equal(new Date(kept0.lease_until).getTime(), now.getTime() + CLAIM_KEEP_MS);

  // Three more minutes: past the original lease. The reaper takes the dead run's ticket back; the live one stays.
  await pass(3);
  await anyWrite();
  const a = await row(live);
  const b = await row(dead);
  assert.equal(a.status, "In progress");
  assert.equal(a.owner.session_id, runSession(liveId));
  assert.equal(b.status, "Ready");
  assert.equal(b.owner, null);

  // A lease already longer than the keep window is not shortened.
  await raw.query(`update tasks set lease_until = now() + interval '2 hours' where key = $1`, [live]);
  assert.deepEqual(await keepRunClaims(db, [liveId]), []);
  // No live runs, nothing to do.
  assert.deepEqual(await keepRunClaims(db, []), []);
});
