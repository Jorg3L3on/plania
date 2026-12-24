// PLA-I74-5: the facts turnOf reads, for every open ticket of one project, in a fixed number of queries: the tickets
// (with the workable rule's parts), live and queued runs, leases and whether the run behind one ended, open
// questions, blockers, and the board's stage of each ticket (projectEtapas, passed in).
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { agentRuns, agents, blockers, envStates, events, pullRequests, questions, results, taskBlockers, tasks, type Actor, type Agent, type Project } from "../db/schema.js";
import { carries } from "../api/deploy-fix.js";
import { readDeployTruth, releasesByBranch } from "../jobs/deploy-truth.js";
import { typedBlockerOpen } from "../mcp/blockers.js";
import { loadSettings, roleOf } from "../runner/limits.js";
import { isRunSession, sessionsOf } from "../runner/run-session.js";
import { agentOfActor, serviceAgent } from "../runner/events.js";
import { CLOSED, ST, SETTLED, sqlNotIn } from "./status.js";
import { publishedAtOf } from "./published.js";
import { orderSteps } from "../mcp/order-steps.js";
import { turnOf, type TurnInput, type TurnOrNobody } from "./turn.js";
import { notPersonOwned, parentNotOnHold, workable } from "./workable.js";
import { parentsOf } from "./started.js";
import { seatCapIn } from "../runner/admission.js";
import { noProgressOf } from "./no-progress.js";
import { NO_PROGRESS_TURNS } from "../runner/loop/model.js";

const TALLER_WORK = new Set(["code", "bug", "debt", "ops"]);
export const LIVE_RUN = ["starting", "running"] as const;

// What the board already knows of each ticket (src/api/etapa.ts ProjectTicket), by key.
export type BoardRow = { etapa: { etapa: string; qa: string | null; ci: string | null; lands_with?: string | null }; arranque: { summary: string } | null };

export type ItemTurn = { key: string; id: string; title: string; status: string; statusChangedAt: Date | null; turn: TurnOrNobody; worker: Agent | null };

export async function projectTurns(db: Db, p: Pick<Project, "id" | "slug" | "runsPaused" | "settings">, board: Map<string, BoardRow>, now = new Date()): Promise<ItemTurn[]> {
  const rows = await db
    .select({
      id: tasks.id,
      key: tasks.key,
      title: tasks.title,
      status: tasks.status,
      statusChangedAt: tasks.statusChangedAt,
      createdAt: tasks.createdAt,
      owner: tasks.owner,
      leaseUntil: tasks.leaseUntil,
      claimedAt: tasks.claimedAt,
      ownerAgent: tasks.ownerAgent,
      workType: tasks.workType,
      origin: tasks.origin,
      prUrl: tasks.prUrl,
      parentId: tasks.parentId,
      workable: sql<boolean>`${workable}`,
      onHold: sql<boolean>`not ${parentNotOnHold}`,
      personOwned: sql<boolean>`not ${notPersonOwned}`,
    })
    .from(tasks)
    .where(and(eq(tasks.projectId, p.id), eq(tasks.kind, "ticket"), sql`${tasks.status} not in (${ST.done}, ${ST.wontDo})`));
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);

  const runs = await db
    .select({ id: agentRuns.id, status: agentRuns.status, taskKey: agentRuns.taskKey, startedAt: agentRuns.startedAt, agentId: agentRuns.agentId, slug: agents.slug })
    .from(agentRuns)
    .innerJoin(agents, eq(agents.id, agentRuns.agentId))
    .where(and(eq(agentRuns.projectId, p.id), inArray(agentRuns.status, ["queued", ...LIVE_RUN])));
  // Agents busy anywhere (a teammate shared across projects runs one thing at a time), and the sessions live runs write as.
  const busyRows = await db.select({ id: agentRuns.id, agentId: agentRuns.agentId }).from(agentRuns).where(inArray(agentRuns.status, [...LIVE_RUN]));
  // PLA-301: live runs per agent; the agent is busy only once they fill its seat (seatCapIn, the cap admission applies).
  const liveOf = new Map<string, number>();
  for (const r of busyRows) liveOf.set(r.agentId, (liveOf.get(r.agentId) ?? 0) + 1);
  const full = (a: Agent) => (liveOf.get(a.id) ?? 0) >= seatCapIn({ maxParallel: a.maxParallel, projectId: a.projectId, role: roleOf(a) ?? "" }, p.settings);
  // PLA-301: whether each Ready step's initiative started (the loop's own rule).
  const parentFacts = await parentsOf(db, [...new Set(rows.filter((r) => r.status === ST.ready && r.parentId).map((r) => r.parentId!))]);
  const liveSessions = new Set(busyRows.flatMap((r) => sessionsOf(r.id)));
  const asked = new Set(
    (await db.select({ taskId: questions.taskId }).from(questions).where(and(eq(questions.projectId, p.id), isNull(questions.answeredAt), inArray(questions.taskId, ids)))).map((q) => q.taskId),
  );
  const idList = sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);
  const typed = (
    await db.execute<{ task_id: string; type: string; spec: Record<string, unknown> }>(sql`
      select bl.task_id, bl.type, bl.spec from ${blockers} bl
      join ${tasks} bt on bt.id = bl.task_id
      left join ${envStates} es on es.project_id = bt.project_id and es.env = bl.spec->>'env'
      where bl.task_id in (${idList}) and ${typedBlockerOpen()}
      order by bl.created_at`)
  ).rows;
  const waits = (
    await db.execute<{ task_id: string; title: string }>(sql`
      select tb.task_id, b.title from ${taskBlockers} tb join ${tasks} b on b.id = tb.blocker_id join ${tasks} w on w.id = tb.task_id
      where tb.task_id in (${idList})
        and (${sqlNotIn(sql`b.status`, SETTLED)} or (w.status = ${ST.backlog} and b.status = ${ST.inReview}))
      order by b.phase nulls last, b.key`)
  ).rows;
  // PLA-I87-14: an owner's request in review with no PR of its own waits on the build step it was split into; the
  // watchdog read it as stuck and asked the owner «Nadie mueve» while Taller rebuilt that step.
  const orderStepBy = new Map<string, string>();
  const requests = rows.filter((r) => r.status === ST.inReview && r.origin === "owner" && !r.prUrl);
  if (requests.length) {
    const full = await db.select().from(tasks).where(inArray(tasks.id, requests.map((r) => r.id)));
    for (const t of full) {
      const open = (await orderSteps(db, t)).filter((s) => !(CLOSED as readonly string[]).includes(s.status));
      if (open[0]) orderStepBy.set(t.id, open[0].title);
    }
  }
  const ownerIds = [...new Set(rows.map((r) => r.ownerAgent).filter((x): x is string => !!x))];
  const owners = new Map((ownerIds.length ? await db.select().from(agents).where(inArray(agents.id, ownerIds)) : []).map((a) => [a.id, a]));
  const taller = await serviceAgent(db, "taller", p);
  const po = await serviceAgent(db, "product-owner", p);
  const paused = p.runsPaused || (await loadSettings(db)).companyPaused;
  // PLA-170: the failed production build each Merged step's merge rides on, and the title of its fix step.
  const failedOf = new Map<string, { fix: string | null }>();
  const merged = rows.filter((r) => r.status === ST.merged);
  const truth = merged.length ? await readDeployTruth(db, p.id) : null;
  // PLA-207: how a merged step of this project gets released (TurnInput.release).
  const release: TurnInput["release"] = !merged.length || !(await releasesByBranch(db, p)) ? "deploy" : p.settings.release?.from ? "publish" : "branch";
  // PLA-393: a host deploys only what is published: until then a merged step waits for the owner's Publicar too.
  const published = release === "deploy" && p.settings.release?.from ? await publishedAtOf(db, p, merged) : null;
  if (truth?.state === "error") {
    const prs = await db
      .select({ taskId: pullRequests.taskId, sha: pullRequests.mergeSha, at: pullRequests.mergedAt })
      .from(pullRequests)
      .where(and(inArray(pullRequests.taskId, merged.map((r) => r.id)), sql`${pullRequests.mergedAt} is not null`));
    const [fix] = truth.fix_key ? await db.select({ title: tasks.title }).from(tasks).where(and(eq(tasks.projectId, p.id), eq(tasks.key, truth.fix_key))).limit(1) : [];
    for (const r of merged) {
      const mine = prs.filter((x) => x.taskId === r.id && x.sha && x.at).map((x) => ({ sha: x.sha!.toLowerCase(), at: x.at! }));
      if (carries(truth, mine)) failedOf.set(r.id, { fix: truth.fix_key ? (fix?.title ?? truth.fix_key) : null });
    }
  }

  // PLA-188: Ready steps a run handed back: the move that made the current Ready (a status write, a claim release, or the
  // lease reaper's) was written by a runner run's session, and that run's agent is the one that works the step (a PO
  // making a step Ready for Taller is not a hand-back). What it said: its newest warn/fail result on the step, written
  // by that same session. A run still live on it wins in turnOf; a later move (the owner's, a heal's) is not a hand-back.
  const handedBack = new Map<string, { agent: string; text: string | null }>();
  const ready = rows.filter((r) => r.status === ST.ready);
  if (ready.length) {
    const readyIds = sql.join(ready.map((r) => sql`${r.id}::uuid`), sql`, `);
    const moves = (
      await db.execute<{ task_id: string; session: string | null; at: Date }>(sql`
        select distinct on (e.task_id) e.task_id, e.actor->>'session_id' as session, e.created_at as at from ${events} e
        where e.task_id in (${readyIds}) and e.type in ('task.status', 'claim.released', 'claim.expired') and e.payload->>'to' = ${ST.ready}
        order by e.task_id, e.created_at desc, e.id desc`)
    ).rows.filter((m) => {
      // The move that made the current Ready (a reaper's or a heal's is the system's, never a run's).
      const changed = ready.find((r) => r.id === String(m.task_id))?.statusChangedAt;
      return isRunSession(m.session) && !!changed && new Date(m.at).getTime() >= changed.getTime() - 5_000;
    });
    if (moves.length) {
      const said = (
        await db.execute<{ task_id: string; session: string; cite: string }>(sql`
          select distinct on (r.task_id, r.actor->>'session_id') r.task_id, r.actor->>'session_id' as session, r.cite from ${results} r
          where r.task_id in (${readyIds}) and r.verdict in ('warn', 'fail') and r.actor->>'session_id' in (${sql.join(moves.map((m) => sql`${m.session}`), sql`, `)})
          order by r.task_id, r.actor->>'session_id', r.created_at desc`)
      ).rows;
      const keyOf = new Map(ready.map((r) => [r.id, r.key]));
      for (const m of moves) {
        const agent = await agentOfActor(db, { agent: "", session_id: m.session! } as Actor);
        const key = keyOf.get(String(m.task_id));
        if (!agent || !key) continue;
        const text = said.find((x) => String(x.task_id) === String(m.task_id) && x.session === m.session)?.cite.trim() || null;
        handedBack.set(key, { agent: agent.slug, text });
      }
    }
  }

  // PLA-I99-7: steps whose seat ended runs holding them without moving them, in a row since the step last changed.
  const stalls = await noProgressOf(db, rows.filter((r) => r.status === ST.ready || r.status === ST.inProgress).map((r) => r.id));

  const live = new Map<string, (typeof runs)[number]>();
  const queued = new Map<string, (typeof runs)[number]>();
  for (const r of runs) {
    if (!r.taskKey) continue;
    if ((LIVE_RUN as readonly string[]).includes(r.status)) live.set(r.taskKey, r);
    else if (!queued.has(r.taskKey)) queued.set(r.taskKey, r);
  }
  const typedBy = new Map<string, (typeof typed)[number]>();
  for (const b of typed) if (!typedBy.has(String(b.task_id))) typedBy.set(String(b.task_id), b);
  const waitBy = new Map<string, string>();
  for (const w of waits) if (!waitBy.has(String(w.task_id))) waitBy.set(String(w.task_id), String(w.title));

  return rows.flatMap((t): ItemTurn[] => {
    const ownerAgent = t.ownerAgent ? owners.get(t.ownerAgent) : undefined;
    const runnerOwner = ownerAgent && ownerAgent.kind !== "human" && ownerAgent.slug !== "ceo" && !!roleOf(ownerAgent) ? ownerAgent : null;
    const worker = runnerOwner ?? (TALLER_WORK.has(t.workType ?? "code") ? taller : po);
    const actor = t.owner as Actor | null;
    const leaseLive = !!actor && !!t.leaseUntil && t.leaseUntil.getTime() > now.getTime();
    const runner = isRunSession(actor?.session_id);
    const b = board.get(t.key);
    const tb = typedBy.get(t.id);
    const run = live.get(t.key);
    const q = queued.get(t.key);
    // In progress: the seat that held it. Ready (its hold lapsed since): only while that seat is still the one that works it.
    const stall = stalls.get(t.id);
    const stalled = !!stall && stall.turns >= NO_PROGRESS_TURNS && (t.status === ST.inProgress || worker?.id === stall.agentId);
    const input: TurnInput = {
      key: t.key,
      status: t.status,
      statusChangedAt: t.statusChangedAt ?? t.createdAt,
      paused,
      liveRun: run ? { id: run.id, agent: run.slug, since: run.startedAt } : null,
      queuedRun: q ? { id: q.id, agent: q.slug } : null,
      lease: leaseLive ? { agent: actor?.agent ?? null, runner, runnerEnded: runner && !liveSessions.has(actor!.session_id), since: t.claimedAt } : null,
      question: asked.has(t.id),
      couldNotStart: b?.arranque?.summary ?? null,
      onHold: !!t.onHold,
      personOwned: !!t.personOwned,
      workable: !!t.workable,
      waitsOnStep: waitBy.get(t.id) ?? null,
      orderStep: orderStepBy.get(t.id) ?? null,
      typed: tb ? { type: String(tb.type), at: typeof tb.spec?.at === "string" ? tb.spec.at : null, text: typeof tb.spec?.text === "string" ? tb.spec.text : null } : null,
      etapa: b?.etapa.etapa ?? null,
      landsWith: b?.etapa.lands_with ?? null,
      qa: b?.etapa.qa ?? null,
      ci: b?.etapa.ci ?? null,
      worker: worker?.slug ?? null,
      workerBusy: !!worker && full(worker),
      planNotStarted: t.status === ST.ready && !!t.parentId && parentFacts.get(t.parentId)?.started === false,
      deployFailed: failedOf.get(t.id) ?? null,
      handedBack: worker && handedBack.get(t.key)?.agent === worker.slug ? handedBack.get(t.key)! : null,
      stalled: stalled ? { agent: stall.agent, text: stall.said } : null,
      release: published?.get(t.id) === null ? "publish" : release,
      publishedAt: published?.get(t.id) ?? null,
    };
    const turn = turnOf(input, now);
    return turn ? [{ key: t.key, id: t.id, title: t.title, status: t.status, statusChangedAt: input.statusChangedAt, turn, worker }] : [];
  });
}
