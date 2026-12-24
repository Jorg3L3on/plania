// PLA-I125-3: propose_findings, the one way the close's reviewer says something is wrong on a screen. It proposes with
// closed kinds; the page that was photographed decides. What the page does not bear out is dropped and counted: it never
// reaches the owner. The reviewer's own words are never shown either: Plania writes the sentence from the page.
import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { agentRuns, agents, events, type Project } from "../../db/schema.js";
import { ToolError } from "../../mcp/errors.js";
import { findProject, requireTask } from "../../mcp/queries.js";
import { writeTx, type Ctx } from "../../mcp/tx.js";
import { CLOSE_EV } from "../../runner/close-ready.js";
import { roleOf } from "../../runner/limits.js";
import { runPrefixOf } from "../../runner/run-session.js";
import { confirm, type Refusal } from "./comprobar.js";
import { VERDICT_EV } from "./leer.js";
import { PROPOSED_EV, proposedOn, readRound } from "./ronda.js";
import type { Finding, Proposal, Verdict } from "./tipos.js";

/** More than this in one round is not a review. */
export const MAX_PROPOSALS = 30;
export type ProposeInput = { project: string; key: string; proposals: Proposal[] };
export type ProposeReply = { key: string; kept: { asked: string; kind: string; sentence: string }[]; dropped: { asked: string; kind: string; why: Refusal }[]; changed: string[] };

/** Only the QA run this close queued. The runner names the run on the connection (X-Plania-Run); the session id is whatever
 *  the caller writes, so it proves nothing (PLA-I125-7). */
async function isReviewer(db: Db, initiativeId: string, ctx: Ctx): Promise<boolean> {
  const prefix = runPrefixOf(ctx.runSession);
  if (!prefix) return false;
  const [q] = await db.select({ payload: events.payload }).from(events).where(and(eq(events.taskId, initiativeId), eq(events.type, CLOSE_EV.qaQueued))).orderBy(desc(events.createdAt), desc(events.id)).limit(1);
  const run = (q?.payload as { run_id?: string } | undefined)?.run_id;
  if (!run?.replace(/-/g, "").startsWith(prefix)) return false;
  const [row] = await db.select({ agent: agents }).from(agentRuns).innerJoin(agents, eq(agents.id, agentRuns.agentId)).where(eq(agentRuns.id, run)).limit(1);
  return !!row && roleOf(row.agent) === "qa";
}

export async function proposeFindings(db: Db, input: ProposeInput, ctx: Ctx): Promise<ProposeReply> {
  const p: Project = await findProject(db, input.project);
  const t = await requireTask(db, p.id, input.key);
  if (!(await isReviewer(db, t.id, ctx))) throw new ToolError("REVIEWER_ONLY", { key: t.key });
  const reply = await writeTx(db, p, ctx, async (tx, emit): Promise<ProposeReply> => {
    // One at a time on an initiative, so the count of the round holds; the round is read here too, so none ends or starts under it.
    await tx.execute(sql`select 1 from tasks where id = ${t.id} for update`);
    const [last] = await tx.select({ payload: events.payload }).from(events).where(and(eq(events.taskId, t.id), eq(events.type, VERDICT_EV))).orderBy(desc(events.createdAt), desc(events.id)).limit(1);
    const v = last?.payload as Verdict | undefined;
    const round = v && v.reviewer === "pending" && !v.error ? readRound(p.slug, t.key, v) : null;
    if (!v || !round) throw new ToolError("VERDICT_NOT_OPEN", { key: t.key });
    const unknown = [...new Set(input.proposals.map((x) => x.asked).filter((k) => !round.asked.some((a) => a.key === k)))];
    if (unknown.length) throw new ToolError("ASKED_NOT_FOUND", { asked: unknown, known: round.asked.map((a) => ({ key: a.key, name: a.name })) });
    const before = await proposedOn(tx as unknown as Db, t.id, v.room);
    const made = before.kept.length + before.dropped;
    if (made + input.proposals.length > MAX_PROPOSALS) throw new ToolError("TOO_MANY_PROPOSALS", { max: MAX_PROPOSALS, made });
    const kept: Finding[] = [];
    const dropped: { proposal: Proposal; why: Refusal }[] = [];
    for (const x of input.proposals) {
      const r = confirm(x, round.asked, round.readings, [...v.items.flatMap((i) => i.findings), ...before.kept, ...kept]);
      if ("finding" in r) kept.push(r.finding);
      else dropped.push({ proposal: x, why: r.why });
    }
    // What the page had already said is not a claim nobody could confirm.
    const known = dropped.filter((d) => d.why === "already_found").length;
    await emit(PROPOSED_EV, t, { room: v.room, commit: v.commit, kept, dropped: dropped.length - known, known, refused: dropped });
    return { key: t.key, kept: kept.map((f) => ({ asked: f.asked, kind: f.kind, sentence: f.sentence })), dropped: dropped.map((d) => ({ asked: d.proposal.asked, kind: d.proposal.kind, why: d.why })), changed: ["verdict"] };
  });
  return reply;
}
