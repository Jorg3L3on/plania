// PLA-I82-19 (guided test 4): the Panel said «nadie trabaja» while the PO ran and «1 agente trabaja» while three builds
// ran (two adopted after a restart). Its count is now the project's live runs (agent_runs starting or running), every
// seat and every run of one seat included. Throwaway DB, fictional data.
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
const { runnerView } = await import("../src/api/company-runner.js");
const load = async (rel: string) => (await import(new URL(`../ui/src/${rel}`, import.meta.url).href)) as Record<string, any>;
const cir = await load("lib/circuito.ts");

let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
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

const run = async (agentId: string, key: string, role: string, status: string, worker: string) =>
  raw.query(
    `insert into agent_runs (agent_id, project_id, task_key, role, status, work_key, started_at, worker_id)
     values ($1, (select id from projects where slug = 'micasa'), $2, $3, $4, 'task:' || $2, now(), $5)`,
    [agentId, key, role, status, worker],
  );

test("PLA-I82-19: the Panel's count is the project's live runs, adopted ones and a company seat's included", async () => {
  const taller = (await raw.query(`select id from agents where role_template = 'taller' and project_id = (select id from projects where slug = 'micasa')`)).rows[0];
  assert.ok(taller, "the seed has a Taller on the project's team");
  // A company-level seat (no team project) working on this project.
  const shared = (await raw.query(`insert into agents (slug, name, kind, role, adapter, role_template, capabilities) values ('po-compartido', 'PO', 'bot', 'product-owner', 'claude_code', 'product-owner', '{}') returning id`)).rows[0];
  await run(taller.id, "MIC-1", "taller", "running", "mac:main");
  // Two builds adopted after a restart: still running, under the worker that came back.
  await run(taller.id, "MIC-2", "taller", "running", "mac:main");
  await run(taller.id, "MIC-3", "taller", "starting", "mac:main");
  await run(shared.id, "MIC-4", "product-owner", "running", "mac:main");
  await run(taller.id, "MIC-5", "taller", "queued", "mac:main");
  await run(taller.id, "MIC-6", "taller", "ok", "mac:main");

  const p = (await raw.query(`select id, settings from projects where slug = 'micasa'`)).rows[0];
  const v = await runnerView(db, p);
  const live = Number((await raw.query(`select count(*) from agent_runs where project_id = $1 and status in ('starting', 'running')`, [p.id])).rows[0].count);
  assert.equal(live, 4);
  assert.equal(v.live.total, live);

  // One seat «running» on the team, four runs live: the sentence says four.
  const c = { fichas: [], counts: { total: 4 } };
  const f = cir.fraseOf({ team: [{ agent: "taller-micasa", role: "taller", state: "running" }], paused: false, runner: v }, c);
  assert.equal(f.working, 4);
  assert.equal(f.main, "moving");
  // An older server (no runner read) falls back to the seats.
  assert.equal(cir.fraseOf({ team: [{ agent: "taller-micasa", role: "taller", state: "running" }], paused: false }, c).working, 1);
  // Nothing live: «nadie trabaja».
  await raw.query(`update agent_runs set status = 'ok' where status in ('starting', 'running')`);
  const quiet = cir.fraseOf({ team: [], paused: false, runner: await runnerView(db, p) }, c);
  assert.deepEqual([quiet.working, quiet.main], [0, "still"]);
});
