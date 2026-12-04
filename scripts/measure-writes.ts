// PLA-I85-1: MCP write latency with the loop taking the wakes, against the event-to-wake table it replaced. It builds a
// plan in this checkout's throwaway test database (test/helpers.ts resetTestDb: plania_test_<hash>, dropped and made
// again; never a real database), then times set_task, create_task and finish through the MCP server, the way an agent
// calls them. docs/loop.md has the numbers and how they were taken.
//
//   MEASURE_WAKES=1 [PLANIA_LOOP=on|off] node --import tsx scripts/measure-writes.ts [--tickets 400] [--samples 40] [--label name]
//
// The plan is built with wakes off. Then MEASURE_WAKES=1 turns wakes on the way the service has them
// (PLANIA_EVENT_WAKES=1, which PLANIA_JOBS=1 implies): on main each write runs the wake table inside its write; with
// the loop each plan-changing write asks for one shared pass that runs after the write returned (MEASURE_WAIT=1: the
// write awaits it, as the tests do). It uses only what both codes have, so the same file measures both: copy it into
// a main checkout to compare. It never reads .env. It prints one JSON object.
import { performance } from "node:perf_hooks";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { resetTestDb, TEST_DB, useTestEnv } from "../test/helpers.js";

useTestEnv();
if (!/^plania_test_[0-9a-f]{6}$/.test(TEST_DB)) throw new Error(`refusing to measure on ${TEST_DB}`);
// The service's path: a write does not wait for its loop pass (MEASURE_WAIT=1 measures the tests' path, where it does).
if (process.env.MEASURE_WAIT === "1") process.env.PLANIA_LOOP_WAIT = "1";
else delete process.env.PLANIA_LOOP_WAIT;
process.env.PLANIA_EVENT_WAKES = "0";

const arg = (name: string, d: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1]! : d;
};
const TICKETS = Number(arg("tickets", "400"));
const SAMPLES = Number(arg("samples", "40"));
const LABEL = arg("label", "run");

type Json = Record<string, any>;
const raw = await resetTestDb();
const { makeDb } = await import("../src/db/client.js");
const { createMcpServer } = await import("../src/mcp/register.js");
const { ensureTeam } = await import("../src/runner/team.js");
const { db, close } = makeDb();
const [ct, st] = InMemoryTransport.createLinkedPair();
await createMcpServer(db).connect(st);
const client = new Client({ name: "measure", version: "1" });
await client.connect(ct);
const PO = { agent: "Claude Code", session_id: "measure-po", machine: "ci", model: "measure" };
const AG = { agent: "Claude Code", session_id: "measure-agent", machine: "ci", model: "measure" };
async function call(name: string, args: Json, actor: Json = PO): Promise<Json> {
  const r = (await client.callTool({ name, arguments: { actor, ...args } })) as { isError?: boolean; content: { text: string }[] };
  const text = r.content[0]!.text;
  if (r.isError) throw new Error(`${name}: ${text}`);
  return JSON.parse(text) as Json;
}
const version = async (project: string, key: string) => (await call("get_task", { project, key, view: "summary" })).version as number;
const count = async (table: string, where = "true") => Number((await raw.query(`select count(*)::int as n from ${table} where ${where}`)).rows[0].n);

// The plan: the test database's projects with their teams and runs not paused, an initiative per 20 tickets, tickets that went every
// way a real plan's go (landed, in review, sent back, ready, backlog, claimed), with notes, comments and results.
const projects = (await raw.query(`select slug from projects order by slug`)).rows.map((r) => r.slug as string);
if (!projects.length) throw new Error("the test database has no projects");
const t0 = performance.now();
for (const slug of projects) {
  const { id } = (await raw.query(`update projects set runs_paused = false where slug = $1 returning id`, [slug])).rows[0];
  await db.transaction((tx) => ensureTeam(tx as never, { id, slug, title: slug }));
}
// The company's shared seats a real plan has: Taller (takes code tickets in Ready) and Asistente.
for (const role of ["taller", "asistente"]) {
  await raw.query(
    `insert into agents (slug, name, role, kind, adapter, project_id, role_template) select $1, $1, $1, 'coder', 'claude_code', null, $1 where not exists (select 1 from agents where slug = $1)`,
    [role],
  );
}
const ready: { project: string; key: string }[] = [];
const claimed: { project: string; key: string }[] = [];
const initiatives: { project: string; key: string }[] = [];
for (let i = 0; i < TICKETS; i++) {
  const project = projects[i % projects.length]!;
  if (i % 20 < projects.length) {
    // A started plan: the tickets of an initiative still in Planning are nobody's to take.
    const key = (await call("create_task", { project, kind: "initiative", title: `Initiative ${i}`, scope: "x" })).key as string;
    await call("set_task", { project, key, status: "Active", version: await version(project, key) }).catch((e: Error) => console.error(`initiative ${key}: ${e.message}`));
    initiatives.push({ project, key });
  }
  const parent = initiatives.filter((x) => x.project === project).at(-1)!;
  const key = (await call("create_task", { project, parent_key: parent.key, title: `Ticket ${i}`, work_type: "code", scope: `Do ${i}.`, checks: ["works", "tested"] })).key as string;
  const fate = i % 10;
  if (fate === 9) continue; // Backlog
  await call("set_task", { project, key, status: "Ready", version: await version(project, key) });
  await call("set_task", { project, key, note: `note on ${i}` });
  if (fate === 8) {
    ready.push({ project, key });
    continue;
  }
  await call("start", { project, key, workspace: { branch: `plania/t${i}`, worktree_path: `/tmp/t${i}` } }, AG);
  await call("comment", { project, key, body: `working on ${i}` }, AG);
  if (fate === 7) continue; // In progress, claimed
  await call("add_result", { project, key, kind: "unit", verdict: "pass", cite: "pnpm test: 3 pass", check_ns: [1, 2] }, AG);
  await call("finish", { project, key, branch: `plania/t${i}`, pr_url: `https://github.com/x/${project}/pull/${i}`, result: { kind: "test", verdict: "pass", cite: "pnpm test: 3 pass" } }, AG).catch(
    (e: Error) => console.error(`finish ${key}: ${e.message}`),
  );
  if (fate === 6) {
    // Sent back: out of In review to Ready.
    await call("set_task", { project, key, status: "Ready", reason: "sent back", version: await version(project, key) }).catch(() => undefined);
    continue;
  }
  if (fate >= 4) continue; // In review
  await raw.query(
    `with t as (update tasks set status = 'Merged', status_changed_at = now(), version = version + 1, updated_at = now()
       where key = $1 returning id, project_id)
     insert into events (project_id, task_id, task_key, type, actor, payload)
     select project_id, id, $1, 'task.status', '{"agent":"plania","session_id":"system"}', '{"from":"In review","to":"Merged"}' from t`,
    [key],
  );
}
// The tickets finish is timed on: claimed with a pass recorded, each by the agent's session.
for (let i = 0; i < SAMPLES; i++) {
  const project = projects[i % projects.length]!;
  const parent = initiatives.filter((x) => x.project === project).at(-1)!;
  const key = (await call("create_task", { project, parent_key: parent.key, title: `Finish sample ${i}`, work_type: "code", scope: "x", checks: ["y"] })).key as string;
  await call("set_task", { project, key, status: "Ready", version: await version(project, key) });
  await call("start", { project, key, workspace: { branch: `plania/f${i}`, worktree_path: `/tmp/f${i}` } }, AG);
  await call("add_result", { project, key, kind: "unit", verdict: "pass", cite: "ok", check_ns: [1] }, AG);
  claimed.push({ project, key });
}
const buildS = Math.round((performance.now() - t0) / 1000);
const size = { tasks: await count("tasks"), events: await count("events"), agents: await count("agents"), runs: await count("agent_runs") };

// The loop's helpers, when this code has them (main has none).
const loop = (await import("../src/runner/loop/act.js" as string).catch(() => ({}))) as Json;
const settled: () => Promise<unknown> = typeof loop.loopSettled === "function" ? loop.loopSettled : async () => undefined;

// The measured writes, with wakes as the service has them.
if (process.env.MEASURE_WAKES === "1") process.env.PLANIA_EVENT_WAKES = "1";
const timings: Record<string, number[]> = { "set_task title": [], "set_task note": [], create_task: [], finish: [] };
// MEASURE_SETTLE=1: each timed write starts on an idle server (the pending pass has ended), as a write that comes alone
// does; without it the writes come back to back and meet the pass the previous one asked for.
async function timed(name: string, fn: () => Promise<unknown>): Promise<void> {
  if (process.env.MEASURE_SETTLE === "1") await settled();
  // MEASURE_GAP=<ms>: also idle that long first, so what a pass left behind (garbage, a warm CPU) is not timed.
  if (process.env.MEASURE_GAP) await new Promise((r) => setTimeout(r, Number(process.env.MEASURE_GAP)));
  const a = performance.now();
  await fn();
  timings[name]!.push(performance.now() - a);
}
for (let i = 0; i < SAMPLES; i++) {
  const r = ready[i % ready.length]!;
  const v = await version(r.project, r.key);
  await timed("set_task title", () => call("set_task", { project: r.project, key: r.key, title: `Retitled ${i}`, version: v }));
  await timed("set_task note", () => call("set_task", { project: r.project, key: r.key, note: `measured note ${i}` }));
  const project = projects[i % projects.length]!;
  const parent = initiatives.filter((x) => x.project === project).at(-1)!;
  await timed("create_task", () => call("create_task", { project, parent_key: parent.key, title: `Measured ${i}`, work_type: "code", scope: "x", checks: ["y"] }));
  const c = claimed[i]!;
  await timed("finish", () =>
    call("finish", { project: c.project, key: c.key, branch: `plania/f${i}`, pr_url: `https://github.com/x/${c.project}/pull/f${i}`, result: { kind: "test", verdict: "pass", cite: "ok" } }, AG),
  );
}
const stat = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p: number) => Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))]! * 10) / 10;
  return { n: s.length, p50_ms: q(0.5), p95_ms: q(0.95), mean_ms: Math.round((s.reduce((a, b) => a + b, 0) / s.length) * 10) / 10 };
};
// The last pass may still be pending; count the runs once it ran.
await settled();
console.log(
  JSON.stringify({
    label: LABEL,
    env: { PLANIA_LOOP: process.env.PLANIA_LOOP ?? null, wakes: process.env.PLANIA_EVENT_WAKES, wait: process.env.MEASURE_WAIT === "1", settle: process.env.MEASURE_SETTLE === "1" },
    tickets: TICKETS,
    samples: SAMPLES,
    size,
    build_s: buildS,
    latency: Object.fromEntries(Object.entries(timings).map(([k, v]) => [k, stat(v)])),
    after: { runs_queued: await count("agent_runs", "status = 'queued'") },
  }),
);
await client.close();
await close();
await raw.end();
process.exit(0);
