// PLA-I86-4 (fork PLA-I3-14) «El turno de noche» (docs/night-shift.md), on the throwaway plania_test_<hash> database,
// with fake git, a fake Claude process behind the runner's spawn seam, Plania's check pass injected (setMissionDeps),
// pmset / sysctl / caffeinate injected (setPowerDeps) and no network:
//   - check 1: a mission works, Plania's own check pass runs, a failing pass starts a NEW worker run that does not
//     resume the earlier session and is told only the behaviours still failing, and the mission stops when every
//     behaviour is proven or its budget (attempts, plan) ends;
//   - check 2: night work stops at the week's share, at the window's limit and by day: nothing new starts, and a
//     working mission stops at its next boundary;
//   - check 3: a failed mission lands nothing and raises exactly one card, however many times the failed path runs;
//   - check 4: no night path publishes (no release, deploy, pr.merged or change.accepted), and the night code imports
//     nothing that lands or publishes;
//   - the check pass is the judge: a verifier's report alone never passes a mission;
//   - I86-4 check 6: one `caffeinate -i -s -w <pid>` while a mission works, killed when it ends;
//   - I86-4 check 7: on battery nothing starts, a working mission stops at its boundary, and the screen and the brief
//     say so;
//   - I86-4 check 8: a tick gap in the night with a mission at work is recorded as a sleep or a stop;
//   - migration 0089 runs twice.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { after, before, test } from "node:test";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";

const ROOT = path.resolve(import.meta.dirname, "..");
useTestEnv();
process.env.PLANIA_EVENT_WAKES = "1";
// The loop's own passes stay off: this file reads what the loop wants (desired) and queues nothing behind the night's back.
process.env.PLANIA_LOOP = "off";
process.env.PLANIA_PROMPTS_PROJECT = "noche";
const scratch = mkdtempSync(path.join(tmpdir(), "plania-night-"));
const { makeDb } = await import("../src/db/client.js");
const { app } = await import("../src/app.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth/session.js");
const { ensureTeam, ensureMember } = await import("../src/runner/team.js");
const { setProject } = await import("../src/mcp/project.js");
const { webCtx } = await import("../src/mcp/tx.js");
const { runSession } = await import("../src/runner/run-session.js");
const { insertRun } = await import("../src/runner/queue.js");
const { sweepFailedRuns } = await import("../src/runner/failed.js");
const runner = await import("../src/runner/runner.js");
const night = await import("../src/runner/night/index.js");
const missions = await import("../src/runner/night/missions.js");
const plan = await import("../src/runner/night/plan.js");
const power = await import("../src/runner/night/power.js");
const { hourAt, parseNightSettings, isNight } = await import("../src/runner/night/settings.js");
const { loadLoopState } = await import("../src/runner/loop/state.js");
const { desired } = await import("../src/runner/loop/model.js");
const { buildFacts } = await import("../src/brief/facts.js");
const { DEFAULT_SETTINGS } = await import("../src/brief/settings.js");
const noche = await import("../ui/src/lib/turno-noche.js");

type Json = Record<string, any>;
const ACTOR = { agent: "test", session_id: "night-test" };
const BEHAVIOUR = "Cuando yo pago con tarjeta, veo el recibo con mi nombre";
const STEPS = ["Abrir el carrito con dos cosas", "Pagar con la tarjeta de prueba"];
const CHECK = "node check-recibo-secreto.js";
const TAIL = "secret-tail-QQ4417";
const OLD = "a".repeat(40);
const NEW = "b".repeat(40);
const T0 = new Date();
const H = hourAt(T0);
// Night hours around now, and day hours that leave now out.
const NIGHT_HOURS = { from_hour: H, to_hour: (H + 2) % 24 };
const DAY_HOURS = { from_hour: (H + 3) % 24, to_hour: (H + 5) % 24 };
const PUBLISH = /^(release\.|deploy\.|pr\.merged$|change\.accepted$)/;
const CAFFEINATE_PID = 4321;
const AC = "Now drawing from 'AC Power'\n -InternalBattery-0 (id=1234)\t100%; charged; 0:00 remaining present: true\n";
const BATTERY = "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1234)\t87%; discharging; 5:10 remaining present: true\n";

let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
let pid = "";
let pid2 = "";
let otherRun = "";

const q = async (text: string, values: unknown[] = []) => (await raw.query(text, values)).rows as Json[];
const owner = () => ({ Cookie: `${SESSION_COOKIE}=${createSession()}`, "Content-Type": "application/json" });
const http = async (method: string, url: string, headers: Record<string, string> = owner()) => {
  const res = await app.request(url, { method, headers });
  return { status: res.status, json: (await res.json().catch(() => null)) as Json };
};
const setRun = (id: string, input: number, output: number) => q(`update agent_runs set input_tokens = $2, output_tokens = $3 where id = $1`, [id, input, output]);
const endRun = (id: string, status = "ok") => q(`update agent_runs set status = $2, started_at = coalesce(started_at, now()), ended_at = now() where id = $1`, [id, status]);
const mission = async (key: string) => (await db.query.nightMissions.findFirst({ where: (m, { eq }) => eq(m.taskKey, key) }))!;
const run = async (id: string): Promise<Json> => (await q(`select r.*, a.slug as agent_slug from agent_runs r join agents a on a.id = r.agent_id where r.id = $1`, [id]))[0]!;
const task = async (key: string): Promise<Json> => (await q(`select * from tasks where key = $1`, [key]))[0]!;
const count = async (text: string, values: unknown[] = []) => Number((await q(text, values))[0]!.n);
const runsOf = (projectId: string) => count(`select count(*)::int as n from agent_runs where project_id = $1`, [projectId]);
let clock = 0;
const later = () => new Date(Date.now() + ++clock * 1000);
const tick = (at = new Date()) => night.nightTick(db, at);

// Written straight into the row: the world is on here without sealed runs (set_project would refuse that pair), and
// the setting's own parser is tested on a project without the world.
const setNight = (projectId: string, value: Json | null) =>
  value === null
    ? q(`update projects set settings = settings - 'night' where id = $1`, [projectId])
    : q(`update projects set settings = settings || jsonb_build_object('night', $2::jsonb) where id = $1`, [projectId, JSON.stringify(value)]);

// A code ticket, Ready, with one approved behaviour and its hidden scenario.
async function ticket(projectId: string, key: string, title: string, extra: { priority?: string; origin?: string } = {}): Promise<{ taskId: string; scenarioId: string }> {
  const taskId = (await q(`insert into tasks (project_id, key, title, kind, status, scope, branch, work_type, priority, origin) values ($1, $2, $3, 'ticket', 'Ready', 's', $4, 'code', $5, $6) returning id`, [projectId, key, title, `plania/${key.toLowerCase()}`, extra.priority ?? "P2", extra.origin ?? null]))[0]!.id as string;
  const b = (await q(`insert into behaviours (project_id, task_id, text, state, recorded_by, approved_at) values ($1, $2, $3, 'approved', $4::jsonb, now()) returning id`, [projectId, taskId, BEHAVIOUR, JSON.stringify(ACTOR)]))[0]!.id;
  const scenarioId = (await q(`insert into scenarios (project_id, task_id, behaviour_id, steps, "check") values ($1, $2, $3, $4, $5) returning id`, [projectId, taskId, b, JSON.stringify(STEPS), CHECK]))[0]!.id as string;
  return { taskId, scenarioId };
}

// ---- Plania's check pass, injected: it records Plania's own result (by plania) on old (fails) and new, per ticket:
// "pass" passes on new, "fail" fails on new, "none" records nothing (a pass that could not run).
const passMode = new Map<string, "pass" | "fail" | "none">();
const passCalls: string[] = [];
async function fakePass(_db: unknown, input: { project: string; key: string }) {
  passCalls.push(input.key);
  const mode = passMode.get(input.key) ?? "fail";
  if (mode !== "none") {
    for (const s of await q(`select s.id, s.task_id, s.project_id from scenarios s join tasks t on t.id = s.task_id where t.key = $1`, [input.key])) {
      const ins = `insert into scenario_results (project_id, task_id, scenario_id, version, "commit", passed, "by", outcome, tail, "at") values ($1, $2, $3, $4, $5, $6, 'plania', $7, $8, $9)`;
      await q(ins, [s.project_id, s.task_id, s.id, "old", OLD, false, "failed", TAIL, later()]);
      await q(ins, [s.project_id, s.task_id, s.id, "new", NEW, mode === "pass", mode === "pass" ? "passed" : "failed", TAIL, later()]);
    }
  }
  return { key: input.key, versions: [] };
}
// A verifier run's report: by verifier, a note that never proves (PLA-I84-2).
async function verifierReport(key: string, passedOnNew: boolean, runId: string | null) {
  for (const s of await q(`select s.id, s.task_id, s.project_id from scenarios s join tasks t on t.id = s.task_id where t.key = $1`, [key])) {
    const ins = `insert into scenario_results (project_id, task_id, scenario_id, version, "commit", passed, "by", note, run_id, "at") values ($1, $2, $3, $4, $5, $6, 'verifier', 'secret-note', $7, $8)`;
    await q(ins, [s.project_id, s.task_id, s.id, "old", OLD, false, runId, later()]);
    await q(ins, [s.project_id, s.task_id, s.id, "new", NEW, passedOnNew, runId, later()]);
  }
}

// ---- The Mac, injected: pmset and sysctl answers, and a caffeinate child that records its kill.
let pmsetOut = AC;
let sysctlOut = "";
const execCalls: string[][] = [];
type Child = { cmd: string; args: string[]; pid: number; killed: string[] };
const children: Child[] = [];
function useMac() {
  power.setPowerDeps({
    exec: async (cmd: string, args: string[]) => {
      execCalls.push([cmd, ...args]);
      if (cmd === "pmset") return pmsetOut;
      if (cmd === "sysctl") return sysctlOut;
      throw new Error(`unexpected ${cmd}`);
    },
    spawn: (cmd: string, args: string[]) => {
      const c: Child = { cmd, args, pid: 9000 + children.length, killed: [] };
      children.push(c);
      return { pid: c.pid, kill: (sig?: NodeJS.Signals | number) => (c.killed.push(String(sig)), true), exited: () => c.killed.length > 0 } as never;
    },
    pid: CAFFEINATE_PID,
  });
}

// ---- The runner with a fake engine: a fake Claude process that ends at once with a session id.
class FakeChild extends EventEmitter {
  pid: number;
  stdout = new PassThrough();
  stderr = new PassThrough();
  constructor(pid: number) {
    super();
    this.pid = pid;
  }
  finish(): void {
    this.stdout.write(`${JSON.stringify({ type: "result", subtype: "success", is_error: false, num_turns: 1, session_id: "sess-night", result: "OK", modelUsage: {} })}\n`);
    this.stdout.end();
    setImmediate(() => this.emit("exit", 0, null));
  }
}
const ok = { code: 0, stdout: "", stderr: "" };
const gitCalls: string[][] = [];
let enginePid = 70_000;
function runnerDeps() {
  const spawned: { args: string[] }[] = [];
  const deps = {
    env: { HOME: scratch, PATH: "/usr/bin:/bin", PLANIA_RUNNER_TOKEN: "runner-token", CLAUDE_CODE_BIN: "/fake/bin/claude", PLANIA_EVENT_WAKES: "1", PLANIA_LOOP: "off", PLANIA_PROMPTS_PROJECT: "noche" } as NodeJS.ProcessEnv,
    logDir: path.join(scratch, "logs"),
    tmpDir: path.join(scratch, "tmp"),
    worktreeRoot: path.join(scratch, "wt"),
    graceMs: 10,
    liveFlushMs: 0,
    footprints: false,
    testEnv: () => ({}),
    git: async (args: string[]) => {
      gitCalls.push(args);
      if (args[0] === "worktree" && args[1] === "add") mkdirSync(args.find((a) => a.startsWith(path.join(scratch, "wt")))!, { recursive: true });
      if (args[0] === "rev-parse" && args[1] === "--verify") return { code: 1, stdout: "", stderr: "" };
      return ok;
    },
    spawn: (_command: string, args: string[]) => {
      const child = new FakeChild(++enginePid);
      spawned.push({ args });
      setImmediate(() => child.finish());
      return child;
    },
    kill: () => undefined,
    reportTokens: async () => undefined,
    probeUsage: async () => null,
    machine: () => ({ freeMb: 99_999, freeDiskGb: 999 }),
  };
  return { deps, spawned };
}
// Admission starts every queued run through the fake engine; each one ends ok at once.
async function admitAll(): Promise<{ args: string[] }[]> {
  const { deps, spawned } = runnerDeps();
  await runner.admit(db, new Date(), deps as never);
  await runner.waitForAllRuns();
  return spawned;
}

// Between the ticket checks: no mission at work, no run live, night off everywhere, the Mac on AC and let sleep.
async function quiet() {
  await missions.passesSettled();
  await q(`update night_missions set state = 'stopped', end_reason = 'owner', ended_at = now() where state in ('waiting', 'working', 'verifying', 'stopped')`);
  await q(`update agent_runs set status = 'ok', started_at = coalesce(started_at, now()), ended_at = now() where status in ('queued', 'starting', 'running')`);
  await q(`update projects set settings = settings - 'night'`);
  await q(`delete from machine_state where key like 'night.%'`);
  await power.releaseAwake(null);
  pmsetOut = AC;
  sysctlOut = "";
  children.length = 0;
}

before(async () => {
  raw = await resetTestDb();
  ({ db, close: closeDb } = makeDb());
  useMac();
  missions.setMissionDeps({ checkPass: fakePass as never, versions: async () => ({ old: OLD, new: NEW }) });
  // Only this file's projects run: the seeded ones are paused, and no other runner agent is live.
  await q(`update projects set runs_paused = true`);
  await q(`update agents set status = 'retired' where adapter = 'claude_code'`);
  for (const [slug, title, prefix] of [["noche", "Noche", "NOC"], ["turno", "Turno", "TUR"]] as const) {
    const id = (await q(`insert into projects (slug, title, key_prefix, runs_paused) values ($1, $2, $3, false) returning id`, [slug, title, prefix]))[0]!.id as string;
    for (const t of ["Product owner", "Taller", "Research", "Artist", "QA"]) await q(`insert into docs (project_id, title, markdown, actor) values ($1, $2, $3, $4)`, [id, `Prompt: ${t}`, `# ${t}\nNever main.`, JSON.stringify(ACTOR)]);
    const proj = { id, slug, title };
    await ensureTeam(db, proj);
    await ensureMember(db, proj, "qa");
    const repo = path.join(scratch, `repo-${slug}`);
    mkdirSync(repo, { recursive: true });
    await q(`update projects set settings = jsonb_build_object('world', jsonb_build_object('on', true), 'local', jsonb_build_object('repo_path', $2::text)) where id = $1`, [id, repo]);
    if (slug === "noche") pid = id;
    else pid2 = id;
  }
  await q(`insert into runner_settings (id) values (1) on conflict do nothing`);
  // The screen's override is on: the night ignores it and reads the window as it is.
  await q(`update runner_settings set company_paused = false, cooldown_minutes = 0, max_concurrent = 4, guard_override = true`);
  await q(`delete from plan_readings`);
  await q(`insert into plan_readings (at, source, status, five_hour_pct, seven_day_pct, five_hour_resets_at, seven_day_resets_at) values (now(), 'stream', 'allowed', 5, 40, now() + interval '3 hours', now() + interval '3 days')`);
});

after(async () => {
  await missions.passesSettled();
  await runner.waitForAllRuns();
  await power.releaseAwake(null);
  power.setPowerDeps(null);
  missions.setMissionDeps(null);
  await closeDb();
  await raw.end();
  rmSync(scratch, { recursive: true, force: true });
});

// ---- The setting

test("I86-4: settings.night is owner-only and checked; unset means no night work at any hour", async () => {
  const version = async () => (await q(`select version from projects where slug = 'micasa'`))[0]!.version as number;
  const agent = { actor: { agent: "taller-micasa", session_id: "s", machine: "m" }, tool: "set_project" } as never;
  await assert.rejects(setProject(db, { project: "micasa", version: await version(), settings: { night: { share_pct: 50 } } }, agent));
  await assert.rejects(setProject(db, { project: "micasa", version: await version(), settings: { night: { share_pct: 101 } } }, webCtx), (e: Json) => e.code === "INVALID_FILTER");
  await assert.rejects(setProject(db, { project: "micasa", version: await version(), settings: { night: { share: 5 } } }, webCtx), (e: Json) => e.code === "INVALID_FILTER");
  await setProject(db, { project: "micasa", version: await version(), settings: { night: { share_pct: 10, from_hour: 22 } } }, webCtx);
  assert.deepEqual((await q(`select settings->'night' as n from projects where slug = 'micasa'`))[0]!.n, { share_pct: 10, from_hour: 22 });
  await setProject(db, { project: "micasa", version: await version(), settings: { night: null } }, webCtx);
  assert.deepEqual(parseNightSettings({ share_pct: 10, from_hour: 22 }), { ok: true, settings: { share_pct: 10, from_hour: 22 } });
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  assert.equal(isNight({ night: { from_hour: 23, to_hour: 7 } }, new Date(2026, 0, 1, 2), tz), true);
  assert.equal(isNight({ night: { from_hour: 23, to_hour: 7 } }, new Date(2026, 0, 1, 12), tz), false);
  assert.equal(isNight({ night: { from_hour: 5, to_hour: 5 } }, new Date(2026, 0, 1, 5), tz), false, "from == to is a night of no hours");
  // Nothing set: a Ready ticket with approved behaviours gets no mission and nothing is queued, and the Mac is not touched.
  await ticket(pid, "NOC-1", "Cobrar con tarjeta", { priority: "P2" });
  const out = await tick();
  assert.deepEqual(out, { stepped: 0, created: 0, started: null, awake: false });
  assert.equal(await count(`select count(*)::int as n from night_missions`), 0);
  assert.equal(await runsOf(pid), 0);
  assert.deepEqual(children, [], "no caffeinate");
});

// ---- Check 1

test("I86-4 check 1: the scheduler orders by value per plan used: the owner's P1 request goes before a P2 ticket", async () => {
  await ticket(pid, "NOC-2", "Recibo con nombre", { priority: "P1", origin: "owner" });
  await setNight(pid, { share_pct: 100, ...NIGHT_HOURS });
  assert.equal(plan.valueOf({ priority: "P1", origin: "owner" }), 6);
  assert.equal(plan.valueOf({ priority: "P2", origin: null }), 2);
  assert.ok(plan.valueOf({ priority: "P0", origin: null }) > plan.valueOf({ priority: "P1", origin: "owner" }), "a request never passes the priority above");
  // Nothing similar has run yet: the default; the check pass uses no plan, so the verifier part is 0.
  assert.deepEqual(await plan.attemptEstimate(db, pid, new Date()), { tokens: plan.DEFAULT_RUN_TOKENS, worker: plan.DEFAULT_RUN_TOKENS, verifier: 0, from: "default" });
  const out = await tick();
  assert.equal(out.created, 2);
  const m2 = await mission("NOC-2");
  const m1 = await mission("NOC-1");
  assert.equal(out.started, m2.id, "the higher value per plan used starts");
  assert.equal(m1.state, "waiting", "one mission at a time");
  assert.equal(m2.state, "working");
});

test("I86-4 check 1: a worker run, then Plania's check pass; a failing pass starts a NEW worker run with a clean context, told only what still fails; all proven ends it", async () => {
  let m = await mission("NOC-2");
  const w1 = m.attempts[0]!.worker_run!;
  const r1 = await run(w1);
  assert.equal(r1.agent_slug, "taller-noche");
  assert.ok(night.isMissionRun(r1 as never));
  assert.match(r1.reason, /attempt 1 of 3/);
  assert.match(r1.reason, /Do not merge, release, deploy or publish anything/);
  // The loop steps aside: a ticket a mission works is wanted by nobody else.
  assert.deepEqual(desired(await loadLoopState(db, new Date())).filter((w) => w.taskKey === "NOC-2"), []);
  // The fake engine runs it; it leaves a resumable session on the ticket's work.
  const first = await admitAll();
  assert.equal(first.length, 1);
  assert.equal(first[0]!.args.includes("--resume"), false);
  const session = (await q(`select * from agent_sessions where agent_id = $1 and project_id = $2 and work_key = 'task:NOC-2'`, [r1.agent_id, pid]))[0];
  assert.equal(session?.claude_session_id, "sess-night");
  // It held the ticket as a worker does, and its run ended in failure: the failed-run sweep leaves the mission's ticket.
  await q(`update tasks set status = 'In progress', owner = $1::jsonb, claimed_at = now(), lease_until = now() + interval '1 hour' where key = 'NOC-2'`, [JSON.stringify({ agent: "taller-noche", session_id: runSession(w1) })]);
  await endRun(w1, "fail");
  await setRun(w1, 1000, 1000);
  const runsBeforeSweep = await count(`select count(*)::int as n from agent_runs where task_key = 'NOC-2'`);
  await sweepFailedRuns(db);
  assert.equal(await count(`select count(*)::int as n from agent_runs where task_key = 'NOC-2'`), runsBeforeSweep, "the sweep queues no retry for a mission's ticket");
  assert.equal((await task("NOC-2")).status, "In progress", "and does not hand it to the owner");

  // Its end: Plania's own check pass runs (no verifier run is queued).
  await tick();
  m = await mission("NOC-2");
  assert.equal(m.state, "verifying");
  assert.equal(m.usedTokens, 2000);
  assert.ok(m.attempts[0]!.check_pass, "the attempt records its check pass");
  assert.equal(m.attempts[0]!.verifier_run, null, "no verifier run judges");
  assert.equal(await count(`select count(*)::int as n from agent_runs where task_key = 'NOC-2' and role = 'qa'`), 0);
  assert.deepEqual(desired(await loadLoopState(db, new Date())).filter((w) => w.taskKey === "NOC-2"), []);
  await missions.passesSettled();
  assert.deepEqual(passCalls.filter((k) => k === "NOC-2"), ["NOC-2"]);

  // The pass failed: attempt 2 is a new worker run, told the failing behaviour in the owner's words only.
  await tick();
  m = await mission("NOC-2");
  assert.equal(m.state, "working");
  assert.equal(m.attempts.length, 2);
  assert.equal(m.attempts[0]!.outcome, "failing");
  assert.deepEqual(m.attempts[0]!.failing, [BEHAVIOUR]);
  const w2 = m.attempts[1]!.worker_run!;
  assert.notEqual(w2, w1);
  const r2 = await run(w2);
  assert.equal(r2.agent_id, r1.agent_id, "the same seat, a new run");
  assert.match(r2.reason, /attempt 2 of 3/);
  assert.ok(r2.reason.includes(BEHAVIOUR));
  const scenarioId = (await q(`select s.id from scenarios s join tasks t on t.id = s.task_id where t.key = 'NOC-2'`))[0]!.id;
  for (const hidden of [...STEPS, CHECK, TAIL, scenarioId]) assert.ok(!r2.reason.includes(hidden), `the worker is never told ${hidden}`);
  // The session from attempt 1 is still there: the mission's run does not resume it.
  const second = await admitAll();
  assert.equal(second.length, 1);
  assert.equal(second[0]!.args.includes("--resume"), false, "a mission attempt never resumes");
  assert.equal((await run(w2)).resumed, false);
  assert.ok(second[0]!.args.join(" ").includes(BEHAVIOUR), "the prompt carries what still fails");
  await setRun(w2, 1000, 1000);

  // Attempt 2's pass proves every behaviour: the mission has passed; one fresh run delivers.
  passMode.set("NOC-2", "pass");
  await tick();
  m = await mission("NOC-2");
  assert.equal(m.state, "verifying");
  await missions.passesSettled();
  const passTick = await tick();
  m = await mission("NOC-2");
  assert.equal(m.state, "passed");
  assert.equal(m.endReason, "proven");
  assert.equal(m.attempts.length, 2);
  assert.equal(m.attempts[1]!.outcome, "passed");
  assert.deepEqual(m.attempts[1]!.failing, []);
  assert.ok(m.deliveryRunId);
  assert.equal(passTick.started, (await mission("NOC-1")).id, "the next mission in the order starts once this one ends");
  const delivery = await run(m.deliveryRunId!);
  assert.ok(night.isMissionRun(delivery as never));
  assert.match(delivery.reason, /finish the ticket/);
  const third = await admitAll();
  assert.equal(third.some((s) => s.args.includes("--resume")), false, "the delivery starts clean too");
  // Nothing more: ticks after the pass start nothing for it.
  await q(`update tasks set status = 'In review' where key = 'NOC-2'`);
  const runsBefore = await count(`select count(*)::int as n from agent_runs where task_key = 'NOC-2'`);
  await tick();
  assert.equal(await count(`select count(*)::int as n from agent_runs where task_key = 'NOC-2'`), runsBefore);
  // The control: a run on the same work without the mission's mark resumes the session, as before.
  const plain = await insertRun(db, { agent: { id: r1.agent_id }, project: { id: pid }, role: "taller", taskKey: "NOC-2", trigger: "owner", reason: "by hand", summary: "queued: by hand" } as never);
  assert.equal(plain.kind, "queued");
  const control = await admitAll();
  assert.ok(control.some((x) => x.args.includes("--resume")), "without the mark the same work resumes: the mark is what starts it clean");
  assert.equal(plain.kind === "queued" && (await run(plain.run.id)).resumed, true);
});

test("I86-4 check 1: the budget ends it: attempts run out (failed), and plan used past its cap (failed)", async () => {
  // NOC-1 waited and started when NOC-2 passed. Its budget: two attempts; its pass keeps failing.
  let m = await mission("NOC-1");
  assert.ok(["working", "verifying"].includes(m.state));
  await q(`update night_missions set budget_attempts = 2 where id = $1`, [m.id]);
  for (let i = 0; i < 12 && (await mission("NOC-1")).state !== "failed"; i++) {
    await admitAll();
    m = await mission("NOC-1");
    const last = m.attempts[m.attempts.length - 1]!;
    if (m.state === "working") await setRun(last.worker_run!, 1000, 1000);
    await missions.passesSettled();
    await tick();
  }
  m = await mission("NOC-1");
  assert.equal(m.state, "failed");
  assert.equal(m.endReason, "attempts");
  assert.equal(m.attempts.length, 2, "never a third attempt");
  assert.deepEqual(m.attempts.map((a) => a.outcome), ["failing", "failing"]);
  assert.equal(new Set(m.attempts.map((a) => a.worker_run)).size, 2, "each attempt its own worker run");
  const sum = await count(`select coalesce(sum(input_tokens + output_tokens), 0)::int as n from agent_runs where id = any($1::uuid[])`, [m.attempts.map((a) => a.worker_run)]);
  assert.ok(m.usedTokens > 0);
  assert.equal(m.usedTokens, sum, "the plan used is what its runs used");

  // Plan: a cap below what one attempt used.
  await ticket(pid, "NOC-3", "Devolver un cobro", { priority: "P3" });
  await tick();
  m = await mission("NOC-3");
  assert.equal(m.state, "working");
  await q(`update night_missions set budget_tokens = 10000 where id = $1`, [m.id]);
  await admitAll();
  await setRun(m.attempts[0]!.worker_run!, 15_000, 5000);
  await tick();
  assert.equal((await mission("NOC-3")).state, "verifying");
  await missions.passesSettled();
  await tick();
  m = await mission("NOC-3");
  assert.equal(m.state, "failed");
  assert.equal(m.endReason, "plan");
  assert.equal(m.usedTokens, 20_000);
  assert.equal(m.attempts.length, 1);
});

// ---- Check 3

test("I86-4 check 3: a failed mission lands nothing, leaves its branch and records, and raises exactly one card in plain words", async () => {
  const m = await mission("NOC-1");
  const t = await task("NOC-1");
  const cards = await q(`select * from questions where task_id = $1`, [t.id]);
  assert.equal(cards.length, 1);
  const card = cards[0]!;
  assert.equal(card.human_only, true);
  assert.equal(card.asked_by.session_id, "plania-night");
  assert.equal(m.cardQuestionId, card.id);
  assert.match(card.question, /El turno de noche trabajó «Cobrar con tarjeta» 2 veces/);
  assert.match(card.question, /se acabaron los intentos/);
  assert.ok(card.question.includes(BEHAVIOUR), "what still fails, in his words");
  assert.match(card.question, /No entró nada/);
  for (const banned of ["NOC-1", "plania/", "sandbox", CHECK, TAIL, ...STEPS]) assert.ok(!card.question.includes(banned), `no ${banned} on the card`);
  assert.equal(t.branch, "plania/noc-1", "the branch is left as it was");
  assert.equal(t.pr_url ?? null, null);
  assert.equal(await count(`select count(*)::int as n from scenario_results where task_id = $1`, [t.id]), 4, "the records stay");
  // Running the failed path again, and the tick, raise no second card.
  await missions.failMission(db, m, "attempts", [BEHAVIOUR], new Date());
  await missions.failMission(db, await mission("NOC-1"), "plan", [], new Date());
  await tick();
  await tick();
  assert.equal(await count(`select count(*)::int as n from questions where task_id = $1`, [t.id]), 1);
  assert.equal((await mission("NOC-1")).endReason, "attempts", "the first reason stays");
  // Nothing of it landed.
  assert.deepEqual((await q(`select type from events where task_id = $1`, [t.id])).filter((e) => PUBLISH.test(e.type)), []);
  assert.equal(await count(`select count(*)::int as n from level_landings where task_id = $1`, [t.id]), 0);
  assert.ok(!["Merged", "Released", "Done"].includes((await task("NOC-1")).status));
  // The plan-budget failure has its own single card.
  const t3 = await task("NOC-3");
  const c3 = await q(`select question from questions where task_id = $1`, [t3.id]);
  assert.equal(c3.length, 1);
  assert.match(c3[0]!.question, /se acabó la parte del plan/);
});

// ---- The check pass is the judge

test("I86-4: the check pass is the judge: a verifier's report that the change passes does not pass a mission; Plania's own results do", async () => {
  await setNight(pid, { share_pct: 100, ...NIGHT_HOURS });
  await ticket(pid, "NOC-4", "Ver el total con impuestos", { priority: "P1" });
  passMode.set("NOC-4", "none");
  let out = await tick();
  let m = await mission("NOC-4");
  assert.equal(out.started, m.id);
  const w1 = m.attempts[0]!.worker_run!;
  await admitAll();
  // A verifier run reports old failing and new passing, at the change's very versions.
  await verifierReport("NOC-4", true, w1);
  await tick();
  assert.equal((await mission("NOC-4")).state, "verifying");
  await missions.passesSettled();
  await tick();
  m = await mission("NOC-4");
  assert.notEqual(m.state, "passed", "a report is a note, never a proof");
  assert.equal(m.attempts[0]!.outcome, "failing");
  assert.deepEqual(m.attempts[0]!.failing, [BEHAVIOUR]);
  assert.equal(m.state, "working");
  // Plania's own pass proves it on the next attempt.
  passMode.set("NOC-4", "pass");
  await admitAll();
  await tick();
  await missions.passesSettled();
  out = await tick();
  m = await mission("NOC-4");
  assert.equal(m.state, "passed");
  assert.equal(m.attempts.length, 2);
  assert.deepEqual(m.attempts.map((a) => a.outcome), ["failing", "passed"]);
  assert.deepEqual(passCalls.filter((k) => k === "NOC-4"), ["NOC-4", "NOC-4"]);
  await q(`update tasks set status = 'In review' where key = 'NOC-4'`);
});

// ---- Check 2

test("I86-4 check 2: night work stops at the week's share: nothing new starts and a working mission stops at its next boundary", async () => {
  await quiet();
  await setNight(pid2, { share_pct: 20, ...NIGHT_HOURS });
  // A big day run elsewhere: night work has used little of the week.
  const po = (await q(`select id from agents where slug = 'po-noche'`))[0]!.id;
  otherRun = (await q(`insert into agent_runs (agent_id, project_id, role, status, summary, queued_at, started_at, ended_at, work_key, trigger, lane, input_tokens, output_tokens) values ($1, $2, 'product-owner', 'ok', 'day', now(), now(), now(), 'general', 'owner', 'work', 50000000, 0) returning id`, [po, pid]))[0]!.id;
  await ticket(pid2, "TUR-1", "Pagar en cuotas", { priority: "P1" });
  await tick();
  let m = await mission("TUR-1");
  assert.equal(m.state, "working");
  await admitAll();
  await setRun(m.attempts[0]!.worker_run!, 1_000_000, 0);
  const p2 = async () => (await db.query.projects.findFirst({ where: (p, { eq }) => eq(p.id, pid2) }))!;
  let b = await plan.nightBudget(db, await p2(), new Date());
  assert.ok(b.used_pct! < 20, `used ${b.used_pct}`);
  assert.equal(b.stop, null);
  await tick();
  m = await mission("TUR-1");
  assert.equal(m.state, "verifying", "under the share the check pass starts");
  await missions.passesSettled();
  // The day run is gone from the week: night work is now past its share (used = night tokens × 40 points / week tokens).
  await q(`update agent_runs set input_tokens = 0 where id = $1`, [otherRun]);
  b = await plan.nightBudget(db, await p2(), new Date());
  assert.ok(b.used_pct! >= 20, `used ${b.used_pct}`);
  assert.equal(b.stop, "share");
  const runsBefore = await runsOf(pid2);
  const out = await tick();
  m = await mission("TUR-1");
  assert.equal(m.state, "stopped");
  assert.equal(m.endReason, "share");
  assert.equal(m.attempts[0]!.outcome, "failing");
  assert.equal(out.started, null);
  assert.equal(await runsOf(pid2), runsBefore, "no new run at the share");
  // A waiting mission does not start either.
  await ticket(pid2, "TUR-2", "Pagar después", { priority: "P0" });
  await tick();
  assert.equal((await mission("TUR-2")).state, "waiting");
  assert.equal(await runsOf(pid2), runsBefore);
});

test("I86-4 check 2: night work stops at the window's limit (the screen's override does not lift it) and by day", async () => {
  await q(`update agent_runs set input_tokens = 50000000 where id = $1`, [otherRun]);
  const p2 = async () => (await db.query.projects.findFirst({ where: (p, { eq }) => eq(p.id, pid2) }))!;
  assert.equal((await plan.nightBudget(db, await p2(), new Date())).stop, null, "the share has room again");
  const reading = (pct: number, status = "allowed") =>
    q(`insert into plan_readings (at, source, status, five_hour_pct, seven_day_pct, five_hour_resets_at, seven_day_resets_at) values ($1, 'stream', $2, $3, 40, now() + interval '1 hour', now() + interval '3 days')`, [later(), status, pct]);
  // The window: the five-hour use past the company's limit.
  await reading(85);
  assert.equal((await q(`select guard_override from runner_settings where id = 1`))[0]!.guard_override, true);
  assert.equal((await plan.nightBudget(db, await p2(), new Date())).stop, "window");
  const runsBefore = await runsOf(pid2);
  let out = await tick();
  assert.equal(out.started, null);
  assert.equal(await runsOf(pid2), runsBefore, "nothing starts at the window's limit");
  // The window opens: the best mission starts (TUR-2, P0); at its first boundary the window is full again: it stops.
  await reading(10);
  out = await tick();
  let m = await mission("TUR-2");
  assert.equal(out.started, m.id);
  await admitAll();
  await reading(60, "allowed_warning");
  await tick();
  m = await mission("TUR-2");
  assert.equal(m.state, "stopped");
  assert.equal(m.endReason, "window");
  assert.equal(m.attempts[0]!.check_pass, null, "its check pass did not start");
  // Day: the window is open again, but the night is over: nothing starts; the night after, it picks up where it stopped.
  await reading(10);
  await setNight(pid2, { share_pct: 20, ...DAY_HOURS });
  const runsDay = await runsOf(pid2);
  out = await tick();
  assert.equal(out.started, null);
  assert.equal(await runsOf(pid2), runsDay, "nothing starts by day");
  await setNight(pid2, { share_pct: 20, ...NIGHT_HOURS });
  out = await tick();
  m = await mission("TUR-2");
  assert.equal(out.started, m.id);
  assert.equal(m.state, "verifying", "it resumes with the check pass it stopped before");
  assert.equal(m.attempts.length, 1);
  await missions.passesSettled();
});

// ---- Check 4

test("I86-4 check 4: nothing is published by any night path: owner stop, the routes, and every event the night wrote", async () => {
  // The owner's routes: the read, and his stop (cookie only).
  const read = await http("GET", "/api/projects/turno/night");
  assert.equal(read.status, 200);
  assert.equal(read.json.settings.share_pct, 20);
  assert.ok(read.json.missions.length >= 2);
  const tur2 = read.json.missions.find((x: Json) => x.key === "TUR-2");
  assert.equal(tur2.state, "verifying");
  const bearer = await http("POST", `/api/projects/turno/night/missions/${tur2.id}/stop`, { ...owner(), Authorization: "Bearer test-token" });
  assert.equal(bearer.status, 403, "a Bearer is refused even with the cookie");
  assert.equal(bearer.json.error, "HUMAN_ONLY");
  assert.equal((await mission("TUR-2")).state, "verifying");
  const stopped = await http("POST", `/api/projects/turno/night/missions/${tur2.id}/stop`);
  assert.equal(stopped.status, 200);
  assert.deepEqual([stopped.json.state, stopped.json.end_reason], ["stopped", "owner"]);
  assert.equal((await app.request(`/api/projects/turno/night`)).status, 401, "no cookie, no route");
  assert.equal((await http("POST", `/api/projects/turno/night/missions/not-a-uuid/stop`)).status, 404);
  await admitAll();
  await tick();
  assert.equal((await mission("TUR-2")).state, "stopped", "the owner's stop is final");
  // The screen's words for what came back.
  const tur1 = read.json.missions.find((x: Json) => x.key === "TUR-1");
  assert.deepEqual(noche.missionLines(tur1, "es").slice(0, 2), ["Detenido", "Se usó la parte del plan de esta semana; sigue cuando haya."]);
  assert.match(noche.shareLine(read.json as never, "es"), /de 20 % del plan de la semana/);

  // Every event of the whole file: no release, deploy, merge or accept, and no task reached Merged, Released or Done.
  const all = await q(`select type from events`);
  assert.ok(all.some((e) => e.type === "night.mission"), "the night wrote its own records");
  assert.deepEqual(all.filter((e) => PUBLISH.test(e.type)).map((e) => e.type), []);
  assert.equal(await count(`select count(*)::int as n from level_landings`), 0);
  assert.equal(await count(`select count(*)::int as n from tasks where project_id in ($1, $2) and status in ('Merged', 'Released', 'Done')`, [pid, pid2]), 0);
  // No git command any run or the night issued merges, pushes or tags.
  assert.deepEqual(gitCalls.filter((a) => ["merge", "push", "tag"].includes(a[0]!)), []);
  // Every run the night queued carries the mark and says not to publish.
  for (const m of await db.query.nightMissions.findMany()) {
    for (const id of plan.runsOfMission(m)) {
      const r = await run(id);
      assert.ok(night.isMissionRun(r as never));
      assert.match(r.reason, /Do not merge, release, deploy or publish anything/);
    }
  }
});

test("I86-4 check 4: the night code imports nothing that publishes, lands or merges, and calls no such thing", () => {
  const files = [...readdirSync(path.join(ROOT, "src/runner/night")).map((f) => path.join("src/runner/night", f)), "src/api/night.ts"];
  const FORBIDDEN = /(release|ship|deploy|publicar|auto-accept|thread-actions|asking\/land|module-review|github|gh-|open-pr)/;
  for (const f of files) {
    const src = readFileSync(path.join(ROOT, f), "utf8");
    for (const [, from] of src.matchAll(/from "([^"]+)"/g)) assert.ok(!FORBIDDEN.test(from!), `${f} imports ${from}`);
    const code = src.replace(/\/\/.*$/gm, "").replace(/`[^`]*`/g, "``").replace(/"[^"\n]*"/g, '""');
    for (const call of ["threadAction(", "sweepLevels(", "sweepAutoAccept(", "shipRelease(", "mergePr(", "landChange(", "openPr("]) assert.ok(!code.includes(call), `${f} calls ${call}`);
    // Only the Mac's power file starts a process, and only pmset, sysctl and caffeinate.
    if (!f.endsWith("power.ts")) for (const call of ["spawn(", "execFile(", "exec("]) assert.ok(!code.replace(/\bexec\(\)\(/g, "").includes(call), `${f} calls ${call}`);
  }
  const powerSrc = readFileSync(path.join(ROOT, "src/runner/night/power.ts"), "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*\*[\s\S]*?\*\//g, "");
  const commands = [...powerSrc.matchAll(/\(\s*"([a-z]+)"\s*,\s*\[/g)].map((x) => x[1]);
  assert.deepEqual([...new Set(commands)].sort(), ["caffeinate", "pmset", "sysctl"]);
});

// ---- I86-4 check 6: the Mac stays awake while a mission works, and only then

test("I86-4 check 6: a mission at work spawns exactly one `caffeinate -i -s -w <pid>`; a second tick spawns nothing; when the mission ends the child is killed and night.awake has pid null", async () => {
  await quiet();
  await setNight(pid, { share_pct: 100, ...NIGHT_HOURS });
  await ticket(pid, "NOC-6", "Guardar la tarjeta", { priority: "P1" });
  const out = await tick();
  const m = await mission("NOC-6");
  assert.equal(out.started, m.id);
  assert.equal(m.state, "working");
  assert.equal(out.awake, true);
  assert.equal(children.length, 1);
  assert.deepEqual([children[0]!.cmd, children[0]!.args], ["caffeinate", ["-i", "-s", "-w", String(CAFFEINATE_PID)]]);
  assert.equal(power.awakeHeld(), true);
  const awake = async () => (await q(`select value from machine_state where key = 'night.awake'`))[0]?.value as Json | undefined;
  assert.equal((await awake())?.pid, children[0]!.pid);
  await tick();
  assert.equal(children.length, 1, "a second tick spawns nothing more");
  assert.deepEqual(children[0]!.killed, []);
  // The mission ends (the owner stops it; its run ends): the child is killed and the record says so.
  await missions.stopMission(db, await mission("NOC-6"), new Date());
  await endRun(m.attempts[0]!.worker_run!);
  const after = await tick();
  assert.equal(after.awake, false);
  assert.deepEqual(children[0]!.killed, ["SIGTERM"]);
  assert.equal(children.length, 1);
  assert.equal(power.awakeHeld(), false);
  assert.equal((await awake())?.pid, null);
  // Nothing at work: further ticks neither spawn nor kill.
  await tick();
  assert.equal(children.length, 1);
  assert.deepEqual(children[0]!.killed, ["SIGTERM"]);
});

// ---- I86-4 check 7: on battery nothing starts

test("I86-4 check 7: parsePower reads AC, battery, and anything else as unknown", () => {
  assert.equal(power.parsePower(AC), "ac");
  assert.equal(power.parsePower(BATTERY), "battery");
  assert.equal(power.parsePower("Now drawing from 'UPS Power'\n"), "unknown");
  assert.equal(power.parsePower(""), "unknown");
  assert.equal(power.parsePower("garbage\nNow drawing from 'AC Power'"), "unknown", "only the first line counts");
});

test("I86-4 check 7: on battery a waiting mission starts nothing, a working one stops at its boundary, and the screen and the brief say so", async () => {
  await quiet();
  await setNight(pid, { share_pct: 100, ...NIGHT_HOURS });
  await ticket(pid, "NOC-7", "Pagar con batería", { priority: "P1" });
  pmsetOut = BATTERY;
  assert.equal(await power.readPower(), "battery");
  const runsBefore = await runsOf(pid);
  const out = await tick();
  let m = await mission("NOC-7");
  assert.equal(out.created, 1);
  assert.equal(out.started, null);
  assert.equal(m.state, "waiting");
  assert.equal(await runsOf(pid), runsBefore, "nothing starts on battery");
  assert.deepEqual(children, [], "and the Mac is let sleep");
  const skip = await night.powerSkip(db);
  assert.ok(skip);
  assert.deepEqual(skip!.projects, ["noche"]);
  assert.equal(skip!.power, "battery");
  // The screen.
  const read = await http("GET", "/api/projects/noche/night");
  assert.equal(read.status, 200);
  assert.equal(read.json.blocked_by_power, true);
  assert.equal(read.json.power, "battery");
  assert.equal(read.json.awake, false);
  assert.equal((await http("GET", "/api/projects/turno/night")).json.blocked_by_power, false, "only the project that could not start");
  // The brief.
  const now = new Date();
  const W = { from: new Date(now.getTime() - 3_600_000), to: new Date(now.getTime() + 3_600_000) };
  const facts = await buildFacts(db, W, { settings: { ...DEFAULT_SETTINGS, github_mode: "off" } as never });
  const fp = facts.projects.find((p) => p.slug === "noche")!;
  assert.ok(fp.night);
  assert.equal(fp.night!.off_power?.power, "battery");
  assert.equal(fp.night!.off_power?.first_at, skip!.first_at);
  assert.equal(facts.projects.find((p) => p.slug === "micasa")!.night, null, "no share, no night fact");
  // Unknown power counts as not on power too.
  pmsetOut = "no idea";
  assert.equal((await tick()).started, null);
  assert.equal((await mission("NOC-7")).state, "waiting");

  // Plugged in: it starts; unplugged before its boundary: it stops there with battery.
  pmsetOut = AC;
  const started = await tick();
  m = await mission("NOC-7");
  assert.equal(started.started, m.id);
  assert.equal(children.length, 1);
  await endRun(m.attempts[0]!.worker_run!);
  pmsetOut = BATTERY;
  await tick();
  m = await mission("NOC-7");
  assert.equal(m.state, "stopped");
  assert.equal(m.endReason, "battery");
  assert.equal(m.attempts[0]!.check_pass, null, "its check pass did not start");
  assert.deepEqual((children as Child[])[0]!.killed, ["SIGTERM"], "the Mac is let sleep again");
  assert.ok(missions.RESUMABLE_STOPS.includes("battery"), "a battery stop picks up on a later night");
});

// ---- I86-4 check 8: a sleep in the middle of a mission

test("I86-4 check 8: parseSleep reads sysctl's sleep and wake times, and nothing else", () => {
  const out = "{ sec = 1764820800, usec = 123 } Thu Dec  4 04:00:00 2025\n{ sec = 1764824400, usec = 0 } Thu Dec  4 05:00:00 2025\n";
  assert.deepEqual(power.parseSleep(out), { slept: new Date(1764820800 * 1000), woke: new Date(1764824400 * 1000) });
  assert.equal(power.parseSleep(""), null);
  assert.equal(power.parseSleep("garbage"), null);
  assert.equal(power.parseSleep("{ sec = 1764820800, usec = 0 }"), null, "a sleep with no wake");
  assert.equal(power.parseSleep("{ sec = 0, usec = 0 }\n{ sec = 0, usec = 0 }"), null, "never slept");
});

test("I86-4 check 8: a tick gap in the night with a working mission is recorded on it: a sleep when the Mac says so, else a stop; the brief and the screen show it", async () => {
  await quiet();
  await setNight(pid, { share_pct: 100, ...NIGHT_HOURS });
  await ticket(pid, "NOC-8", "Pagar dormido", { priority: "P1" });
  const t0 = new Date();
  const out = await tick(t0);
  const m = await mission("NOC-8");
  assert.equal(out.started, m.id);
  assert.equal(m.state, "working");
  // A short gap records nothing.
  await tick(new Date(t0.getTime() + night.SLEEP_GAP_MS - 1000));
  assert.deepEqual((await mission("NOC-8")).sleeps, []);
  // The Mac slept a minute after that tick and woke three minutes later; the next tick comes ten minutes in.
  const t1 = new Date(t0.getTime() + night.SLEEP_GAP_MS - 1000);
  const slept = Math.floor(t1.getTime() / 1000) + 60;
  const woke = slept + 3 * 60;
  sysctlOut = `{ sec = ${slept}, usec = 0 } x\n{ sec = ${woke}, usec = 0 } y\n`;
  const t2 = new Date(t1.getTime() + 10 * 60_000);
  await tick(t2);
  let sleeps = (await mission("NOC-8")).sleeps;
  assert.deepEqual(sleeps, [{ from: new Date(slept * 1000).toISOString(), to: new Date(woke * 1000).toISOString(), cause: "sleep" }]);
  assert.ok(execCalls.some((c) => c.join(" ") === "sysctl -n kern.sleeptime kern.waketime"));
  // Another gap, the Mac says it did not sleep then: Plania was stopped.
  sysctlOut = "";
  const t3 = new Date(t2.getTime() + 10 * 60_000);
  await tick(t3);
  sleeps = (await mission("NOC-8")).sleeps;
  assert.equal(sleeps.length, 2);
  assert.deepEqual(sleeps[1], { from: t2.toISOString(), to: t3.toISOString(), cause: "stopped" });
  // The brief's night line.
  const W = { from: new Date(t0.getTime() - 3_600_000), to: new Date(t3.getTime() + 3_600_000) };
  const facts = await buildFacts(db, W, { settings: { ...DEFAULT_SETTINGS, github_mode: "off" } as never });
  const fn = facts.projects.find((p) => p.slug === "noche")!.night!;
  assert.deepEqual(
    fn.sleeps.filter((s) => s.key === "NOC-8"),
    sleeps.map((s) => ({ key: "NOC-8", ...s })),
  );
  assert.ok(fn.missions.some((x) => x.key === "NOC-8" && x.state === "working"));
  // The screen: newest first.
  const read = await http("GET", "/api/projects/noche/night");
  assert.deepEqual(read.json.slept.slice(0, 2), [sleeps[1], sleeps[0]]);
  // The gap is outside the night (by day): nothing is recorded.
  await setNight(pid, { share_pct: 100, ...DAY_HOURS });
  await tick(new Date(t3.getTime() + 10 * 60_000));
  assert.equal((await mission("NOC-8")).sleeps.length, 2);
  await quiet();
});

// ---- Migration

test("I86-4: migration 0089 runs twice on the test database without error and keeps its shape", async () => {
  const sql = readFileSync(path.join(ROOT, "drizzle/migrations/0089_night_missions.sql"), "utf8");
  const before = await count(`select count(*)::int as n from night_missions`);
  await raw.query(sql);
  await raw.query(sql);
  assert.equal(await count(`select count(*)::int as n from night_missions`), before, "no row changes");
  const cols = (await q(`select column_name from information_schema.columns where table_name = 'night_missions' order by column_name`)).map((r) => r.column_name);
  for (const c of ["id", "project_id", "task_id", "task_key", "state", "budget_attempts", "budget_tokens", "attempts", "used_tokens", "end_reason", "ended_at", "delivery_run_id", "card_question_id", "sleeps", "created_at", "updated_at"]) assert.ok(cols.includes(c), c);
  assert.equal(await count(`select count(*)::int as n from pg_constraint where conname = 'night_missions_state_check'`), 1);
  await assert.rejects(q(`update night_missions set state = 'landed' where id = (select id from night_missions limit 1)`), /night_missions_state_check/);
});
