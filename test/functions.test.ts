// PLA-I86-1 (fork PLA-I3-12): four functions instead of ten seats (docs/functions.md). Against the throwaway
// plania_test_<hash> database, with fake git, a fake Claude process and no network:
//   - the kit's four functions: prompt sets and tool allow-lists, every tool a registered one (or one El mundo brings,
//     listed below), none a tool the function must never have;
//   - settings.crew: owner-only, the screen switches it and the project's function seats are made in the same write;
//   - who takes the work on the four functions: the function that replaces the role, the tender for a cadence wake, the
//     verifier for the QA lane; no run of the ten roles is queued;
//   - check 2: a function's run is offered its allow-list and nothing else of Plania's tools, while the server keeps
//     serving every tool;
//   - check 3: the judge rule (judgeRefusal) and the QA lane, which ends with no verdict for a run it refuses;
//   - check 4: a project left on the ten roles, or switched back, picks the same seats and starts the same command line.
//   - the world's verifier writes on the four functions: admission queues the verifier seat (not QA) for the hidden
//     scenarios, the verifier writes them by its own token, and the worker holding the card, or any run holding it, is
//     refused every verifier write, its report never stored (fork "check 3", first half).
//   - check 1: the loop on the four functions (El bucle manda): an approved behaviour wants the verifier (not QA), its
//     scenario frees the worker (not Taller), an idea wants the planner (not the PO), a second verifier run proves the
//     behaviour, the worker delivers, and no run of the ten roles is queued or wanted from the behaviour to the delivery.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { after, before, test } from "node:test";
import type pg from "pg";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { resetTestDb, TEST_DATABASE_URL, useTestEnv } from "./helpers.js";

const ROOT = path.resolve(import.meta.dirname, "..");
// The repo's own kit: the four functions are data in it (kit/functions/).
process.env.PLANIA_KIT_DIR = path.join(ROOT, "kit");
useTestEnv();
process.env.PLANIA_EVENT_WAKES = "1";
process.env.PLANIA_PROMPTS_PROJECT = "obra";
const scratch = mkdtempSync(path.join(tmpdir(), "plania-functions-"));
const { makeDb } = await import("../src/db/client.js");
const { ensureTeam, ensureMember } = await import("../src/runner/team.js");
const { createMcpServer } = await import("../src/mcp/register.js");
const writes = await import("../src/mcp/writes.js");
const { setProject } = await import("../src/mcp/project.js");
const { webCtx } = await import("../src/mcp/tx.js");
const { serviceAgent, enqueueWake } = await import("../src/runner/events.js");
const { qaAgentOf, sweepQa, QA_WORDS } = await import("../src/runner/qa.js");
const { runSession, legacyRunSession } = await import("../src/runner/run-session.js");
const { roleOf, isFunctionSeat, RUNNER_ROLES } = await import("../src/runner/limits.js");
const { defaultSkills } = await import("../src/runner/kit.js");
const { sealedKindOf } = await import("../src/runner/sealed.js");
const { judgeRefusal, judgesAsVerifier } = await import("../src/runner/judge.js");
const { seatForRole } = await import("../src/runner/function-seats.js");
const fns = await import("../src/runner/functions.js");
const runner = await import("../src/runner/runner.js");
const { wakeAgent } = await import("../src/jobs/heartbeat.js");
const { claudeArgs, userPrompt } = runner;

type Json = Record<string, any>;
const ACTOR = { agent: "test", session_id: "functions-test" };
const LEGACY = ["po-obra", "research-obra", "artist-obra", "taller-obra", "qa-obra"];
const VERIFIER_TOOLS = ["write_scenario", "record_scenario_result", "record_clip", "record_walk_replay", "repair_walk_step"];
// Tools that land, publish, change who works or what the owner decides: no function gets one.
const NEVER = ["set_project", "set_env", "set_agent", "assign", "wake_agent", "create_company_project", "answer", "answer_delegated", "answer_consulta", "propose_seat", "waive_check", "batch"];
// PLA-I86-1: the verifier's clip and walk tools come with El Probador's clips and the owner's walks (PLA-I84's later
// steps). Until that code is on this branch the allow-list names them and offeredTools leaves them out; once it lands,
// this set empties and every allow-listed tool must be registered. The rest of the world's tools are registered now.
const AWAITING_WORLD = new Set(["record_clip", "record_walk_replay", "repair_walk_step"]);

let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
let pid: string;
let allTools: string[];
const clients: Client[] = [];

const project = async (): Promise<Json> => (await raw.query(`select * from projects where id = $1`, [pid])).rows[0];
const projectRef = async () => {
  const p = await project();
  return { id: p.id as string, slug: p.slug as string, title: p.title as string, settings: p.settings, version: p.version as number };
};
const agentBySlug = async (slug: string) => (await db.query.agents.findFirst({ where: (a, { eq }) => eq(a.slug, slug) }))!;
const seatSlugs = async (): Promise<string[]> =>
  (await raw.query(`select slug from agents where project_id = $1 and role_template in ('planner','worker','verifier','tender') order by slug`, [pid])).rows.map((r) => r.slug);
const runOf = async (id: string): Promise<Json> => (await raw.query(`select r.*, a.slug as agent_slug from agent_runs r join agents a on a.id = r.agent_id where r.id = $1`, [id])).rows[0];
const endRuns = () => raw.query(`update agent_runs set status = 'ok', ended_at = now() where status in ('queued','starting','running')`);

async function mcpAs(runId: string | null): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const identity = runId ? { tokenId: "00000000-0000-4000-8000-00000000000b", agent: "test", machine: "test-mac", scopes: ["read", "write"] as never, runId } : undefined;
  await createMcpServer(db, { identity: identity as never, scopes: ["read", "write"] as never }).connect(serverSide);
  const c = new Client({ name: "test", version: "0" });
  await c.connect(clientSide);
  clients.push(c);
  return c;
}

before(async () => {
  raw = await resetTestDb();
  ({ db, close: closeDb } = makeDb());
  allTools = await fns.planiaToolNames();
  // Only this file's project runs: the seeded ones are paused, and no other runner agent is live.
  await raw.query(`update projects set runs_paused = true`);
  await raw.query(`update agents set status = 'retired' where adapter = 'claude_code'`);
  pid = (await raw.query(`insert into projects (slug, title, key_prefix, runs_paused) values ('obra', 'Obra', 'OBR', false) returning id`)).rows[0].id;
  for (const t of ["Product owner", "Taller", "Research", "Artist", "QA"]) {
    await raw.query(`insert into docs (project_id, title, markdown, actor) values ($1, $2, $3, $4)`, [pid, `Prompt: ${t}`, `# ${t}\nNever main.`, JSON.stringify(ACTOR)]);
  }
  await raw.query(`insert into goals (project_id, title, why) values ($1, 'Reservas en línea', '')`, [pid]);
  await raw.query(`insert into runner_settings (id) values (1) on conflict do nothing`);
  await raw.query(`update runner_settings set company_paused = false, cooldown_minutes = 0, max_concurrent = 4, guard_override = true`);
  await raw.query(`delete from plan_readings`);
  await raw.query(`insert into plan_readings (at, source, status, five_hour_pct, seven_day_pct, five_hour_resets_at) values (now(), 'stream', 'allowed', 5, 5, now() + interval '3 hours')`);
  // The ten roles' team, as every project has it today.
  const proj = { id: pid, slug: "obra", title: "Obra" };
  await ensureTeam(db, proj);
  await ensureMember(db, proj, "qa");
  mkdirSync(path.join(scratch, "repo"), { recursive: true });
  await raw.query(`update projects set settings = jsonb_build_object('local', jsonb_build_object('repo_path', $2::text)) where id = $1`, [pid, path.join(scratch, "repo")]);
});

after(async () => {
  await runner.waitForAllRuns();
  for (const c of clients) await c.close().catch(() => undefined);
  await closeDb();
  await raw.end();
  rmSync(scratch, { recursive: true, force: true });
});

// ---- The kit

test("I86-1: the tool list is read from the server with no database at all", async () => {
  // createMcpServer reads nothing while registering (personalize reads only the owner's name), so a run can be told
  // its tools before it starts. A throwing db proves it: any query would fail the listing.
  const poisoned = new Proxy({}, { get: () => { throw new Error("no database while registering"); } });
  const server = createMcpServer(poisoned as never);
  const client = new Client({ name: "t", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const names = (await client.listTools()).tools.map((t) => t.name);
  await client.close();
  assert.deepEqual([...names].sort(), [...allTools].sort());
  assert.ok(allTools.length > 50, `${allTools.length} tools`);
});

test("I86-1: the kit defines the four functions: a prompt each, a short allow-list of tools, and nothing they must never have", () => {
  const defs = fns.functionDefs();
  assert.deepEqual(Object.keys(defs).sort(), [...fns.FUNCTION_NAMES].sort());
  const skills = new Set(readdirSync(path.join(ROOT, "kit", "skills")));
  const replaced = new Map<string, string>();
  for (const name of fns.FUNCTION_NAMES) {
    const d = defs[name]!;
    assert.ok((RUNNER_ROLES as readonly string[]).includes(d.runs_as), `${name} runs as a runner role`);
    for (const r of d.replaces) {
      assert.ok((RUNNER_ROLES as readonly string[]).includes(r), `${name} replaces ${r}, a runner role`);
      assert.equal(replaced.get(r), undefined, `${r} is replaced by one function only`);
      replaced.set(r, name);
    }
    for (const s of d.skills) assert.ok(skills.has(s), `${name}: the skill ${s} is in kit/skills`);
    assert.ok(d.tools.length >= 6 && d.tools.length <= 11, `${name}: about eight tools (${d.tools.length})`);
    for (const t of d.tools) assert.ok(allTools.includes(t) || AWAITING_WORLD.has(t), `${name}: ${t} is a tool the server registers`);
    for (const t of NEVER) assert.ok(!d.tools.includes(t), `${name} never gets ${t}`);
    assert.deepEqual(defaultSkills(name), d.skills, `${name}: its default skills come from functions.json`);
    // The prompt names no Plania tool its run is not offered.
    const prompt = fns.functionPrompt(name)!;
    assert.ok(prompt.markdown.startsWith(`# Function: ${d.title}`), `${name}: the prompt starts with its title`);
    assert.match(prompt.version, /^git:[0-9a-f]{12}$/);
    for (const [, word] of prompt.markdown.matchAll(/`([a-z_]+)`/g)) {
      if (allTools.includes(word!) || AWAITING_WORLD.has(word!)) assert.ok(d.tools.includes(word!), `${name}'s prompt names ${word}, which is not on its allow-list`);
    }
  }
  // Every role but Asistente (the company's own) has a function that takes its work.
  assert.deepEqual(RUNNER_ROLES.filter((r) => !replaced.has(r)), ["asistente"]);
  // The planner never codes or opens a pull request; the worker never gets the verifier's tools; the verifier never builds.
  for (const t of ["open_pr", "finish", "open_world", "close_world", "add_result", ...VERIFIER_TOOLS]) assert.ok(!defs.planner!.tools.includes(t), `planner: ${t}`);
  for (const t of VERIFIER_TOOLS) assert.ok(!defs.worker!.tools.includes(t), `worker: ${t}`);
  for (const t of ["open_pr", "finish", "start", "claim", "add_result"]) assert.ok(!defs.verifier!.tools.includes(t), `verifier: ${t}`);
  // PR #21's tender: no create_task yet (step 19 adds it).
  // PLA-I86-8: the tender proposes documents' corrections and tidy-ups as ordinary tickets (create_task), never more.
  for (const t of ["open_pr", "finish", "start", "claim", ...VERIFIER_TOOLS]) assert.ok(!defs.tender!.tools.includes(t), `tender: ${t}`);
  assert.ok(defs.tender!.tools.includes("create_task"), "tender: create_task, for its proposals");
  // PLA-I86-1 (00-macbook M3): the verifier's own result is a note beside the result Plania measures, never the proof.
  assert.match(fns.functionPrompt("verifier")!.markdown, /Plania measures the proof, not you/);
  assert.match(fns.functionPrompt("verifier")!.markdown, /a note beside Plania's own result, never the proof/);
});

test("I86-1: offeredTools: the allow-list is offered, every other registered tool is named disallowed, nothing is lost", () => {
  for (const name of fns.FUNCTION_NAMES) {
    const def = fns.functionDefs()[name]!;
    const o = fns.offeredTools(def, allTools);
    assert.deepEqual(o.allowed.map((t) => t.replace(fns.PLANIA_TOOL_PREFIX, "")).sort(), def.tools.filter((t) => allTools.includes(t)).sort());
    assert.equal(o.allowed.length + o.disallowed.length, allTools.length);
    assert.ok(o.allowed.every((t) => !o.disallowed.includes(t)));
  }
  assert.deepEqual(fns.offeredTools({ tools: ["get_task", "not_a_tool"] }, ["get_task", "start"]), { allowed: ["mcp__plania__get_task"], disallowed: ["mcp__plania__start"] });
  // The flags go on the command line only when given: a run of the ten roles carries none.
  const base = { prompt: "p", settingsPath: "/s", mcpConfigPath: "/m", systemPromptPath: null, maxTurns: 5, resume: null };
  const plain = claudeArgs(base as never);
  assert.equal(plain.includes("--allowedTools"), false);
  assert.equal(plain.includes("--disallowedTools"), false);
  const fn = claudeArgs({ ...base, allowedTools: ["mcp__plania__get_task"], disallowedTools: ["mcp__plania__start", "mcp__plania__set_task"] } as never);
  assert.equal(fn[fn.indexOf("--allowedTools") + 1], "mcp__plania__get_task");
  assert.equal(fn[fn.indexOf("--disallowedTools") + 1], "mcp__plania__start,mcp__plania__set_task");
});

test("I86-1: a function's prompt leaves out the lines naming tools it is not offered", () => {
  const input = { agent: "Verifier Obra", role: "qa", project: { slug: "obra", title: "Obra", startBranch: "sandbox" }, goal: null, task: { key: "OBR-9", title: "x" }, workspace: null, sessionId: "run-0123456789abcdef" };
  const plain = userPrompt(input as never);
  assert.match(plain, /thread_post/);
  assert.match(plain, /open the ticket with start/);
  for (const fn of ["verifier", "tender"]) {
    const p = userPrompt({ ...input, fn } as never);
    assert.doesNotMatch(p, /thread_post/);
    assert.match(p, /never call start or claim on it/);
  }
  const worker = userPrompt({ ...input, role: "taller", fn: "worker" } as never);
  assert.doesNotMatch(worker, /thread_post/);
  assert.match(worker, /open the ticket with start/);
  assert.match(userPrompt({ ...input, task: null, fn: "planner" } as never), /the next step your function owns/);
});

// ---- Check 4 first: on the ten roles, before any switch

test("I86-1 check 4: a project on the ten roles picks its role seats, and no function seat exists", async () => {
  const p = await projectRef();
  assert.equal(fns.crewOf(p.settings), "roles");
  assert.deepEqual(await seatSlugs(), []);
  assert.equal((await serviceAgent(db, "taller", p))!.slug, "taller-obra");
  assert.equal((await serviceAgent(db, "qa", p))!.slug, "qa-obra");
  assert.equal((await serviceAgent(db, "product-owner", p))!.slug, "po-obra");
  const out = (await enqueueWake(db, { agent: await agentBySlug("taller-obra"), project: p, taskKey: null, reason: "by hand", trigger: "owner" })) as Json;
  assert.equal(out.kind, "queued", JSON.stringify(out));
  const run = await runOf(out.runId);
  assert.equal(run.agent_slug, "taller-obra");
  assert.equal(run.function, null);
  assert.equal(run.role, "taller");
  await endRuns();
});

// ---- The setting

test("I86-1: settings.crew is the owner's: an agent is refused, a bad value is refused, the screen switches it and the seats appear once", async () => {
  const v = (await projectRef()).version;
  const refused = (e: unknown) => (e as Json).code === "INVALID_FILTER";
  await assert.rejects(setProject(db, { project: "obra", version: v, settings: { crew: "functions" } }, { actor: ACTOR }), refused);
  await assert.rejects(setProject(db, { project: "obra", version: v, settings: { crew: null } }, { actor: ACTOR }), refused);
  await assert.rejects(setProject(db, { project: "obra", version: v, settings: { crew: "four" } }, webCtx), refused);
  assert.equal((await projectRef()).version, v, "nothing written");
  await setProject(db, { project: "obra", version: v, settings: { crew: "functions" } }, webCtx);
  const p = await projectRef();
  assert.equal(p.settings.crew, "functions");
  assert.deepEqual(await seatSlugs(), ["planner-obra", "tender-obra", "verifier-obra", "worker-obra"]);
  for (const slug of await seatSlugs()) {
    const a = await agentBySlug(slug);
    assert.equal(a.adapter, "claude_code");
    assert.equal(a.heartbeatMinutes, null, "no cadence of its own");
    assert.equal(a.projectId, pid);
    assert.equal(roleOf(a), fns.functionDefs()[a.roleTemplate as "planner"]!.runs_as);
    assert.equal(isFunctionSeat(a), true);
  }
  // The same switch again makes nothing new.
  await setProject(db, { project: "obra", version: p.version, settings: { crew: "functions", auto_done: true } }, webCtx);
  assert.equal((await seatSlugs()).length, 4);
  // The screen's Avanzado route takes it as a select, and a bad value there is refused too.
  const { AVANZADO } = await import("../src/api/settings-avanzado.js");
  assert.deepEqual(AVANZADO.crew, { key: "crew", editor: "select", options: ["roles", "functions"] });
});

test("I86-1: Equipo on the four functions reads only the function seats, by their function's name, each under the owner; on the ten roles it reads as before", async () => {
  const { projectRead } = await import("../src/api/company-org.js");
  const p0 = await projectRef();
  assert.equal(p0.settings.crew, "functions");
  const on = (await projectRead(db, "obra")).team.map((m) => [m.agent, m.template, m.puesto, m.reports_to]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  assert.deepEqual(on, [
    ["planner-obra", "planner", "Planificador", null],
    ["tender-obra", "tender", "Cuidador", null],
    ["verifier-obra", "verifier", "Verificador", null],
    ["worker-obra", "worker", "Constructor", null],
  ]);
  // Back on the ten roles: every seat the project has, as before, and a function seat keeps no function name.
  await setProject(db, { project: "obra", version: p0.version, settings: { crew: "roles" } }, webCtx);
  const off = (await projectRead(db, "obra")).team;
  for (const slug of LEGACY) assert.ok(off.some((m) => m.agent === slug), slug);
  assert.ok(off.filter((m) => m.template && ["planner", "worker", "verifier", "tender"].includes(m.template)).every((m) => m.puesto === null));
  await setProject(db, { project: "obra", version: (await projectRef()).version, settings: { crew: "functions" } }, webCtx);
});

test("I86-1: a seat slug held by another project's row leaves the work on the role seat", async () => {
  const { seatIn } = await import("../src/runner/function-seats.js");
  const other = (await raw.query(`select id, slug, title from projects where slug = 'micasa'`)).rows[0];
  await raw.query(`insert into agents (slug, name, role, kind, adapter, status) values ('worker-micasa', 'Someone', 'engineer', 'bot', 'none', 'idle')`);
  assert.equal(await seatIn(db, { id: other.id, slug: other.slug, title: other.title }, "worker"), null);
  await raw.query(`delete from agents where slug = 'worker-micasa'`);
});

// ---- Who takes the work on the four functions

test("I86-1: on the four functions each role's work goes to the function that replaces it; Asistente keeps its seat", async () => {
  const p = await projectRef();
  assert.equal((await serviceAgent(db, "taller", p))!.slug, "worker-obra");
  assert.equal((await serviceAgent(db, "product-owner", p))!.slug, "planner-obra");
  assert.equal((await serviceAgent(db, "research", p))!.slug, "planner-obra");
  assert.equal((await serviceAgent(db, "artist", p))!.slug, "planner-obra");
  assert.equal((await serviceAgent(db, "qa", p))!.slug, "verifier-obra");
  assert.equal((await qaAgentOf(db, (await raw.query(`select * from projects where id = $1`, [pid])).rows[0] as never)) === null, false);
  assert.equal((await qaAgentOf(db, (await db.query.projects.findFirst({ where: (x, { eq }) => eq(x.id, pid) }))!))!.slug, "verifier-obra", "the review lane's run is the verifier's");
  // The pure picker, from the rows given: a function seat is never picked on the ten roles, a role seat never on the four.
  const rows = await db.query.agents.findMany({ where: (a, { eq }) => eq(a.projectId, pid) });
  assert.equal(seatForRole(rows, "taller", { id: pid, settings: { crew: "functions" } })!.slug, "worker-obra");
  assert.equal(seatForRole(rows, "taller", { id: pid, settings: {} })!.slug, "taller-obra");
  assert.equal(seatForRole(rows, "asistente", { id: pid, settings: { crew: "functions" } }), null);
});

test("I86-1: work queued for the ten roles' seats goes to the functions; a cadence wake goes to the tender; no run of the ten roles", async () => {
  await endRuns();
  await raw.query(`delete from agent_runs where project_id = $1`, [pid]);
  const p = await projectRef();
  const want: Record<string, [string, string, string]> = {
    "po-obra": ["planner-obra", "planner", "product-owner"],
    "research-obra": ["planner-obra", "planner", "product-owner"],
    "artist-obra": ["planner-obra", "planner", "product-owner"],
    "taller-obra": ["worker-obra", "worker", "taller"],
    "qa-obra": ["verifier-obra", "verifier", "qa"],
  };
  for (const [legacy, [slug, fn, role]] of Object.entries(want)) {
    const out = (await enqueueWake(db, { agent: await agentBySlug(legacy), project: p, taskKey: null, reason: "by hand", trigger: "owner" })) as Json;
    assert.equal(out.kind, "queued", `${legacy}: ${JSON.stringify(out)}`);
    const run = await runOf(out.runId);
    assert.deepEqual([run.agent_slug, run.function, run.role], [slug, fn, role], legacy);
    await endRuns();
  }
  // A seat's scheduled wake is upkeep: it goes to the tender, not to the function that replaces the seat's role.
  const kept = (await enqueueWake(db, { agent: await agentBySlug("taller-obra"), project: p, taskKey: null, reason: "cadence", trigger: "cadence" })) as Json;
  assert.equal(kept.kind, "queued", JSON.stringify(kept));
  const upkeep = await runOf(kept.runId);
  assert.deepEqual([upkeep.agent_slug, upkeep.function, upkeep.role], ["tender-obra", "tender", "product-owner"]);
  // Two wakes for the same work coalesce on the function seat (the retry inside insertRun keeps the redirected seat).
  const again = (await enqueueWake(db, { agent: await agentBySlug("po-obra"), project: p, taskKey: null, reason: "cadence again", trigger: "cadence" })) as Json;
  assert.equal(again.kind, "none");
  assert.equal(again.existingRunId, kept.runId);
  await endRuns();
  const legacyIds = new Set((await raw.query(`select id from agents where slug = any($1)`, [LEGACY])).rows.map((r) => r.id));
  const runs = (await raw.query(`select * from agent_runs where project_id = $1`, [pid])).rows;
  assert.ok(runs.length >= 6, `${runs.length} runs`);
  for (const r of runs) {
    assert.ok(fns.isFunctionName(r.function), `run ${r.id} plays a function`);
    assert.ok(!legacyIds.has(r.agent_id), `run ${r.id} is not of a seat of the ten roles`);
  }
});

// ---- Check 3: who may judge

test("I86-1 check 3: a worker never judges, the run holding the card never judges, the ten roles' QA judges as before", () => {
  const worker = "11111111-2222-4333-8444-555555555555";
  const verifier = "99999999-8888-4777-8666-555555555555";
  const card = { owner: { agent: "worker-obra", session_id: runSession(worker) } };
  assert.equal(judgesAsVerifier({ role: "qa", function: null }), true);
  assert.equal(judgesAsVerifier({ role: "qa", function: "worker" }), false);
  assert.equal(judgesAsVerifier({ role: "taller", function: null }), false);
  assert.equal(judgeRefusal({ id: worker, role: "taller", function: "worker" }, card as never), "not_verifier");
  assert.equal(judgeRefusal({ id: worker, role: "qa", function: "worker" }, card as never), "not_verifier", "a worker never judges, whatever its role");
  assert.equal(judgeRefusal({ id: worker, role: "qa", function: "verifier" }, card as never), "built_by_this_run");
  assert.equal(judgeRefusal({ id: verifier, role: "qa", function: "verifier" }, card as never), null);
  assert.equal(judgeRefusal({ id: verifier, role: "qa", function: null }, card as never), null, "the ten roles' QA judges as before");
  assert.equal(judgeRefusal({ id: verifier, role: "qa", function: null }, { owner: null } as never), null);
  // A claim taken under the older 8-hex session of the same run is caught too (stricter than the fork).
  assert.equal(judgeRefusal({ id: worker, role: "qa", function: "verifier" }, { owner: { agent: "x", session_id: legacyRunSession(worker) } } as never), "built_by_this_run");
});

test("I86-1 check 3: the QA lane ends with no verdict for a run the judge rule refuses", async () => {
  const p = (await db.query.projects.findFirst({ where: (x, { eq }) => eq(x.id, pid) }))!;
  const workerSeat = await agentBySlug("worker-obra");
  const verifierSeat = await agentBySlug("verifier-obra");
  const lane = async (key: string, run: { agentId: string; role: string; fn: string | null }, holder: (runId: string) => string | null) => {
    const r = (await raw.query(`insert into agent_runs (agent_id, project_id, role, function, status, task_key, work_key, queued_at, started_at, ended_at) values ($1, $2, $3, $4, 'ok', $5, $6, now(), now(), now()) returning id`, [run.agentId, pid, run.role, run.fn, key, `task:${key}`])).rows[0].id as string;
    const h = holder(r);
    const t = (await raw.query(`insert into tasks (project_id, key, title, kind, status, work_type, owner, lease_until) values ($1, $2, 'Una entrega', 'ticket', 'In review', 'code', $3, $4) returning id`, [pid, key, h ? JSON.stringify({ agent: "x", session_id: h }) : null, h ? new Date(Date.now() + 3_600_000) : null])).rows[0].id as string;
    return (await raw.query(`insert into qa_lanes (project_id, task_id, task_key, status, run_id) values ($1, $2, $3, 'reviewing', $4) returning id`, [pid, t, key, r])).rows[0].id as string;
  };
  // A worker's run brought a "review": it is not a verifier.
  const byWorker = await lane("OBR-31", { agentId: workerSeat.id, role: "qa", fn: "worker" }, () => null);
  // A verifier's run that holds the card it reviews.
  const byHolder = await lane("OBR-32", { agentId: verifierSeat.id, role: "qa", fn: "verifier" }, (id) => runSession(id));
  await sweepQa(db, new Date(), { env: { HOME: scratch, PATH: "/usr/bin:/bin" } as never, appEnv: () => new Map<string, string>(), readLog: () => "" } as never);
  for (const id of [byWorker, byHolder]) {
    const l = (await raw.query(`select status, hold from qa_lanes where id = $1`, [id])).rows[0];
    assert.equal(l.status, "error");
    assert.equal(l.hold, QA_WORDS.es.notJudge);
  }
  assert.ok(QA_WORDS.en.notJudge.length > 20);
  await raw.query(`delete from qa_lanes where project_id = $1`, [pid]);
  await raw.query(`delete from tasks where project_id = $1 and key in ('OBR-31', 'OBR-32')`, [pid]);
  assert.equal(p.slug, "obra");
});

// ---- Check 2: what a run is offered

type Spawned = { args: string[]; child: FakeChild };
class FakeChild extends EventEmitter {
  pid: number;
  stdout = new PassThrough();
  stderr = new PassThrough();
  constructor(pid: number) {
    super();
    this.pid = pid;
  }
  finish(): void {
    this.stdout.write(`${JSON.stringify({ type: "result", subtype: "success", is_error: false, num_turns: 1, session_id: "sess-fn", result: "OK", modelUsage: {} })}\n`);
    this.stdout.end();
    setImmediate(() => this.emit("exit", 0, null));
  }
}
const ok = { code: 0, stdout: "", stderr: "" };
function runnerDeps() {
  const spawned: Spawned[] = [];
  let n = 50_000;
  const deps = {
    env: { HOME: scratch, PATH: "/usr/bin:/bin", PLANIA_RUNNER_TOKEN: "runner-token", PLANIA_PROMPTS_PROJECT: "obra", CLAUDE_CODE_BIN: "/fake/bin/claude", PLANIA_EVENT_WAKES: "1", PLANIA_LOOP: "off", PLANIA_KIT_DIR: path.join(ROOT, "kit") } as NodeJS.ProcessEnv,
    logDir: path.join(scratch, "logs"),
    tmpDir: path.join(scratch, "tmp"),
    worktreeRoot: path.join(scratch, "wt"),
    graceMs: 10,
    liveFlushMs: 0,
    footprints: false,
    git: async (args: string[]) => {
      if (args[0] === "worktree" && args[1] === "add") mkdirSync(args.find((a) => a.startsWith(path.join(scratch, "wt")))!, { recursive: true });
      if (args[0] === "rev-parse" && args[1] === "--verify") return { code: 1, stdout: "", stderr: "" };
      return ok;
    },
    spawn: (_command: string, args: string[]) => {
      n += 1;
      const child = new FakeChild(n);
      spawned.push({ args, child });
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
const flag = (args: string[], name: string): string[] | null => (args.includes(name) ? args[args.indexOf(name) + 1]!.split(",") : null);

test("I86-1 check 2: each function's run is offered exactly its allow-list; every other Plania tool is named disallowed", async () => {
  await writes.createTask(db, { project: "obra", key: "OBR-40", title: "Sin comportamientos", scope: "s", checks: ["c"], status: "Ready" } as never, webCtx);
  for (const [fn, key] of [["worker", "OBR-40"], ["planner", "OBR-40"], ["verifier", "OBR-40"], ["tender", undefined]] as const) {
    await raw.query(`update tasks set status = 'Ready', work_type = 'code', owner = null, lease_until = null where project_id = $1 and key = 'OBR-40'`, [pid]);
    await endRuns();
    runner.resetRunnerForTests();
    const { deps, spawned } = runnerDeps();
    const res = await wakeAgent(db, { agent: `${fn}-obra`, taskKey: key, now: new Date(), trigger: "owner" }, { runner: deps as never });
    await runner.waitForAllRuns();
    assert.equal(spawned.length, 1, `${fn}: one run started (${JSON.stringify(res)})`);
    const { args } = spawned[0]!;
    const def = fns.functionDefs()[fn]!;
    const offered = def.tools.filter((t) => allTools.includes(t));
    assert.deepEqual(flag(args, "--allowedTools")!.sort(), offered.map((t) => `mcp__plania__${t}`).sort(), `${fn}: offered its allow-list`);
    const off = flag(args, "--disallowedTools")!;
    assert.deepEqual([...off, ...flag(args, "--allowedTools")!].sort(), allTools.map((t) => `mcp__plania__${t}`).sort(), `${fn}: every other tool named disallowed`);
    // Its prompt and skills come from the kit's function, not the role it runs as.
    const promptFile = args.includes("--append-system-prompt-file") ? args[args.indexOf("--append-system-prompt-file") + 1]! : null;
    assert.ok(!promptFile || !existsSync(promptFile) || readFileSync(promptFile, "utf8").includes(`# Function: ${def.title}`));
    const run = (await raw.query(`select * from agent_runs where project_id = $1 order by queued_at desc limit 1`, [pid])).rows[0];
    assert.equal(run.function, fn);
    assert.equal(run.prompt_version, fns.functionPrompt(fn)!.version);
    assert.deepEqual((run.skills as string[]).map((s) => s.split("@")[0]), def.skills, `${fn}: the function's skills`);
  }
  // The server serves every tool to a function's run all the same: a worker's run may still call a tool off its list.
  const anyWorkerRun = (await raw.query(`select id from agent_runs where project_id = $1 and function = 'worker' limit 1`, [pid])).rows[0].id;
  const listed = (await (await mcpAs(anyWorkerRun)).listTools()).tools.map((t) => t.name).sort();
  const plain = (await (await mcpAs(null)).listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(listed, plain, "a function's run is served the same tool list as any connection with its scopes");
  for (const t of ["set_task", "create_task", "add_result"]) assert.ok(listed.includes(t), `the server still serves ${t} to a worker's run`);
});

test("I86-1: sealed runs: a verifier seat seals as a verifier, the other functions as workers, whatever role they run as", async () => {
  const all = { sealed: { runs: "all" as const } };
  const verifiers = { sealed: { runs: "verifiers" as const } };
  const run = (role: string, fn: string | null) => ({ role, fn, consulta: false, trial: false });
  assert.equal(sealedKindOf(all, run(roleOf(await agentBySlug("worker-obra"))!, "worker")), "worker");
  assert.equal(sealedKindOf(all, run(roleOf(await agentBySlug("verifier-obra"))!, "verifier")), "verifier");
  assert.equal(sealedKindOf(all, run("product-owner", "planner")), "worker");
  assert.equal(sealedKindOf(all, run("product-owner", "tender")), "worker");
  assert.equal(sealedKindOf(verifiers, run("taller", "worker")), null);
  assert.equal(sealedKindOf(verifiers, run("qa", "verifier")), "verifier");
  // A worker seat whose role were qa still never reads the scenarios.
  assert.equal(sealedKindOf(all, run("qa", "worker")), "worker");
  // The ten roles, as before.
  assert.equal(sealedKindOf(verifiers, run("qa", null)), "verifier");
  assert.equal(sealedKindOf(verifiers, run("taller", null)), null);
});

// ---- Check 4: switching back

test("I86-1 check 4: switched back to the ten roles, the role seats take the work again and a run has no tool flags", async () => {
  await setProject(db, { project: "obra", version: (await projectRef()).version, settings: { crew: null } }, webCtx);
  const p = await projectRef();
  assert.equal(fns.crewOf(p.settings), "roles");
  assert.equal((await seatSlugs()).length, 4, "the function seats stay, unused");
  assert.equal((await serviceAgent(db, "taller", p))!.slug, "taller-obra");
  assert.equal((await serviceAgent(db, "qa", p))!.slug, "qa-obra");
  // The PO pickers find the PO, never the planner whose slug sorts first.
  assert.equal((await serviceAgent(db, "product-owner", p))!.slug, "po-obra");
  const { projectPo } = await import("../src/api/company-actions.js");
  assert.equal((await projectPo(db, p))!.slug, "po-obra");
  const { poFor } = await import("../src/brief/plan.js");
  assert.equal((await poFor(db, p))!.slug, "po-obra");
  // The loop reads the function seats as function seats and never wants one on the ten roles.
  const { loadLoopState } = await import("../src/runner/loop/state.js");
  const { desired, serviceAgentOf } = await import("../src/runner/loop/model.js");
  const state = await loadLoopState(db, new Date());
  const fnSeats = new Set(state.agents.filter((a) => a.fn).map((a) => a.slug));
  for (const s of await seatSlugs()) assert.ok(fnSeats.has(s), `${s} is read as a function seat`);
  assert.equal(serviceAgentOf(state, "product-owner", pid)!.slug, "po-obra");
  assert.equal(serviceAgentOf(state, "taller", pid)!.slug, "taller-obra");
  const fnIds = new Set(state.agents.filter((a) => a.fn).map((a) => a.id));
  assert.ok(desired(state).every((w) => !fnIds.has(w.agentId)), "no function seat is wanted on the ten roles");
  // Work queued for a role seat stays on it, with no function.
  await endRuns();
  const out = (await enqueueWake(db, { agent: await agentBySlug("po-obra"), project: p, taskKey: null, reason: "by hand", trigger: "owner" })) as Json;
  assert.equal(out.kind, "queued", JSON.stringify(out));
  const queued = await runOf(out.runId);
  assert.deepEqual([queued.agent_slug, queued.function], ["po-obra", null]);
  const cad = (await enqueueWake(db, { agent: await agentBySlug("taller-obra"), project: p, taskKey: null, reason: "cadence", trigger: "cadence" })) as Json;
  assert.equal((await runOf(cad.runId)).agent_slug, "taller-obra", "a cadence wake stays on its seat");
  await endRuns();
  // A run of the ten roles starts the same command line as before: no tool flags, the role's prompt doc.
  await raw.query(`update tasks set status = 'Ready', owner = null, lease_until = null where project_id = $1 and key = 'OBR-40'`, [pid]);
  runner.resetRunnerForTests();
  const { deps, spawned } = runnerDeps();
  const res = await wakeAgent(db, { agent: "taller-obra", taskKey: "OBR-40", now: new Date(), trigger: "owner" }, { runner: deps as never });
  await runner.waitForAllRuns();
  assert.equal(spawned.length, 1, JSON.stringify(res));
  assert.equal(spawned[0]!.args.includes("--allowedTools"), false);
  assert.equal(spawned[0]!.args.includes("--disallowedTools"), false);
  const run = (await raw.query(`select r.* from agent_runs r join agents a on a.id = r.agent_id where a.slug = 'taller-obra' and r.task_key = 'OBR-40' order by r.queued_at desc limit 1`)).rows[0];
  assert.equal(run.function, null);
  assert.match(run.prompt_version ?? "", /^\d+:/, "the role's prompt doc, as before");
});

test("I86-1: migration 0083 runs a second time with no error and keeps the four names", async () => {
  const sql = readFileSync(path.join(ROOT, "drizzle", "migrations", "0083_agent_run_function.sql"), "utf8");
  await raw.query(sql);
  await raw.query(sql);
  const agent = (await agentBySlug("taller-obra")).id;
  await assert.rejects(raw.query(`insert into agent_runs (agent_id, project_id, role, function, status, work_key) values ($1, $2, 'taller', 'builder', 'ok', 'general')`, [agent, pid]), /agent_runs_function_check/);
  assert.ok(TEST_DATABASE_URL.includes("plania_test_"), "never the plania database");
});

// ---- The world's verifier writes on the four functions (PLA-I86-1 hooks; El mundo, PLA-I84)

async function call(c: Client, name: string, args: Json): Promise<Json> {
  const r = (await c.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
  const text = r.content[0]!.text;
  let data: Json;
  try {
    data = JSON.parse(text);
  } catch {
    return { __error: "INVALID_INPUT", __raw: text };
  }
  return r.isError ? { __error: data.error, __raw: text, ...data } : data;
}

test("I86-1 world: admission queues the verifier seat (not QA) for the hidden scenarios; the verifier writes them by its own token", async () => {
  await endRuns();
  await raw.query(`delete from agent_runs where project_id = $1`, [pid]);
  const p0 = await projectRef();
  await setProject(db, { project: "obra", version: p0.version, settings: { crew: "functions", sealed: { runs: "all" }, world: { on: true } } }, webCtx);
  // In Backlog until its behaviour is approved: a Ready ticket with none would wake the worker at once (the loop).
  const made = (await writes.createTask(db, { project: "obra", key: "OBR-90", title: "Reservar una mesa", scope: "s", checks: ["c"] } as never, webCtx)) as Json;
  const key = (made.key ?? "OBR-90") as string;
  const tid = (await raw.query(`select id from tasks where project_id = $1 and key = $2`, [pid, key])).rows[0].id as string;
  await raw.query(`insert into behaviours (project_id, task_id, text, state, recorded_by) values ($1, $2, 'Cuando yo reservo una mesa, veo la confirmación con mi nombre', 'approved', '{}')`, [pid, tid]);
  await raw.query(`update tasks set status = 'Ready', status_changed_at = now() where id = $1`, [tid]);

  const { worldHolds } = await import("../src/world/admission.js");
  const proj = (await db.query.projects.findFirst({ where: (x, { eq }) => eq(x.id, pid) }))!;
  assert.equal(await worldHolds(db, proj, { lane: "work", taskKey: key, trigger: "event", role: "taller" }), true, "the build waits for the scenarios");
  const v = (await raw.query(`select r.*, a.slug as agent_slug from agent_runs r join agents a on a.id = r.agent_id where r.project_id = $1 and r.task_key = $2`, [pid, key])).rows;
  assert.deepEqual(v.map((r) => [r.agent_slug, r.function, r.role]), [["verifier-obra", "verifier", "qa"]]);
  const verifierRun = v[0].id as string;
  await raw.query(`update agent_runs set status = 'running', started_at = now() where id = $1`, [verifierRun]);
  const verifier = await mcpAs(verifierRun);
  const b = (await call(verifier, "list_behaviours", { project: "obra", key })).behaviours[0] as Json;
  const written = await call(verifier, "write_scenario", { project: "obra", key, behaviour_id: b.id, steps: ["Reservar para dos", "Abrir la confirmación"], check: "node check-reserva.js", actor: ACTOR });
  assert.equal(written.__error, undefined, written.__raw);
  await raw.query(`update agent_runs set status = 'ok', ended_at = now() where id = $1`, [verifierRun]);
});

test("I86-1 world check 3: the worker holding the card is refused every verifier write; so is a verifier run holding it; nothing it reports is stored", async () => {
  const p = await projectRef();
  const key = "OBR-90";
  const tid = (await raw.query(`select id from tasks where project_id = $1 and key = $2`, [pid, key])).rows[0].id as string;
  const scenarioId = (await raw.query(`select id from scenarios where task_id = $1`, [tid])).rows[0].id as string;
  const behaviourId = (await raw.query(`select id from behaviours where task_id = $1`, [tid])).rows[0].id as string;
  const holdCard = (runId: string, agent: string) =>
    raw.query(`update tasks set status = 'In progress', owner = $2::jsonb, claimed_at = now(), lease_until = now() + interval '1 hour' where id = $1`, [tid, JSON.stringify({ agent, session_id: runSession(runId) })]);

  // The worker: work queued for the ten roles' Taller goes to it; it runs and holds the card. Once the scenario was
  // written the loop already queued the worker (ready-taller), so the request joins that run.
  const out = (await enqueueWake(db, { agent: await agentBySlug("taller-obra"), project: p, taskKey: key, reason: "build it", trigger: "owner" })) as Json;
  assert.ok(out.kind === "queued" || out.reason === "coalesced", JSON.stringify(out));
  const workerRun = (out.runId ?? out.existingRunId) as string;
  assert.deepEqual([(await runOf(workerRun)).agent_slug, (await runOf(workerRun)).function], ["worker-obra", "worker"]);
  await raw.query(`update agent_runs set status = 'running', started_at = now() where id = $1`, [workerRun]);
  await holdCard(workerRun, "worker-obra");
  const worker = await mcpAs(workerRun);
  const seen = (await call(worker, "list_behaviours", { project: "obra", key })).behaviours[0] as Json;
  assert.equal(JSON.stringify(seen).includes("check-reserva"), false, "the worker never reads the scenario");
  const { callerOf } = await import("../src/world/records.js");
  assert.equal((await callerOf(db, { identity: { runId: workerRun } })).kind, "worker", "a worker function never judges, whatever role it runs as");
  // A worker run that runs as qa is still no verifier.
  await raw.query(`update agent_runs set role = 'qa' where id = $1`, [workerRun]);
  assert.equal((await callerOf(db, { identity: { runId: workerRun } })).kind, "worker");
  await raw.query(`update agent_runs set role = 'taller' where id = $1`, [workerRun]);
  const refused = async (c: Client, name: string, args: Json, reason?: string) => {
    const r = await call(c, name, { project: "obra", ...args, actor: ACTOR });
    assert.equal(r.__error, "VERIFIER_ONLY", `${name}: ${r.__raw}`);
    if (reason) assert.equal(r.detail?.reason ?? r.reason, reason, r.__raw);
  };
  await refused(worker, "write_scenario", { key, behaviour_id: behaviourId, steps: ["x"], check: "true" });
  await refused(worker, "record_scenario_result", { scenario_id: scenarioId, version: "new", commit: "b".repeat(40), passed: true });
  await refused(worker, "record_scenario_result", { scenario_id: scenarioId, version: "old", commit: "a".repeat(40), passed: false });

  // A verifier run whose session holds the card (it is building the ticket) is refused too: built_by_this_run.
  const v2 = (await enqueueWake(db, { agent: await agentBySlug("qa-obra"), project: p, taskKey: key, reason: "prove it", trigger: "qa" })) as Json;
  assert.equal(v2.kind, "queued", JSON.stringify(v2));
  assert.equal((await runOf(v2.runId)).function, "verifier");
  await raw.query(`update agent_runs set status = 'running', started_at = now() where id = $1`, [v2.runId]);
  await holdCard(v2.runId, "verifier-obra");
  const holder = await mcpAs(v2.runId);
  assert.equal((await callerOf(db, { identity: { runId: v2.runId } })).kind, "verifier");
  await refused(holder, "write_scenario", { key, behaviour_id: behaviourId, steps: ["x"], check: "true" }, "built_by_this_run");
  await refused(holder, "record_scenario_result", { scenario_id: scenarioId, version: "new", commit: "b".repeat(40), passed: true }, "built_by_this_run");

  // Nothing a refused caller sent was stored: one scenario (the verifier's), no result at all.
  assert.equal((await raw.query(`select count(*)::int as n from scenarios where task_id = $1`, [tid])).rows[0].n, 1);
  assert.equal((await raw.query(`select count(*)::int as n from scenario_results where scenario_id = $1`, [scenarioId])).rows[0].n, 0);

  await endRuns();
  await raw.query(`update tasks set status = 'Ready', owner = null, claimed_at = null, lease_until = null where id = $1`, [tid]);
  const p2 = await projectRef();
  await setProject(db, { project: "obra", version: p2.version, settings: { world: { on: false } } }, webCtx);
  const p3 = await projectRef();
  await setProject(db, { project: "obra", version: p3.version, settings: { sealed: { runs: "off" } } }, webCtx);
});

// ---- Check 1: the loop on the four functions (El bucle manda, PLA-I85)

const ON = { PLANIA_LOOP: "on", PLANIA_EVENT_WAKES: "1" } as NodeJS.ProcessEnv;
const C1 = "OBR-91";
const C1_IDEA = "OBR-92";
const OLD = "a".repeat(40);
const NEW = "b".repeat(40);
let c1Scenario = "";
let c1Worker = "";

test("I86-1 check 1: the loop wants the verifier (not QA) for an approved behaviour, the worker (not Taller) once its scenario is written, the planner (not the PO) for an idea", async () => {
  const { loopPass } = await import("../src/runner/loop/act.js");
  const { desired } = await import("../src/runner/loop/model.js");
  const { loadLoopState } = await import("../src/runner/loop/state.js");
  const slug = async (id: string) => (await raw.query(`select slug from agents where id = $1`, [id])).rows[0].slug as string;
  const wantsOf = async (keys: string[]) =>
    (await Promise.all(desired(await loadLoopState(db, new Date())).filter((w) => w.projectId === pid && keys.includes(w.taskKey ?? "")).map(async (w) => `${await slug(w.agentId)}:${w.taskKey}:${w.rule}`))).sort();
  const pass = async () => (await loopPass(db, new Date(), { env: ON, source: "test" })).queued.filter((q) => [C1, C1_IDEA].includes(q.taskKey ?? "")).map((q) => `${q.agent}:${q.taskKey}:${q.rule}`).sort();

  await endRuns();
  // Only this test's two tasks are open work in the project.
  await raw.query(`update tasks set status = 'Done' where project_id = $1 and kind = 'ticket' and status not in ('Done', 'Cancelled')`, [pid]);
  const p0 = await projectRef();
  await setProject(db, { project: "obra", version: p0.version, settings: { crew: "functions", sealed: { runs: "all" }, world: { on: true } } }, webCtx);
  await writes.createTask(db, { project: "obra", key: C1, title: "Reservar una mesa", scope: "s", checks: ["c"] } as never, webCtx);
  await raw.query(`update tasks set status = 'Ready', branch = 'plania/obr-91', status_changed_at = now() - interval '1 minute' where project_id = $1 and key = $2`, [pid, C1]);
  const tid = (await raw.query(`select id from tasks where project_id = $1 and key = $2`, [pid, C1])).rows[0].id as string;
  await raw.query(`insert into behaviours (project_id, task_id, text, state, recorded_by, approved_at) values ($1, $2, 'Cuando yo reservo una mesa, veo la confirmación con mi nombre', 'approved', '{}', now() - interval '1 minute')`, [pid, tid]);
  // An idea at the planning stage, owned by the ten roles' PO.
  const po = await agentBySlug("po-obra");
  await raw.query(`insert into tasks (project_id, kind, key, title, status, stage, owner_agent, created_at) values ($1, 'idea', $2, 'Lista de espera', 'Open', 'planning', $3, now() - interval '1 minute')`, [pid, C1_IDEA, po.id]);

  assert.deepEqual(await wantsOf([C1, C1_IDEA]), [`planner-obra:${C1_IDEA}:idea-stage`, `verifier-obra:${C1}:scenarios-first`]);
  assert.deepEqual(await pass(), [`planner-obra:${C1_IDEA}:idea-stage`, `verifier-obra:${C1}:scenarios-first`]);
  const runs = async (key: string) => (await raw.query(`select r.*, a.slug as agent_slug from agent_runs r join agents a on a.id = r.agent_id where r.project_id = $1 and r.task_key = $2 order by r.queued_at`, [pid, key])).rows;
  const [idea] = await runs(C1_IDEA);
  assert.deepEqual([idea.agent_slug, idea.function, idea.role], ["planner-obra", "planner", "product-owner"]);
  await raw.query(`update agent_runs set status = 'ok', started_at = now(), ended_at = now() where id = $1`, [idea.id]);
  const [v] = await runs(C1);
  assert.deepEqual([v.agent_slug, v.function, v.role], ["verifier-obra", "verifier", "qa"]);

  // The verifier, live by its own token, writes the hidden scenario.
  await raw.query(`update agent_runs set status = 'running', started_at = now() where id = $1`, [v.id]);
  const verifier = await mcpAs(v.id);
  const b = (await call(verifier, "list_behaviours", { project: "obra", key: C1 })).behaviours[0] as Json;
  const written = await call(verifier, "write_scenario", { project: "obra", key: C1, behaviour_id: b.id, steps: ["Reservar para dos", "Abrir la confirmación"], check: "node check-reserva.js", actor: ACTOR });
  assert.equal(written.__error, undefined, written.__raw);
  c1Scenario = written.scenario.id;
  await raw.query(`update agent_runs set status = 'ok', ended_at = now() where id = $1`, [v.id]);

  // The scenario is written: the loop wants the worker, not Taller, and queues it (the scenario's write already nudged
  // a pass, so this one may find it queued).
  assert.deepEqual(await wantsOf([C1]), [`worker-obra:${C1}:ready-taller`]);
  await pass();
  const w = (await runs(C1)).find((r) => r.status === "queued")!;
  assert.ok(w, "the worker's run is queued");
  assert.deepEqual([w.agent_slug, w.function, w.role], ["worker-obra", "worker", "taller"]);
  c1Worker = w.id;
  assert.deepEqual(await pass(), [], "its run meets the want");
});

test("I86-1 check 1: a second verifier run proves the behaviour on both versions; the worker delivers; the review is the verifier's; no run of the ten roles is queued or wanted", async () => {
  const { loopPass } = await import("../src/runner/loop/act.js");
  const { desired } = await import("../src/runner/loop/model.js");
  const { loadLoopState } = await import("../src/runner/loop/state.js");
  const p = await projectRef();
  const tid = (await raw.query(`select id from tasks where project_id = $1 and key = $2`, [pid, C1])).rows[0].id as string;
  // The worker takes the card.
  await raw.query(`update agent_runs set status = 'running', started_at = now() where id = $1`, [c1Worker]);
  const holder = { agent: "worker-obra", session_id: runSession(c1Worker) };
  await raw.query(`update tasks set status = 'In progress', owner = $2::jsonb, claimed_at = now(), lease_until = now() + interval '1 hour' where id = $1`, [tid, JSON.stringify(holder)]);

  // A fresh verifier run (it never saw the build), queued for the ten roles' QA seat, records the proof.
  const v2 = (await enqueueWake(db, { agent: await agentBySlug("qa-obra"), project: p, taskKey: C1, reason: "prove the behaviours", trigger: "qa" })) as Json;
  assert.equal(v2.kind, "queued", JSON.stringify(v2));
  assert.deepEqual([(await runOf(v2.runId)).agent_slug, (await runOf(v2.runId)).function], ["verifier-obra", "verifier"]);
  await raw.query(`update agent_runs set status = 'running', started_at = now() where id = $1`, [v2.runId]);
  // The world reads the two versions from git: a fake one, as the fork's test has it (no repo, no network).
  const world = await import("../src/world/world.js");
  const fakeGit = async (args: string[]) => {
    if (args[0] === "rev-parse") return { code: 0, stdout: `${NEW}\n`, stderr: "" };
    if (args[0] === "merge-base") return { code: 0, stdout: `${OLD}\n`, stderr: "" };
    if (args[0] === "worktree" && args[1] === "add") mkdirSync(args[3]!, { recursive: true });
    return { code: 0, stdout: "", stderr: "" };
  };
  world.setWorldDeps({ git: fakeGit as never, env: { PLANIA_WORKTREES_ROOT: path.join(scratch, "worktrees") } as NodeJS.ProcessEnv });
  after(() => world.setWorldDeps(null));
  const verifier = await mcpAs(v2.runId);
  const result = (version: string, commit: string, passed: boolean) => ({ project: "obra", scenario_id: c1Scenario, version, commit, passed, actor: ACTOR });
  const old = await call(verifier, "record_scenario_result", result("old", OLD, false));
  assert.equal(old.__error, undefined, old.__raw);
  const proven = await call(verifier, "record_scenario_result", result("new", NEW, true));
  assert.equal(proven.__error, undefined, proven.__raw);
  await raw.query(`update agent_runs set status = 'ok', ended_at = now() where id = $1`, [v2.runId]);

  // The worker delivers. The QA lane's review run is the verifier's.
  await raw.query(`update tasks set status = 'In review', owner = null, lease_until = null where id = $1`, [tid]);
  await raw.query(`update agent_runs set status = 'ok', ended_at = now() where id = $1`, [c1Worker]);
  const lane = await qaAgentOf(db, (await db.query.projects.findFirst({ where: (x, { eq }) => eq(x.id, pid) }))!);
  const review = (await enqueueWake(db, { agent: lane!, project: p, taskKey: C1, reason: "qa lane", trigger: "qa" })) as Json;
  assert.equal(review.kind, "queued", JSON.stringify(review));
  assert.equal((await runOf(review.runId)).function, "verifier");
  await raw.query(`update agent_runs set status = 'ok', started_at = now(), ended_at = now() where id = $1`, [review.runId]);

  // The loop wants nothing of the ten roles here, and queued none; every run from the behaviour on plays a function.
  const legacyIds = new Set((await raw.query(`select id from agents where slug = any($1)`, [LEGACY])).rows.map((r) => r.id as string));
  const state = await loadLoopState(db, new Date());
  assert.ok(desired(state).filter((w) => w.projectId === pid).every((w) => !legacyIds.has(w.agentId)));
  assert.equal((await loopPass(db, new Date(), { env: ON, source: "test" })).queued.filter((q) => legacyIds.has(q.agent) || LEGACY.includes(q.agent)).length, 0);
  const all = (await raw.query(`select r.id, r.function, a.slug from agent_runs r join agents a on a.id = r.agent_id where r.project_id = $1 and r.task_key = any($2)`, [pid, [C1, C1_IDEA]])).rows;
  assert.ok(all.length >= 5, `${all.length} runs`);
  for (const r of all) {
    assert.ok(fns.isFunctionName(r.function), `run ${r.id} of ${r.slug} plays a function`);
    assert.equal(LEGACY.includes(r.slug), false, `run ${r.id} is not of a seat of the ten roles`);
  }
  await endRuns();
});
