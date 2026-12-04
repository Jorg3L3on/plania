// PLA-I84-1 (El mundo, the fork's PLA-I3-8 tests on Postgres): behaviours in the owner's words, hidden scenarios
// written by a verifier before any worker starts, the proof gate (old version fails, new one passes), the hiding scan,
// the migration and its cascades, and the settings rule (the world needs sealed.runs all). The copies the world runs on
// are test/world-copies.test.ts. Test DB only, fake git, no real claude.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type pg from "pg";
import { TEST_BEARER, resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
process.env.PLANIA_PROMPTS_PROJECT = "tienda";
const scratch = mkdtempSync(path.join(tmpdir(), "plania-world-"));
const { makeDb } = await import("../src/db/client.js");
const { app } = await import("../src/app.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth/session.js");
const { ensureTeam, ensureMember } = await import("../src/runner/team.js");
const runner = await import("../src/runner/runner.js");
const { createMcpServer } = await import("../src/mcp/register.js");
const writes = await import("../src/mcp/writes.js");
const { waiveCheck } = await import("../src/mcp/checks.js");
const { setProject } = await import("../src/mcp/project.js");
const { webCtx } = await import("../src/mcp/tx.js");
const world = await import("../src/world/world.js");
const records = await import("../src/world/records.js");
const { CHECKS_CTX } = await import("../src/world/checks.js");
const { inventPeople } = await import("../src/world/people.js");
const { fillTemplate, DEFAULT_TEMPLATE } = await import("../src/world/template.js");

type Json = Record<string, any>;
const KEY = "TND-1";
const BRANCH = "plania/tnd-1";
const OLD = "a".repeat(40);
const NEW = "b".repeat(40);
// Placed in the scenario's steps, check and result note; must never reach anything a worker can read.
const MARKER = "ZQX-HIDDEN-7731";
const BEHAVIOUR = "Cuando yo pago un pedido, veo el recibo con mi nombre";
const AGENT = { agent: "taller-tienda", session_id: "run-world-test", machine: "test-mac" };

let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let pid: string;
let repo: string;
let workerRun: string;
let verifierRun: string;
const clients: Client[] = [];

const owner = () => ({ Cookie: `${SESSION_COOKIE}=${createSession()}`, "Content-Type": "application/json" });
const http = async (method: string, url: string, body?: unknown, headers: Record<string, string> = owner()) => {
  const res = await app.request(url, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: res.status, text: await res.text() };
};

// An MCP client whose connection carries a run token's identity (runId), as /mcp builds it from a run token.
async function mcpAs(runId: string | null): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const identity = runId ? { tokenId: "00000000-0000-4000-8000-00000000000a", agent: "taller-tienda", machine: "test-mac", scopes: ["read", "write"] as never, runId } : undefined;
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

// Fake git: the change's branch head is NEW and it branched from OLD.
const ok = { code: 0, stdout: "", stderr: "" };
const fakeGit = async (args: string[]) => {
  if (args[0] === "rev-parse") return { ...ok, stdout: `${NEW}\n` };
  if (args[0] === "merge-base") return { ...ok, stdout: `${OLD}\n` };
  return ok;
};

const q = async (text: string, values: unknown[] = []) => (await raw.query(text, values)).rows as Json[];
const projectRow = async () => (await q(`select * from projects where id = $1`, [pid]))[0]!;
const project = async () => {
  const { projects } = await import("../src/db/schema.js");
  const { eq } = await import("drizzle-orm");
  return (await db.select().from(projects).where(eq(projects.id, pid)))[0]!;
};
const settingsOf = async () => (await projectRow()).settings as Json;
const setSettings = (s: Json) => q(`update projects set settings = $1::jsonb where id = $2`, [JSON.stringify(s), pid]);
const baseSettings = (w: Json = { on: true }) => ({
  world: w,
  sealed: { runs: "all" },
  local: { repo_path: repo },
  capture: { start_command: "pnpm dev --port {port}", port: 4100, pages: [{ key: "inicio", path: "/", label: "Inicio" }], database: { env_var: "DATABASE_URL", migrate_command: "echo migrated" } },
});
const taskId = async (key = KEY) => (await q(`select id from tasks where project_id = $1 and key = $2`, [pid, key]))[0]!.id as string;
const agentId = async (slug: string) => (await q(`select id from agents where slug = $1`, [slug]))[0]!.id as string;
const qaId = async () => (await q(`select id, slug, role from agents where project_id = $1 and (role = 'qa' or slug like 'qa%')`, [pid]))[0]!.id as string;

before(async () => {
  raw = await resetTestDb();
  ({ db } = makeDb());
  const actor = { agent: "test", session_id: "s" };
  await q(`insert into agents (slug, name, role, kind) values ('ceo', 'CEO', 'ceo', 'human')`);
  pid = (await q(`insert into projects (slug, title, key_prefix, runs_paused) values ('tienda', 'Tienda', 'TND', false) returning id`))[0]!.id;
  for (const t of ["Product owner", "Taller", "Research", "Artist", "QA"]) await q(`insert into docs (project_id, title, markdown, actor) values ($1, $2, $3, $4)`, [pid, `Prompt: ${t}`, `# ${t}`, actor]);
  await q(`update runner_settings set cooldown_minutes = 0`);
  const proj = { id: pid, slug: "tienda", title: "Tienda" };
  await ensureTeam(db, proj);
  await ensureMember(db, proj, "qa");
  repo = path.join(scratch, "repo");
  mkdirSync(repo, { recursive: true });
  writeFileSync(path.join(repo, ".env"), `DATABASE_URL=postgres://app@localhost:5432/tiendaapp\n`);
  await setSettings(baseSettings());
  await writes.createTask(db, { project: "tienda", key: KEY, title: "Pagar un pedido", scope: "s", checks: ["c"] }, webCtx);
  await q(`update tasks set branch = $1, status = 'Ready' where project_id = $2 and key = $3`, [BRANCH, pid, KEY]);
  world.setWorldDeps({ git: fakeGit as never, env: { ...process.env, PLANIA_WORKTREES_ROOT: path.join(scratch, "worktrees") } });
});
after(async () => {
  world.setWorldDeps(null);
  for (const c of clients) await c.close().catch(() => undefined);
  await raw.end();
  rmSync(scratch, { recursive: true, force: true });
});

const runDeps = () => ({ env: { HOME: scratch, PATH: "/usr/bin:/bin", CLAUDE_CODE_BIN: "/fake/claude" } as NodeJS.ProcessEnv, logDir: scratch, tmpDir: scratch, worktreeRoot: scratch, footprints: false, git: async () => ok, spawn: () => { throw new Error("no run may start"); }, kill: () => undefined, machine: () => ({ freeMb: 99_999, freeDiskGb: 999 }), probeUsage: async () => null, reportTokens: async () => undefined });

// ---- The migration

test("I84-1 check 6: migration 0082 applies twice, and deleting a ticket or a project removes its behaviours, scenarios and results", async () => {
  const sqlText = readFileSync(path.join(import.meta.dirname, "..", "drizzle", "migrations", "0082_world.sql"), "utf8");
  await raw.query(sqlText);
  await raw.query(sqlText);
  const other = (await q(`insert into projects (slug, title, key_prefix) values ('cascada', 'Cascada', 'CAS') returning id`))[0]!.id;
  const t1 = (await q(`insert into tasks (project_id, key, title, kind, status, scope) values ($1, 'CAS-1', 'a', 'ticket', 'Ready', 's') returning id`, [other]))[0]!.id;
  const t2 = (await q(`insert into tasks (project_id, key, title, kind, status, scope) values ($1, 'CAS-2', 'b', 'ticket', 'Ready', 's') returning id`, [other]))[0]!.id;
  for (const t of [t1, t2]) {
    const b = (await q(`insert into behaviours (project_id, task_id, text, state, recorded_by) values ($1, $2, 'x', 'approved', '{}') returning id`, [other, t]))[0]!.id;
    const s = (await q(`insert into scenarios (project_id, task_id, behaviour_id, steps, "check") values ($1, $2, $3, '["s"]', 'true') returning id`, [other, t, b]))[0]!.id;
    await q(`insert into scenario_results (project_id, task_id, scenario_id, version, "commit", passed) values ($1, $2, $3, 'old', 'abc1234', false)`, [other, t, s]);
  }
  await assert.rejects(raw.query(`insert into behaviours (project_id, task_id, text, state, recorded_by) values ($1, $2, '', 'approved', '{}')`, [other, t1]));
  await assert.rejects(raw.query(`insert into behaviours (project_id, task_id, text, state, recorded_by) values ($1, $2, 'x', 'maybe', '{}')`, [other, t1]));
  await q(`delete from tasks where id = $1`, [t1]);
  const count = async () => Number((await q(`select (select count(*) from behaviours where project_id = $1) + (select count(*) from scenarios where project_id = $1) + (select count(*) from scenario_results where project_id = $1) n`, [other]))[0]!.n);
  assert.equal(await count(), 3, "the ticket's rows went with it; the other ticket's stay");
  await q(`delete from projects where id = $1`, [other]);
  assert.equal(await count(), 0);
});

// ---- Pure parts

test("I84-1 check 6: invented people are deterministic, from syllables, at example.com; the template refuses unknown placeholders", () => {
  const a = inventPeople("TND-1", 5);
  assert.deepEqual(a, inventPeople("TND-1", 5));
  assert.notDeepEqual(a, inventPeople("TND-2", 5));
  assert.equal(a.length, 5);
  for (const p of a) {
    assert.match(p.email, /@example\.com$/);
    assert.match(p.phone, /^555-01\d\d$/);
    assert.match(p.birthdate, /^(19[5-9]\d|200[0-5])-\d\d-\d\d$/);
  }
  const filled = fillTemplate(DEFAULT_TEMPLATE, "TND-1", 3);
  assert.ok(filled.ok);
  assert.equal((filled.sql.match(/insert into plania_people/g) ?? []).length, 3);
  assert.ok(filled.sql.includes(a[0]!.email));
  const custom = fillTemplate("select {{people.count}}, '{{seed}}';\n-- plania:each person\ninsert into t values ('{{person.name}}');\n-- plania:end", "o'k", 2);
  assert.ok(custom.ok && custom.sql.startsWith("select 2, 'o''k';"));
  assert.equal(fillTemplate("select '{{person.nmae}}';", "s", 1).ok, false);
});

// ---- The settings: owner-only, and the Mac wall first

test("I84-1 check 10: settings.world.on without sealed runs all is refused, and so is lowering sealed.runs while it is on", async () => {
  const version = async () => (await projectRow()).version as number;
  const refused = (field: string) => (e: Json) => e.code === "INVALID_FILTER" && e.detail?.field === field && /sealed\.runs: all/.test(String(e.detail?.hint));
  await setSettings({ ...baseSettings({ on: false }), sealed: { runs: "verifiers" } });
  await assert.rejects(setProject(db, { project: "tienda", version: await version(), settings: { world: { on: true } } }, webCtx), refused("settings.world.on"));
  await setSettings({ ...baseSettings({ on: false }), sealed: undefined });
  await assert.rejects(setProject(db, { project: "tienda", version: await version(), settings: { world: { on: true } } }, webCtx), refused("settings.world.on"));
  // Both in one save is fine; then the wall cannot come down while the world is on.
  await setProject(db, { project: "tienda", version: await version(), settings: { sealed: { runs: "all" }, world: { on: true } } }, webCtx);
  assert.equal((await settingsOf()).world.on, true);
  await assert.rejects(setProject(db, { project: "tienda", version: await version(), settings: { sealed: { runs: "verifiers" } } }, webCtx), refused("settings.sealed.runs"));
  await assert.rejects(setProject(db, { project: "tienda", version: await version(), settings: { sealed: null } }, webCtx), refused("settings.sealed.runs"));
  // Turning the world off first, then lowering the wall, is fine; and a world that stays off never needs the wall.
  await setProject(db, { project: "tienda", version: await version(), settings: { world: { on: false } } }, webCtx);
  await setProject(db, { project: "tienda", version: await version(), settings: { sealed: { runs: "off" } } }, webCtx);
  await setProject(db, { project: "tienda", version: await version(), settings: { world: { on: false, people: 3 } } }, webCtx);
  // The screen's words for the refusal.
  const { avanzadoError } = await import("../ui/src/lib/ajustes-avanzado.js");
  assert.match(avanzadoError("INVALID_FILTER", { field: "settings.world.on" }, "es")!, /Trabajo encerrado/);
  // Through the screen's own route too.
  const v = await version();
  const r = await http("PUT", "/api/company/projects/tienda/settings/advanced", { version: v, field: "world", value: { on: true } });
  assert.equal(r.status, 400, r.text);
  assert.match(r.text, /settings\.world\.on/);
  await setSettings(baseSettings());
});

test("I84-1 check 6: real data and the world are the owner's: an agent's set_project gets INVALID_FILTER", async () => {
  const version = (await projectRow()).version as number;
  const agentCtx = { actor: AGENT };
  await assert.rejects(setProject(db, { project: "tienda", version, settings: { world: { on: true, real_data: true } } }, agentCtx), (e: Json) => e.code === "INVALID_FILTER");
  await assert.rejects(setProject(db, { project: "tienda", version, settings: { world: { on: false } } }, agentCtx), (e: Json) => e.code === "INVALID_FILTER");
  await assert.rejects(setProject(db, { project: "tienda", version, settings: { world: null } }, agentCtx), (e: Json) => e.code === "INVALID_FILTER");
  assert.equal((await settingsOf()).world.real_data, undefined);
  await setProject(db, { project: "tienda", version, settings: { world: { on: true, real_data: true } } }, webCtx);
  assert.equal((await settingsOf()).world.real_data, true);
  await assert.rejects(setProject(db, { project: "tienda", version: version + 1, settings: { world: { on: true, people: 0 } } }, webCtx), (e: Json) => e.code === "INVALID_FILTER");
  await setSettings(baseSettings());
});

test("I84-1 check 6: without the world, every world tool is WORLD_OFF; open_world on a ticket with no branch is WORLD_UNAVAILABLE", async () => {
  await setSettings(baseSettings({ on: false }));
  const c = await mcpAs(null);
  assert.equal((await call(c, "open_world", { project: "tienda", key: KEY, actor: AGENT })).__error, "WORLD_OFF");
  assert.equal((await call(c, "close_world", { project: "tienda", key: KEY, actor: AGENT })).__error, "WORLD_OFF");
  assert.equal((await call(c, "list_behaviours", { project: "tienda", key: KEY })).__error, "WORLD_OFF");
  assert.equal((await call(c, "propose_behaviour", { project: "tienda", key: KEY, text: "x", actor: AGENT })).__error, "WORLD_OFF");
  await setSettings(baseSettings());
  await writes.createTask(db, { project: "tienda", key: "TND-9", title: "Sin rama", scope: "s", checks: ["c"] }, webCtx);
  const r = await call(c, "open_world", { project: "tienda", key: "TND-9", version: "old", actor: AGENT });
  assert.equal(r.__error, "WORLD_UNAVAILABLE", r.__raw);
  assert.equal(r.reason, "no_branch");
  assert.equal((await call(c, "open_world", { project: "tienda", key: KEY, version: "both", actor: AGENT })).__error, "INVALID_INPUT");
});

// ---- The verifier writes scenarios before any worker starts

test("I84-1 check 6: an approved behaviour holds the worker (held scenarios) and queues the verifier once", async () => {
  const added = await http("POST", `/api/projects/tienda/world/${KEY}/behaviours`, { text: BEHAVIOUR });
  assert.equal(added.status, 200, added.text);
  assert.equal(JSON.parse(added.text).behaviour.state, "approved");
  const bad = await http("POST", `/api/projects/tienda/world/${KEY}/behaviours`, { text: "" });
  assert.equal(bad.status, 400);
  assert.match(bad.text, /in your own words/);
  const taller = await agentId("taller-tienda");
  const qa = await qaId();
  assert.equal(await records.scenariosPending(db, await project(), await taskId()), true);
  // The loop in shadow wants the verifier on the ticket instead of its worker (rule scenarios-first), and it is the
  // verifier's turn.
  const { loadLoopState } = await import("../src/runner/loop/state.js");
  const loop = await import("../src/runner/loop/model.js");
  const state = await loadLoopState(db, new Date());
  const lt = state.tasks.find((x) => x.key === KEY)!;
  assert.equal(lt.scenariosPending, true);
  assert.deepEqual(loop.desired(state).filter((w) => w.taskKey === KEY).map((w) => [w.rule, w.agentId]), [["scenarios-first", qa]]);
  assert.equal(loop.turnOf(state, lt), null, "the verifier's turn, not the owner's");
  const run = (await q(`insert into agent_runs (agent_id, project_id, role, status, summary, task_key, work_key, trigger, lane) values ($1, $2, 'taller', 'queued', 'q', $3, $4, 'event', 'work') returning id`, [taller, pid, KEY, `task:${KEY}`]))[0]!.id as string;
  const r = await runner.admit(db, new Date(), runDeps() as never);
  assert.deepEqual(r.outcomes.get(run), { kind: "held", code: "scenarios", summary: "queued: hidden scenarios first" });
  assert.equal((await q(`select held_code from agent_runs where id = $1`, [run]))[0]!.held_code, "scenarios");
  const verifierRuns = await q(`select id, role, trigger from agent_runs where agent_id = $1 and task_key = $2`, [qa, KEY]);
  assert.equal(verifierRuns.length, 1, "the verifier is queued once");
  assert.equal(verifierRuns[0]!.role, "qa");
  // A second pass holds the worker again and does not queue the verifier twice.
  await runner.admit(db, new Date(), runDeps() as never).catch(() => null);
  assert.equal((await q(`select id from agent_runs where agent_id = $1 and task_key = $2 and role = 'qa'`, [qa, KEY])).length, 1);
  assert.equal((await q(`select held_code from agent_runs where id = $1`, [run]))[0]!.held_code, "scenarios");
  // The screen's words for the hold.
  const { heldText } = await import("../ui/src/lib/a-la-vez.js");
  assert.match(heldText("scenarios", null, "x", "es")!, /pruebas ocultas/);
  workerRun = run;
  verifierRun = verifierRuns[0]!.id;
});

test("I84-1 check 6: a project without the world, and a ticket with no behaviours, are never held", async () => {
  await writes.createTask(db, { project: "tienda", key: "TND-10", title: "Sin comportamientos", scope: "s", checks: ["c"] }, webCtx);
  assert.equal(await records.scenariosPending(db, await project(), await taskId("TND-10")), false);
  await setSettings(baseSettings({ on: false }));
  assert.equal(await records.scenariosPending(db, await project(), await taskId()), false);
  const { loadLoopState } = await import("../src/runner/loop/state.js");
  assert.equal((await loadLoopState(db, new Date())).tasks.find((x) => x.key === KEY)!.scenariosPending, undefined, "the loop reads nothing of the world when it is off");
  const { worldHolds } = await import("../src/world/admission.js");
  assert.equal(await worldHolds(db, await project(), { lane: "work", taskKey: KEY, trigger: "event", role: "taller" }), false);
  await setSettings(baseSettings());
});

// ---- Only the verifier writes and judges; the proof gate; hiding

test("I84-1 check 6: only the verifier writes and judges scenarios; passing on the old version is no proof; In review waits for old-fails-new-passes", async () => {
  await q(`update agent_runs set status = 'running', started_at = now() where id = $1`, [verifierRun]);
  const worker = await mcpAs(workerRun);
  const anon = await mcpAs(null);
  const verifier = await mcpAs(verifierRun);
  const b = (await call(worker, "list_behaviours", { project: "tienda", key: KEY })).behaviours[0] as Json;
  assert.equal(b.status, "waiting_scenarios");
  const scenario = { project: "tienda", key: KEY, behaviour_id: b.id, steps: [`Pagar con la tarjeta de prueba ${MARKER}`, "Abrir el recibo"], check: `node check-receipt.js ${MARKER}`, actor: AGENT };
  for (const c of [worker, anon]) assert.equal((await call(c, "write_scenario", scenario)).__error, "VERIFIER_ONLY");
  // An agent records the owner's words; it stays proposed, and an agent cannot approve it.
  const proposed = await call(worker, "propose_behaviour", { project: "tienda", key: KEY, text: "Cuando yo cancelo, veo el reembolso", actor: AGENT });
  assert.equal(proposed.behaviour.state, "proposed");
  await assert.rejects(records.decideBehaviour(db, { project: "tienda", key: KEY, id: proposed.behaviour.id, state: "approved" }, { actor: AGENT }), (e: Json) => e.code === "VERIFIER_ONLY");
  assert.equal((await call(verifier, "write_scenario", { ...scenario, behaviour_id: proposed.behaviour.id })).__error, "BEHAVIOUR_NOT_APPROVED");
  assert.equal((await call(verifier, "write_scenario", { ...scenario, behaviour_id: "00000000-0000-4000-8000-000000000999" })).__error, "BEHAVIOUR_NOT_FOUND");

  const written = await call(verifier, "write_scenario", scenario);
  assert.equal(written.__error, undefined, written.__raw);
  const sid = written.scenario.id as string;
  assert.equal(await records.scenariosPending(db, await project(), await taskId()), false, "no longer held once every approved behaviour has a scenario");

  const result = (version: string, commit: string, passed: boolean) => ({ project: "tienda", scenario_id: sid, version, commit, passed, note: `printed ${MARKER}`, actor: AGENT });
  for (const c of [worker, anon]) assert.equal((await call(c, "record_scenario_result", result("old", OLD, false))).__error, "VERIFIER_ONLY");
  assert.equal((await call(verifier, "record_scenario_result", { ...result("old", OLD, false), scenario_id: "00000000-0000-4000-8000-000000000998" })).__error, "SCENARIO_NOT_FOUND");
  assert.equal((await call(verifier, "record_scenario_result", result("old", NEW, false))).__error, "SCENARIO_WRONG_VERSION");
  // PLA-I84-2: a verifier's report is a note: it is kept, it never counts, and it writes no domain event.
  const noteOld = await call(verifier, "record_scenario_result", result("old", OLD, false));
  assert.equal(noteOld.counted, false, noteOld.__raw);
  const noteNew = await call(verifier, "record_scenario_result", result("new", NEW.slice(0, 12), true));
  assert.equal(noteNew.proof, "unproven", "a verifier's old-fails-new-passes is no proof");
  assert.equal((await q(`select count(*)::int as n from domain_events where project_id = $1 and type like 'scenario.%'`, [pid]))[0]!.n, 0);
  // Plania's own runs are the proof. One that passes on the old version is rejected as proof.
  const plania = async (version: "old" | "new", commit: string, outcome: "passed" | "failed" | "error") =>
    records.recordPlaniaResult(db, (await project()) as never, { key: KEY }, { id: sid, behaviourId: b.id as string }, { version, commit, outcome, exitCode: outcome === "passed" ? 0 : 1, durationMs: 5, tail: `printed ${MARKER}`, lane: version === "old" ? "sandbox" : "entrega" }, CHECKS_CTX);
  await plania("old", OLD, "passed");
  const onOld = await call(verifier, "record_scenario_result", result("old", OLD, false));
  assert.equal(onOld.rejected, "passes_on_old", onOld.__raw);
  await plania("new", NEW, "passed");
  // The domain events landed with Plania's results, ids only.
  const de = await q(`select type, payload, run_id from domain_events where project_id = $1 and type like 'scenario.%' order by seq`, [pid]);
  assert.deepEqual(de.map((e) => [e.type, e.payload.version, e.run_id]).sort(), [["scenario.passed", "new", null], ["scenario.passed", "old", null]]);

  // The worker's way to In review is refused while the scenario is no proof (evidence and checks are in order).
  const tid = await taskId();
  await waiveCheck(db, { project: "tienda", key: KEY, n: 1, reason: "test" }, webCtx);
  await q(`update tasks set status = 'In progress', owner = $2, claimed_at = now() - interval '2 minutes', lease_until = now() + interval '1 hour' where id = $1`, [tid, JSON.stringify(AGENT)]);
  await q(`insert into results (task_id, kind, verdict, cite, actor) values ($1, 'test', 'pass', 'node --test: 3 pass', $2)`, [tid, JSON.stringify(AGENT)]);
  const toReview = async () => {
    const v = (await q(`select version from tasks where id = $1`, [tid]))[0]!.version as number;
    return writes.setTask(db, { project: "tienda", key: KEY, version: v, status: "In review" }, { actor: AGENT }).then(
      () => null,
      (e: Json) => e,
    );
  };
  const refused = await toReview();
  assert.equal(refused?.code, "SCENARIO_NOT_PROOF", JSON.stringify(refused));
  // The refusal names the behaviour, never a step.
  assert.ok(JSON.stringify(refused.detail).includes(BEHAVIOUR));
  assert.ok(!JSON.stringify(refused.detail).includes(MARKER));
  assert.equal(refused.detail.behaviours[0].status, "not_proof");

  // Plania runs it again: it fails on old and passes on new. Older results move back so "latest" is clear.
  await q(`update scenario_results set at = now() - interval '60 seconds' where scenario_id = $1`, [sid]);
  await plania("old", OLD, "failed");
  const failsOld = await call(verifier, "record_scenario_result", result("old", OLD, false));
  assert.equal(failsOld.proof, "proven", failsOld.__raw);
  assert.equal(failsOld.rejected, undefined);
  assert.equal((await call(worker, "list_behaviours", { project: "tienda", key: KEY })).behaviours.find((x: Json) => x.id === b.id).status, "proven");
  // A new run that fails on the branch: the worker reads which behaviour failed, never how.
  await q(`update scenario_results set at = now() - interval '30 seconds' where scenario_id = $1 and version = 'new'`, [sid]);
  await plania("new", NEW, "failed");
  const block = await records.worldBlock(db, { project: await project(), taskKey: KEY, role: "taller" });
  assert.ok(block!.includes(BEHAVIOUR) && block!.includes("FAILED"), block!);
  assert.ok(!block!.includes(MARKER), "a worker's context names the behaviour and holds no step");
  assert.ok(!block!.includes("Abrir el recibo"));
  // The verifier's block says Plania runs the checks, and how to try one by hand.
  const vblock = await records.worldBlock(db, { project: await project(), taskKey: KEY, role: "qa" });
  assert.match(vblock!, /Plania runs each check itself/);
  assert.match(vblock!, /version: "old"/);
  assert.equal((await toReview())?.code, "SCENARIO_NOT_PROOF");
  // A verifier's pass on new changes nothing; Plania's does: the gate opens.
  await q(`update scenario_results set at = now() - interval '20 seconds' where scenario_id = $1 and version = 'new'`, [sid]);
  await call(verifier, "record_scenario_result", result("new", NEW, true));
  assert.equal((await toReview())?.code, "SCENARIO_NOT_PROOF");
  await plania("new", NEW, "passed");
  const after = await toReview();
  assert.notEqual(after?.code, "SCENARIO_NOT_PROOF", JSON.stringify(after));
  // The verifier and the owner see the hidden parts.
  assert.ok((await call(verifier, "list_behaviours", { project: "tienda", key: KEY })).__raw.includes(MARKER));
  const ownerSees = await http("GET", `/api/projects/tienda/world/${KEY}`);
  assert.equal(ownerSees.status, 200);
  assert.ok(ownerSees.text.includes(MARKER));
});

test("I84-1 check 6: hiding: nothing a worker token can read holds a scenario's step, check or note", async () => {
  const worker = await mcpAs(workerRun);
  const anon = await mcpAs(null);
  const seen: string[] = [];
  const leaks: string[] = [];
  const look = (where: string, text: string) => {
    seen.push(where);
    if (text.includes(MARKER)) leaks.push(where);
  };
  const { tools } = await worker.listTools();
  const reads = tools.filter((t) => t.annotations?.readOnlyHint);
  assert.ok(reads.some((t) => t.name === "list_behaviours") && reads.length > 10, `read-only tools: ${reads.length}`);
  const known: Json = { project: "tienda", key: KEY, keys: [KEY], query: "recibo", actor: AGENT, limit: 50 };
  for (const c of [worker, anon]) {
    for (const t of reads) {
      const schema = t.inputSchema as { properties?: Record<string, Json>; required?: string[] };
      const args: Json = {};
      for (const [name, prop] of Object.entries(schema.properties ?? {})) {
        if (name in known) args[name] = known[name];
        else if ((schema.required ?? []).includes(name)) args[name] = prop.type === "number" || prop.type === "integer" ? 1 : prop.type === "boolean" ? false : prop.type === "array" ? [] : prop.type === "object" ? {} : "x";
      }
      const r = await c.callTool({ name: t.name, arguments: args }).catch((e: unknown) => ({ content: [{ text: String(e) }] }));
      look(`tool ${t.name}`, JSON.stringify(r));
    }
    for (const [name, args] of [
      ["start", { project: "tienda", key: KEY, actor: AGENT }],
      ["get_context", { project: "tienda", key: KEY }],
      ["list_events", { project: "tienda", limit: 500 }],
      ["get_digest", {}],
    ] as const) {
      look(`tool ${name} (again)`, JSON.stringify(await c.callTool({ name, arguments: args as Json }).catch((e: unknown) => String(e))));
    }
  }
  look("worker prompt block", String(await records.worldBlock(db, { project: await project(), taskKey: KEY, role: "taller" })));
  look("events", JSON.stringify(await q(`select * from events where project_id = $1`, [pid])));
  look("domain events", JSON.stringify(await q(`select * from domain_events where project_id = $1`, [pid])));
  look("footprints", JSON.stringify(await q(`select * from footprints`)));
  look("runner reservations", JSON.stringify(await q(`select * from runner_reservations`)));
  const bearer = { Authorization: `Bearer ${TEST_BEARER}` };
  for (const url of ["/bot/v1/digest", "/bot/v1/projects", "/bot/v1/running", "/bot/v1/inbox", "/bot/v1/events?project=tienda", "/api/export/tienda.json", "/api/export-all", `/api/projects/tienda/world/${KEY}`]) {
    const r = await http("GET", url, undefined, bearer);
    look(`GET ${url} (${r.status})`, r.text);
  }
  assert.equal((await http("GET", `/api/projects/tienda/world/${KEY}`, undefined, bearer)).status, 401, "the owner's route refuses a Bearer");
  assert.deepEqual(leaks, [], `leaked at: ${leaks.join(", ")}`);
  assert.ok(seen.length > 40, `places scanned: ${seen.length}`);
  assert.ok(JSON.stringify(await q(`select * from scenarios where project_id = $1`, [pid])).includes(MARKER), "the marker is in the database, so the scan could have found it");
});
