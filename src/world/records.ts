// PLA-I84-1 (El mundo, the fork's PLA-I3-8 on Postgres): behaviours, hidden scenarios and their results, and the rules around them (docs/world.md).
//
//   behaviour  the owner's own words for what a change must do («Cuando yo… veo…»). The owner's screen adds one
//              approved, or approves one an agent recorded (proposed). An agent never approves.
//   scenario   written by a verifier run from one approved behaviour, before any worker starts: steps (intent, plain
//              lines) and one fixed executable check. Hidden: steps and check leave the server only to a verifier run
//              and to the owner's screen. Every other caller sees that a behaviour has scenarios and how they stand.
//   result     one run of a scenario's check on the change's old version (the commit it branched from) or new one (the
//              head of its branch), recorded by a verifier run with scenario.passed / scenario.failed in the same write.
//   proof      a scenario whose latest old result failed and latest new result passed. One that passes on the old
//              version proves nothing (the behaviour was already true) and never counts. A ticket with approved
//              behaviours reaches In review only when each one has a proven scenario (assertScenarioProof).
//
// Who the caller is comes from the server, never from what the caller says: callerOf reads the run token behind the
// MCP connection (src/auth/tokens.ts, identity.runId). Only a live run the judge rule names a verifier (src/runner/judge.ts:
// on the four functions the verifier function; on the ten roles a run of role qa, the QA lane's seat, the verifier of
// docs/sealed-runs.md) is a verifier, and never the run whose session holds the ticket's claim (PLA-I86-1). The owner is the screen's cookie (human). Everyone else, agent tokens,
// other runs and connections with no token alike, is a worker for what they may read.
import type { Identity } from "../auth/tokens.js";
import type { Db } from "../db/client.js";
import type { Actor, BehaviourRow, Project, ScenarioOutcome, ScenarioResultRow, ScenarioRow, ScenarioVersion, Task, WalkRepairRow, WalkRow, WalkStepData } from "../db/schema.js";
import { stepLine } from "../../ui/src/lib/walk.js";
import { countingResults, supersededIds, walkOfScenario } from "./walk-rules.js";
import { ToolError } from "../mcp/errors.js";
import { findProject, requireTask } from "../mcp/queries.js";
import { writeTx, type Ctx, type Q } from "../mcp/tx.js";
import { emitDomainEvent } from "../store/domain-events.js";
import { and, asc, eq, notExists, sql } from "drizzle-orm";
import { agentRuns, behaviours, scenarioResults, scenarios, tasks, walkRepairs, walks } from "../db/schema.js";
import { worldOn } from "./settings.js";
import { ST } from "../state/status.js";
import { holdsClaim, judgesAsVerifier } from "../runner/judge.js";
import { SIMULATED_PREFIX } from "../runner/queue.js";

export const BEHAVIOUR_TEXT_MAX = 500;
export const SCENARIO_STEPS_MAX = 20;
export const SCENARIO_STEP_MAX = 300;
export const SCENARIO_CHECK_MAX = 1000;
export const RESULT_NOTE_MAX = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// ---- Who is calling

export type Caller = { kind: "owner" } | { kind: "verifier"; runId: string; projectId: string; taskKey: string | null } | { kind: "worker" };

/** The caller as the server knows it: the screen's cookie, a verifier run's own token, or anyone else. */
export async function callerOf(db: Q, input: { human?: boolean; identity?: Pick<Identity, "runId"> | null }): Promise<Caller> {
  if (input.human) return { kind: "owner" };
  const runId = input.identity?.runId;
  if (!runId || !UUID.test(runId)) return { kind: "worker" };
  const [run] = await db.select().from(agentRuns).where(eq(agentRuns.id, runId)).limit(1);
  // PLA-I86-1: the judge rule, not the role alone: a worker function never judges, whatever role it runs as.
  if (!run || !["starting", "running"].includes(run.status) || !judgesAsVerifier(run) || run.trigger === "trial" || run.lane !== "work") return { kind: "worker" };
  // PLA-I86-8: a simulated user's walk (work key simuser:<id>, src/runner/queue.ts) runs on the verifier's seat but never
  // judges: its result never counts as proof of a behaviour.
  if (run.workKey.startsWith(SIMULATED_PREFIX)) return { kind: "worker" };
  return { kind: "verifier", runId: run.id, projectId: run.projectId, taskKey: run.taskKey };
}

/** A verifier on this project (and on this ticket, when its run has one), or VERIFIER_ONLY. */
export function verifierFor(caller: Caller, p: Project, t: Task): Extract<Caller, { kind: "verifier" }> {
  if (caller.kind !== "verifier" || caller.projectId !== p.id || (caller.taskKey !== null && caller.taskKey !== t.key)) {
    throw new ToolError("VERIFIER_ONLY", { key: t.key, hint: "hidden scenarios are written and judged by the QA lane's own run; build to the behaviours instead (list_behaviours)" });
  }
  // PLA-I86-1: the run that holds the ticket's claim is building it, so it never writes or judges its scenarios.
  if (holdsClaim(caller.runId, t)) {
    throw new ToolError("VERIFIER_ONLY", { key: t.key, reason: "built_by_this_run", hint: "the run building this ticket never writes or judges its hidden scenarios; a verifier run that did not build it does" });
  }
  return caller;
}

const requireWorld = (p: Project) => {
  if (!worldOn(p.settings)) throw new ToolError("WORLD_OFF", { project: p.slug });
};

// ---- Reading the state of a ticket's behaviours

// PLA-I84-3: needs_review (a walk Plania could not replay on the new version, «sin revisar») and superseded (replaced by
// the owner's walk) never count as passing or as proof.
export type ScenarioProof = "proven" | "passes_on_old" | "failing" | "unproven" | "needs_review" | "superseded";
export type BehaviourStatus = "waiting_owner" | "waiting_scenarios" | "unproven" | "failing" | "not_proof" | "proven" | "needs_review" | "retired";

const latest = (rows: ScenarioResultRow[], version: ScenarioVersion): ScenarioResultRow | undefined =>
  rows.filter((r) => r.version === version).sort((a, b) => b.at.getTime() - a.at.getTime())[0];

/** The change's two versions: old, the merge base; new, the branch head. */
export type Versions = { old: string; new: string };
/** Two spellings of one commit (a full id and a prefix of at least 7). */
export const sameCommit = (a: string, b: string) => a.length >= 7 && b.length >= 7 && (a.startsWith(b) || b.startsWith(a));

/** PLA-I84-2: the results that count: Plania's own runs of the check that ended (never a verifier's report, never an
 * error). */
export const isPlaniaResult = (r: Pick<ScenarioResultRow, "by" | "outcome">): boolean => r.by === "plania" && r.outcome !== "error";
const counting = (rows: ScenarioResultRow[]) => rows.filter(isPlaniaResult);

/** A scenario's standing from Plania's results: proof only when its latest old result failed and its latest new one
 * passed. With versions, only results at the change's current merge base and head count: a push un-proves. */
export function proofOf(results: ScenarioResultRow[], versions?: Versions | null): ScenarioProof {
  const rows = counting(results);
  const at = (v: ScenarioVersion) => latest(versions ? rows.filter((r) => sameCommit(r.commit, versions[v])) : rows, v);
  const old = at("old");
  const now = at("new");
  if (old?.passed) return "passes_on_old";
  if (now && !now.passed) return "failing";
  if (old && !old.passed && now?.passed) return "proven";
  return "unproven";
}

export function statusOf(b: BehaviourRow, proofs: ScenarioProof[]): BehaviourStatus {
  if (b.state === "retired") return "retired";
  if (b.state === "proposed") return "waiting_owner";
  const live = proofs.filter((x) => x !== "superseded"); // PLA-I84-3: replaced scenarios are history only
  if (!live.length) return "waiting_scenarios";
  if (live.includes("failing")) return "failing";
  if (live.includes("proven")) return "proven";
  if (live.includes("needs_review")) return "needs_review";
  if (live.every((x) => x === "passes_on_old")) return "not_proof";
  return "unproven";
}

type Loaded = { behaviours: BehaviourRow[]; scenarios: ScenarioRow[]; results: ScenarioResultRow[]; walks: WalkRow[]; repairs: WalkRepairRow[] };
async function loadFor(db: Q, taskId: string): Promise<Loaded> {
  const b = await db.select().from(behaviours).where(eq(behaviours.taskId, taskId)).orderBy(asc(behaviours.createdAt));
  const s = await db.select().from(scenarios).where(eq(scenarios.taskId, taskId)).orderBy(asc(scenarios.createdAt));
  const results = await db.select().from(scenarioResults).where(eq(scenarioResults.taskId, taskId)).orderBy(asc(scenarioResults.at));
  // PLA-I84-3: saved walks decide which scenarios are superseded or «sin revisar»; repairs are shown to the owner.
  const walksSaved = await db.select().from(walks).where(and(eq(walks.taskId, taskId), eq(walks.state, "saved")));
  const repairs = walksSaved.length ? await db.select().from(walkRepairs).where(eq(walkRepairs.taskId, taskId)).orderBy(asc(walkRepairs.at)) : [];
  return { behaviours: b, scenarios: s, results, walks: walksSaved, repairs };
}

/** PLA-I84-3: one scenario's standing, with the owner's walks applied (src/world/walk-rules.ts). */
function proofWithWalks(l: Loaded, s: ScenarioRow, superseded: Set<string>, versions?: Versions | null): ScenarioProof {
  if (superseded.has(s.id)) return "superseded";
  const w = walkOfScenario(l.walks, s.id);
  if (w?.review === "needs_review") return "needs_review";
  return proofOf(countingResults(l.results.filter((x) => x.scenarioId === s.id), w), versions);
}

export type BehaviourView = {
  id: string;
  text: string;
  state: BehaviourRow["state"];
  status: BehaviourStatus;
  scenarios: number;
  // Only for a verifier run and the owner's screen.
  hidden?: {
    id: string;
    steps: string[];
    check: string;
    proof: ScenarioProof;
    superseded?: boolean;
    walk?: WalkView;
    results: { version: ScenarioVersion; commit: string; passed: boolean; by: "plania" | "verifier"; outcome: ScenarioOutcome | null; exit_code: number | null; tail: string | null; lane: string | null; note: string | null; at: string }[];
  }[];
};

// PLA-I84-3: a walk-made scenario's walk, for the verifier (to repair it) and the owner (with every repair).
export type WalkView = {
  id: string;
  steps: WalkStepData[];
  lines: string[];
  review: WalkRow["review"];
  review_step: number | null;
  stripped: number;
  repairs: { step: number; before: WalkStepData; after: WalkStepData; before_line: string; after_line: string; note: string | null; by: Actor; run_id: string | null; at: string }[];
};

const walkView = (w: WalkRow, repairs: WalkRepairRow[]): WalkView => ({
  id: w.id,
  steps: w.steps,
  lines: w.steps.map((x) => stepLine(x)),
  review: w.review,
  review_step: w.reviewStep,
  stripped: w.stripped,
  repairs: repairs
    .filter((r) => r.walkId === w.id)
    .map((r) => ({ step: r.step, before: r.before, after: r.after, before_line: stepLine(r.before), after_line: stepLine(r.after), note: r.note, by: r.actor, run_id: r.runId, at: r.at.toISOString() })),
});

function views(l: Loaded, withHidden: boolean, versions?: Versions | null): BehaviourView[] {
  const superseded = supersededIds(l.walks);
  return l.behaviours.map((b) => {
    const mine = l.scenarios.filter((s) => s.behaviourId === b.id);
    const proofs = mine.map((s) => proofWithWalks(l, s, superseded, versions));
    const v: BehaviourView = { id: b.id, text: b.text, state: b.state, status: statusOf(b, proofs), scenarios: mine.filter((s) => !superseded.has(s.id)).length };
    if (withHidden) {
      v.hidden = mine.map((s, i) => ({
        id: s.id,
        steps: s.steps,
        check: s.check,
        proof: proofs[i]!,
        ...(superseded.has(s.id) ? { superseded: true } : {}),
        ...(walkOfScenario(l.walks, s.id) ? { walk: walkView(walkOfScenario(l.walks, s.id)!, l.repairs) } : {}),
        results: l.results
          .filter((x) => x.scenarioId === s.id)
          .sort((a, b2) => a.at.getTime() - b2.at.getTime())
          .map((x) => ({ version: x.version, commit: x.commit, passed: x.passed, by: x.by, outcome: x.outcome, exit_code: x.exitCode, tail: x.tail, lane: x.lane, note: x.note, at: x.at.toISOString() })),
      }));
    }
    return v;
  });
}

/** list_behaviours: a ticket's behaviours and how each stands. Steps and checks only for a verifier and the owner. */
export async function listBehaviours(db: Db, input: { project: string; key: string }, caller: Caller, versionsOf?: VersionsOf) {
  const p = await findProject(db, input.project);
  requireWorld(p);
  const t = await requireTask(db, p.id, input.key);
  const hidden = caller.kind === "owner" || (caller.kind === "verifier" && caller.projectId === p.id && (caller.taskKey === null || caller.taskKey === t.key));
  // PLA-I84-2: standing at the change's current versions when they can be read here.
  const versions = versionsOf ? await versionsOf(p, t).catch(() => null) : null;
  return { key: t.key, behaviours: views(await loadFor(db, t.id), hidden, versions), hidden_shown: hidden };
}

/** Approved behaviours with no scenario yet: the verifier's turn before any worker's. False when the world is off. */
export async function scenariosPending(db: Q, project: Pick<Project, "settings">, taskId: string): Promise<boolean> {
  if (!worldOn(project.settings)) return false;
  const [hit] = await db
    .select({ id: behaviours.id })
    .from(behaviours)
    .where(and(eq(behaviours.taskId, taskId), eq(behaviours.state, "approved"), notExists(db.select({ x: sql`1` }).from(scenarios).where(eq(scenarios.behaviourId, behaviours.id)))))
    .limit(1);
  return !!hit;
}

/** PLA-I84-2: what the In review proof needs from outside the write: the change's versions (git, read before the
 * transaction; null when unreadable) and, from finish, what Plania's pass of the checks did. */
export type WorldProof = { versions: Versions | null; checks?: Record<string, unknown> };

const PROOF_HINT = "finish runs the hidden checks on the old and the new version; make the failing behaviours true as the owner describes them";

/** In review needs a proven scenario for every approved behaviour (world on only), proven by Plania's own runs at the
 * change's current merge base and head. Names behaviours, never steps. */
export async function assertScenarioProof(tx: Q, p: Pick<Project, "settings">, t: Pick<Task, "id" | "key">, world?: WorldProof): Promise<void> {
  if (!worldOn(p.settings)) return;
  const l = await loadFor(tx, t.id);
  if (!l.behaviours.some((b) => b.state === "approved")) return;
  const versions = world?.versions ?? null;
  const v = views(l, false, versions).filter((b) => b.state === "approved");
  const checks = world?.checks ? { checks: world.checks } : {};
  if (!versions) {
    throw new ToolError("SCENARIO_NOT_PROOF", { key: t.key, reason: "versions_unknown", behaviours: v.map((b) => ({ id: b.id, text: b.text, status: b.status })), ...checks, hint: "the change's versions could not be read on this machine: " + PROOF_HINT });
  }
  const open = v.filter((b) => b.status !== "proven");
  if (open.length) {
    throw new ToolError("SCENARIO_NOT_PROOF", { key: t.key, behaviours: open.map((b) => ({ id: b.id, text: b.text, status: b.status })), ...checks, hint: PROOF_HINT });
  }
}

/** The versions set_task and batch read before their write, for an agent's move to In review with the world on. */
export async function readWorldProof(db: Q, p: Project, key: string, status: string | undefined, ctx: Ctx, versionsOf: VersionsOf): Promise<WorldProof | undefined> {
  if (status !== ST.inReview || ctx.human || ctx.system || !worldOn(p.settings)) return undefined;
  const [t] = await db.select().from(tasks).where(and(eq(tasks.projectId, p.id), eq(tasks.key, key))).limit(1);
  if (!t) return undefined;
  return { versions: await versionsOf(p, t).catch(() => null) };
}

// ---- Writing

const cleanText = (s: string, max: number, field: string): string => {
  const t = s.trim();
  if (!t || t.length > max) throw new ToolError("INVALID_FILTER", { field, hint: `1 to ${max} characters` });
  return t;
};

/** An agent records the owner's own words: proposed until the owner approves it on the screen. */
export async function proposeBehaviour(db: Db, input: { project: string; key: string; text: string }, ctx: Ctx) {
  const p = await findProject(db, input.project);
  requireWorld(p);
  const text = cleanText(input.text, BEHAVIOUR_TEXT_MAX, "text");
  return writeTx(db, p, ctx, async (tx, emit) => {
    const t = await requireTask(tx, p.id, input.key);
    // The write's clock: read once inside the callback, after the write lock (never the column default, which is the
    // transaction's start, before the lock).
    const at = new Date();
    const [b] = await tx
      .insert(behaviours)
      .values({ projectId: p.id, taskId: t.id, text, state: ctx.human ? "approved" : "proposed", recordedBy: ctx.actor, createdAt: at, updatedAt: at, ...(ctx.human ? { approvedAt: at } : {}) })
      .returning();
    if (!b) throw new Error("behaviour insert returned nothing");
    await emit("behaviour.recorded", { id: t.id, key: t.key }, { behaviour_id: b.id, state: b.state });
    return { key: t.key, behaviour: { id: b.id, text: b.text, state: b.state } };
  });
}

/** The owner's screen: approve (or retire) a behaviour. Never reachable from MCP. */
export async function decideBehaviour(db: Db, input: { project: string; key: string; id: string; state: "approved" | "retired" }, ctx: Ctx) {
  if (!ctx.human) throw new ToolError("VERIFIER_ONLY", { hint: "only the owner's screen approves a behaviour" });
  const p = await findProject(db, input.project);
  requireWorld(p);
  return writeTx(db, p, ctx, async (tx, emit) => {
    const t = await requireTask(tx, p.id, input.key);
    const [b] = UUID.test(input.id) ? await tx.select().from(behaviours).where(and(eq(behaviours.id, input.id), eq(behaviours.taskId, t.id))).limit(1) : [];
    if (!b) throw new ToolError("BEHAVIOUR_NOT_FOUND", { id: input.id });
    const at = new Date();
    const [row] = await tx
      .update(behaviours)
      .set({ state: input.state, updatedAt: at, ...(input.state === "approved" ? { approvedAt: at } : {}) })
      .where(eq(behaviours.id, b.id))
      .returning();
    await emit(input.state === "approved" ? "behaviour.approved" : "behaviour.retired", { id: t.id, key: t.key }, { behaviour_id: b.id });
    return { key: t.key, behaviour: { id: row!.id, text: row!.text, state: row!.state } };
  });
}

/** PLA-259: the behaviours recorded on an order (not retired), for the plan card. */
export async function orderBehaviours(db: Q, projectId: string, orderKey: string): Promise<{ id: string; text: string }[]> {
  const [t] = await db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.projectId, projectId), eq(tasks.key, orderKey))).limit(1);
  if (!t) return [];
  const rows = await db.select().from(behaviours).where(eq(behaviours.taskId, t.id)).orderBy(asc(behaviours.createdAt));
  return rows.filter((b) => b.state !== "retired").map((b) => ({ id: b.id, text: b.text }));
}

/**
 * PLA-259, the owner's «Empezar» on a plan: the behaviours he kept move from the order to the step that ends the plan,
 * approved, in one write. items is the card as he left it (an id keeps and may reword one, no id adds one, an empty
 * text or a missing id retires it); without items every recorded one is kept as written. Never reachable from MCP.
 */
export async function adoptBehaviours(db: Db, input: { project: string; from: string; to: string; items?: { id?: string; text: string }[] }, ctx: Ctx) {
  if (!ctx.human) throw new ToolError("VERIFIER_ONLY", { hint: "only the owner's screen approves a behaviour" });
  const p = await findProject(db, input.project);
  requireWorld(p);
  return writeTx(db, p, ctx, async (tx, emit) => {
    const from = await requireTask(tx, p.id, input.from);
    const to = await requireTask(tx, p.id, input.to);
    const had = (await tx.select().from(behaviours).where(eq(behaviours.taskId, from.id))).filter((b) => b.state !== "retired");
    const items = (input.items ?? had.map((b) => ({ id: b.id, text: b.text }))).map((x) => ({ id: x.id, text: x.text.trim() }));
    const at = new Date();
    const kept: string[] = [];
    for (const item of items) {
      if (!item.text) continue;
      const text = cleanText(item.text, BEHAVIOUR_TEXT_MAX, "text");
      const old = item.id ? had.find((b) => b.id === item.id) : undefined;
      const [row] = old
        ? await tx.update(behaviours).set({ taskId: to.id, text, state: "approved", approvedAt: at, updatedAt: at }).where(eq(behaviours.id, old.id)).returning()
        : await tx.insert(behaviours).values({ projectId: p.id, taskId: to.id, text, state: "approved", recordedBy: ctx.actor, approvedAt: at, createdAt: at, updatedAt: at }).returning();
      kept.push(row!.id);
      await emit("behaviour.approved", { id: to.id, key: to.key }, { behaviour_id: row!.id, from: from.key });
    }
    for (const b of had.filter((x) => !kept.includes(x.id))) {
      await tx.update(behaviours).set({ state: "retired", updatedAt: at }).where(eq(behaviours.id, b.id));
      await emit("behaviour.retired", { id: from.id, key: from.key }, { behaviour_id: b.id });
    }
    return { key: to.key, approved: kept };
  });
}

export type ScenarioInput = { project: string; key: string; behaviour_id: string; steps: string[]; check: string };

/** A verifier writes one hidden scenario from an approved behaviour. */
export async function writeScenario(db: Db, input: ScenarioInput, caller: Caller, ctx: Ctx) {
  const p = await findProject(db, input.project);
  requireWorld(p);
  const steps = (input.steps ?? []).map((s, i) => cleanText(String(s), SCENARIO_STEP_MAX, `steps.${i}`));
  if (!steps.length || steps.length > SCENARIO_STEPS_MAX) throw new ToolError("INVALID_FILTER", { field: "steps", hint: `1 to ${SCENARIO_STEPS_MAX} lines of intent` });
  const check = cleanText(input.check, SCENARIO_CHECK_MAX, "check");
  return writeTx(db, p, ctx, async (tx, emit) => {
    const t = await requireTask(tx, p.id, input.key);
    const v = verifierFor(caller, p, t);
    const [b] = UUID.test(input.behaviour_id) ? await tx.select().from(behaviours).where(and(eq(behaviours.id, input.behaviour_id), eq(behaviours.taskId, t.id))).limit(1) : [];
    if (!b) throw new ToolError("BEHAVIOUR_NOT_FOUND", { id: input.behaviour_id });
    if (b.state !== "approved") throw new ToolError("BEHAVIOUR_NOT_APPROVED", { id: b.id, state: b.state });
    const [s] = await tx.insert(scenarios).values({ projectId: p.id, taskId: t.id, behaviourId: b.id, steps, check, runId: v.runId, createdAt: new Date() }).returning();
    if (!s) throw new Error("scenario insert returned nothing");
    // The log names the behaviour and the scenario's id; never its steps or check.
    await emit("scenario.written", { id: t.id, key: t.key }, { behaviour_id: b.id, scenario_id: s.id });
    return { key: t.key, scenario: { id: s.id, behaviour_id: b.id } };
  });
}

export type ResultInput = { project: string; scenario_id: string; version: ScenarioVersion; commit: string; passed: boolean; note?: string };
/** The change's two versions, read outside the write (git); null when they cannot be read. */
export type VersionsOf = (p: Project, t: Task) => Promise<{ old: string; new: string } | null>;

/** PLA-I84-2: Plania's own run of a scenario's check, the only kind that counts. Written as soon as it is known, so a
 * crash keeps what was measured. An error is kept (its tail helps the verifier repair the check) but never counts. */
export async function recordPlaniaResult(
  db: Db,
  p: Project,
  t: Pick<Task, "key">,
  s: Pick<ScenarioRow, "id" | "behaviourId">,
  r: { version: ScenarioVersion; commit: string; outcome: ScenarioOutcome; exitCode: number | null; durationMs: number; tail: string; lane: "sandbox" | "entrega" | "iniciativa" },
  ctx: Ctx,
) {
  return writeTx(db, p, ctx, async (tx, emit) => {
    const task = await requireTask(tx, p.id, t.key);
    const passed = r.outcome === "passed";
    const [row] = await tx
      .insert(scenarioResults)
      .values({ projectId: p.id, taskId: task.id, scenarioId: s.id, version: r.version, commit: r.commit, passed, by: "plania", outcome: r.outcome, exitCode: r.exitCode, durationMs: r.durationMs, tail: r.tail ? r.tail.slice(-4000) : null, lane: r.lane, note: null, runId: null, at: new Date() })
      .returning();
    if (!row) throw new Error("scenario result insert returned nothing");
    // A domain event is a fact Plania measured: ids only, never steps, a check or a tail.
    if (r.outcome !== "error") await emitDomainEvent(tx, { type: passed ? "scenario.passed" : "scenario.failed", projectId: p.id, taskKey: task.key, runId: null, payload: { scenario_id: s.id, behaviour_id: s.behaviourId, version: r.version, commit: r.commit } });
    await emit("scenario.result", { id: task.id, key: task.key }, { behaviour_id: s.behaviourId, scenario_id: s.id, version: r.version, passed, by: "plania", outcome: r.outcome });
    return row;
  });
}

/** A verifier reports one run of a scenario's check. PLA-I84-2: kept as a hidden note beside Plania's own results; it
 * never counts as proof and writes no domain event. */
export async function recordScenarioResult(db: Db, input: ResultInput, caller: Caller, ctx: Ctx, versionsOf: VersionsOf) {
  const p = await findProject(db, input.project);
  requireWorld(p);
  if (!(["old", "new"] as const).includes(input.version)) throw new ToolError("INVALID_FILTER", { field: "version", allowed: ["old", "new"] });
  const commit = String(input.commit ?? "").trim().toLowerCase();
  if (!/^[0-9a-f]{7,40}$/.test(commit)) throw new ToolError("INVALID_FILTER", { field: "commit", hint: "7 to 40 hex characters" });
  const note = input.note?.trim() ? input.note.trim().slice(0, RESULT_NOTE_MAX) : null;
  const [s] = UUID.test(input.scenario_id) ? await db.select().from(scenarios).where(and(eq(scenarios.id, input.scenario_id), eq(scenarios.projectId, p.id))).limit(1) : [];
  if (!s) throw new ToolError("SCENARIO_NOT_FOUND", { id: input.scenario_id });
  const [t0] = await db.select().from(tasks).where(eq(tasks.id, s.taskId)).limit(1);
  if (!t0) throw new ToolError("SCENARIO_NOT_FOUND", { id: input.scenario_id });
  verifierFor(caller, p, t0);
  // The old version is the commit the change branched from (merge base of its branch and the start branch); the new
  // one the head of its branch. A result names the commit it ran on, and it must be that version's.
  const versions = await versionsOf(p, t0);
  if (!versions) throw new ToolError("WORLD_UNAVAILABLE", { reason: "versions_unknown", hint: "the ticket's branch or the start branch could not be read on this machine" });
  const expected = input.version === "old" ? versions.old : versions.new;
  if (!sameCommit(commit, expected)) throw new ToolError("SCENARIO_WRONG_VERSION", { version: input.version, expected });
  return writeTx(db, p, ctx, async (tx, emit) => {
    const t = await requireTask(tx, p.id, t0.key);
    const v = verifierFor(caller, p, t);
    // The clock after the lock: "latest" is picked by at, and two results written back to back must keep their order.
    const [row] = await tx
      .insert(scenarioResults)
      .values({ projectId: p.id, taskId: t.id, scenarioId: s.id, version: input.version, commit: expected, passed: input.passed, by: "verifier", outcome: input.passed ? "passed" : "failed", note, runId: v.runId, at: new Date() })
      .returning();
    if (!row) throw new Error("scenario result insert returned nothing");
    // A note, not a fact: no domain event, and never a ticket note (those reach workers). The log names ids only.
    await emit("scenario.result", { id: t.id, key: t.key }, { behaviour_id: s.behaviourId, scenario_id: s.id, version: input.version, passed: input.passed, by: "verifier" });
    const all = await tx.select().from(scenarioResults).where(eq(scenarioResults.scenarioId, s.id));
    // The standing is Plania's own measure, at the change's current versions.
    const proof = proofOf(all, versions);
    return {
      key: t.key,
      result: { id: row.id, scenario_id: s.id, version: row.version, commit: row.commit, passed: row.passed },
      counted: false,
      proof,
      ...(proof === "passes_on_old"
        ? { rejected: "passes_on_old", hint: "Plania's own run of this check passes on the version before the change: it proves nothing. Write a scenario that fails there" }
        : { hint: "Plania runs each check itself on the old and the new version; your report is kept as a note beside its result" }),
    };
  });
}

// ---- What a run's prompt says (src/runner/runner.ts)

/** The world's lines for a run on a ticket: a worker reads which behaviours stand where (never a step); the verifier
 * reads what it has to write. Null when the world is off or the ticket has no behaviours. */
export async function worldBlock(db: Q, input: { project: Pick<Project, "id" | "slug" | "settings">; taskKey: string | null; role: string }): Promise<string | null> {
  if (!input.taskKey || !worldOn(input.project.settings)) return null;
  const [t] = await db.select().from(tasks).where(and(eq(tasks.projectId, input.project.id), eq(tasks.key, input.taskKey))).limit(1);
  if (!t) return null;
  const all = views(await loadFor(db, t.id), false);
  // PLA-259: the PO answering one of the owner's orders records how he will know it works, before the plan, so the plan
  // card shows it and «Empezar» approves it. Without it El mundo never starts from the screen.
  if (input.role === "product-owner" && t.origin === "owner" && t.kind === "ticket" && !all.some((b) => b.state !== "retired")) {
    return [
      "# El mundo is on for this project",
      `Before you propose the plan for this order, record how the owner will know it works: propose_behaviour {project: "${input.project.slug}", key: "${t.key}", text}. One sentence from his own request, in his language, as what he does and what he then sees («Cuando abro …, veo …»). Never add what he did not ask for. The plan card shows it to him; «Empezar» approves it, and hidden scenarios check it before the build starts.`,
    ].join("\n");
  }
  const approved = all.filter((b) => b.state === "approved");
  if (!approved.length) return null;
  if (input.role === "qa") {
    return [
      "# Hidden scenarios (you are the verifier)",
      `This change's approved behaviours, in the owner's words. For each one with no scenario, write one before the build starts: write_scenario {project: "${input.project.slug}", key: "${t.key}", behaviour_id, steps, check}. Steps are the intent in plain lines; check is one fixed command that exits 0 when the behaviour holds. The builder never sees either.`,
      "Plania runs each check itself, old then new, walled: on the old version (the commit the change branched from) right after you write it, and on both inside finish. The check runs from a scratch folder of its own with PLANIA_WORLD_URL (the app), PLANIA_WORLD_CHECKOUT (the copy's code), PLANIA_WORLD_VERSION and the copy's own database variable; it may read the copy, write only its folder, reach only this machine. A scenario that passes on the old version proves nothing: write one that fails there.",
      "list_behaviours shows Plania's results and their last lines; when a check errors or passes on old, write a better scenario. open_world {project, key, version: \"old\" | \"new\"} lets you try a check by hand (close_world after); what you record with record_scenario_result is a note, never proof.",
      // PLA-I84-3: walk-made scenarios.
      `A scenario whose check starts with "plania:replay-walk" is the owner's own walk: Plania replays its steps itself (list_behaviours gives them, by role and visible name, under walk). When a step's target is gone on the new version the walk shows as needing review: if the same intent moved (a renamed button, a new label), repair that one step with repair_walk_step {project, scenario_id, step, after} (every repair is shown to the owner; Plania replays both versions again), never by changing what the behaviour says. record_walk_replay is a note, never proof.`,
      ...approved.map((b) => `- [${b.id}] «${b.text}»: ${b.status}`),
    ].join("\n");
  }
  return [
    "# Behaviours the owner approved",
    "Hidden scenarios, written by the verifier, check these. You cannot read the scenarios: build each behaviour as the owner describes it. list_behaviours says where each stands.",
    ...approved.map((b) => `- «${b.text}»: ${b.status === "failing" ? "a hidden scenario for this behaviour FAILED on your branch" : b.status}`),
  ].join("\n");
}
