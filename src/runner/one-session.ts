// PLA-I108-11: a small initiative is built in one builder session. Every step used to start a new session that read the
// project, the plan and the code again before its first edit. On an initiative built on one branch (ADR 0022) every
// step works in the same folder, so the session that built the step before can simply go on: the next step's run
// resumes it. Each step stays its own ticket and its own run (its start, its commits, its evidence, its Done when, its
// finish); only the conversation is shared.
//
//   oneSessionFor      is this step one of a small initiative's (settings.velocidad una_sesion, una_sesion_pasos)?
//   continueSession    which session this step's run goes on with, or why it starts a fresh one.
//   keepSession        at a run's end: the initiative's session is the one this run just used.
//   sessionOnReturn    a step that comes back (its checks failed in the verification lane, PLA-I108-8) after the
//                      session went on: which session its run resumes.
//   continuesLine      what the resumed run is told.
//
// Nothing here assumes the steps go one after another. The session belongs to the initiative, and whichever step
// starts next takes it; a step that starts while another run is still on it (steps built at the same time) gets a
// session of its own, and so does a step that follows a session that failed, went cold, changed model or grew near its
// context limit.
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { agentRuns, agentSessions, tasks, type ProjectSettings } from "../db/schema.js";
import type { Q } from "../mcp/tx.js";
import { isLargeStep } from "./motor.js";
import { oneBranchOf } from "./one-branch.js";
import { smallInitiative, velocidadOf } from "./velocidad.js";

/** agent_sessions.work_key of an initiative's shared session (a step's own stays task:<KEY>). */
export const sessionKeyOf = (initiativeKey: string): string => `session:${initiativeKey}`;
// A session whose last turn carried more than this goes no further: the next step starts clean. Below the resume limit
// of a single ticket (PLANIA_RESUME_MAX_CONTEXT, 120k) because a whole step still has to fit after it.
export const SESSION_MAX_CONTEXT = 90_000;
// The prompt cache lasts an hour: past this the resumed session would rewrite its whole context (PLA-I96-4).
export const SESSION_COLD_MINUTES = 55;

export type OneSession = { initiative: { id: string; key: string }; workKey: string; steps: number };

/** The shared session this step's runs use, or null: not a step of an initiative, the initiative is not on one branch
 *  (its steps then work in different folders), the setting is off, or the initiative is not small. */
export async function oneSessionFor(db: Q, taskId: string, settings: Pick<ProjectSettings, "velocidad"> | null | undefined): Promise<OneSession | null> {
  const v = velocidadOf(settings);
  if (!v.una_sesion) return null;
  const [t] = await db.select({ projectId: tasks.projectId, parentId: tasks.parentId, kind: tasks.kind }).from(tasks).where(eq(tasks.id, taskId)).limit(1);
  if (!t?.parentId || t.kind !== "ticket") return null;
  const one = await oneBranchOf(db, taskId);
  if (!one) return null;
  const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(tasks).where(and(eq(tasks.parentId, t.parentId), eq(tasks.kind, "ticket")));
  // Loaded here: the plan's module reaches the runner, which imports this file.
  const { planOfInitiative } = await import("../mcp/plan-step.js");
  const plan = await planOfInitiative(db, t.projectId, one.key).catch(() => null);
  const steps = Math.max(n?.n ?? 0, plan?.length ?? 0);
  if (!smallInitiative(v, { steps, large: (plan ?? []).some((s) => isLargeStep(s)) })) return null;
  return { initiative: { id: t.parentId, key: one.key }, workKey: sessionKeyOf(one.key), steps };
}

export type Continued = {
  /** the Claude session to resume; null: this step starts a fresh one */
  resume: string | null;
  /** the step that session last built, for the prompt */
  after: { key: string; title: string } | null;
  /** why the session is not continued, when there was one */
  fresh: string | null;
};
const NONE: Continued = { resume: null, after: null, fresh: null };

/** Does this step's run go on with the initiative's session? place is where the run works (sessionPlace): a session
 *  is only resumed in the folder it ran in. model is the one this run asks for. */
export async function continueSession(
  db: Db,
  run: { id: string; agentId: string; projectId: string; taskKey: string | null },
  one: OneSession,
  input: { place: string; model: string | null; env: NodeJS.ProcessEnv; now: Date },
): Promise<Continued> {
  const [session] = await db
    .select()
    .from(agentSessions)
    .where(and(eq(agentSessions.agentId, run.agentId), eq(agentSessions.projectId, run.projectId), eq(agentSessions.workKey, one.workKey)))
    .limit(1);
  if (!session) return NONE;
  if (session.cwd !== input.place) return { ...NONE, fresh: "the earlier session ran in another folder" };
  const runs = await db
    .select({ id: agentRuns.id, status: agentRuns.status, taskKey: agentRuns.taskKey, context: agentRuns.contextTokens, endedAt: agentRuns.endedAt, model: agentRuns.requestedModel })
    .from(agentRuns)
    .where(and(eq(agentRuns.agentId, run.agentId), eq(agentRuns.projectId, run.projectId), eq(agentRuns.claudeSessionId, session.claudeSessionId)))
    .orderBy(desc(sql`coalesce(${agentRuns.endedAt}, ${agentRuns.queuedAt})`))
    .limit(8);
  // Another run is on the session right now (a step built at the same time): this one gets its own.
  if (runs.some((r) => r.id !== run.id && (r.status === "starting" || r.status === "running"))) return { ...NONE, fresh: "another step is using the session" };
  const last = runs.find((r) => r.id !== run.id && ["ok", "fail", "stopped"].includes(r.status));
  if (!last || last.taskKey === run.taskKey) return NONE;
  const max = Number(input.env.PLANIA_SESSION_MAX_CONTEXT) > 0 ? Number(input.env.PLANIA_SESSION_MAX_CONTEXT) : SESSION_MAX_CONTEXT;
  const name = (m: string | null) => m?.trim().toLowerCase() || null;
  // A run that hit its turn limit, crashed or was stopped ends as fail or stopped: its session carries a dead end.
  const fresh =
    last.status !== "ok"
      ? "the session's last run did not end well"
      : last.context != null && last.context > max
        ? "the session is near its context limit"
        : last.endedAt && input.now.getTime() - last.endedAt.getTime() > SESSION_COLD_MINUTES * 60_000
          ? "the session went cold"
          : name(last.model) !== name(input.model)
            ? "the model changed since the session's last run"
            : null;
  if (fresh) return { ...NONE, fresh };
  const [after] = last.taskKey ? await db.select({ key: tasks.key, title: tasks.title }).from(tasks).where(and(eq(tasks.projectId, run.projectId), eq(tasks.key, last.taskKey))).limit(1) : [];
  return { resume: session.claudeSessionId, after: after ?? null, fresh: null };
}

/**
 * PLA-I108 (join): a step that already has a session of its own comes back to its builder, most often because its
 * checks failed in the verification lane after finish (the lane sends it back "resuming its session"). On a small
 * initiative that session is the initiative's shared one, and by then a later step may have gone on in it. own is the
 * session the step's own row names (the one the runner would resume).
 *   - a run of another step is on the session right now: this run starts a fresh one (two runs never share a live
 *     session), and fresh says why;
 *   - the initiative's session is still the one this step used: it is resumed, later steps' turns and all;
 *   - the initiative's session has another id by now (a later step's run left a new one): that one is resumed when it
 *     is healthy (its last run ended well, under the context limit, still warm, on the same model), so the builder comes
 *     back knowing what it built since; otherwise the step's own.
 */
export async function sessionOnReturn(
  db: Db,
  run: { id: string; agentId: string; projectId: string; taskKey: string | null },
  one: OneSession,
  input: { own: string; place: string; model: string | null; env: NodeJS.ProcessEnv; now: Date },
): Promise<{ resume: string | null; fresh: string | null }> {
  const [shared] = await db
    .select()
    .from(agentSessions)
    .where(and(eq(agentSessions.agentId, run.agentId), eq(agentSessions.projectId, run.projectId), eq(agentSessions.workKey, one.workKey)))
    .limit(1);
  const here = shared && shared.cwd === input.place ? shared.claudeSessionId : null;
  const ids = [...new Set([input.own, ...(here ? [here] : [])])];
  const runs = await db
    .select({ id: agentRuns.id, status: agentRuns.status, session: agentRuns.claudeSessionId, context: agentRuns.contextTokens, endedAt: agentRuns.endedAt, model: agentRuns.requestedModel })
    .from(agentRuns)
    .where(and(eq(agentRuns.agentId, run.agentId), eq(agentRuns.projectId, run.projectId), inArray(agentRuns.claudeSessionId, ids)))
    .orderBy(desc(sql`coalesce(${agentRuns.endedAt}, ${agentRuns.queuedAt})`))
    .limit(16);
  if (runs.some((r) => r.id !== run.id && (r.status === "starting" || r.status === "running"))) return { resume: null, fresh: "another step of the initiative is using the session" };
  if (!here || here === input.own) return { resume: input.own, fresh: null };
  const last = runs.find((r) => r.id !== run.id && r.session === here && ["ok", "fail", "stopped"].includes(r.status));
  const max = Number(input.env.PLANIA_SESSION_MAX_CONTEXT) > 0 ? Number(input.env.PLANIA_SESSION_MAX_CONTEXT) : SESSION_MAX_CONTEXT;
  const name = (m: string | null) => m?.trim().toLowerCase() || null;
  const healthy =
    !!last &&
    last.status === "ok" &&
    !(last.context != null && last.context > max) &&
    !(last.endedAt && input.now.getTime() - last.endedAt.getTime() > SESSION_COLD_MINUTES * 60_000) &&
    name(last.model) === name(input.model);
  return { resume: healthy ? here : input.own, fresh: null };
}

/** At the end of a step's run: the initiative's session is the one this run used (resumed or new). */
export async function keepSession(db: Db, input: { agentId: string; projectId: string; one: OneSession; claudeSessionId: string; place: string }): Promise<void> {
  // oxlint-disable-next-line plania/write-through-writetx -- the runner's own session row, not the plan: no event, nothing for the screen
  await db
    .insert(agentSessions)
    .values({ agentId: input.agentId, projectId: input.projectId, workKey: input.one.workKey, claudeSessionId: input.claudeSessionId, cwd: input.place, runs: 1 })
    .onConflictDoUpdate({
      target: [agentSessions.agentId, agentSessions.projectId, agentSessions.workKey],
      set: { claudeSessionId: input.claudeSessionId, cwd: input.place, runs: sql`${agentSessions.runs} + 1`, updatedAt: sql`now()` },
    });
}

/** What the run that continues the session is told. */
export function continuesLine(input: { after: { key: string; title: string } | null; initiative: string; task: string }): string {
  const before = input.after ? `You built ${input.after.key} "${input.after.title}" in this same session` : "You built an earlier step of this initiative in this same session";
  return `${before}: initiative ${input.initiative} is small, so it is built in one session, and what you read and built is still with you. Do not read the project, the plan or the code again. This run is the next step, ${input.task}: call start on it, build it on top of what is here, and deliver it as its own step, with its own commits, its own evidence (add_result) and its own Done when items, then finish. One step per run: stop when ${input.task} is In review.`;
}
