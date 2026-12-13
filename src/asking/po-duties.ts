// PLA-I108-6: the product owner's other two duties under «Al final» (src/asking/at-end.ts has the whole picture): the
// team's questions that are not human-only, and a step that failed twice. Loaded where they are called (the heartbeat,
// src/runner/failed.ts), never at the top of a module the runner's events reach.
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { events, projects, questions, tasks, type Actor, type Project } from "../db/schema.js";
import { SYSTEM_ACTOR, recordEvent } from "../mcp/tx.js";
import { enqueueWake, serviceAgent } from "../runner/events.js";
import { AT_END_EV, quickLevel } from "./at-end.js";
import { anyAtEnd } from "./levels.js";

/** What the product owner is told when one of the team's questions is theirs to answer. */
export const poQuestionWake = (key: string, questionId: string, question: string) =>
  `[team question] The team asked on ${key}, and the owner set this kind of work to be asked at the end only: this answer is yours. Question ${questionId}: "${question.slice(0, 600)}". Decide from the plan, the pinned decisions and the idea's docs, and answer it with the answer tool (question_id ${questionId}) in one or two plain sentences that start with what you chose. The owner reads your answer at the end, in the list of what was assumed. If it is about money, production, deleting data, sign-in or anything only the owner decides, do not answer it: ask the owner with ask and human_only true.`;

/** What the product owner is told when a step failed twice. */
export const poRescueWake = (key: string, why: string) =>
  `[step failed twice] ${key} failed twice in a row (${why.slice(0, 300)}), and the owner set this kind of work to be asked at the end only: it is yours before it is the owner's. Read its runs' last lines and its scope. Either re-plan it (make the step smaller or clearer with set_task: scope, Done when, files; split it with create_task when it is two steps) or send it back as it is with a note that says what to do differently; then set it to Ready. If only the owner can unblock it, ask with ask and human_only true.`;

/**
 * One pass: every open question that is not human-only, asked by the team on a step whose kind is at «Al final», goes
 * to the project's product owner (a wake on the step, once per question). A question the product owner asked, or one
 * nobody can be woken for (no product owner, runs paused), stays the owner's as before.
 */
export async function routeQuestionsToPo(db: Db): Promise<string[]> {
  const routed: string[] = [];
  const open = await db
    .select({ q: questions, t: tasks })
    .from(questions)
    .innerJoin(tasks, eq(tasks.id, questions.taskId))
    .where(and(isNull(questions.answeredAt), eq(questions.humanOnly, false), eq(tasks.kind, "ticket")));
  if (!open.length) return routed;
  const byProject = new Map<string, Project | null>();
  for (const { q, t } of open) {
    try {
      if (!byProject.has(q.projectId)) byProject.set(q.projectId, (await db.select().from(projects).where(eq(projects.id, q.projectId)).limit(1))[0] ?? null);
      const p = byProject.get(q.projectId);
      if (!p || !anyAtEnd(p.settings) || quickLevel(p.settings, t) !== "at_end") continue;
      const [seen] = await db.select({ id: events.id }).from(events).where(and(eq(events.taskId, t.id), eq(events.type, AT_END_EV.question), sql`${events.payload}->>'question_id' = ${q.id}`)).limit(1);
      if (seen) continue;
      const po = await serviceAgent(db, "product-owner", { id: p.id, slug: p.slug });
      if (!po || (q.askedBy as Actor | null)?.agent === po.slug) continue;
      const wake = await enqueueWake(db, { agent: po, project: { id: p.id, slug: p.slug }, taskKey: t.key, reason: poQuestionWake(t.key, q.id, q.question), appendReason: true });
      if (wake.kind !== "queued" && wake.reason !== "coalesced") continue;
      await recordEvent(db, p, { actor: SYSTEM_ACTOR, system: true, tool: "asking.at_end", requestId: `at-end-question:${q.id}` }, AT_END_EV.question, { id: t.id, key: t.key }, { question_id: q.id, agent: po.slug });
      routed.push(q.id);
    } catch (e) {
      console.log(`[at-end] question ${q.id}: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    }
  }
  return routed;
}

/**
 * A step that failed twice, under «Al final»: the product owner gets it once (re-plan it or send it back). False when
 * it stays the owner's: the kind is not at «Al final», the product owner already had this step once, or nobody can be
 * woken. The caller then holds it for the owner as before.
 */
export async function rescueByPo(db: Db, p: Project, step: { id: string; key: string; workType: string | null; cambio: string | null }, why: string): Promise<boolean> {
  if (quickLevel(p.settings, step) !== "at_end") return false;
  const [seen] = await db.select({ id: events.id }).from(events).where(and(eq(events.taskId, step.id), eq(events.type, AT_END_EV.rescue))).limit(1);
  if (seen) return false;
  const po = await serviceAgent(db, "product-owner", { id: p.id, slug: p.slug });
  if (!po) return false;
  const wake = await enqueueWake(db, { agent: po, project: { id: p.id, slug: p.slug }, taskKey: step.key, reason: poRescueWake(step.key, why), appendReason: true });
  if (wake.kind !== "queued" && wake.reason !== "coalesced") return false;
  await recordEvent(db, p, { actor: SYSTEM_ACTOR, system: true, tool: "asking.at_end", requestId: `at-end-rescue:${step.id}` }, AT_END_EV.rescue, { id: step.id, key: step.key }, { agent: po.slug, why: why.slice(0, 300) });
  return true;
}
