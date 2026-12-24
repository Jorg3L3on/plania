// PLA-I125-4: which question is a final review, what its answer leaves on the initiative, and who reads that
// (src/api/review-answer.ts writes them): the landing and the loop.
import { and, asc, desc, eq, isNotNull, sql, type SQL } from "drizzle-orm";
import { events, questions } from "../db/schema.js";
import type { Q } from "../mcp/tx.js";
import { defineWords } from "../words.js";

/** The answer that approves a finished initiative, in either language: a stored one keeps the language it was given in. */
export const REVIEW_OK = defineWords({ es: { ok: "Se ve bien" }, en: { ok: "Looks good" } });

export const REVIEW_EV = {
  // The version a review was approved at.
  approved: "review.approved",
  // One per thing: the owner said it stays as it is, in this version.
  waived: "review.waived",
  // What goes back to be fixed, by step. While it exists, the answer wakes nobody but the builder.
  fixes: "review.fixes",
} as const;

/** The marker of an initiative's final review: which question it is (src/api/module-review.ts writes it). */
export const MODULE_REVIEW = "modulo.revision";

/** Whether a question is the final review of an initiative. */
export async function isFinalReview(db: Q, questionId: string): Promise<boolean> {
  const [e] = await db.select({ id: events.id }).from(events).where(and(eq(events.type, MODULE_REVIEW), sql`${events.payload}->>'question_id' = ${questionId}`)).limit(1);
  return !!e;
}

// Who a withdrawn review is answered by (SYSTEM_ACTOR, src/mcp/tx.ts, which reaches this file).
const SYSTEM = "plania";
/** What the owner answered on an initiative's reviews, newest first. One Plania withdrew was never answered by him.
 *  approved: he took the first option, or a version is kept as approved. before: only those of reviews asked before it. */
export async function ownerReviews(db: Q, initiativeId: string, before: Date | null = null): Promise<{ id: string; at: Date; answer: string; approved: boolean }[]> {
  const rows = await db
    .select({ id: questions.id, answer: questions.answer, options: questions.options, by: questions.answeredBy, at: questions.answeredAt, asked: questions.askedAt })
    .from(questions)
    .innerJoin(events, and(eq(events.taskId, questions.taskId), eq(events.type, MODULE_REVIEW), sql`${events.payload}->>'question_id' = ${questions.id}::text`))
    .where(and(eq(questions.taskId, initiativeId), isNotNull(questions.answeredAt), ...(before ? [sql`${questions.askedAt} < ${before.toISOString()}::timestamptz`] : [])))
    .orderBy(asc(questions.answeredAt));
  return rows
    .filter((r) => (r.by as { agent?: string } | null)?.agent !== SYSTEM && r.answer && r.at)
    .map((r) => ({ id: r.id, at: r.at!, answer: r.answer!, approved: [r.options[0]?.trim(), REVIEW_OK.es.ok, REVIEW_OK.en.ok].includes(r.answer!.trim()) }))
    .reverse();
}

/** The version a review was approved at; null for one approved before versions were kept, or with no result. */
export async function approvedCommit(db: Q, questionId: string): Promise<string | null> {
  const [e] = await db.select({ payload: events.payload }).from(events).where(and(eq(events.type, REVIEW_EV.approved), sql`${events.payload}->>'question_id' = ${questionId}`)).orderBy(desc(events.id)).limit(1);
  return (e?.payload as { commit?: string } | undefined)?.commit ?? null;
}

/** Whether a question's answer already went to whoever builds, as a column of a query on questions. */
export const sentToFix = (question: { id: unknown; taskId: unknown }): SQL<boolean> =>
  sql<boolean>`exists (select 1 from events e where e.task_id = ${question.taskId} and e.type = ${REVIEW_EV.fixes} and e.payload->>'question_id' = ${question.id}::text)`;
