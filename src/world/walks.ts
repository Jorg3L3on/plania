// PLA-I84-3 (Tu uso es la ley, the fork's PLA-I3-9 on Postgres): the owner's walk through a change's preview, and the
// records and rules around it (docs/world.md "Walks").
//
//   walk      recorded while the owner uses the preview Plania serves (src/world/walk-proxy.ts). Each posted event is
//             cleaned into an intent step on arrival (cleanWalkEvent): role and visible name, never coordinates, and a
//             secret field (password, one-time code, card) keeps only that it was filled. The raw events are not kept.
//   «Así está bien»  the owner's act, from the screen's cookie only (never MCP, never an agent): the walk becomes the
//             scenario of its behaviour. The behaviour's other live scenarios (the verifier's) are superseded: kept as
//             history, never counted. Results are never deleted.
//   replay    Plania replays a saved walk itself, in its pass of the checks (src/world/checks.ts, src/world/replay.ts),
//             on the change's old and new versions (recordWalkReplay, source plania). passed or failed writes the
//             scenario's result as Plania's own check run does; target_not_found on the new version marks the walk
//             needs_review («sin revisar»): not a failure, not passing, not proof, and the ticket cannot reach In
//             review on it. On the old version a missing target is the behaviour missing there: a failure. error (no
//             browser, a secret step with no test user to fill it) is kept and never counts. A verifier's
//             record_walk_replay is a note (source verifier): no result, no review change, never proof.
//   repair    a verifier run replaces one step (repair_walk_step): the step before and after, who and when are kept and
//             shown on the owner's route. The behaviour's words never change. Only results recorded after the repair
//             count for the walk's proof, and a repair queues Plania's pass of the checks for that ticket.
//
// Every timestamp (saved_at, changed_at, a replay's and a result's at) is one reading taken inside the writeTx
// callback, after the write lock: a result written after a repair is always later than the repair (countingResults).
//
// Hidden like every scenario: a walk's steps, replays' notes and repairs leave the server only to a verifier run (by
// its run token) and the owner's screen. Events carry ids, indexes and outcomes only.
import { and, asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { behaviours, scenarioResults, scenarios, tasks, walkRepairs, walkReplays, walks, type Project, type ScenarioRow, type ScenarioVersion, type Task, type WalkOutcome, type WalkRow, type WalkStepData } from "../db/schema.js";
import { ToolError } from "../mcp/errors.js";
import { findProject, requireTask } from "../mcp/queries.js";
import { writeTx, type Ctx, type Q } from "../mcp/tx.js";
import { emitDomainEvent } from "../store/domain-events.js";
import { stepLine } from "../../ui/src/lib/walk.js";
import { proofOf, RESULT_NOTE_MAX, sameCommit, verifierFor, type Caller, type ScenarioProof, type VersionsOf } from "./records.js";
import { worldOn } from "./settings.js";
import { countingResults, supersededIds, WALK_CHECK_PREFIX } from "./walk-rules.js";

export const WALK_STEPS_MAX = 60;
export const WALK_EVENTS_PER_POST = 100;
const NAME_MAX = 120;
const TEXT_MAX = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// ---- Cleaning one event into one step (the server's half of keeping secrets out)

const ACTIONS = new Set(["open", "click", "type", "choose", "check", "uncheck", "see"]);
const ROLES = new Set(["button", "link", "textbox", "combobox", "checkbox", "radio", "tab", "menuitem", "option", "switch", "slider", "heading", "status", "alert", "dialog", "alertdialog"]);
/** autocomplete tokens that mark a credential, a one-time code or a card number. */
export const SECRET_AUTOCOMPLETE = /(^|\s)(current-password|new-password|one-time-code|cc-[a-z-]+)(\s|$)/i;
/** A label or name that reads like one (the same rule the recorder applies). */
export const SECRET_NAME = /contrase|clave|password|passwd|\bpin\b|cvv|cvc|c[oó]digo|one.?time|otp|tarjeta|card/i;

const clean = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** One posted event as an intent step, or null when it is not one. stripped: a value was dropped (a secret's text) or
 * the event itself was refused. Only the whitelisted fields survive: no coordinate, selector or raw value. */
export function cleanWalkEvent(raw: unknown): { step: WalkStepData | null; stripped: boolean } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { step: null, stripped: true };
  const e = raw as Record<string, unknown>;
  const action = typeof e.action === "string" ? e.action : "";
  if (!ACTIONS.has(action)) return { step: null, stripped: true };
  const role = typeof e.role === "string" && ROLES.has(e.role.toLowerCase()) ? e.role.toLowerCase() : undefined;
  const name = clean(e.name, NAME_MAX);
  const base = (s: WalkStepData): WalkStepData => (role && !s.role ? { ...s, role } : s);
  switch (action) {
    case "open": {
      const p = clean(e.path, TEXT_MAX).split(/[?#]/)[0]!;
      return p.startsWith("/") ? { step: { action, path: p }, stripped: false } : { step: null, stripped: true };
    }
    case "click":
    case "check":
    case "uncheck":
      return name ? { step: base({ action, name }), stripped: false } : { step: null, stripped: true };
    case "type": {
      if (!name) return { step: null, stripped: true };
      const sent = e.text !== undefined && e.text !== null && e.text !== "";
      const isSecret = e.secret === true || clean(e.field_type, 40).toLowerCase() === "password" || SECRET_AUTOCOMPLETE.test(clean(e.autocomplete, 200)) || SECRET_NAME.test(name);
      if (isSecret) return { step: { action, role: "textbox", name, secret: true }, stripped: sent };
      return { step: { action, role: "textbox", name, text: clean(e.text, TEXT_MAX) }, stripped: false };
    }
    case "choose":
      return name ? { step: base({ action, name, text: clean(e.text, TEXT_MAX) }), stripped: false } : { step: null, stripped: true };
    case "see": {
      const text = clean(e.text, TEXT_MAX);
      return text ? { step: base({ action, text }), stripped: false } : { step: null, stripped: true };
    }
  }
  return { step: null, stripped: true };
}

/** Steps plus new ones: an identical step in a row is dropped, a second "type" in the same field replaces the first. */
export function appendSteps(steps: WalkStepData[], add: WalkStepData[]): { steps: WalkStepData[]; overflow: number } {
  const out = [...steps];
  let overflow = 0;
  for (const s of add) {
    const last = out[out.length - 1];
    if (last && JSON.stringify(last) === JSON.stringify(s)) continue;
    if (last && last.action === "type" && s.action === "type" && last.name === s.name) {
      out[out.length - 1] = s;
      continue;
    }
    if (out.length >= WALK_STEPS_MAX) {
      overflow++;
      continue;
    }
    out.push(s);
  }
  return { steps: out, overflow };
}

// ---- The owner's side (screen cookie only)

const ownerOnly = (ctx: Ctx) => {
  if (!ctx.human) throw new ToolError("VERIFIER_ONLY", { hint: "a walk is the owner's own, recorded and saved from his screen" });
};
const requireWorld = (p: Project) => {
  if (!worldOn(p.settings)) throw new ToolError("WORLD_OFF", { project: p.slug });
};
async function walkOf(q: Q, t: Pick<Task, "id">, id: string): Promise<WalkRow> {
  const [w] = UUID.test(id) ? await q.select().from(walks).where(and(eq(walks.id, id), eq(walks.taskId, t.id))).limit(1) : [];
  if (!w) throw new ToolError("WALK_NOT_FOUND", { id });
  return w;
}

/** The owner starts a walk for one approved behaviour of the ticket. */
export async function startWalk(db: Db, input: { project: string; key: string; behaviour_id: string }, ctx: Ctx) {
  ownerOnly(ctx);
  const p = await findProject(db, input.project);
  requireWorld(p);
  return writeTx(db, p, ctx, async (tx, emit) => {
    const t = await requireTask(tx, p.id, input.key);
    const [b] = UUID.test(input.behaviour_id) ? await tx.select().from(behaviours).where(and(eq(behaviours.id, input.behaviour_id), eq(behaviours.taskId, t.id))).limit(1) : [];
    if (!b) throw new ToolError("BEHAVIOUR_NOT_FOUND", { id: input.behaviour_id });
    if (b.state !== "approved") throw new ToolError("BEHAVIOUR_NOT_APPROVED", { id: b.id, state: b.state });
    const at = new Date();
    const [w] = await tx.insert(walks).values({ projectId: p.id, taskId: t.id, behaviourId: b.id, recordedBy: ctx.actor, changedAt: at, createdAt: at }).returning();
    if (!w) throw new Error("walk insert returned nothing");
    await emit("walk.started", { id: t.id, key: t.key }, { walk_id: w.id, behaviour_id: b.id });
    return { key: t.key, walk: { id: w.id, behaviour_id: b.id, state: w.state } };
  });
}

/** Events the recorder posted, cleaned into steps. Only while the walk is recording. */
export async function appendWalkEvents(db: Db, input: { project: string; key: string; walk_id: string; events: unknown[] }, ctx: Ctx) {
  ownerOnly(ctx);
  const p = await findProject(db, input.project);
  requireWorld(p);
  const events = Array.isArray(input.events) ? input.events.slice(0, WALK_EVENTS_PER_POST) : [];
  const refused = Array.isArray(input.events) ? Math.max(0, input.events.length - WALK_EVENTS_PER_POST) : 0;
  const cleaned = events.map(cleanWalkEvent);
  const add = cleaned.map((c) => c.step).filter((s): s is WalkStepData => !!s);
  const stripped = cleaned.filter((c) => c.stripped).length + refused;
  return writeTx(db, p, ctx, async (tx) => {
    const t = await requireTask(tx, p.id, input.key);
    const w = await walkOf(tx, t, input.walk_id);
    if (w.state !== "recording") throw new ToolError("WALK_CLOSED", { id: w.id, state: w.state });
    const next = appendSteps(w.steps, add);
    // No event per batch: the log would fill with keystrokes' worth of lines. The steps are the record.
    await tx.update(walks).set({ steps: next.steps, stripped: w.stripped + stripped + next.overflow }).where(eq(walks.id, w.id));
    return { walk_id: w.id, steps: next.steps.length, stripped: stripped + next.overflow };
  });
}

/** «Así está bien»: the walk becomes its behaviour's scenario; the behaviour's other live scenarios are superseded. */
export async function approveWalk(db: Db, input: { project: string; key: string; walk_id: string }, ctx: Ctx) {
  ownerOnly(ctx);
  const p = await findProject(db, input.project);
  requireWorld(p);
  return writeTx(db, p, ctx, async (tx, emit) => {
    const t = await requireTask(tx, p.id, input.key);
    const w = await walkOf(tx, t, input.walk_id);
    if (w.state !== "recording") throw new ToolError("WALK_CLOSED", { id: w.id, state: w.state });
    if (!w.steps.length) throw new ToolError("WALK_EMPTY", { id: w.id });
    const [b] = await tx.select().from(behaviours).where(eq(behaviours.id, w.behaviourId)).limit(1);
    if (!b || b.state !== "approved") throw new ToolError("BEHAVIOUR_NOT_APPROVED", { id: w.behaviourId, state: b?.state ?? null });
    const saved = await tx.select().from(walks).where(and(eq(walks.taskId, t.id), eq(walks.state, "saved")));
    const already = supersededIds(saved);
    const replaced = (await tx.select({ id: scenarios.id }).from(scenarios).where(eq(scenarios.behaviourId, b.id)).orderBy(asc(scenarios.createdAt))).map((s) => s.id).filter((id) => !already.has(id));
    // One reading for the scenario, saved_at and changed_at: results count from this instant on.
    const at = new Date();
    const [s] = await tx
      .insert(scenarios)
      .values({ projectId: p.id, taskId: t.id, behaviourId: b.id, steps: w.steps.map((x) => stepLine(x)), check: `${WALK_CHECK_PREFIX}${w.id}`, runId: null, createdAt: at })
      .returning();
    if (!s) throw new Error("scenario insert returned nothing");
    await tx.update(walks).set({ state: "saved", scenarioId: s.id, supersedes: replaced, savedAt: at, changedAt: at, review: "ok", reviewStep: null }).where(eq(walks.id, w.id));
    // The log names ids only: never a step.
    await emit("walk.saved", { id: t.id, key: t.key }, { walk_id: w.id, behaviour_id: b.id, scenario_id: s.id, superseded: replaced });
    return { key: t.key, walk: { id: w.id, state: "saved" as const }, scenario: { id: s.id, behaviour_id: b.id }, superseded: replaced, replaced: replaced.length > 0 };
  });
}

/** The owner drops a walk he does not want; nothing it recorded counts. */
export async function discardWalk(db: Db, input: { project: string; key: string; walk_id: string }, ctx: Ctx) {
  ownerOnly(ctx);
  const p = await findProject(db, input.project);
  requireWorld(p);
  return writeTx(db, p, ctx, async (tx, emit) => {
    const t = await requireTask(tx, p.id, input.key);
    const w = await walkOf(tx, t, input.walk_id);
    if (w.state !== "recording") throw new ToolError("WALK_CLOSED", { id: w.id, state: w.state });
    await tx.update(walks).set({ state: "discarded" }).where(eq(walks.id, w.id));
    await emit("walk.discarded", { id: t.id, key: t.key }, { walk_id: w.id });
    return { key: t.key, walk: { id: w.id, state: "discarded" as const } };
  });
}

/** The owner's list of a ticket's walks: every state, with steps as lines, replays and repairs. */
export async function listWalks(db: Db, input: { project: string; key: string }) {
  const p = await findProject(db, input.project);
  requireWorld(p);
  const t = await requireTask(db, p.id, input.key);
  const all = await db.select().from(walks).where(eq(walks.taskId, t.id)).orderBy(asc(walks.createdAt));
  const replays = await db.select().from(walkReplays).where(eq(walkReplays.taskId, t.id)).orderBy(asc(walkReplays.at));
  const repairs = await db.select().from(walkRepairs).where(eq(walkRepairs.taskId, t.id)).orderBy(asc(walkRepairs.at));
  return {
    key: t.key,
    walks: all.map((w) => ({
      id: w.id,
      behaviour_id: w.behaviourId,
      state: w.state,
      steps: w.steps,
      lines: w.steps.map((x) => stepLine(x)),
      stripped: w.stripped,
      scenario_id: w.scenarioId,
      supersedes: w.supersedes,
      review: w.review,
      review_step: w.reviewStep,
      saved_at: w.savedAt?.toISOString() ?? null,
      replays: replays
        .filter((x) => x.walkId === w.id)
        .map((x) => ({ version: x.version, commit: x.commit, outcome: x.outcome, step: x.step, note: x.note, source: x.source, run_id: x.runId, at: x.at.toISOString() })),
      repairs: repairs
        .filter((x) => x.walkId === w.id)
        .map((x) => ({ step: x.step, before: x.before, after: x.after, before_line: stepLine(x.before), after_line: stepLine(x.after), note: x.note, by: x.actor, run_id: x.runId, at: x.at.toISOString() })),
    })),
  };
}

// ---- Replays and repairs

/** A walk-made scenario of this project, its saved walk and its ticket. */
export async function walkScenario(q: Q, p: Pick<Project, "id">, scenarioId: string): Promise<{ s: ScenarioRow; w: WalkRow; t: Task }> {
  const [s] = UUID.test(scenarioId) ? await q.select().from(scenarios).where(and(eq(scenarios.id, scenarioId), eq(scenarios.projectId, p.id))).limit(1) : [];
  if (!s) throw new ToolError("SCENARIO_NOT_FOUND", { id: scenarioId });
  const [w] = await q.select().from(walks).where(and(eq(walks.scenarioId, s.id), eq(walks.state, "saved"))).limit(1);
  if (!w) throw new ToolError("WALK_NOT_FOUND", { scenario_id: s.id, hint: "this scenario was written by a verifier, not recorded by the owner: Plania runs its check itself" });
  const [t] = await q.select().from(tasks).where(eq(tasks.id, s.taskId)).limit(1);
  if (!t) throw new ToolError("SCENARIO_NOT_FOUND", { id: scenarioId });
  return { s, w, t };
}

export type ReplayInput = { project: string; scenario_id: string; version: ScenarioVersion; commit: string; outcome: WalkOutcome; step?: number | null; note?: string | null };
/** Who replayed: Plania itself (its pass of the checks, on the copy that ran the version; the only kind that counts),
 * or a verifier run (a note). */
export type ReplayBy = { source: "plania"; lane: "sandbox" | "entrega" | "iniciativa"; durationMs?: number } | { source: "verifier"; caller: Caller; versionsOf: VersionsOf };

const OUTCOMES = { plania: ["passed", "failed", "target_not_found", "error"], verifier: ["passed", "failed", "target_not_found"] } as const;

/** One replay of a saved walk on the change's old or new version. Plania's (source plania) writes the scenario's result
 * and moves the walk's review; a verifier's (source verifier) is kept as a hidden note and changes nothing else. */
export async function recordWalkReplay(db: Db, input: ReplayInput, by: ReplayBy, ctx: Ctx) {
  const p = await findProject(db, input.project);
  requireWorld(p);
  if (!(["old", "new"] as const).includes(input.version)) throw new ToolError("INVALID_FILTER", { field: "version", allowed: ["old", "new"] });
  const allowed: readonly string[] = OUTCOMES[by.source];
  if (!allowed.includes(input.outcome)) throw new ToolError("INVALID_FILTER", { field: "outcome", allowed });
  const commit = String(input.commit ?? "").trim().toLowerCase();
  if (!/^[0-9a-f]{7,40}$/.test(commit)) throw new ToolError("INVALID_FILTER", { field: "commit", hint: "7 to 40 hex characters" });
  const note = input.note?.trim() ? input.note.trim().slice(0, RESULT_NOTE_MAX) : null;
  const { s, w: w0, t: t0 } = await walkScenario(db, p, input.scenario_id);
  if (by.source === "verifier") verifierFor(by.caller, p, t0);
  let step: number | null = null;
  if (input.outcome === "target_not_found") {
    if (!Number.isInteger(input.step) || input.step! < 0 || input.step! >= w0.steps.length) throw new ToolError("WALK_STEP_INVALID", { step: input.step ?? null, steps: w0.steps.length, hint: "step: the index (from 0) of the step whose target was not found" });
    step = input.step!;
  } else if (Number.isInteger(input.step) && input.step! >= 0 && input.step! < w0.steps.length) step = input.step!;
  // Plania names the commit its copy ran (as recordPlaniaResult does); a verifier's must be the version's.
  let expected = commit;
  if (by.source === "verifier") {
    const versions = await by.versionsOf(p, t0);
    if (!versions) throw new ToolError("WORLD_UNAVAILABLE", { reason: "versions_unknown", hint: "the ticket's branch or the start branch could not be read on this machine" });
    expected = input.version === "old" ? versions.old : versions.new;
    if (!sameCommit(commit, expected)) throw new ToolError("SCENARIO_WRONG_VERSION", { version: input.version, expected });
  }
  return writeTx(db, p, ctx, async (tx, emit) => {
    const t = await requireTask(tx, p.id, t0.key);
    const runId = by.source === "verifier" ? verifierFor(by.caller, p, t).runId : null;
    const [w] = await tx.select().from(walks).where(eq(walks.id, w0.id)).limit(1);
    if (!w) throw new ToolError("WALK_NOT_FOUND", { id: w0.id });
    const at = new Date();
    await tx.insert(walkReplays).values({ projectId: p.id, taskId: t.id, walkId: w.id, version: input.version, commit: expected, outcome: input.outcome, step, note, runId, source: by.source, at });
    if (by.source === "verifier") {
      // A note, not a fact: no result, no review change, no domain event. The log names ids only.
      await emit("walk.replay_noted", { id: t.id, key: t.key }, { walk_id: w.id, scenario_id: s.id, version: input.version, outcome: input.outcome, by: "verifier" });
      return { key: t.key, scenario_id: s.id, outcome: input.outcome, counted: false, hint: "Plania replays the owner's walk itself on the old and the new version; your replay is kept as a note beside its result" };
    }
    // A step not found on the new version: «sin revisar». Not a result: it neither fails nor passes the behaviour.
    if (input.outcome === "target_not_found" && input.version === "new") {
      await tx.update(walks).set({ review: "needs_review", reviewStep: step }).where(eq(walks.id, w.id));
      await emit("walk.needs_review", { id: t.id, key: t.key }, { walk_id: w.id, scenario_id: s.id, step });
      return { key: t.key, scenario_id: s.id, outcome: input.outcome, review: "needs_review" as const, proof: "needs_review" as ScenarioProof, counted: false };
    }
    // Otherwise it is a run of the scenario's check, as Plania's own check run records it: passed, failed (a target
    // missing on the old version is the behaviour missing there) or error (kept, never counts).
    const outcome = input.outcome === "target_not_found" ? "failed" : (input.outcome as "passed" | "failed" | "error");
    const passed = outcome === "passed";
    await tx.insert(scenarioResults).values({ projectId: p.id, taskId: t.id, scenarioId: s.id, version: input.version, commit: expected, passed, by: "plania", outcome, exitCode: null, durationMs: by.durationMs ?? null, tail: note, lane: by.lane, note: null, runId: null, at });
    if (outcome !== "error") await emitDomainEvent(tx, { type: passed ? "scenario.passed" : "scenario.failed", projectId: p.id, taskKey: t.key, runId: null, payload: { scenario_id: s.id, behaviour_id: s.behaviourId, version: input.version, commit: expected, walk_id: w.id } });
    // Every step was found on the new version: the walk no longer needs review.
    const review = input.version === "new" && outcome !== "error" ? "ok" : w.review;
    if (review !== w.review) await tx.update(walks).set({ review, reviewStep: null }).where(eq(walks.id, w.id));
    await emit("scenario.result", { id: t.id, key: t.key }, { behaviour_id: s.behaviourId, scenario_id: s.id, version: input.version, passed, by: "plania", outcome, walk_id: w.id });
    const all = await tx.select().from(scenarioResults).where(eq(scenarioResults.scenarioId, s.id));
    const proof: ScenarioProof = review === "needs_review" ? "needs_review" : proofOf(countingResults(all, w));
    return { key: t.key, scenario_id: s.id, outcome: input.outcome, review, proof, counted: outcome !== "error" };
  });
}

export type RepairInput = { project: string; scenario_id: string; step: number; after: unknown; note?: string };

/** A verifier repairs one step of a saved walk: before and after, who and when, are kept and shown to the owner. The
 * caller queues Plania's pass of the checks (src/mcp/walks.ts): results from before the repair no longer count. */
export async function repairWalkStep(db: Db, input: RepairInput, caller: Caller, ctx: Ctx) {
  const p = await findProject(db, input.project);
  requireWorld(p);
  const { s, w: w0, t: t0 } = await walkScenario(db, p, input.scenario_id);
  verifierFor(caller, p, t0);
  const cleaned = cleanWalkEvent(input.after);
  if (!cleaned.step || cleaned.stripped) throw new ToolError("WALK_STEP_INVALID", { field: "after", hint: "after: one step {action, role, name, text?}; never a password, code or card value" });
  if (!Number.isInteger(input.step) || input.step < 0 || input.step >= w0.steps.length) throw new ToolError("WALK_STEP_INVALID", { step: input.step ?? null, steps: w0.steps.length });
  const note = input.note?.trim() ? input.note.trim().slice(0, RESULT_NOTE_MAX) : null;
  return writeTx(db, p, ctx, async (tx, emit) => {
    const t = await requireTask(tx, p.id, t0.key);
    const v = verifierFor(caller, p, t);
    const [w] = await tx.select().from(walks).where(eq(walks.id, w0.id)).limit(1);
    if (!w) throw new ToolError("WALK_NOT_FOUND", { id: w0.id });
    const before = w.steps[input.step]!;
    const after = cleaned.step!;
    // A step that was a secret field stays one: a repair never gives it a value.
    if (before.secret && after.action === "type" && !after.secret) throw new ToolError("WALK_STEP_INVALID", { field: "after", hint: "that step is a secret field: repair its name only, with secret kept (no text)" });
    const steps = w.steps.map((x, i) => (i === input.step ? after : x));
    const at = new Date();
    await tx.insert(walkRepairs).values({ projectId: p.id, taskId: t.id, walkId: w.id, step: input.step, before, after, note, runId: v.runId, actor: ctx.actor, at });
    // The steps changed: only results recorded from now on count, and the walk is no longer «sin revisar».
    await tx.update(walks).set({ steps, review: "ok", reviewStep: null, changedAt: at }).where(eq(walks.id, w.id));
    await emit("walk.repaired", { id: t.id, key: t.key }, { walk_id: w.id, scenario_id: s.id, step: input.step });
    return { key: t.key, scenario_id: s.id, step: input.step, repaired: true, review: "ok" as const, hint: "Plania replays the walk on both versions again; results from before the repair no longer count" };
  });
}

/** The saved walk a scenario's check names (plania:replay-walk <id>), for Plania's replay. */
export async function walkForCheck(q: Q, s: Pick<ScenarioRow, "id">): Promise<WalkRow | null> {
  const [w] = await q.select().from(walks).where(and(eq(walks.scenarioId, s.id), eq(walks.state, "saved"))).limit(1);
  return w ?? null;
}
