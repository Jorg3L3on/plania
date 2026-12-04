// PLA-I85-1 (fork PLA-I3-5): the loop takes the wakes. Against a throwaway Postgres database, with the event-to-wake
// table gone:
//   - every case of docs/loop.md's table gets the right run from one loop pass, and nothing else;
//   - a write whose event never reached anything (rows written straight, no writeTx) still gets its run within one
//     pass; a crashed run comes back on the next pass; the run.wanted domain event is in the queued run's write;
//   - a write through writeTx nudges a pass; with PLANIA_LOOP_WAIT (tests) the run is queued before the write returns,
//     without it (the service) the write returns first and writers share one pending pass;
//   - PLANIA_LOOP shadow and off, and wakes off, queue nothing;
//   - admission starts a run the loop queued.
// Fencing has its own tests (PLA-I83-6). Every outside call is injected: no claude, no usage probe, no git.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { and, eq, inArray, sql } from "drizzle-orm";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
process.env.PLANIA_EVENT_WAKES = "1";
const { makeDb } = await import("../src/db/client.js");
const { agentRuns, agents, behaviours, docs, domainEvents, events, planReadings, projects, questions, runnerSettings, scenarios, taskBlockers, tasks } = await import("../src/db/schema.js");
const { SCENARIOS_REASON } = await import("../src/world/admission.js");
const { loopPass, loopSettled, nudgeLoop } = await import("../src/runner/loop/act.js");
const { loopMode } = await import("../src/runner/loop/model.js");
const { runSession } = await import("../src/runner/run-session.js");
const writes = await import("../src/mcp/writes.js");
const runner = await import("../src/runner/runner.js");

type Json = Record<string, any>;
let raw: pg.Client;
let pid: string;
let dbi: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
const db = () => dbi;
const A: Record<string, string> = {};
const ON = { PLANIA_LOOP: "on", PLANIA_EVENT_WAKES: "1" } as NodeJS.ProcessEnv;
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);

const AGENTS = [
  ["loop-po", "product-owner"],
  ["loop-taller", "taller"],
  ["loop-research", "research"],
  ["loop-artist", "artist"],
  ["asistente", "asistente"],
] as const;

before(async () => {
  raw = await resetTestDb();
  ({ db: dbi, close: closeDb } = makeDb());
  pid = (await raw.query(`select id from projects where slug = 'zigzag'`)).rows[0].id;
});
after(async () => {
  await runner.waitForAllRuns();
  await loopSettled();
  await closeDb?.();
  await raw?.end();
});

beforeEach(async () => {
  await loopSettled();
  await raw.query(`update runner_settings set company_paused = false`);
  await raw.query(`update projects set runs_paused = (id <> $1)`, [pid]);
  await raw.query(`delete from domain_events`);
  await raw.query(`delete from events where project_id = $1`, [pid]);
  await raw.query(`delete from questions where project_id = $1`, [pid]);
  await raw.query(`delete from run_locks`);
  await raw.query(`delete from agent_runs`);
  await raw.query(`delete from tasks where project_id = $1`, [pid]);
  // Only this file's runner agents can run, so every want is one of the rules under test.
  await raw.query(`delete from agents where slug in (${AGENTS.map((_, i) => `$${i + 1}`).join(", ")})`, AGENTS.map((a) => a[0]));
  await raw.query(`update agents set adapter = 'none' where adapter = 'claude_code'`);
  for (const [slug, role] of AGENTS) {
    const [a] = await db()
      .insert(agents)
      .values({ slug, name: slug, role, kind: "coder", adapter: "claude_code", projectId: role === "asistente" ? null : pid, roleTemplate: role } as never)
      .returning();
    A[slug] = a!.id;
  }
});

let seq = 0;
type Task = typeof tasks.$inferSelect;
const ticket = async (fields: Json = {}): Promise<Task> => {
  seq += 1;
  const [t] = await db()
    .insert(tasks)
    .values({ projectId: pid, kind: "ticket", key: `ZIG-O${seq}`, title: `Ticket ${seq}`, status: "Ready", workType: "code", statusChangedAt: minutesAgo(1), ...fields } as never)
    .returning();
  return t!;
};
const idea = async (fields: Json = {}): Promise<Task> => {
  seq += 1;
  const [t] = await db()
    .insert(tasks)
    .values({ projectId: pid, kind: "idea", key: `ZIG-IDEA${seq}`, title: `Idea ${seq}`, status: "Open", stage: "idea", ...fields } as never)
    .returning();
  return t!;
};
const initiative = async (key: string, title: string, status: string): Promise<Task> =>
  (await db().insert(tasks).values({ projectId: pid, kind: "initiative", key, title, status } as never).returning())[0]!;
const event = (type: string, fields: Json = {}) =>
  db()
    .insert(events)
    .values({ projectId: pid, taskId: null, taskKey: null, type, actor: { agent: "test", session_id: "loop-on" }, payload: {}, ...fields } as never);
const endedRun = async (slug: string, key: string | null, fields: Json = {}) =>
  (
    await db()
      .insert(agentRuns)
      .values({
        agentId: A[slug]!,
        projectId: pid,
        taskKey: key,
        workKey: key ? `task:${key}` : "general",
        role: AGENTS.find((x) => x[0] === slug)![1],
        status: "ok",
        trigger: "event",
        queuedAt: minutesAgo(10),
        startedAt: minutesAgo(10),
        endedAt: minutesAgo(9),
        ...fields,
      } as never)
      .returning()
  )[0]!;
const taskOf = async (id: string) => (await db().select().from(tasks).where(eq(tasks.id, id)))[0]!;
// One pass; the runs it queued as agent:key:rule.
const pass = async (env = ON) =>
  (await loopPass(db(), new Date(), { env, source: "test" })).queued.map((q) => `${q.agent}:${q.taskKey ?? "-"}:${q.rule}`).sort();
const queuedRuns = async () => {
  const slug = new Map(Object.entries(A).map(([s, id]) => [id, s]));
  return (await db().select().from(agentRuns).where(eq(agentRuns.status, "queued"))).map((r) => `${slug.get(r.agentId)}:${r.taskKey ?? "-"}`).sort();
};

// ---- docs/loop.md, rule by rule

test("rule ready-taller: an unowned code ticket in Ready gets Taller; [PRUEBA] and a plan not started get nobody", async () => {
  const t = await ticket();
  await ticket({ title: "[PRUEBA] guided step" });
  const ini = await initiative("ZIG-I9", "Plan", "Planning");
  await ticket({ parentId: ini.id });
  assert.deepEqual(await pass(), [`loop-taller:${t.key}:ready-taller`]);
  assert.deepEqual(await queuedRuns(), [`loop-taller:${t.key}`]);
});

test("rule ready-owner: a Ready ticket a PO owns gets that PO", async () => {
  const t = await ticket({ ownerAgent: A["loop-po"], workType: "research" });
  assert.deepEqual(await pass(), [`loop-po:${t.key}:ready-owner`]);
});

test("rule po-scoped-code: a code ticket the PO already ran on goes to Taller, handed over in the same write", async () => {
  const t = await ticket({ ownerAgent: A["loop-po"], statusChangedAt: minutesAgo(1) });
  await endedRun("loop-po", t.key);
  assert.deepEqual(await pass(), [`loop-taller:${t.key}:po-scoped-code`]);
  assert.equal((await taskOf(t.id)).ownerAgent, A["loop-taller"]);
  const assigned = await db()
    .select()
    .from(events)
    .where(and(eq(events.taskId, t.id), eq(events.type, "task.assigned")));
  assert.equal(assigned.length, 1);
  assert.equal((assigned[0]!.payload as Json).to_agent, "loop-taller");
});

test("rule answer-waiting: an answered question wakes whoever asked it; a dismissed one wakes nobody", async () => {
  const t = await ticket({ status: "Blocked" });
  const d = await ticket({ status: "Blocked" });
  const { DISMISSED_ANSWER } = await import("../src/mcp/questions.js");
  await db()
    .insert(questions)
    .values([
      { projectId: pid, taskId: t.id, question: "¿A o B?", askedBy: { agent: "loop-taller", session_id: "x" }, askedAt: minutesAgo(5), answer: "A", answeredAt: minutesAgo(1) },
      { projectId: pid, taskId: d.id, question: "¿C?", askedBy: { agent: "loop-taller", session_id: "x" }, askedAt: minutesAgo(5), answer: DISMISSED_ANSWER, answeredAt: minutesAgo(1) },
    ] as never);
  assert.deepEqual(await pass(), [`loop-taller:${t.key}:answer-waiting`]);
});

test("rule pr-feedback: a red CI or a review on a ticket In review gets Taller", async () => {
  const red = await ticket({ status: "In review" });
  const reviewed = await ticket({ status: "In review" });
  await ticket({ status: "In review" });
  await event("pr.ci_failed", { taskId: red.id, taskKey: red.key });
  await event("pr.reviewed", { taskId: reviewed.id, taskKey: reviewed.key });
  assert.deepEqual(await pass(), [`loop-taller:${red.key}:pr-feedback`, `loop-taller:${reviewed.key}:pr-feedback`].sort());
  const reasons = (await db().select().from(agentRuns).where(eq(agentRuns.status, "queued"))).map((r) => `${r.taskKey}:${r.reason}`).sort();
  assert.deepEqual(reasons, [`${red.key}:ci red`, `${reviewed.key}:pr review`].sort());
});

test("rule idea-stage: research, design and planning wake their owners; stage idea only for an owner's idea its PO owns", async () => {
  const r = await idea({ stage: "research" });
  const d = await idea({ stage: "design" });
  const p = await idea({ stage: "planning", ownerAgent: A["loop-po"] });
  const own = await idea({ stage: "idea", origin: "owner", ownerAgent: A["loop-po"] });
  await idea({ stage: "idea" });
  assert.deepEqual(await pass(), [`loop-research:${r.key}:idea-stage`, `loop-artist:${d.key}:idea-stage`, `loop-po:${p.key}:idea-stage`, `loop-po:${own.key}:idea-stage`].sort());
});

test("rule project-resumed: a project's runs resumed wake its PO once; the Artist that owns a Ready request there too", async () => {
  await event("project.runs_resumed");
  const req = await ticket({ ownerAgent: A["loop-artist"], origin: "owner", workType: "research" });
  assert.deepEqual(await pass(), [`loop-artist:${req.key}:ready-owner`, "loop-po:-:project-resumed"].sort());
  // Once: the PO's run since answers it.
  await raw.query(`update agent_runs set status = 'ok', started_at = now(), ended_at = now() where status = 'queued'`);
  assert.deepEqual(await pass(), []);
});

test("rule po-question: a PO's open question, not human-only, wakes Asistente on that ticket; a human-only one does not", async () => {
  const t = await ticket({ status: "Needs owner" });
  const h = await ticket({ status: "Needs owner" });
  await db()
    .insert(questions)
    .values([
      { projectId: pid, taskId: t.id, question: "¿Plazo?", askedBy: { agent: "loop-po", session_id: "y" }, askedAt: minutesAgo(1) },
      { projectId: pid, taskId: h.id, question: "¿Pagar?", askedBy: { agent: "loop-po", session_id: "y" }, askedAt: minutesAgo(1), humanOnly: true },
    ] as never);
  assert.deepEqual(await pass(), [`asistente:${t.key}:po-question`]);
});

test("rule owner-message: the owner's message in the company thread wakes Asistente; a project thread's does not", async () => {
  await event("thread.message", { payload: { thread_kind: "company", author: "owner" } });
  await event("thread.message", { payload: { thread_kind: "project", author: "owner" } });
  assert.deepEqual(await pass(), ["asistente:-:owner-message"]);
});

test("rule scenarios-first (El mundo): an approved behaviour with no hidden scenario wants the verifier, not the worker; a scenario written gives the ticket to Taller", async () => {
  const [qa] = await db()
    .insert(agents)
    .values({ slug: "loop-qa", name: "loop-qa", role: "qa", kind: "coder", adapter: "claude_code", projectId: pid, roleTemplate: "qa" } as never)
    .returning();
  await raw.query(`update projects set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{world}', '{"on": true}'::jsonb) where id = $1`, [pid]);
  try {
    const t = await ticket();
    const [b] = await db()
      .insert(behaviours)
      .values({ projectId: pid, taskId: t.id, text: "Cuando pido la lista, veo a todos.", state: "approved", recordedBy: { agent: "test", session_id: "loop-on" }, approvedAt: minutesAgo(1) } as never)
      .returning();
    assert.deepEqual(await pass(), [`loop-qa:${t.key}:scenarios-first`]);
    const [run] = await db().select().from(agentRuns).where(eq(agentRuns.agentId, qa!.id));
    assert.equal(run!.reason, SCENARIOS_REASON);
    // The verifier ran and wrote its scenario: the worker is wanted now.
    await raw.query(`update agent_runs set status = 'ok', started_at = now(), ended_at = now() where id = $1`, [run!.id]);
    await db().insert(scenarios).values({ projectId: pid, taskId: t.id, behaviourId: b!.id, steps: ["abre la lista"], check: "se ven todos", runId: run!.id } as never);
    assert.deepEqual(await pass(), [`loop-taller:${t.key}:ready-taller`]);
  } finally {
    await raw.query(`update projects set settings = settings - 'world' where id = $1`, [pid]);
    await raw.query(`delete from agent_runs where agent_id = $1`, [qa!.id]);
    await raw.query(`delete from agents where id = $1`, [qa!.id]);
  }
});

test("a landing frees every ticket it blocked, not only the first", async () => {
  const landed = await ticket({ status: "Merged", statusChangedAt: minutesAgo(1) });
  const a = await ticket({ statusChangedAt: minutesAgo(30) });
  const b = await ticket({ statusChangedAt: minutesAgo(30) });
  await db()
    .insert(taskBlockers)
    .values([
      { taskId: a.id, blockerId: landed.id },
      { taskId: b.id, blockerId: landed.id },
    ] as never);
  // Taller ran on one while it was still blocked: that run does not answer the want the landing started.
  await endedRun("loop-taller", a.key, { queuedAt: minutesAgo(20) });
  assert.deepEqual(await pass(), [`loop-taller:${a.key}:ready-taller`, `loop-taller:${b.key}:ready-taller`].sort());
});

test("rule held-by-ended-run: a ticket held by a run that ended is freed and its agent woken, in one write", async () => {
  const run = await endedRun("loop-taller", null, { queuedAt: minutesAgo(10) });
  const t = await ticket({
    status: "In progress",
    statusChangedAt: minutesAgo(5),
    owner: { agent: "loop-taller", session_id: runSession(run.id) },
    claimedAt: minutesAgo(5),
    leaseUntil: new Date(Date.now() + 20 * 60_000),
  });
  assert.deepEqual(await pass(), [`loop-taller:${t.key}:held-by-ended-run`]);
  const after = await taskOf(t.id);
  assert.equal(after.status, "Ready");
  assert.equal(after.owner, null);
  const released = await db()
    .select()
    .from(events)
    .where(and(eq(events.taskId, t.id), eq(events.type, "claim.released")));
  assert.equal(released.length, 1);
  // The queued run meets the want: a second pass changes nothing.
  assert.deepEqual(await pass(), []);
});

test("an expired lease is wanted again; a ticket a run handed back is nobody's", async () => {
  const run = await endedRun("loop-taller", null);
  const back = await ticket();
  await event("task.status", { taskId: back.id, taskKey: back.key, actor: { agent: "loop-taller", session_id: runSession(run.id) }, payload: { from: "In progress", to: "Ready" } });
  const expired = await ticket();
  await event("task.status", { taskId: expired.id, taskKey: expired.key, actor: { agent: "loop-taller", session_id: runSession(run.id) }, payload: { from: "In progress", to: "Ready" } });
  await event("claim.acquired", { taskId: expired.id, taskKey: expired.key, actor: { agent: "loop-taller", session_id: "run-0000000000000000" }, payload: { from: "Ready" } });
  await event("claim.expired", { taskId: expired.id, taskKey: expired.key, actor: { agent: "plania", session_id: "system" }, payload: { from: "In progress", to: "Ready" } });
  assert.deepEqual(await pass(), [`loop-taller:${expired.key}:ready-taller`]);
});

test("a step is wanted once its initiative is Active, or was built from an idea the owner said «Constrúyelo» to", async () => {
  const active = await initiative("ZIG-I1", "Activa", "Active");
  const built = await initiative("ZIG-I2", "Construida", "Planning");
  const held = await initiative("ZIG-I3", "En espera", "On hold");
  const s1 = await ticket({ parentId: active.id });
  const s2 = await ticket({ parentId: built.id });
  await ticket({ parentId: held.id });
  const i = await idea({ stage: "ready", origin: "owner", promotedTo: "ZIG-I2", status: "Open" });
  await event("pedido.construir", { taskId: i.id, taskKey: i.key });
  assert.deepEqual(await pass(), [`loop-taller:${s1.key}:ready-taller`, `loop-taller:${s2.key}:ready-taller`].sort());
});

test("a ticket created Ready, unowned Taller work, by anyone, gets Taller", async () => {
  const t = await ticket({ workType: "ops" });
  assert.deepEqual(await pass(), [`loop-taller:${t.key}:ready-taller`]);
});

test("after a run ends every waiting ticket of the PO and of Taller is wanted, and an owner's «Constrúyelo»", async () => {
  const ran = await ticket({ ownerAgent: A["loop-po"], workType: "research" });
  const other = await ticket({ ownerAgent: A["loop-po"], workType: "research" });
  const tal = await ticket({ ownerAgent: A["loop-taller"] });
  const asked = await idea({ stage: "ready", origin: "owner", ownerAgent: A["loop-po"] });
  await event("pedido.construir", { taskId: asked.id, taskKey: asked.key });
  await endedRun("loop-po", ran.key, { queuedAt: minutesAgo(0.5) });
  const out = (await loopPass(db(), new Date(), { env: ON, source: "run.ended" })).queued.map((q) => `${q.agent}:${q.taskKey}:${q.rule}`).sort();
  assert.deepEqual(out, [`loop-po:${other.key}:ready-owner`, `loop-taller:${tal.key}:ready-taller`, `loop-po:${asked.key}:build-asked`].sort());
  const [run] = await db().select().from(agentRuns).where(eq(agentRuns.taskKey, asked.key));
  assert.match(run!.reason!, /Constrúyelo/);
});

test("a switch that is off wants nothing; Asistente still answers in a paused project", async () => {
  await ticket();
  await event("thread.message", { payload: { thread_kind: "company", author: "owner" } });
  await db().update(projects).set({ runsPaused: true }).where(eq(projects.id, pid));
  assert.deepEqual(await pass(), ["asistente:-:owner-message"]);
  await raw.query(`delete from agent_runs`);
  await db().update(runnerSettings).set({ companyPaused: true });
  assert.deepEqual(await pass(), []);
});

test("one active run per slot; a run anyone queued (wake_agent, the screen) meets the want and is never ended", async () => {
  const t = await ticket();
  await db()
    .insert(agentRuns)
    .values({ agentId: A["loop-taller"]!, projectId: pid, taskKey: t.key, workKey: `task:${t.key}`, role: "taller", status: "queued", trigger: "owner", reason: "wake_agent" } as never);
  const extra = await ticket({ status: "Done" });
  await db()
    .insert(agentRuns)
    .values({ agentId: A["loop-taller"]!, projectId: pid, taskKey: extra.key, workKey: `task:${extra.key}`, role: "taller", status: "queued", trigger: "event", reason: "changes requested" } as never);
  assert.deepEqual(await pass(), []);
  assert.deepEqual(await queuedRuns(), [`loop-taller:${extra.key}`, `loop-taller:${t.key}`].sort());
});

// ---- Lost events, crashes, the write, the modes

test("a dropped event loses nothing: rows written with no event at all get their run within one pass", async () => {
  // Written straight into the database: no writeTx, no event, no nudge. The old table would never have queued it.
  const t = await ticket({ statusChangedAt: new Date() });
  assert.deepEqual(await queuedRuns(), []);
  const out = await loopPass(db(), new Date(), { env: ON, source: "timer" });
  assert.deepEqual(
    out.queued.map((q) => q.taskKey),
    [t.key],
  );
  assert.deepEqual(await queuedRuns(), [`loop-taller:${t.key}`]);
  // The run and its run.wanted are one write: same run id, same commit.
  const [run] = await db().select().from(agentRuns).where(eq(agentRuns.taskKey, t.key));
  const wanted = await db()
    .select()
    .from(domainEvents)
    .where(and(eq(domainEvents.type, "run.wanted" as never), eq(domainEvents.runId, run!.id)));
  assert.equal(wanted.length, 1);
  assert.equal((wanted[0]!.payload as Json).rule, "ready-taller");
  const logged = await db()
    .select()
    .from(events)
    .where(and(eq(events.type, "wake.queued"), eq(events.taskKey, t.key)));
  assert.equal((logged[0]!.payload as Json).from_event, "loop");
  assert.equal((logged[0]!.payload as Json).run_id, run!.id);
});

test("a crashed run answers nothing: its want comes back on the next pass, until it crashed twice", async () => {
  const t = await ticket({ statusChangedAt: minutesAgo(5) });
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await pass(), [`loop-taller:${t.key}:ready-taller`]);
    await raw.query(`update agent_runs set status = 'fail', stop_reason = 'start_lost', ended_at = now() where task_key = $1 and status = 'queued'`, [t.key]);
  }
  // Twice: the step is the owner's (its card says the run could not start), not queued every minute.
  assert.deepEqual(await pass(), []);
});

test("a write through writeTx nudges a pass: the run is queued before the write returns", async () => {
  const t = await ticket({ status: "Backlog" });
  await writes.setTask(db(), { project: "zigzag", key: t.key, status: "Ready", version: t.version } as never, { actor: { agent: "test", session_id: "loop-on" } });
  assert.deepEqual(await queuedRuns(), [`loop-taller:${t.key}`]);
});

test("on the service a write does not wait for its pass, and writers share one pending pass", async () => {
  // Two nudges before the pass starts are one pass.
  const first = nudgeLoop(db(), ["task.created"], ON);
  assert.equal(nudgeLoop(db(), ["task.status"], ON), first);
  await first;
  // A type the plan's wants do not read asks for no pass.
  assert.notEqual(nudgeLoop(db(), ["note"], ON), nudgeLoop(db(), ["note"], ON));
  await loopSettled();
  // Without PLANIA_LOOP_WAIT (the service), the write returns once it committed; its pass queues the run after.
  const t = await ticket({ status: "Backlog" });
  delete process.env.PLANIA_LOOP_WAIT;
  try {
    await writes.setTask(db(), { project: "zigzag", key: t.key, status: "Ready", version: t.version } as never, { actor: { agent: "test", session_id: "loop-on" } });
    assert.deepEqual(await queuedRuns(), [], "the write returned before its pass queued anything");
    await loopSettled();
    assert.deepEqual(await queuedRuns(), [`loop-taller:${t.key}`]);
  } finally {
    process.env.PLANIA_LOOP_WAIT = "1";
  }
});

test("on the service a burst of writes pushes the pass back until they pause, and never past a second", async () => {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  delete process.env.PLANIA_LOOP_WAIT;
  try {
    // Nudges 50 ms apart for 400 ms share one pass, which starts 100 ms after the last of them.
    const t0 = Date.now();
    const first = nudgeLoop(db(), ["task.status"], ON);
    for (let i = 0; i < 8; i++) {
      await sleep(50);
      assert.equal(nudgeLoop(db(), ["task.status"], ON), first);
    }
    await first;
    assert.ok(Date.now() - t0 >= 450, `the pass waited for the writes to pause (${Date.now() - t0} ms)`);
    // A burst that does not pause still gets its pass about a second after its first write.
    const t1 = Date.now();
    let ended = false;
    void nudgeLoop(db(), ["task.status"], ON).then(() => (ended = true));
    while (!ended && Date.now() - t1 < 3000) {
      await sleep(40);
      void nudgeLoop(db(), ["task.status"], ON);
    }
    assert.ok(ended, "the pass ran during the burst");
    assert.ok(Date.now() - t1 < 1800, `within about a second (${Date.now() - t1} ms)`);
  } finally {
    process.env.PLANIA_LOOP_WAIT = "1";
    await loopSettled();
  }
});

test("PLANIA_LOOP: on by default (and for any unknown value); shadow and off queue nothing; wakes off queue nothing", async () => {
  assert.equal(loopMode({}), "on");
  assert.equal(loopMode({ PLANIA_LOOP: "nonsense" }), "on");
  assert.equal(loopMode({ PLANIA_LOOP: " Shadow " }), "shadow");
  assert.equal(loopMode({ PLANIA_LOOP: "off" }), "off");
  const t = await ticket();
  assert.deepEqual(await pass({ PLANIA_LOOP: "off", PLANIA_EVENT_WAKES: "1" } as NodeJS.ProcessEnv), []);
  assert.deepEqual(await pass({ PLANIA_LOOP: "shadow", PLANIA_EVENT_WAKES: "1" } as NodeJS.ProcessEnv), []);
  // Shadow says what it would queue.
  const diffs = await db()
    .select()
    .from(events)
    .where(and(eq(events.type, "loop.diff"), eq(events.projectId, pid)));
  assert.ok(diffs.some((e) => (e.payload as Json).task_key === t.key));
  // Wakes off in the process and in the caller's environment: nothing, as the wake table did.
  delete process.env.PLANIA_EVENT_WAKES;
  try {
    assert.deepEqual(await pass({ PLANIA_LOOP: "on" } as NodeJS.ProcessEnv), []);
  } finally {
    process.env.PLANIA_EVENT_WAKES = "1";
  }
  assert.deepEqual(await queuedRuns(), []);
});

test("admission starts the run the loop queued", async () => {
  const scratch = mkdtempSync(path.join(tmpdir(), "plania-loop-on-"));
  const repo = path.join(scratch, "repo");
  mkdirSync(repo, { recursive: true });
  await db()
    .update(projects)
    .set({ settings: sql`${projects.settings} || ${JSON.stringify({ local: { repo_path: repo } })}::jsonb` } as never)
    .where(eq(projects.id, pid));
  await db().update(runnerSettings).set({ maxConcurrent: 10, cooldownMinutes: 0, maxStartsPerMinute: 100 } as never);
  await raw.query(`delete from docs where project_id = $1 and title = 'Prompt: Taller'`, [pid]);
  await db()
    .insert(docs)
    .values({ projectId: pid, title: "Prompt: Taller", markdown: "# Prompt: Taller", actor: { agent: "test", session_id: "s" } } as never);
  await raw.query(`delete from plan_readings`);
  await db()
    .insert(planReadings)
    .values({ at: new Date(), source: "stream", status: "allowed", fiveHourPct: 10, fiveHourResetsAt: new Date(Date.now() + 3 * 3_600_000) } as never);
  const t = await ticket();
  const spawned: string[] = [];
  const { EventEmitter } = await import("node:events");
  const { PassThrough } = await import("node:stream");
  const deps = {
    env: { ...ON, HOME: scratch, PATH: "/usr/bin:/bin", PLANIA_RUNNER_TOKEN: "runner-token", PLANIA_PROMPTS_PROJECT: "zigzag", CLAUDE_CODE_BIN: "/fake/bin/claude", PLANIA_WORKER_ID: "test:main", PLANIA_WORKER_MAX_RUNS: "50" } as NodeJS.ProcessEnv,
    logDir: path.join(scratch, "logs"),
    tmpDir: path.join(scratch, "tmp"),
    worktreeRoot: path.join(scratch, "worktrees"),
    graceMs: 10,
    liveFlushMs: 0,
    footprints: false,
    git: async () => ({ code: 0, stdout: "", stderr: "" }),
    spawn: (_cmd: string, args: string[]) => {
      spawned.push(args.join(" "));
      const c = Object.assign(new EventEmitter(), { pid: 91_000, stdout: new PassThrough(), stderr: new PassThrough() });
      setImmediate(() => {
        c.stdout.end();
        c.emit("exit", 0, null);
      });
      return c;
    },
    kill: () => undefined,
    reportTokens: async () => undefined,
    probeUsage: async () => null,
    machine: () => ({ freeMb: 99_999, freeDiskGb: 999 }),
  };
  const out = await runner.admit(db(), new Date(), deps as never);
  await runner.waitForAllRuns();
  assert.equal(out.started, 1, JSON.stringify([...out.outcomes]));
  const [run] = await db()
    .select()
    .from(agentRuns)
    .where(and(eq(agentRuns.taskKey, t.key), inArray(agentRuns.agentId, [A["loop-taller"]!])));
  assert.notEqual(run!.startedAt, null);
  assert.equal(spawned.length, 1);
});
