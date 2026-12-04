// PLA-I86-4 (fork PLA-I3-14, El turno de noche): a mission is one approved change worked against its hidden scenarios.
// Its cycle is orchestrated here, in code, never by a prompt, with the runs and seats that exist (insertRun queues every
// run and admission starts it as any other; nothing here starts a Claude process):
//
//   attempt n:  a worker run (the Taller seat, or the worker function) builds the change from a clean context; then
//               Plania's own check pass (src/world/checks.ts, PLA-I84-2) runs every hidden scenario on the old and the
//               new version. On the MacBook (00-macbook M3) that measured result is the verdict: no verifier run judges;
//   passed:     every approved behaviour has a proof (src/world/records.ts): one more fresh worker run opens the pull
//               request and finishes the ticket. Landing is the levels' path or the owner's Aceptar, never this code;
//   failing:    the next attempt is a NEW worker run (no resume of the earlier session, src/runner/runner.ts reads the
//               mark) told only the ticket, the behaviours and which of them are still failing, in the owner's words;
//               never a scenario's steps, check or output;
//   failed:     the budget ended (attempts or plan) or it cannot go on: nothing lands, the branch and every record stay
//               as they are, and exactly one card reaches the owner.
//
// Between any two steps is a boundary: when the night ends, the Mac is on battery, the week's share is used, the window
// is at its limit or the owner stops it, the mission stops there (stopped) and nothing new starts. A stopped mission is
// picked again on a later pass unless the owner stopped it or its ticket moved on.
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { agentRuns, behaviours, nightMissions, projects, questions, scenarios, taskBlockers, tasks, type NightAttempt, type NightMission, type Project, type Task } from "../../db/schema.js";
import { ask } from "../../mcp/questions.js";
import { technicalTerms } from "../../mcp/ask-guard.js";
import { writeTx, type Ctx } from "../../mcp/tx.js";
import { ST } from "../../state/status.js";
import { listBehaviours, type VersionsOf } from "../../world/records.js";
import { worldOn } from "../../world/settings.js";
import { runScenarioChecks, type PassSummary } from "../../world/checks.js";
import { changeVersions } from "../../world/world.js";
import { defineWords, say } from "../../words.js";
import { serviceAgent } from "../events.js";
import { roleOf } from "../limits.js";
import { ACTIVE_STATUSES, insertRun } from "../queue.js";
import { MISSION_MARK } from "./mark.js";
import { nightOf } from "./settings.js";

// The actor of every write the night shift makes, and of the card it raises: the system actor with a session of its
// own, spelled out (the heartbeat loads this module before tx.ts has finished loading).
export const NIGHT_ACTOR = { agent: "plania", session_id: "plania-night" };
const nightCtx: Ctx = { actor: NIGHT_ACTOR, system: true, tool: "night.mission" };

export const ACTIVE_MISSION = ["working", "verifying"] as const;
// Why a mission ended (passed, failed) or stopped. battery is new on the MacBook (M6).
export const END_REASONS = {
  passed: ["proven"],
  failed: ["attempts", "plan", "no_seat", "world_off", "no_behaviours"],
  stopped: ["day", "share", "window", "unknown", "held", "owner", "moved_on", "battery"],
} as const;
export type EndReason = (typeof END_REASONS)[keyof typeof END_REASONS][number];
// A stop a later pass may pick up again; the owner's stop and a ticket that moved on are final.
export const RESUMABLE_STOPS: EndReason[] = ["day", "share", "window", "unknown", "held", "battery"];
const CODE_WORK = ["code", "bug", "debt"];

// ---- Outside calls, injectable: the check pass and the change's versions (tests never run srt or git).
export type MissionDeps = { checkPass?: (db: Db, input: { project: string; key: string }) => Promise<PassSummary>; versions?: VersionsOf };
let deps: MissionDeps = {};
export const setMissionDeps = (d: MissionDeps | null): void => {
  deps = d ?? {};
};
const versionsOf = (): VersionsOf => deps.versions ?? changeVersions;

// ---- What the runs are told (English: the runs read it)

export function workerReason(m: Pick<NightMission, "id" | "budgetAttempts">, n: number, failing: string[]): string {
  const head = `${MISSION_MARK} ${m.id} attempt ${n} of ${m.budgetAttempts}: build this ticket from a clean session to the behaviours the owner approved (list_behaviours).`;
  const left = failing.length
    ? ` Plania ran the hidden scenarios after the last attempt; these behaviours still fail, in the owner's words: ${failing.map((f) => `"${f}"`).join("; ")}. Make them true as he describes them.`
    : "";
  return `${head}${left} Commit and push your branch. Do not merge, release, deploy or publish anything; Plania decides what lands.`;
}

export const deliveryReason = (m: Pick<NightMission, "id">): string =>
  `${MISSION_MARK} ${m.id} delivery: every behaviour the owner approved now has a passing proof. Open the pull request if there is none and finish the ticket (In review). Change no code. Do not merge, release, deploy or publish anything.`;

// ---- The owner's card (plain Spanish; no ticket key, branch or command)

export const NIGHT_WORDS = defineWords({
  es: {
    card: (title: string, tries: number, why: string, failing: string[]) =>
      [
        `El turno de noche trabajó «${title}» ${tries === 1 ? "una vez" : `${tries} veces`} y no lo logró: ${why}.`,
        failing.length ? `Sigue fallando: ${failing.map((f) => `«${f}»`).join("; ")}.` : "",
        "No entró nada y lo hecho quedó guardado tal como estaba.",
        "Puedes aclarar lo que pediste, probarlo tú en la copia de prueba, o dejarlo para el día.",
      ]
        .filter(Boolean)
        .join(" "),
    why: {
      attempts: "se acabaron los intentos que le diste",
      plan: "se acabó la parte del plan que le diste",
      no_seat: "no hay quien construya en el proyecto",
      world_off: "la copia de prueba se apagó",
      no_behaviours: "ya no tiene comportamientos aprobados",
    } as Record<string, string>,
  },
  en: {
    card: (title: string, tries: number, why: string, failing: string[]) =>
      [
        `The night shift worked on “${title}” ${tries === 1 ? "once" : `${tries} times`} and did not get there: ${why}.`,
        failing.length ? `Still failing: ${failing.map((f) => `“${f}”`).join("; ")}.` : "",
        "Nothing went in and what was done is kept as it was.",
        "You can make what you asked clearer, try it yourself in the test copy, or leave it for the day.",
      ]
        .filter(Boolean)
        .join(" "),
    why: {
      attempts: "the attempts you gave it ran out",
      plan: "the share of the plan you gave it ran out",
      no_seat: "nobody in the project builds",
      world_off: "the test copy was turned off",
      no_behaviours: "it has no approved behaviours any more",
    } as Record<string, string>,
  },
});

// ---- Reads

const ENDED = ["ok", "fail", "stopped", "skipped"];
const nowIso = (d: Date) => d.toISOString();

async function projectOf(db: Db, id: string): Promise<Project | undefined> {
  return (await db.select().from(projects).where(eq(projects.id, id)).limit(1))[0];
}
async function taskOf(db: Db, id: string): Promise<Task | undefined> {
  return (await db.select().from(tasks).where(eq(tasks.id, id)).limit(1))[0];
}
export async function missionOf(db: Db, id: string): Promise<NightMission | undefined> {
  return (await db.select().from(nightMissions).where(eq(nightMissions.id, id)).limit(1))[0];
}

/**
 * The approved behaviours and the ones not proven yet, in the owner's words (a worker's view: never a step). Proven is
 * read from Plania's own results at the change's versions (PLA-I84-2): a verifier's report alone never proves.
 */
export async function behaviourStand(db: Db, slug: string, key: string): Promise<{ approved: number; failing: string[] }> {
  const read = await listBehaviours(db, { project: slug, key }, { kind: "worker" }, versionsOf());
  const approved = read.behaviours.filter((b) => b.state === "approved");
  return { approved: approved.length, failing: approved.filter((b) => b.status !== "proven").map((b) => b.text) };
}

/** A ticket a mission may take: a code ticket, Ready and free, unblocked, the world on, every approved behaviour with
 *  a hidden scenario and at least one not proven yet. */
export async function eligible(db: Db, p: Project, t: Task, now: Date): Promise<boolean> {
  if (t.kind !== "ticket" || t.status !== ST.ready || !CODE_WORK.includes(t.workType ?? "code") || !worldOn(p.settings)) return false;
  if (t.leaseUntil && t.leaseUntil.getTime() > now.getTime()) return false;
  const [open] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(taskBlockers)
    .innerJoin(tasks, eq(tasks.id, taskBlockers.blockerId))
    .where(and(eq(taskBlockers.taskId, t.id), sql`${tasks.status} not in (${ST.merged}, ${ST.released}, ${ST.done})`));
  if ((open?.n ?? 0) > 0) return false;
  const approved = await db.select({ id: behaviours.id }).from(behaviours).where(and(eq(behaviours.taskId, t.id), eq(behaviours.state, "approved")));
  if (!approved.length) return false;
  const [unwritten] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(behaviours)
    .where(and(eq(behaviours.taskId, t.id), eq(behaviours.state, "approved"), sql`not exists (select 1 from ${scenarios} s where s.behaviour_id = ${behaviours.id})`));
  if ((unwritten?.n ?? 0) > 0) return false;
  return (await behaviourStand(db, p.slug, t.key)).failing.length > 0;
}

// ---- Writes

async function writeMission(db: Db, m: NightMission, patch: Partial<NightMission>, now: Date): Promise<NightMission> {
  const p = await projectOf(db, m.projectId);
  if (!p) return m;
  return writeTx(db, p, nightCtx, async (tx, emit) => {
    const [row] = await tx
      .update(nightMissions)
      .set({ ...patch, updatedAt: now })
      .where(eq(nightMissions.id, m.id))
      .returning();
    if (patch.state && patch.state !== m.state) {
      await emit("night.mission", { id: m.taskId, key: m.taskKey }, { mission_id: m.id, from: m.state, to: patch.state, reason: patch.endReason ?? null, attempts: (patch.attempts ?? m.attempts).length });
    }
    return row ?? m;
  });
}

/** Makes a waiting mission for a ticket, with the project's budget. */
export async function createMission(db: Db, p: Project, t: Task, now: Date): Promise<NightMission> {
  const n = nightOf(p.settings);
  return writeTx(db, p, nightCtx, async (tx, emit) => {
    const [m] = await tx
      .insert(nightMissions)
      .values({ projectId: p.id, taskId: t.id, taskKey: t.key, state: "waiting", budgetAttempts: n.attempts, budgetTokens: n.plan_tokens, createdAt: now, updatedAt: now })
      .returning();
    await emit("night.mission", { id: t.id, key: t.key }, { mission_id: m!.id, from: null, to: "waiting", reason: null, attempts: 0 });
    return m!;
  });
}

type Queued = { id: string } | "busy" | "no_seat";

async function queueWorker(db: Db, p: Project, m: NightMission, reason: string, summary: string, now: Date): Promise<Queued> {
  const agent = await serviceAgent(db, "taller", { id: p.id, slug: p.slug });
  if (!agent) return "no_seat";
  const out = await insertRun(db, { agent, project: { id: p.id }, role: roleOf(agent) ?? "taller", taskKey: m.taskKey, trigger: "event", reason, summary, queuedAt: now });
  if (out.kind === "queued") return { id: out.run.id };
  // A queued run on the same work took the mission's reason (and its mark) when it coalesced: it starts clean, as the
  // mission's. A run already live is not the mission's: wait for its end.
  return out.existing.status === "queued" ? { id: out.existing.id } : "busy";
}

/** Ends a mission as failed and raises its one card. Safe to call again: a second call raises nothing. */
export async function failMission(db: Db, m: NightMission, reason: EndReason, failing: string[], now: Date): Promise<NightMission> {
  const cur = (await missionOf(db, m.id)) ?? m;
  const ended = cur.state === "failed" ? cur : await writeMission(db, cur, { state: "failed", endReason: reason, endedAt: now }, now);
  await raiseCard(db, ended, failing);
  return (await missionOf(db, m.id)) ?? ended;
}

async function nightCardSince(db: Db, taskId: string, since: Date): Promise<string | null> {
  const [q] = await db
    .select({ id: questions.id })
    .from(questions)
    .where(and(eq(questions.taskId, taskId), gte(questions.askedAt, since), sql`${questions.askedBy}->>'session_id' = ${NIGHT_ACTOR.session_id}`))
    .limit(1);
  return q?.id ?? null;
}

// One card per failed mission: the mission row keeps the question's id; a card already asked by the night shift on the
// ticket since the mission ended (a crash between the ask and that write) is adopted instead of asked again. The ask is
// made outside any write transaction.
async function raiseCard(db: Db, m: NightMission, failing: string[]): Promise<void> {
  if (m.state !== "failed" || m.cardQuestionId) return;
  const p = await projectOf(db, m.projectId);
  const t = await taskOf(db, m.taskId);
  if (!p || !t) return;
  const since = m.endedAt ?? m.updatedAt;
  let id = await nightCardSince(db, t.id, since);
  if (!id) {
    const w = say(NIGHT_WORDS);
    // The owner's words go on the card as he wrote them, unless one reads as technical (the guard would refuse it).
    const plain = failing.filter((f) => technicalTerms(f).length === 0).slice(0, 3);
    const question = w.card(t.title, m.attempts.length, w.why[m.endReason ?? ""] ?? w.why.attempts!, plain);
    const asked = (await ask(db, { project: p.slug, key: t.key, question, human_only: true, urgency: "soon" }, nightCtx).catch(() => null)) as { question_id?: string } | null;
    id = asked?.question_id ?? (await nightCardSince(db, t.id, since));
  }
  if (id) await writeMission(db, m, { cardQuestionId: id }, new Date());
}

// ---- Plania's check pass, per mission. It is long (two copies, each scenario on each), so it runs beside the tick:
// the mission waits in verifying until it settles. A pass lost to a restart is started again (its finished results are
// cached by commit, so it costs little).

const passes = new Map<string, { done: boolean; promise: Promise<unknown> }>();
const checkPass = (db: Db, input: { project: string; key: string }) => (deps.checkPass ?? ((d, i) => runScenarioChecks(d, { ...i, versions: ["old", "new"] })))(db, input);

function startPass(db: Db, m: NightMission, p: Project): void {
  const entry = { done: false, promise: Promise.resolve() as Promise<unknown> };
  entry.promise = checkPass(db, { project: p.slug, key: m.taskKey })
    .catch((e) => console.log(`[night] check pass for ${m.taskKey} failed: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`))
    .finally(() => {
      entry.done = true;
    });
  passes.set(m.id, entry);
}

/** Whether any mission's check pass is still running in this process (the Mac stays awake for it). */
export const passRunning = (): boolean => [...passes.values()].some((x) => !x.done);
/** Tests: wait for every check pass this process started. */
export const passesSettled = async (): Promise<void> => {
  await Promise.all([...passes.values()].map((x) => x.promise));
};

// ---- The cycle

export type Boundary = (p: Project) => Promise<EndReason | null>;

async function tokensOf(db: Db, ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  const [r] = await db.select({ n: sql<string>`coalesce(sum(${agentRuns.inputTokens} + ${agentRuns.outputTokens}), 0)` }).from(agentRuns).where(inArray(agentRuns.id, ids));
  return Number(r?.n ?? 0);
}

const allRuns = (attempts: NightAttempt[]) => attempts.flatMap((a) => [a.worker_run, a.verifier_run]).filter((x): x is string => !!x);

/** Starts the next attempt's worker run, or fails the mission when its budget has ended. */
async function nextAttempt(db: Db, p: Project, m: NightMission, failing: string[], now: Date): Promise<NightMission> {
  if (m.attempts.length >= m.budgetAttempts) return failMission(db, m, "attempts", failing, now);
  if (m.usedTokens >= m.budgetTokens) return failMission(db, m, "plan", failing, now);
  const n = m.attempts.length + 1;
  const q = await queueWorker(db, p, m, workerReason(m, n, failing), `queued: night mission, attempt ${n}`, now);
  if (q === "no_seat") return failMission(db, m, "no_seat", failing, now);
  if (q === "busy") return m;
  const attempt: NightAttempt = { n, worker_run: q.id, verifier_run: null, check_pass: null, outcome: null, failing: [], started_at: nowIso(now), ended_at: null };
  return writeMission(db, m, { state: "working", attempts: [...m.attempts, attempt], endReason: null, endedAt: null }, now);
}

/** The worker ended: Plania checks it. */
async function verify(db: Db, p: Project, m: NightMission, now: Date): Promise<NightMission> {
  const attempts = m.attempts.map((a, i) => (i === m.attempts.length - 1 ? { ...a, check_pass: nowIso(now) } : a));
  const next = await writeMission(db, m, { state: "verifying", attempts }, now);
  startPass(db, next, p);
  return next;
}

/** Starts (or picks up again) a waiting or stopped mission. The caller has checked the night's boundary. */
export async function startMission(db: Db, m: NightMission, now: Date): Promise<NightMission> {
  const p = await projectOf(db, m.projectId);
  const t = await taskOf(db, m.taskId);
  if (!p || !t) return writeMission(db, m, { state: "stopped", endReason: "moved_on", endedAt: now }, now);
  if (!worldOn(p.settings)) return failMission(db, m, "world_off", [], now);
  const stand = await behaviourStand(db, p.slug, t.key);
  if (!stand.approved) return failMission(db, m, "no_behaviours", [], now);
  const last = m.attempts[m.attempts.length - 1];
  // Stopped between the build and its check: the check comes first.
  if (last && last.worker_run && last.outcome == null) return verify(db, p, m, now);
  // The first attempt has no verdict yet: it is told the behaviours, not what fails.
  return nextAttempt(db, p, m, last?.failing ?? [], now);
}

/**
 * One step of an active mission (working or verifying). Does nothing while its run is queued or live, or its check
 * pass runs. Once the run ended it records the plan used and takes the next step, unless the boundary says stop.
 */
export async function stepMission(db: Db, m0: NightMission, boundary: Boundary, now: Date): Promise<NightMission> {
  let m = m0;
  const p = await projectOf(db, m.projectId);
  const t = await taskOf(db, m.taskId);
  if (!p || !t || [ST.inReview, ST.merged, ST.released, ST.done, ST.wontDo].includes(t.status as never)) {
    return writeMission(db, m, { state: "stopped", endReason: "moved_on", endedAt: now }, now);
  }
  const last = m.attempts[m.attempts.length - 1];
  if (!last) return writeMission(db, m, { state: "waiting" }, now);

  if (m.state === "verifying") {
    const pass = passes.get(m.id);
    if (pass && !pass.done) return m;
    if (!pass) {
      // This process did not start the pass (a restart): start it again.
      startPass(db, m, p);
      return m;
    }
    passes.delete(m.id);
    if (!worldOn(p.settings)) return failMission(db, m, "world_off", last.failing, now);
    // What Plania's own pass left.
    const stand = await behaviourStand(db, p.slug, t.key);
    if (!stand.approved) return failMission(db, m, "no_behaviours", [], now);
    const passed = stand.failing.length === 0;
    const attempts = m.attempts.map((a, i) => (i === m.attempts.length - 1 ? { ...a, outcome: passed ? ("passed" as const) : ("failing" as const), failing: stand.failing, ended_at: nowIso(now) } : a));
    if (passed) {
      m = await writeMission(db, m, { state: "passed", attempts, endReason: "proven", endedAt: now }, now);
      // The delivery run, while the night allows it; otherwise the day's loop finds the Ready ticket and its worker.
      if (!(await boundary(p))) {
        const q = await queueWorker(db, p, m, deliveryReason(m), "queued: night mission, delivery", now);
        if (typeof q === "object") m = await writeMission(db, m, { deliveryRunId: q.id }, now);
      }
      return m;
    }
    m = await writeMission(db, m, { attempts }, now);
    if (m.attempts.length >= m.budgetAttempts) return failMission(db, m, "attempts", stand.failing, now);
    if (m.usedTokens >= m.budgetTokens) return failMission(db, m, "plan", stand.failing, now);
    const stop = await boundary(p);
    if (stop) return writeMission(db, m, { state: "stopped", endReason: stop, endedAt: now }, now);
    return nextAttempt(db, p, m, stand.failing, now);
  }

  // Working: wait for the worker run.
  const [run] = last.worker_run ? await db.select().from(agentRuns).where(eq(agentRuns.id, last.worker_run)).limit(1) : [];
  if (run && ((ACTIVE_STATUSES as readonly string[]).includes(run.status) || !ENDED.includes(run.status))) return m;
  // The run ended: the plan it used counts. A ticket its worker run still holds is left as it is: an ended run's lease
  // is free to claim (PLA-198), the next worker run of the mission takes it, and while the mission works it the loop
  // and the failed-run sweep leave it alone (src/runner/loop/, src/runner/failed.ts).
  m = await writeMission(db, m, { usedTokens: await tokensOf(db, allRuns(m.attempts)) }, now);
  if (!run || run.status === "skipped") return writeMission(db, m, { state: "stopped", endReason: "held", endedAt: now }, now);
  if (!worldOn(p.settings)) return failMission(db, m, "world_off", last.failing, now);
  const stop = await boundary(p);
  if (stop) return writeMission(db, m, { state: "stopped", endReason: stop, endedAt: now }, now);
  return verify(db, p, m, now);
}

/** The owner stops a mission (the screen). It stops at its next boundary: a live run ends on its own. */
export async function stopMission(db: Db, m: NightMission, now: Date): Promise<NightMission> {
  if (!["waiting", "working", "verifying", "stopped"].includes(m.state)) return m;
  return writeMission(db, m, { state: "stopped", endReason: "owner", endedAt: now }, now);
}
