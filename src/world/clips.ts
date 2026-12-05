// PLA-I84-4 (Video de prueba, the fork's PLA-I3-10 on Postgres): a short clip per approved behaviour and the owner's read
// of it (docs/world.md "Video de prueba").
//
//   Plania's clip   taken by Plania itself during its own pass of the checks (src/world/checks.ts, the frames from
//                   src/world/clip-frames.ts): when one scenario of an approved behaviour failed on the old version and
//                   passed on the new one in Plania's own results (the latest counting ones at the change's current
//                   versions), the frames of both sides are paired in order (pairFrames) and stored with the two results
//                   they show (recordPlaniaClip). source plania, run_id null: the pass has no run, as its results.
//   verifier's clip record_clip: a verifier run (callerOf: a live run of role qa on this project and ticket) and never the
//                   run holding the ticket's claim records a clip from PNGs in the change's video folder. It cites the
//                   latest counting old-failing and new-passing results of one scenario of the behaviour. Kept with
//                   source verifier as a note (00-macbook M3: a verifier's word is a note); never shown, not in the
//                   owner's read and not on the card.
//   read            only the owner's screen (cookie). Per approved behaviour, its latest Plania clip: the frames' image
//                   links, the behaviour's own text as caption (never rewritten), whether the cited results are still
//                   its proof, and «Nada más cambió: N de N» from the ticket's other proven scenarios on the new
//                   version. A proven behaviour with no clip because the delivery has no view to photograph is named in
//                   missing (reason no_views).
//
// A worker learns nothing about a clip: no MCP read returns one, the event names ids only. A clip never carries a
// scenario's steps or check: its frames are pictures of the copy, its caption the owner's words.
import { and, asc, desc, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { behaviours, scenarioClips, scenarioResults, scenarios, tasks, walks, projects, type Project, type ScenarioClip, type ScenarioResultRow, type Task, type WalkRow } from "../db/schema.js";
import { ToolError } from "../mcp/errors.js";
import { findProject, requireTask } from "../mcp/queries.js";
import { writeTx, type Ctx, type Q } from "../mcp/tx.js";
import { CLIP_MAX_FRAMES, CLIP_MAX_MS, checkClip, clipFolder, readFrameFile, storeClip, type ClipFrameIn } from "../captures/clip.js";
import { sessionsOf } from "../runner/run-session.js";
import { proofOf, sameCommit, verifierFor, type Caller, type Versions } from "./records.js";
import { realDataOn, worldOn } from "./settings.js";
import { countingResults, isWalkCheck, walkOfScenario } from "./walk-rules.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const CLIP_RECORDED = "clip.recorded";
/** How long each pair of Plania's frames stays on screen. */
export const CLIP_PAIR_MS = 1_500;
/** The most pairs a Plania clip keeps: under CLIP_MAX_MS at CLIP_PAIR_MS each, and never over CLIP_MAX_FRAMES. */
export const CLIP_MAX_PAIRS = Math.min(CLIP_MAX_FRAMES, Math.floor((CLIP_MAX_MS - 1) / CLIP_PAIR_MS));

export type ClipInput = {
  project: string;
  key: string;
  behaviour_id: string;
  old_result_id: string;
  new_result_id: string;
  frames: { old: string; new: string; ms: number }[];
};

let envOverride: NodeJS.ProcessEnv | null = null;
/** Tests point the video folder elsewhere (PLANIA_WORKTREES_ROOT); null goes back to process.env. */
export const setClipEnv = (env: NodeJS.ProcessEnv | null): void => {
  envOverride = env;
};

const requireWorld = (p: Project) => {
  if (!worldOn(p.settings)) throw new ToolError("WORLD_OFF", { project: p.slug });
};

// ---- What counts

/** Plania's own results that end (never an error, never a verifier's report), from the walk's last change for a
 * walk-made scenario. The same rows proofOf reads. */
const counting = (rows: ScenarioResultRow[], walk: Pick<WalkRow, "changedAt"> | undefined) => countingResults(rows.filter((r) => r.by === "plania" && r.outcome !== "error"), walk);
const latestOf = (rows: ScenarioResultRow[], version: "old" | "new") => rows.filter((x) => x.version === version).sort((a, b) => b.at.getTime() - a.at.getTime())[0];

/** Both cited results are the latest counting ones of their version, and the scenario is proven by them. */
function isLatestProof(all: ScenarioResultRow[], walk: WalkRow | undefined, oldId: string, newId: string): boolean {
  const rows = counting(all, walk);
  return latestOf(rows, "old")?.id === oldId && latestOf(rows, "new")?.id === newId && proofOf(rows) === "proven";
}

const savedWalks = (db: Q, taskId: string) => db.select().from(walks).where(and(eq(walks.taskId, taskId), eq(walks.state, "saved")));

/** The cited results, when they are the behaviour's proof now; CLIP_NOT_PROOF otherwise (record_clip). */
async function proofCited(db: Q, t: Pick<Task, "id">, behaviourId: string, oldId: string, newId: string): Promise<{ scenarioId: string; old: ScenarioResultRow; new: ScenarioResultRow }> {
  const one = async (id: string) => (UUID.test(id) ? (await db.select().from(scenarioResults).where(and(eq(scenarioResults.id, id), eq(scenarioResults.taskId, t.id))).limit(1))[0] : undefined);
  const old = await one(oldId);
  const now = await one(newId);
  if (!old || !now) throw new ToolError("CLIP_NOT_PROOF", { reason: "result_not_found" });
  if (old.scenarioId !== now.scenarioId) throw new ToolError("CLIP_NOT_PROOF", { reason: "different_scenarios" });
  const [s] = await db.select().from(scenarios).where(and(eq(scenarios.id, old.scenarioId), eq(scenarios.taskId, t.id))).limit(1);
  if (!s || s.behaviourId !== behaviourId) throw new ToolError("CLIP_NOT_PROOF", { reason: "other_behaviour" });
  if (old.version !== "old" || old.passed) throw new ToolError("CLIP_NOT_PROOF", { reason: "old_not_failing" });
  if (now.version !== "new" || !now.passed) throw new ToolError("CLIP_NOT_PROOF", { reason: "new_not_passing" });
  const all = await db.select().from(scenarioResults).where(eq(scenarioResults.scenarioId, s.id));
  if (!isLatestProof(all, walkOfScenario(await savedWalks(db, t.id), s.id), old.id, now.id)) throw new ToolError("CLIP_NOT_PROOF", { reason: "not_latest" });
  return { scenarioId: s.id, old, new: now };
}

// ---- A verifier's record_clip (kept as a note, never shown)

/** The verifier for this ticket, and never the run that holds the ticket (the one building it). */
function recorderFor(caller: Caller, p: Project, t: Task) {
  const v = verifierFor(caller, p, t);
  const holder = (t.owner as { session_id?: unknown } | null)?.session_id;
  if (typeof holder === "string" && sessionsOf(v.runId).includes(holder)) {
    throw new ToolError("VERIFIER_ONLY", { key: t.key, reason: "built_by_this_run", hint: "the run that works the change never records its clip" });
  }
  return v;
}

/** record_clip: a verifier run records one behaviour's clip from the frames it left in the change's video folder. Kept
 * with source verifier; the owner's card shows only the clips Plania took itself. */
export async function recordClip(db: Db, input: ClipInput, caller: Caller, ctx: Ctx) {
  const p = await findProject(db, input.project);
  requireWorld(p);
  const t0 = await requireTask(db, p.id, input.key);
  recorderFor(caller, p, t0);
  // A clip shows invented people only, never the app's own data.
  if (realDataOn(p.settings)) throw new ToolError("CLIP_INVALID", { reason: "real_data", hint: "a clip is recorded on the data copy of invented people; this project's world copies the app's real data" });
  const folder = clipFolder(p.slug, t0.key, envOverride ?? process.env);
  const frames: ClipFrameIn[] = (input.frames ?? []).map((f) => ({
    old: typeof f?.old === "string" && f.old ? readFrameFile(folder, f.old) : null,
    new: typeof f?.new === "string" && f.new ? readFrameFile(folder, f.new) : null,
    ms: Number(f?.ms),
  }));
  const checked = checkClip(frames);
  if (!checked.ok) throw new ToolError("CLIP_INVALID", { reason: checked.reason, ...(checked.frame === undefined ? {} : { frame: checked.frame }), hint: checked.reason === "one_sided" && frames.some((f) => !f.old || !f.new) ? `${checked.hint}; frame files are read from ${folder}` : checked.hint });
  // Read twice, as the fork: here so frames are stored only for a real proof, and on the write's own transaction.
  await proofCited(db, t0, input.behaviour_id, input.old_result_id, input.new_result_id);
  const manifest = storeClip(p.slug, frames);
  return writeTx(db, p, ctx, async (tx, emit) => {
    const t = await requireTask(tx, p.id, t0.key);
    const v = recorderFor(caller, p, t);
    const [b] = UUID.test(input.behaviour_id) ? await tx.select().from(behaviours).where(and(eq(behaviours.id, input.behaviour_id), eq(behaviours.taskId, t.id))).limit(1) : [];
    if (!b) throw new ToolError("BEHAVIOUR_NOT_FOUND", { id: input.behaviour_id });
    if (b.state !== "approved") throw new ToolError("BEHAVIOUR_NOT_APPROVED", { id: b.id, state: b.state });
    const cited = await proofCited(tx, t, b.id, input.old_result_id, input.new_result_id);
    const [row] = await tx
      .insert(scenarioClips)
      .values({ projectId: p.id, taskId: t.id, behaviourId: b.id, scenarioId: cited.scenarioId, oldResultId: cited.old.id, newResultId: cited.new.id, source: "verifier", runId: v.runId, durationMs: checked.durationMs, frames: manifest, createdAt: new Date() })
      .returning();
    if (!row) throw new Error("clip insert returned nothing");
    // The log names ids only: that a clip exists for the behaviour, never a step, a check, a frame or its timings.
    await emit(CLIP_RECORDED, { id: t.id, key: t.key }, { behaviour_id: b.id, clip_id: row.id, source: "verifier" });
    return { key: t.key, clip: { id: row.id, behaviour_id: b.id, frames: manifest.length, duration_ms: checked.durationMs }, shown: false, hint: "kept as a note: the owner's card shows the clip Plania takes itself during its pass of the checks" };
  });
}

// ---- Plania's own clip

/** Pairs frame i of old with frame i of new. When one side stopped earlier (old at a target it could not find), its
 * last frame is held, marked stuck. Over CLIP_MAX_PAIRS, the first, the last and evenly spaced middle pairs are kept.
 * Empty when either side has no frame. Pure. */
export function pairFrames(old: Buffer[], now: Buffer[]): ClipFrameIn[] {
  if (!old.length || !now.length) return [];
  const n = Math.max(old.length, now.length);
  const all: ClipFrameIn[] = [];
  for (let i = 0; i < n; i++) {
    all.push({ old: old[Math.min(i, old.length - 1)]!, new: now[Math.min(i, now.length - 1)]!, ms: CLIP_PAIR_MS, ...(i >= old.length ? { oldStuck: true } : {}), ...(i >= now.length ? { newStuck: true } : {}) });
  }
  if (n <= CLIP_MAX_PAIRS) return all;
  const keep = [...new Set(Array.from({ length: CLIP_MAX_PAIRS }, (_, k) => Math.round((k * (n - 1)) / (CLIP_MAX_PAIRS - 1))))];
  return keep.map((i) => all[i]!);
}

type PlaniaProof = { behaviourId: string; old: ScenarioResultRow; new: ScenarioResultRow };
/** A scenario's proof in Plania's own results at the change's versions: its latest counting old result failed and its
 * latest counting new one passed, its behaviour approved, its walk (if any) not «sin revisar». Null otherwise. */
async function planiaProof(db: Q, taskId: string, scenarioId: string, versions: Versions): Promise<PlaniaProof | null> {
  const [s] = await db.select().from(scenarios).where(and(eq(scenarios.id, scenarioId), eq(scenarios.taskId, taskId))).limit(1);
  if (!s) return null;
  const [b] = await db.select().from(behaviours).where(eq(behaviours.id, s.behaviourId)).limit(1);
  if (!b || b.state !== "approved") return null;
  const walk = walkOfScenario(await savedWalks(db, taskId), s.id);
  if (walk?.review === "needs_review") return null;
  const rows = counting(await db.select().from(scenarioResults).where(eq(scenarioResults.scenarioId, s.id)), walk);
  const old = latestOf(rows.filter((r) => sameCommit(r.commit, versions.old)), "old");
  const now = latestOf(rows.filter((r) => sameCommit(r.commit, versions.new)), "new");
  if (!old || old.passed || !now?.passed) return null;
  return { behaviourId: b.id, old, new: now };
}

export type PlaniaClipInput = { project: Project; task: Pick<Task, "id" | "key">; scenarioId: string; versions: Versions; old: Buffer[]; new: Buffer[] };
export type PlaniaClipOut = { clip: { id: string; behaviour_id: string; frames: number; duration_ms: number } } | { skipped: string };

/** Plania's clip from the frames its own pass took: only when its own results prove the scenario at these versions.
 * Never throws for a clip that cannot be made: skipped says why (real_data, no_frames, not_proof, already, or a
 * checkClip reason). */
export async function recordPlaniaClip(db: Db, input: PlaniaClipInput, ctx: Ctx): Promise<PlaniaClipOut> {
  const p = input.project;
  if (!worldOn(p.settings)) return { skipped: "world_off" };
  if (realDataOn(p.settings)) return { skipped: "real_data" };
  const frames = pairFrames(input.old, input.new);
  if (!frames.length) return { skipped: "no_frames" };
  const checked = checkClip(frames);
  if (!checked.ok) return { skipped: checked.reason };
  // Read twice: here so frames are stored only for a real proof, and on the write's own transaction (that one counts).
  if (!(await planiaProof(db, input.task.id, input.scenarioId, input.versions))) return { skipped: "not_proof" };
  const manifest = storeClip(p.slug, frames);
  return writeTx(db, p, ctx, async (tx, emit): Promise<PlaniaClipOut> => {
    const t = await requireTask(tx, p.id, input.task.key);
    const cited = await planiaProof(tx, t.id, input.scenarioId, input.versions);
    if (!cited) return { skipped: "not_proof" };
    const [same] = await tx
      .select({ id: scenarioClips.id })
      .from(scenarioClips)
      .where(and(eq(scenarioClips.scenarioId, input.scenarioId), eq(scenarioClips.source, "plania"), eq(scenarioClips.oldResultId, cited.old.id), eq(scenarioClips.newResultId, cited.new.id)))
      .limit(1);
    if (same) return { skipped: "already" };
    const [row] = await tx
      .insert(scenarioClips)
      .values({ projectId: p.id, taskId: t.id, behaviourId: cited.behaviourId, scenarioId: input.scenarioId, oldResultId: cited.old.id, newResultId: cited.new.id, source: "plania", runId: null, durationMs: checked.durationMs, frames: manifest, createdAt: new Date() })
      .returning();
    if (!row) throw new Error("clip insert returned nothing");
    await emit(CLIP_RECORDED, { id: t.id, key: t.key }, { behaviour_id: cited.behaviourId, clip_id: row.id, source: "plania" });
    return { clip: { id: row.id, behaviour_id: cited.behaviourId, frames: manifest.length, duration_ms: checked.durationMs } };
  });
}

/** Scenario ids whose current proof (latest counting results at these versions) already has a Plania clip: the pass
 * takes no frames for them again. */
export async function clippedNow(db: Q, taskId: string, scenarioIds: string[], versions: Versions): Promise<Set<string>> {
  const out = new Set<string>();
  if (!scenarioIds.length) return out;
  const clips = await db.select({ scenarioId: scenarioClips.scenarioId, oldResultId: scenarioClips.oldResultId, newResultId: scenarioClips.newResultId }).from(scenarioClips).where(and(eq(scenarioClips.taskId, taskId), eq(scenarioClips.source, "plania")));
  if (!clips.length) return out;
  for (const id of scenarioIds) {
    const mine = clips.filter((c) => c.scenarioId === id);
    if (!mine.length) continue;
    const proof = await planiaProof(db, taskId, id, versions);
    if (proof && mine.some((c) => c.oldResultId === proof.old.id && c.newResultId === proof.new.id)) out.add(id);
  }
  return out;
}

// ---- The owner's read (GET /api/projects/:slug/world/:key/clips)

export type ClipFrameView = { ms: number; old: { url: string; width: number | null; height: number | null; stuck?: true }; new: { url: string; width: number | null; height: number | null; stuck?: true } };
export type ClipView = {
  id: string;
  behaviour_id: string;
  caption: string; // the behaviour's own text: the owner's words, as he wrote or approved them
  duration_ms: number;
  frames: ClipFrameView[];
  recorded_at: string;
  by_plania: true; // every clip shown is Plania's own; a verifier's is never read here
  current: boolean; // the cited results are still the behaviour's latest proof
  others: { ok: number; total: number } | null; // «Nada más cambió: N de N»; null when there is nothing to count
};
/** A proven behaviour with no clip, and why: no_views, the delivery has no view to photograph; real_data, the project
 * works on real data, so Plania takes no pictures of it; not_taken, Plania could not take the pictures (PLA-I88-9: the
 * card said nothing at all then). */
export type ClipMissing = { behaviour_id: string; caption: string; reason: "no_views" | "real_data" | "not_taken" };
export type ClipsRead = { key: string; on: boolean; clips: ClipView[]; missing: ClipMissing[] };

export const clipFrameUrl = (slug: string, key: string, id: string, n: number, side: "old" | "new") =>
  `/api/projects/${encodeURIComponent(slug)}/world/${encodeURIComponent(key)}/clips/${id}/${n}/${side}.png`;

/** «Nada más cambió»: the ticket's other approved behaviours' scenarios that were proof-shaped (latest counting old
 * result failed and a new result recorded) count in total; those still proven (latest new passed) count as ok. */
export function othersHolding(behaviourId: string, approved: Set<string>, list: { id: string; behaviourId: string }[], results: ScenarioResultRow[], walksSaved: WalkRow[] = []): { ok: number; total: number } | null {
  let ok = 0;
  let total = 0;
  for (const s of list) {
    if (s.behaviourId === behaviourId || !approved.has(s.behaviourId)) continue;
    const mine = counting(
      results.filter((r) => r.scenarioId === s.id),
      walkOfScenario(walksSaved, s.id),
    );
    const old = latestOf(mine, "old");
    const now = latestOf(mine, "new");
    if (!old || old.passed || !now) continue;
    total++;
    if (now.passed) ok++;
  }
  return total ? { ok, total } : null;
}

export async function clipsRead(db: Db, input: { project: string; key: string }): Promise<ClipsRead> {
  const p = await findProject(db, input.project);
  const t = await requireTask(db, p.id, input.key);
  if (!worldOn(p.settings)) return { key: t.key, on: false, clips: [], missing: [] };
  const approvedRows = await db.select().from(behaviours).where(and(eq(behaviours.taskId, t.id), eq(behaviours.state, "approved"))).orderBy(asc(behaviours.createdAt));
  if (!approvedRows.length) return { key: t.key, on: true, clips: [], missing: [] };
  // Plania's own clips only, newest first per behaviour (a verifier's clip is a note: never read here).
  const clips = await db
    .selectDistinctOn([scenarioClips.behaviourId])
    .from(scenarioClips)
    .where(and(eq(scenarioClips.taskId, t.id), eq(scenarioClips.source, "plania")))
    .orderBy(scenarioClips.behaviourId, desc(scenarioClips.createdAt));
  const list = await db.select().from(scenarios).where(eq(scenarios.taskId, t.id));
  const results = await db.select().from(scenarioResults).where(eq(scenarioResults.taskId, t.id));
  const walksSaved = await savedWalks(db, t.id);
  const approved = new Set(approvedRows.map((b) => b.id));
  const hasViews = Boolean(t.muestra?.vistas?.length);
  const out: ClipView[] = [];
  const missing: ClipMissing[] = [];
  for (const b of approvedRows) {
    const latest = clips.find((c) => c.behaviourId === b.id);
    if (latest) {
      const rows = results.filter((x) => x.scenarioId === latest.scenarioId);
      out.push(view(p.slug, t.key, latest, b.text, isLatestProof(rows, walkOfScenario(walksSaved, latest.scenarioId), latest.oldResultId, latest.newResultId), othersHolding(b.id, approved, list, results, walksSaved)));
      continue;
    }
    // No clip on a proven behaviour: the card says why (a command check is photographed through the delivery's views).
    const proven = list.filter((s) => s.behaviourId === b.id && proofOf(counting(results.filter((r) => r.scenarioId === s.id), walkOfScenario(walksSaved, s.id))) === "proven");
    if (!proven.length) continue;
    const reason: ClipMissing["reason"] = realDataOn(p.settings) ? "real_data" : !hasViews && proven.every((s) => !isWalkCheck(s.check)) ? "no_views" : "not_taken";
    missing.push({ behaviour_id: b.id, caption: b.text, reason });
  }
  return { key: t.key, on: true, clips: out, missing };
}

function view(slug: string, key: string, c: ScenarioClip, caption: string, current: boolean, others: ClipView["others"]): ClipView {
  const side = (n: number, s: "old" | "new") => {
    const f = c.frames[n]![s];
    return { url: clipFrameUrl(slug, key, c.id, n, s), width: f.width, height: f.height, ...(f.stuck ? { stuck: true as const } : {}) };
  };
  return {
    id: c.id,
    behaviour_id: c.behaviourId,
    caption,
    duration_ms: c.durationMs,
    frames: c.frames.map((f, n) => ({ ms: f.ms, old: side(n, "old"), new: side(n, "new") })),
    recorded_at: c.createdAt.toISOString(),
    by_plania: true,
    current,
    others,
  };
}

/** One frame side's stored file name, for the image route; null when the clip, frame or side is not this ticket's
 * Plania clip. */
export async function clipFrameFile(db: Db, input: { project: string; key: string; id: string; n: number; side: string }): Promise<{ slug: string; file: string } | null> {
  if (!UUID.test(input.id) || !Number.isInteger(input.n) || input.n < 0 || (input.side !== "old" && input.side !== "new")) return null;
  const [r] = await db
    .select({ slug: projects.slug, frames: scenarioClips.frames })
    .from(scenarioClips)
    .innerJoin(tasks, eq(tasks.id, scenarioClips.taskId))
    .innerJoin(projects, eq(projects.id, scenarioClips.projectId))
    .where(and(eq(scenarioClips.id, input.id), eq(scenarioClips.source, "plania"), eq(projects.slug, input.project), eq(tasks.key, input.key)))
    .limit(1);
  const f = r?.frames[input.n];
  return f && r ? { slug: r.slug, file: f[input.side as "old" | "new"].file } : null;
}
