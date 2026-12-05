// PLA-I86-8 (fork PLA-I3-19, Mantenimiento y usuarios simulados, docs/maintenance.md), on the throwaway
// plania_test_<hash> database, with fake git, a fake Claude process, the clock, the plan reading, the power reading and
// the machine's memory injected, and no network:
//   - the tender's own schedule: off unless the project is on the four functions and its seat has a cadence; its three
//     jobs decide what the run is asked (twins refreshed through the seam, today none; documents that no longer match
//     the plan or the code; tidy-ups where the code keeps breaking), each recorded as a routine run;
//   - check 1: a tender's tidy-up is an ordinary ticket held by the same proof rule as any change: its worker run is
//     held for the hidden scenarios and the verifier is queued, the tender is refused every verifier write and cannot
//     move it to In review;
//   - check 2: a simulated user starts only when the night scheduler reports plan left over: never by day, on battery,
//     with the share used, with the window at its limit or unknown, or while a mission could use the plan; one starts
//     when there is plan left, tool-limited, on a test copy that is already running;
//   - I86-8 check 2 (00-macbook M5): no walk is queued while the Mac is short of memory or disk, and a walk queued
//     earlier waits in admission with nothing else live until memory frees;
//   - the walk's result is recorded by that run alone, never counts as proof, and reaches the Producto map as a number
//     per part that never changes the part's colour;
//   - migration 0093 runs twice.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { after, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";

const ROOT = path.resolve(import.meta.dirname, "..");
process.env.PLANIA_KIT_DIR = path.join(ROOT, "kit");
useTestEnv();
process.env.PLANIA_EVENT_WAKES = "1";
process.env.PLANIA_LOOP = "off";
process.env.PLANIA_PROMPTS_PROJECT = "cuida";
const scratch = mkdtempSync(path.join(tmpdir(), "plania-maintenance-"));
const { makeDb } = await import("../src/db/client.js");
const { app } = await import("../src/app.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth/session.js");
const { ensureTeam, ensureMember } = await import("../src/runner/team.js");
const { createMcpServer } = await import("../src/mcp/register.js");
const writes = await import("../src/mcp/writes.js");
const { setProject } = await import("../src/mcp/project.js");
const { webCtx } = await import("../src/mcp/tx.js");
const world = await import("../src/world/world.js");
const records = await import("../src/world/records.js");
const { enqueueWake } = await import("../src/runner/events.js");
const runner = await import("../src/runner/runner.js");
const fns = await import("../src/runner/functions.js");
const tender = await import("../src/runner/tender/index.js");
const jobs = await import("../src/runner/tender/jobs.js");
const people = await import("../src/runner/night/people.js");
const power = await import("../src/runner/night/power.js");
const { hourAt } = await import("../src/runner/night/settings.js");
const { setTwinDirectory, NO_TWINS } = await import("../src/sketches/twins.js");
const { productMap } = await import("../src/screen/producto.js");
const { listRoutineRuns } = await import("../src/mcp/delegation.js");
const simulated = await import("../src/world/simulated.js");

type Json = Record<string, any>;
const ACTOR = { agent: "test", session_id: "maintenance-test" };
const OLD = "a".repeat(40);
const NEW = "b".repeat(40);
const T0 = new Date();
const H = hourAt(T0);
const NIGHT_HOURS = { from_hour: H, to_hour: (H + 2) % 24 };
const DAY_HOURS = { from_hour: (H + 3) % 24, to_hour: (H + 5) % 24 };
const COPY = "http://127.0.0.1:4173";
const ok = { code: 0, stdout: "", stderr: "" };
const AC = "Now drawing from 'AC Power'\n -InternalBattery-0 (id=1234)\t100%; charged; 0:00 remaining present: true\n";
const BATTERY = "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1234)\t87%; discharging; 5:10 remaining present: true\n";
// The Mac with room, and short of memory (admission's floor is 1500 MB free over one run's share).
const ROOMY = async () => ({ freeMb: 99_999, freeDiskGb: 999 });
const SHORT = async () => ({ freeMb: 1_200, freeDiskGb: 999 });

let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
let pid = "";
let repo = "";
let pmsetOut = AC;
const clients: Client[] = [];

const q = async (text: string, values: unknown[] = []) => (await raw.query(text, values)).rows as Json[];
const count = async (text: string, values: unknown[] = []) => Number((await q(text, values))[0]!.n);
const owner = () => ({ Cookie: `${SESSION_COOKIE}=${createSession()}`, "Content-Type": "application/json" });
const http = async (method: string, url: string, body?: unknown) => {
  const res = await app.request(url, { method, headers: owner(), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: res.status, json: (await res.json().catch(() => null)) as Json };
};
async function mcpAs(runId: string | null): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const identity = runId ? { tokenId: "00000000-0000-4000-8000-00000000000c", agent: "test", machine: "test-mac", scopes: ["read", "write"] as never, runId } : undefined;
  await createMcpServer(db, { identity, scopes: ["read", "write"] as never }).connect(serverSide);
  const c = new Client({ name: "test", version: "0" });
  await c.connect(clientSide);
  clients.push(c);
  return c;
}
async function call(c: Client, name: string, args: Json): Promise<Json & { __raw: string }> {
  const r = (await c.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
  const text = r.content.map((x) => x.text).join("\n");
  let data: Json;
  try {
    data = JSON.parse(r.content[0]!.text);
  } catch {
    return { __error: "INVALID_INPUT", __raw: text };
  }
  return { ...(r.isError ? { __error: data.error } : {}), ...data, __raw: text };
}
const project = async () => (await db.query.projects.findFirst({ where: (p, { eq }) => eq(p.id, pid) }))!;
const agent = async (slug: string) => (await db.query.agents.findFirst({ where: (a, { eq }) => eq(a.slug, slug) }))!;
const runRow = async (id: string): Promise<Json> => (await q(`select * from agent_runs where id = $1`, [id]))[0]!;
const taskRow = async (key: string): Promise<Json> => (await q(`select * from tasks where project_id = $1 and key = $2`, [pid, key]))[0]!;
const setRun = (id: string, sets: string, values: unknown[] = []) => q(`update agent_runs set ${sets} where id = $1`, [id, ...values]);
const endAllRuns = () => q(`update agent_runs set status = 'ok', started_at = coalesce(started_at, now()), ended_at = now() where status in ('queued', 'starting', 'running')`);
const setNight = (value: Json | null) =>
  value === null
    ? q(`update projects set settings = settings - 'night' where id = $1`, [pid])
    : q(`update projects set settings = settings || jsonb_build_object('night', $2::jsonb) where id = $1`, [pid, JSON.stringify(value)]);
async function reading(fields: Json | null) {
  await q(`delete from plan_readings`);
  if (fields)
    await q(
      `insert into plan_readings (at, source, status, five_hour_pct, seven_day_pct, five_hour_resets_at, seven_day_resets_at) values (now(), 'stream', 'allowed', $1, 40, now() + interval '3 hours', now() + interval '3 days')`,
      [fields.fiveHourPct ?? 5],
    );
}

// The product's repo as the tender reads it: its start branch lists two files and a README naming one that is gone.
const README = "# Cuida\n\nStart at `src/app.ts`. Payments live in `src/pagos/cobro.ts`. See [the guide](docs/guia.md).\n";
const repoGit = async (args: string[]) => {
  if (args[0] === "ls-tree") return { ...ok, stdout: "README.md\nsrc/app.ts\nsrc/pagos/tarjeta.ts\n" };
  if (args[0] === "show" && args[1]!.endsWith(":README.md")) return { ...ok, stdout: README };
  return { code: 1, stdout: "", stderr: "unexpected" };
};
const worldGit = async (args: string[]) => {
  if (args[0] === "rev-parse") return { ...ok, stdout: `${NEW}\n` };
  if (args[0] === "merge-base") return { ...ok, stdout: `${OLD}\n` };
  if (args[0] === "worktree" && args[1] === "add") mkdirSync(args[3]!, { recursive: true });
  return ok;
};

class FakeChild extends EventEmitter {
  pid = 61_000;
  stdout = new PassThrough();
  stderr = new PassThrough();
  finish(): void {
    this.stdout.write(`${JSON.stringify({ type: "result", subtype: "success", is_error: false, num_turns: 1, session_id: "sess-walk", result: "OK", modelUsage: {} })}\n`);
    this.stdout.end();
    setImmediate(() => this.emit("exit", 0, null));
  }
}
function runnerDeps(machine: () => { freeMb: number; freeDiskGb: number }) {
  const spawned: string[][] = [];
  const deps = {
    env: { HOME: scratch, PATH: "/usr/bin:/bin", PLANIA_RUNNER_TOKEN: "runner-token", PLANIA_PROMPTS_PROJECT: "cuida", CLAUDE_CODE_BIN: "/fake/bin/claude", PLANIA_EVENT_WAKES: "1", PLANIA_LOOP: "off" } as NodeJS.ProcessEnv,
    logDir: path.join(scratch, "logs"),
    tmpDir: path.join(scratch, "tmp"),
    worktreeRoot: path.join(scratch, "wt"),
    graceMs: 10,
    liveFlushMs: 0,
    footprints: false,
    testEnv: () => ({}),
    git: async () => ok,
    spawn: (_c: string, args: string[]) => {
      spawned.push(args);
      const child = new FakeChild();
      setImmediate(() => child.finish());
      return child;
    },
    kill: () => undefined,
    reportTokens: async () => undefined,
    probeUsage: async () => null,
    machine,
  };
  return { deps, spawned };
}

before(async () => {
  raw = await resetTestDb();
  ({ db, close: closeDb } = makeDb());
  power.setPowerDeps({ exec: async (cmd: string) => (cmd === "pmset" ? pmsetOut : ""), spawn: (() => ({ pid: 1, kill: () => true, exited: () => false })) as never, pid: 1 });
  await q(`insert into agents (slug, name, role, kind) values ('ceo', 'CEO', 'ceo', 'human') on conflict (slug) do nothing`);
  await q(`update projects set runs_paused = true`);
  await q(`update agents set status = 'retired' where adapter = 'claude_code'`);
  pid = (await q(`insert into projects (slug, title, key_prefix, runs_paused) values ('cuida', 'Cuida', 'CUI', false) returning id`))[0]!.id;
  for (const t of ["Product owner", "Taller", "Research", "Artist", "QA"]) await q(`insert into docs (project_id, title, markdown, actor) values ($1, $2, $3, $4)`, [pid, `Prompt: ${t}`, `# ${t}\nNever main.`, JSON.stringify(ACTOR)]);
  await q(`insert into runner_settings (id) values (1) on conflict do nothing`);
  await q(`update runner_settings set company_paused = false, cooldown_minutes = 0, max_concurrent = 4, guard_override = true`);
  await reading({});
  const proj = { id: pid, slug: "cuida", title: "Cuida" };
  await ensureTeam(db, proj);
  await ensureMember(db, proj, "qa");
  repo = path.join(scratch, "repo");
  mkdirSync(repo, { recursive: true });
  // Written straight into the row: the world is on here without sealed runs (set_project would refuse that pair).
  await q(`update projects set settings = jsonb_build_object('world', jsonb_build_object('on', true), 'local', jsonb_build_object('repo_path', $2::text)) where id = $1`, [pid, repo]);
  world.setWorldDeps({ git: worldGit as never, env: { PLANIA_WORKTREES_ROOT: path.join(scratch, "worktrees") } as NodeJS.ProcessEnv, machine: async () => ({ freeMb: 99_999, freeDiskGb: 999 }) as never });
});

after(async () => {
  world.setWorldDeps(null);
  setTwinDirectory(null);
  power.setPowerDeps(null);
  await runner.waitForAllRuns();
  for (const c of clients) await c.close().catch(() => undefined);
  await closeDb();
  await raw.end();
  rmSync(scratch, { recursive: true, force: true });
});

const crew = async (value: "functions" | null) => q(`update projects set settings = settings || jsonb_build_object('crew', $2::jsonb), version = version + 1 where id = $1`, [pid, JSON.stringify(value)]);

// ---- The tender's schedule

test("the tender has no schedule until its seat has a cadence, and none at all off the four functions", async () => {
  // The switch goes through set_project (it makes the function seats); the world is off for that one write, since
  // set_project refuses the world on without sealed runs, and sealed runs need a scenarios folder this test has not.
  await q(`update projects set settings = jsonb_set(settings, '{world,on}', 'false') where id = $1`, [pid]);
  await setProject(db, { project: "cuida", version: (await project()).version, settings: { crew: "functions" } } as never, webCtx);
  await q(`update projects set settings = jsonb_set(settings, '{world,on}', 'true') where id = $1`, [pid]);
  const seat = await agent("tender-cuida");
  assert.equal(seat.heartbeatMinutes, null, "made with no schedule");
  assert.equal((await tender.wakeTender(db, seat, new Date(), { git: repoGit as never })).kind, "off");
  await q(`update agents set heartbeat_minutes = 60 where id = $1`, [seat.id]);
  // Back on the ten roles: a cadence set on a seat left behind by the switch starts nothing.
  await crew(null);
  assert.equal((await tender.wakeTender(db, await agent("tender-cuida"), new Date(), { git: repoGit as never })).kind, "off", "back on the ten roles: off");
  assert.equal(await count(`select count(*)::int as n from agent_runs where project_id = $1`, [pid]), 0);
  assert.equal(await count(`select count(*)::int as n from routine_runs where agent = 'tender-cuida'`), 0);
  await crew("functions");
  assert.ok(tender.isTenderSeat(await agent("tender-cuida")));
  assert.ok(!tender.isTenderSeat(await agent("planner-cuida")));
});

let tenderRun = "";
let tidyTitle = "";
test("its three jobs decide what the run is asked: no twins (said so), documents that no longer match, tidy-ups where the code keeps breaking", async () => {
  // The plan: a document naming a card that does not exist and one that was dropped; three recent bugs in one area.
  await writes.createTask(db, { project: "cuida", key: "CUI-2", title: "Algo que se descartó", scope: "s", checks: ["c"] } as never, webCtx);
  await q(`update tasks set status = 'Won''t do' where project_id = $1 and key = 'CUI-2'`, [pid]);
  await q(`insert into docs (project_id, title, markdown, actor) values ($1, 'Cómo cobramos', 'Ver CUI-2 y CUI-99 para el detalle.', $2)`, [pid, JSON.stringify(ACTOR)]);
  for (const n of [11, 12, 13]) await writes.createTask(db, { project: "cuida", key: `CUI-${n}`, title: `Falla al cobrar ${n}`, scope: "s", checks: ["c"], work_type: "bug", severity: "S3", areas: ["src/pagos"] } as never, webCtx);
  // One bug elsewhere is not enough for a tidy-up.
  await writes.createTask(db, { project: "cuida", key: "CUI-14", title: "Falla en la agenda", scope: "s", checks: ["c"], work_type: "bug", severity: "S3", areas: ["src/agenda"] } as never, webCtx);

  const seat = await agent("tender-cuida");
  const now = new Date();
  const out = await tender.wakeTender(db, seat, now, { git: repoGit as never });
  assert.equal(out.kind, "queued", JSON.stringify(out));
  const plan = out.plan!;
  // Refresh twins: the directory lists none, so it does nothing and says so.
  assert.deepEqual(plan.twins, { listed: 0, refreshed: [], note: "No twins listed: nothing to refresh." });
  // Keep documents true: the plan's document and the repo's README.
  assert.equal(plan.docs.length, 2, JSON.stringify(plan.docs));
  const planDoc = plan.docs.find((f) => f.detail.includes("Cómo cobramos"))!;
  assert.match(planDoc.detail, /do not exist: CUI-99/);
  assert.match(planDoc.detail, /dropped \(Won't do\): CUI-2/);
  const readme = plan.docs.find((f) => f.detail.startsWith("README.md"))!;
  assert.match(readme.detail, /src\/pagos\/cobro\.ts/);
  assert.match(readme.detail, /docs\/guia\.md/);
  assert.doesNotMatch(readme.detail, /src\/app\.ts/, "a file the repo has is not reported");
  // Propose tidy-ups: the area with three bugs, not the one with one.
  assert.equal(plan.tidy.length, 1);
  assert.match(plan.tidy[0]!.detail, /src\/pagos had 3 bug tickets/);
  tidyTitle = plan.tidy[0]!.title;
  // The titles the owner reads carry no card key.
  for (const f of [...plan.docs, ...plan.tidy]) assert.doesNotMatch(f.title, /\bCUI-\d+/);
  // One tender run, told exactly those items.
  const run = await runRow(out.runId!);
  tenderRun = run.id;
  assert.equal(run.function, "tender");
  assert.equal(run.trigger, "cadence");
  assert.equal(run.task_key, null);
  assert.ok(run.reason.startsWith(jobs.TENDER_MARK));
  for (const f of [...plan.docs, ...plan.tidy]) assert.ok(run.reason.includes(f.title));
  assert.match(run.reason, /create_task/);
  assert.match(run.reason, /Never edit a file, never move a card forward/);
  // Each job's outcome is a routine run of the seat.
  const routines = (await listRoutineRuns(db, { agent: "tender-cuida" } as never)).runs as Json[];
  const by = Object.fromEntries(routines.map((r) => [r.routine, r]));
  assert.deepEqual(Object.keys(by).sort(), ["tender.docs", "tender.tidy", "tender.twins"]);
  assert.equal(by["tender.twins"].status, "skipped");
  assert.match(by["tender.twins"].summary, /No twins listed/);
  assert.equal(by["tender.docs"].status, "ok");
  assert.equal(by["tender.tidy"].status, "ok");
  // Inside its cadence, a second tick does nothing.
  assert.equal((await tender.wakeTender(db, await agent("tender-cuida"), new Date(now.getTime() + 60_000), { git: repoGit as never })).kind, "cadence");
});

test("twins: whatever the directory lists is refreshed by the tender's code, never by the run", async () => {
  const refreshed: string[] = [];
  const dir = { ...NO_TWINS, twinsOf: async () => [{ service: "Stripe", url: "http://127.0.0.1:9" }], refresh: async (t: { service: string }) => (refreshed.push(t.service), { ok: true, detail: "" }) };
  assert.deepEqual(await jobs.refreshTwins(await project(), dir as never), { listed: 1, refreshed: [{ service: "Stripe", ok: true }], note: "Refreshed 1 twins." });
  assert.deepEqual(refreshed, ["Stripe"]);
  assert.equal((await jobs.refreshTwins(await project(), NO_TWINS)).listed, 0);
  // Pure pieces of the document check.
  assert.deepEqual(jobs.keysIn("CUI-1, CUI-I3-2 and ABC-4", "CUI"), ["CUI-1", "CUI-I3-2"]);
  assert.deepEqual(jobs.missingPaths("docs/a.md", "see [b](b.md) and `src/x.ts` and [web](https://x.y)", new Set(["docs/b.md", "src/x.ts"])), []);
  assert.deepEqual(jobs.missingPaths("docs/a.md", "see [c](c.md)", new Set(["docs/b.md"])), ["c.md"]);
});

// ---- Check 1

let tidyKey = "";
test("check 1: the tender's tidy-up is an ordinary ticket, held by the same proof rule as any change; the tender never verifies or moves it", async () => {
  await setRun(tenderRun, `status = 'running', started_at = now()`);
  const t = await mcpAs(tenderRun);
  // The tender proposes it through the normal tool, as its run was asked.
  const made = await call(t, "create_task", { project: "cuida", title: tidyTitle, scope: "Ordenar el cobro sin cambiar lo que hace.", checks: ["Todo sigue igual para quien paga"], work_type: "debt", origin: "discovered", areas: ["src/pagos"], actor: ACTOR });
  assert.equal(made.__error, undefined, made.__raw);
  tidyKey = made.key;
  const row = await taskRow(tidyKey);
  assert.equal(row.status, "Backlog", "a proposal: it waits for the owner or the planner");
  assert.equal(row.origin, "discovered");
  // The same pass again proposes nothing twice: the ticket is open with that title.
  const again = await jobs.tenderPlan(db, await project(), new Date(), { git: repoGit as never });
  assert.ok(!again.tidy.some((f) => f.title === tidyTitle));

  // The owner approves what must still hold and makes it Ready: from here it is any change.
  const added = await http("POST", `/api/projects/cuida/world/${tidyKey}/behaviours`, { text: "Cuando pago con tarjeta, veo el recibo como antes" });
  assert.equal(added.status, 200, JSON.stringify(added.json));
  await q(`update tasks set status = 'Ready', branch = $2, status_changed_at = now() - interval '1 minute' where id = $1`, [row.id, `plania/${tidyKey.toLowerCase()}`]);

  // Its build is held for the hidden scenarios and the verifier is queued, as for every change.
  const asked = (await enqueueWake(db, { agent: await agent("worker-cuida"), project: { id: pid, slug: "cuida" }, taskKey: tidyKey, reason: "build it", trigger: "owner" } as never)) as Json;
  assert.equal(asked.kind, "queued", JSON.stringify(asked));
  const noStart = { env: { HOME: scratch, PATH: "/usr/bin:/bin", CLAUDE_CODE_BIN: "/fake/claude", PLANIA_LOOP: "off" } as NodeJS.ProcessEnv, logDir: scratch, tmpDir: scratch, worktreeRoot: scratch, footprints: false, git: async () => ok, spawn: () => { throw new Error("no run may start"); }, kill: () => undefined, machine: () => ({ freeMb: 99_999, freeDiskGb: 999 }), probeUsage: async () => null, reportTokens: async () => undefined };
  const admitted = await runner.admit(db, new Date(), noStart as never);
  assert.equal(admitted.outcomes.get(asked.runId)?.kind, "held", JSON.stringify([...admitted.outcomes.entries()]));
  assert.equal((await runRow(asked.runId)).held_code, "scenarios");
  const verifierRun = (await q(`select * from agent_runs where project_id = $1 and task_key = $2 and id <> $3`, [pid, tidyKey, asked.runId]))[0]!;
  assert.equal(verifierRun.function, "verifier", "the same verifier any change gets");

  // The tender cannot judge it, write its scenario, or move it on.
  const b = (await call(t, "list_behaviours", { project: "cuida", key: tidyKey })).behaviours[0] as Json;
  assert.equal(b.hidden, undefined);
  const ws = await call(t, "write_scenario", { project: "cuida", key: tidyKey, behaviour_id: b.id, steps: ["x"], check: "true", actor: ACTOR });
  assert.equal(ws.__error, "VERIFIER_ONLY", ws.__raw);
  assert.equal((await records.callerOf(db, { identity: { runId: tenderRun } })).kind, "worker");
  // Say a worker built it and holds it: the tender still cannot send it to review.
  await q(`update tasks set status = 'In progress', owner = $2::jsonb, claimed_at = now(), lease_until = now() + interval '1 hour' where id = $1`, [row.id, JSON.stringify({ agent: "worker-cuida", session_id: "worker-session" })]);
  const held = await call(t, "set_task", { project: "cuida", key: tidyKey, version: (await taskRow(tidyKey)).version, status: "In review", actor: ACTOR });
  assert.equal(held.__error, "NOT_OWNER", held.__raw);
  // Even with nobody holding it and a passing result of its own, the proof rule holds it: no proven scenario, no In review.
  await q(`update tasks set owner = null, lease_until = null where id = $1`, [row.id]);
  const evidence = await call(t, "add_result", { project: "cuida", key: tidyKey, kind: "test", verdict: "pass", cite: "node --test: 3 pass", check_ns: [1], actor: ACTOR });
  assert.equal(evidence.__error, undefined, evidence.__raw);
  const toReview = await call(t, "set_task", { project: "cuida", key: tidyKey, version: (await taskRow(tidyKey)).version, status: "In review", actor: ACTOR });
  assert.equal(toReview.__error, "SCENARIO_NOT_PROOF", toReview.__raw);
  const finished = await call(t, "finish", { project: "cuida", key: tidyKey, pr_url: "https://github.com/example/cuida/pull/9", result: { kind: "test", verdict: "pass", cite: "ok" }, actor: ACTOR });
  assert.ok(finished.__error, "finish is refused too");
  assert.equal((await taskRow(tidyKey)).status, "In progress");
  // Nothing the tender is offered lands, opens a pull request, builds or judges.
  for (const tool of ["open_pr", "finish", "start", "claim", "write_scenario", "record_scenario_result", "record_clip", "set_project", "batch"]) assert.ok(!fns.functionDefs().tender!.tools.includes(tool), `tender: ${tool}`);

  // Only a verifier that never saw the build writes its scenario, as for any change; the tender's reports are refused.
  await setRun(verifierRun.id, `status = 'running', started_at = now()`);
  const v = await mcpAs(verifierRun.id);
  const written = await call(v, "write_scenario", { project: "cuida", key: tidyKey, behaviour_id: b.id, steps: ["Pagar", "Ver el recibo"], check: "node check-recibo.js", actor: ACTOR });
  assert.equal(written.__error, undefined, written.__raw);
  const sid = written.scenario.id;
  for (const [version, commit] of [["old", OLD], ["new", NEW]] as const) {
    const r = await call(t, "record_scenario_result", { project: "cuida", scenario_id: sid, version, commit, passed: version === "new", actor: ACTOR });
    assert.equal(r.__error, "VERIFIER_ONLY", r.__raw);
  }
  // The verifier's own report is accepted as a note; on this Plania only Plania's own runs prove (docs/world.md).
  assert.equal((await call(v, "record_scenario_result", { project: "cuida", scenario_id: sid, version: "new", commit: NEW, passed: true, actor: ACTOR })).__error, undefined);
  await endAllRuns();
});

// ---- Check 2: simulated users

let partId = "";
let userId = "";
test("the owner writes simulated users for a part of the map; agents and bad bodies are refused", async () => {
  // A part of the map: an initiative with an approved behaviour on one of its tickets.
  const ini = await writes.createTask(db, { project: "cuida", kind: "initiative", title: "Pagar en línea", scope: "s" } as never, webCtx);
  partId = (await taskRow((ini as Json).key)).id;
  await writes.createTask(db, { project: "cuida", key: "CUI-30", title: "Pagar con tarjeta", scope: "s", checks: ["c"], parent_key: (ini as Json).key } as never, webCtx);
  assert.equal((await http("POST", "/api/projects/cuida/world/CUI-30/behaviours", { text: "Cuando pago, veo el recibo" })).status, 200);
  const bad = await http("POST", "/api/projects/cuida/simulated-users", { part_id: partId, goal: "", steps: ["x"] });
  assert.deepEqual([bad.status, bad.json.error, bad.json.field], [400, "INVALID_BODY", "goal"]);
  assert.equal((await http("POST", "/api/projects/cuida/simulated-users", { part_id: partId, goal: "Pagar", steps: [] })).json.field, "steps");
  const noPart = await http("POST", "/api/projects/cuida/simulated-users", { part_id: "00000000-0000-4000-8000-000000000009", goal: "Pagar", steps: ["Abrir"] });
  assert.deepEqual([noPart.status, noPart.json.error], [404, "NO_PART"]);
  const child = await taskRow("CUI-30");
  assert.equal((await http("POST", "/api/projects/cuida/simulated-users", { part_id: child.id, goal: "Pagar", steps: ["Abrir"] })).json.error, "NO_PART", "a ticket under an initiative is not a part");
  const made = await http("POST", "/api/projects/cuida/simulated-users", { part_id: partId, goal: "Pagar una cita con tarjeta y ver el recibo", steps: ["Abrir la página de inicio", "Elegir una cita", "Pagar con la tarjeta de prueba"] });
  assert.equal(made.status, 200, JSON.stringify(made.json));
  userId = made.json.id;
  // A Bearer never opens the owner's routes.
  const bearer = await app.request("/api/projects/cuida/simulated-users", { headers: { Authorization: "Bearer test-token" } });
  assert.equal(bearer.status, 401);
  assert.equal((await http("GET", "/api/projects/cuida/simulated-users")).json.users.length, 1);
  assert.equal((await http("GET", "/api/projects/nadie/simulated-users")).status, 404);
  assert.equal((await http("POST", "/api/projects/cuida/simulated-users/00000000-0000-4000-8000-000000000009/retire")).status, 404);
});

test("PLA-I88-14: a project stores 100 simulated users (no count cap)", async () => {
  const made: string[] = [];
  for (let i = 0; i < 99; i++) {
    const r = await http("POST", "/api/projects/cuida/simulated-users", { part_id: partId, goal: `Meta de prueba ${i}`, steps: ["Abrir la página de inicio"] });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    made.push(r.json.id);
  }
  assert.equal((await http("GET", "/api/projects/cuida/simulated-users")).json.users.length, 100);
  // Back to the one the next tests expect.
  for (const id of made) assert.equal((await http("POST", `/api/projects/cuida/simulated-users/${id}/retire`)).status, 200);
});

test("check 2: no simulated user starts by day, on battery, with the share used, with the window at its limit or unknown, or while a mission could use the plan", async () => {
  const copyUrl = async () => COPY;
  const tick = (at = new Date()) => people.peopleTick(db, at, { copyUrl, machine: ROOMY });
  const runs = () => count(`select count(*)::int as n from agent_runs where project_id = $1`, [pid]);
  const nothing = async (why: string) => {
    const before = await runs();
    const out = await tick();
    assert.equal(out.started, null, `${why}: ${JSON.stringify(out)}`);
    assert.equal(out.why.cuida, why);
    assert.equal(await runs(), before, `${why}: no run queued`);
  };
  // No night share: nothing, ever.
  await nothing("off");
  // By day.
  await setNight({ share_pct: 50, ...DAY_HOURS });
  await nothing("day");
  await setNight({ share_pct: 50, ...NIGHT_HOURS });
  // On battery: never (I86-4's nightStop).
  pmsetOut = BATTERY;
  await nothing("battery");
  pmsetOut = AC;
  // The window at its limit (the five-hour window past the company's guard), and unknown (no reading).
  await reading({ fiveHourPct: 85 });
  await nothing("window");
  await reading(null);
  await nothing("unknown");
  await reading({});
  // A mission could still use the plan: one waiting that may start now, and one working.
  const t = await taskRow("CUI-30");
  await q(`update tasks set status = 'Ready' where id = $1`, [t.id]);
  const mission = (await q(`insert into night_missions (project_id, task_id, task_key, state) values ($1, $2, 'CUI-30', 'waiting') returning id`, [pid, t.id]))[0]!.id;
  await nothing("missions");
  await q(`update night_missions set state = 'working' where id = $1`, [mission]);
  await nothing("missions");
  await q(`update night_missions set state = 'passed', end_reason = 'proven', ended_at = now() where id = $1`, [mission]);
  // The share used: this week's night work already took it (a past walk's plan counts).
  await setNight({ share_pct: 10, ...NIGHT_HOURS });
  const seat = await agent("verifier-cuida");
  const past = (
    await q(
      `insert into agent_runs (agent_id, project_id, role, function, status, summary, task_key, queued_at, started_at, ended_at, work_key, trigger, lane, input_tokens, output_tokens) values ($1, $2, 'qa', 'verifier', 'ok', 'walk', null, now(), now(), now(), 'simuser:00000000-0000-4000-8000-0000000000aa', 'event', 'work', 500000, 0) returning id`,
      [seat.id, pid],
    )
  )[0]!.id;
  // A week's plan to measure the share against: the walk's tokens are most of it.
  await nothing("share");
  await q(`delete from agent_runs where id = $1`, [past]);
  // No test copy answering on this machine, or one that is not local: no walk, never production.
  await setNight({ share_pct: 50, ...NIGHT_HOURS });
  for (const url of [null, "https://cuida.example.com"]) {
    const out = await people.peopleTick(db, new Date(), { copyUrl: async () => url, machine: ROOMY });
    assert.deepEqual([out.started, out.why.cuida], [null, "no_copy"]);
  }
  assert.deepEqual(await people.planLeftOver(db, await project(), new Date()), { left: true });
});

test("I86-8 check 2: no walk is queued while the Mac is short of memory or disk, or unread; a queued walk waits in admission with nothing else live", async () => {
  await endAllRuns();
  const runs = () => count(`select count(*)::int as n from agent_runs where project_id = $1 and work_key like 'simuser:%'`, [pid]);
  const before = await runs();
  for (const machine of [SHORT, async () => ({ freeMb: 99_999, freeDiskGb: 1 }), async () => null]) {
    const out = await people.peopleTick(db, new Date(), { copyUrl: async () => COPY, machine });
    assert.deepEqual([out.started, out.why.cuida], [null, "memory"], JSON.stringify(out));
  }
  assert.equal(await runs(), before, "nothing queued");
  assert.equal(people.walkRoom({ freeMb: 99_999, freeDiskGb: 999 }, 1500, 5), true);
  assert.equal(people.walkRoom(null, 1500, 5), false, "a walk is optional: no reading, no walk");
  // Only a copy already running gives an address: Máquinas' copy that is off gives none, and nothing starts one.
  const { appUrl } = await import("../ui/src/lib/cuarto.js");
  assert.equal(appUrl({ kind: "inicio", state: "off", url: COPY } as never), null);

  // A walk queued while there was room is held by admission (machine) when memory is short, though nothing else is
  // live on the worker, and starts once the reading shows room.
  const queued = await people.peopleTick(db, new Date(), { copyUrl: async () => COPY, machine: ROOMY });
  assert.ok(queued.started, JSON.stringify(queued));
  assert.equal(await count(`select count(*)::int as n from agent_runs where status in ('starting', 'running')`), 0, "nothing else is live");
  const short = runnerDeps(() => ({ freeMb: 1_200, freeDiskGb: 999 }));
  const held = await runner.admit(db, new Date(), short.deps as never);
  assert.equal(held.outcomes.get(queued.started!)?.kind, "held", JSON.stringify([...held.outcomes.entries()]));
  const r = await runRow(queued.started!);
  assert.deepEqual([r.status, r.held_code], ["queued", "machine"]);
  assert.equal(short.spawned.length, 0, "no claude started");
  // Put back for the next test: the walk is dropped, as if it never ran.
  await q(`delete from agent_runs where id = $1`, [queued.started]);
});

let walkRun = "";
test("check 2: with plan left over one simulated user starts, on the verifier's seat, tool-limited, on the test copy, and only one", async () => {
  await endAllRuns();
  const out = await people.peopleTick(db, new Date(), { copyUrl: async () => COPY, machine: ROOMY });
  assert.ok(out.started, JSON.stringify(out));
  walkRun = out.started!;
  const run = await runRow(walkRun);
  assert.equal(run.work_key, `simuser:${userId}`);
  assert.equal(run.task_key, null);
  assert.equal(run.role, "qa");
  assert.equal(run.function, "verifier");
  assert.equal(run.lane, "work");
  assert.ok(run.reason.startsWith(people.SIMULATED_MARK));
  assert.match(run.reason, /Pagar una cita con tarjeta y ver el recibo/);
  assert.match(run.reason, /- Elegir una cita/);
  assert.ok(run.reason.includes(COPY));
  assert.match(run.reason, /never production/);
  // One at a time, and not again while it walks.
  const again = await people.peopleTick(db, new Date(), { copyUrl: async () => COPY, machine: ROOMY });
  assert.equal(again.started, null);
  assert.equal(again.why["*"], "walking");

  // The runner offers it one Plania tool and never resumes a session for it.
  const { deps, spawned } = runnerDeps(() => ({ freeMb: 99_999, freeDiskGb: 999 }));
  const admitted = await runner.admit(db, new Date(), deps as never);
  await runner.waitForAllRuns();
  assert.equal(spawned.length, 1, `the walk started: ${JSON.stringify([...admitted.outcomes.entries()])} ${JSON.stringify(await runRow(walkRun))}`);
  const args = spawned[0]!;
  const flag = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1]!.split(",") : null);
  assert.deepEqual(flag("--allowedTools"), ["mcp__plania__record_simulated_result"]);
  assert.ok(flag("--disallowedTools")!.includes("mcp__plania__write_scenario"));
  assert.ok(flag("--disallowedTools")!.includes("mcp__plania__record_scenario_result"));
  assert.ok(!args.includes("--resume"));
  // Walked once tonight: the next tick leaves it until its next night.
  const later = await people.peopleTick(db, new Date(Date.now() + 60_000), { copyUrl: async () => COPY, machine: ROOMY });
  assert.deepEqual([later.started, later.why.cuida], [null, "walked"]);
});

test("the walk records its own result; nobody else can, and it never counts as proof", async () => {
  await setRun(walkRun, `status = 'running', ended_at = null`);
  const w = await mcpAs(walkRun);
  const r = await call(w, "record_simulated_result", { project: "cuida", reached: true, note: "Pagó y vio el recibo", actor: ACTOR });
  assert.equal(r.__error, undefined, r.__raw);
  assert.deepEqual([r.simulated_user, r.reached], [userId, true]);
  // A second call replaces this run's result.
  assert.equal((await call(w, "record_simulated_result", { project: "cuida", reached: true, note: "Pagó y vio el recibo", actor: ACTOR })).__error, undefined);
  // A walk is never the verifier, though it runs on the verifier's seat.
  assert.equal((await records.callerOf(db, { identity: { runId: walkRun } })).kind, "worker");
  const ws = await call(w, "write_scenario", { project: "cuida", key: "CUI-30", behaviour_id: "00000000-0000-4000-8000-000000000001", steps: ["x"], check: "true", actor: ACTOR });
  assert.equal(ws.__error, "VERIFIER_ONLY", ws.__raw);
  // Any other caller: a tender run, a token with no run, an ended walk.
  for (const c of [await mcpAs(tenderRun), await mcpAs(null)]) {
    const x = await call(c, "record_simulated_result", { project: "cuida", reached: false, actor: ACTOR });
    assert.equal(x.__error, "SIMULATED_USER_ONLY", x.__raw);
  }
  await setRun(walkRun, `status = 'ok', ended_at = now()`);
  assert.equal((await call(w, "record_simulated_result", { project: "cuida", reached: false, actor: ACTOR })).__error, "SIMULATED_USER_ONLY");
  assert.equal(await count(`select count(*)::int as n from simulated_user_results where user_id = $1`, [userId]), 1);
  // The log names ids and the outcome only.
  const ev = (await q(`select payload from events where project_id = $1 and type = 'simulated_user.walked' order by id limit 1`, [pid]))[0]!;
  assert.deepEqual(ev.payload, { user_id: userId, reached: true });
});

test("the map shows the share that reach their goal per part, and the part's colour stays the behaviours' alone", async () => {
  const partOf = async () => (await productMap(db)).projects.find((p) => p.slug === "cuida")!.parts.find((p) => p.id === partId)!;
  const before = await partOf();
  assert.deepEqual(before.people, { reached: 1, total: 1 });
  // A second user of the part, who did not make it.
  const second = await http("POST", "/api/projects/cuida/simulated-users", { part_id: partId, goal: "Cambiar la tarjeta guardada", steps: ["Abrir el perfil"] });
  const seat = await agent("verifier-cuida");
  const run = (await q(`insert into agent_runs (agent_id, project_id, role, function, status, summary, task_key, queued_at, work_key, trigger, lane) values ($1, $2, 'qa', 'verifier', 'ok', 'walk', null, now(), $3, 'event', 'work') returning id`, [seat.id, pid, `simuser:${second.json.id}`]))[0]!.id;
  await q(`insert into simulated_user_results (project_id, user_id, run_id, reached) values ($1, $2, $3, false)`, [pid, second.json.id, run]);
  const after = await partOf();
  assert.deepEqual(after.people, { reached: 1, total: 2 });
  assert.equal(after.color, before.color, "the users' number never changes the colour");
  assert.equal(after.green, before.green);
  // Retired, a user leaves the count.
  assert.equal((await http("POST", `/api/projects/cuida/simulated-users/${second.json.id}/retire`)).status, 200);
  assert.deepEqual((await partOf()).people, { reached: 1, total: 1 });
  // The screen's route carries the number and never the walk's note.
  const res = await app.request("/api/screen/producto", { headers: owner() });
  const text = await res.text();
  assert.equal(res.status, 200);
  assert.ok(text.includes('"people":{"reached":1,"total":1}'), text.slice(0, 300));
  assert.ok(!text.includes("Pagó y vio el recibo"));
  // The latest walk is the one that counts (pure).
  const u = { id: "u", taskId: "p", goalId: null, state: "active" as const };
  const m = simulated.peopleByPart([u], [
    { userId: "u", reached: true, at: new Date(1) },
    { userId: "u", reached: false, at: new Date(2) },
  ]);
  assert.deepEqual(m.get("p"), { reached: 0, total: 1 });
});

test("migration 0093 runs twice, and its checks refuse a user with no part or two", async () => {
  const sql = readFileSync(path.join(ROOT, "drizzle", "migrations", "0093_simulated_users.sql"), "utf8");
  await raw.query(sql);
  await raw.query(sql);
  await assert.rejects(q(`insert into simulated_users (project_id, goal) values ($1, 'x')`, [pid]), /simulated_users_one_part_check/);
  const goal = (await q(`insert into goals (project_id, title) values ($1, 'Una meta') returning id`, [pid]))[0]!.id;
  await assert.rejects(q(`insert into simulated_users (project_id, task_id, goal_id, goal) values ($1, $2, $3, 'x')`, [pid, partId, goal]), /simulated_users_one_part_check/);
  await assert.rejects(q(`insert into simulated_users (project_id, task_id, goal) values ($1, $2, '')`, [pid, partId]), /simulated_users_goal_check/);
});
