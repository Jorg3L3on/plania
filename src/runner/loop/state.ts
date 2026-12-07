// PLA-I83-5 (fork PLA-I3-4, with PR #20's rule changes): the loop's snapshot of the plan, read from Postgres.
// Read-only and in one repeatable-read snapshot, so every fact agrees with every other and nothing admission writes
// meanwhile is half seen. A fixed number of queries whatever the plan's size, each bounded by status, a 14-day window or
// a set of ids; the only whole-table reads are runner_settings, projects and the runner agents. Each field says which
// rule of the wake table (src/runner/events.ts) read the same fact; docs/loop.md has the full map.
//
// Written for Postgres, not ported: the fork's reads went one ticket at a time (and later read tables whole), because
// its store had no join. The workable parts are upstream's SQL fragments (src/state/workable.ts) read as columns.
import { and, desc, eq, gt, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { agentRuns, agents as agentsTable, behaviours, events, goals as goalsTable, nightMissions, projects as projectsTable, questions as questionsTable, runnerSettings, taskBlockers, tasks, type Actor } from "../../db/schema.js";
import { DISMISSED_ANSWER } from "../../mcp/questions.js";
import { LEGACY, OWNER } from "../../owner.js";
import { SETTLED, ST, isIn, sqlIn } from "../../state/status.js";
import { noLiveLease, notPersonOwned, parentNotOnHold, unblocked } from "../../state/workable.js";
import { worldOn } from "../../world/settings.js";
import { crewOf, functionDefs, functionOf } from "../functions.js";
import { roleOf } from "../limits.js";
import { runPrefixOf } from "../run-session.js";
import { ACTIVE_RUN, type LAgent, type LProject, type LQuestion, type LRun, type LRunStatus, type LTask, type LoopState } from "./model.js";

const RUNNER_ADAPTER = "claude_code";
// Ended runs older than this cannot discharge a want any more: every trigger the state still holds is newer.
const RUN_HISTORY_MS = 14 * 24 * 60 * 60_000;
const OPEN_TICKET = [ST.ready, ST.inProgress, ST.blocked, ST.needsOwner, ST.inReview];
// PLA-188, PR #20: the moves that change a ticket's hands; the newest one decides a hand-back.
const HAND_MOVES = ["task.status", "claim.released", "claim.acquired", "claim.expired"];
const ms = (d: Date | string | null | undefined): number | null => (d ? new Date(d).getTime() : null);
const ids = (list: string[]) => sql.join(list.map((x) => sql`${x}::uuid`), sql`, `);

export async function loadLoopState(db: Db, now: Date): Promise<LoopState> {
  return db.transaction((q) => read(q as unknown as Db, now), { isolationLevel: "repeatable read", accessMode: "read only" });
}

async function read(q: Db, now: Date): Promise<LoopState> {
  const since = new Date(now.getTime() - RUN_HISTORY_MS);

  // 1. The company switch.
  const [settings] = await q.select({ companyPaused: runnerSettings.companyPaused }).from(runnerSettings).where(eq(runnerSettings.id, 1));

  // 2, 3. Projects (a small table) and when each was last resumed (project.runs_resumed).
  const projectRows = await q.select({ id: projectsTable.id, slug: projectsTable.slug, runsPaused: projectsTable.runsPaused, settings: projectsTable.settings }).from(projectsTable);
  // PLA-I92-5: and when each was last paused (project.runs_paused), so a resume's leftovers are told from new work. One
  // read for both.
  const switchRows = await q
    .select({ projectId: events.projectId, type: events.type, at: sql<Date>`max(${events.createdAt})` })
    .from(events)
    .where(inArray(events.type, ["project.runs_resumed", "project.runs_paused"]))
    .groupBy(events.projectId, events.type);
  const resumed = new Map(switchRows.filter((r) => r.type === "project.runs_resumed").map((r) => [r.projectId, ms(r.at)!]));
  const pausedAtOf = new Map(switchRows.filter((r) => r.type === "project.runs_paused").map((r) => [r.projectId, ms(r.at)!]));
  // PLA-258: when each project's newest active goal was set.
  const goalRows = await q
    .select({ projectId: goalsTable.projectId, at: sql<Date>`max(${goalsTable.updatedAt})` })
    .from(goalsTable)
    .where(and(eq(goalsTable.status, "active"), isNotNull(goalsTable.projectId)))
    .groupBy(goalsTable.projectId);
  const goalAt = new Map(goalRows.map((r) => [r.projectId!, ms(r.at)!]));
  const projects: LProject[] = projectRows.map((p) => ({
    id: p.id,
    slug: p.slug,
    paused: !!p.runsPaused,
    level: p.settings.auto_accept ? 2 : p.settings.auto_accept_invisible ? 1 : 0,
    resumedAt: resumed.get(p.id) ?? null,
    nextFirst: p.settings.next_first ?? null,
    crew: crewOf(p.settings),
    goalAt: goalAt.get(p.id) ?? null,
    pausedAt: pausedAtOf.get(p.id) ?? null,
  }));

  // 4. The runner seats (role by roleOf, as admission reads it).
  const agentRows = await q
    .select({ id: agentsTable.id, slug: agentsTable.slug, role: agentsTable.role, capabilities: agentsTable.capabilities, roleTemplate: agentsTable.roleTemplate, projectId: agentsTable.projectId, pausedAt: agentsTable.pausedAt })
    .from(agentsTable)
    .where(and(eq(agentsTable.adapter, RUNNER_ADAPTER), ne(agentsTable.status, "retired")));
  const agents: LAgent[] = [];
  for (const a of agentRows) {
    const role = roleOf(a);
    // PLA-I86-1: function seats come in with fn set; the model wants them only in a project on the four functions.
    if (role) agents.push({ id: a.id, slug: a.slug, role, projectId: a.projectId ?? null, paused: !!a.pausedAt, capabilities: a.capabilities ?? [], fn: functionOf(a) });
  }
  const runnerIds = new Set(agents.map((a) => a.id));

  // 5. Runs: every active one, and the ended ones recent enough to discharge a want. A union, so the status index serves
  // the first half; union drops the rows both halves return.
  const runCols = { id: agentRuns.id, agentId: agentRuns.agentId, projectId: agentRuns.projectId, taskKey: agentRuns.taskKey, workKey: agentRuns.workKey, status: agentRuns.status, trigger: agentRuns.trigger, lane: agentRuns.lane, queuedAt: agentRuns.queuedAt, stopReason: agentRuns.stopReason, summary: agentRuns.summary };
  const runRows = await q
    .select(runCols)
    .from(agentRuns)
    .where(inArray(agentRuns.status, [...ACTIVE_RUN]))
    .union(q.select(runCols).from(agentRuns).where(gt(agentRuns.queuedAt, since)));
  const runs: LRun[] = runRows.map((x) => ({ id: x.id, agentId: x.agentId, projectId: x.projectId, taskKey: x.taskKey, workKey: x.workKey, status: x.status as LRunStatus, trigger: x.trigger, lane: x.lane, queuedAt: x.queuedAt.getTime(), stopReason: x.stopReason ?? null, ...(x.status === "skipped" && x.summary === "skipped: no goal" ? { noGoal: true } : {}) }));
  // A runner session names its run by the first hex of the run id (src/runner/run-session.ts); the newest wins a tie.
  const byQueued = [...runs].sort((a, b) => b.queuedAt - a.queuedAt).map((run) => ({ run, hex: run.id.replace(/-/g, "") }));
  const runOfSession = (sessionId: string | null | undefined): LRun | null => {
    const prefix = runPrefixOf(sessionId);
    return prefix ? (byQueued.find((x) => x.hex.startsWith(prefix))?.run ?? null) : null;
  };
  const agentOfActor = (actor: Actor | null | undefined): string | null => {
    if (!actor) return null;
    const run = runOfSession(actor.session_id);
    if (run) return runnerIds.has(run.agentId) ? run.agentId : null;
    const slug = (actor.agent ?? "").trim().toLowerCase();
    return agents.find((a) => a.slug === slug)?.id ?? null;
  };

  // 6. Open tickets, with upstream's workable fragments as columns. Plain SQL, not a Drizzle select list: Drizzle writes a
  // single-table select's columns without the table name, and inside the fragments' subqueries an unqualified "id" or
  // "parent_id" would bind to the subquery's own table.
  const ticketRows = (
    await q.execute<{
      id: string;
      key: string;
      project_id: string;
      parent_id: string | null;
      status: string;
      title: string;
      work_type: string | null;
      priority: string | null;
      origin: string | null;
      owner_agent: string | null;
      owner: Actor | null;
      status_changed_at: Date | null;
      created_at: Date;
      unblocked: boolean;
      parent_not_on_hold: boolean;
      not_person_owned: boolean;
      no_live_lease: boolean;
    }>(sql`
      select ${tasks.id} as id, ${tasks.key} as key, ${tasks.projectId} as project_id, ${tasks.parentId} as parent_id,
        ${tasks.status} as status, ${tasks.title} as title, ${tasks.workType} as work_type, ${tasks.priority} as priority, ${tasks.origin} as origin,
        ${tasks.ownerAgent} as owner_agent, ${tasks.owner} as owner, ${tasks.statusChangedAt} as status_changed_at,
        ${tasks.createdAt} as created_at, ${unblocked} as unblocked, ${parentNotOnHold} as parent_not_on_hold,
        ${notPersonOwned} as not_person_owned, ${noLiveLease} as no_live_lease
      from ${tasks}
      where ${tasks.kind} = 'ticket' and ${sqlIn(tasks.status, OPEN_TICKET)}`)
  ).rows;
  const readyIds = ticketRows.filter((t) => t.status === ST.ready).map((t) => t.id);
  const inReviewIds = ticketRows.filter((t) => t.status === ST.inReview).map((t) => t.id);
  const parentIds = [...new Set(ticketRows.map((t) => t.parent_id).filter((x): x is string => !!x))];

  // 7. Parents, and whether each was built from an idea the owner said «Constrúyelo» to (PLA-164).
  const parentRows = parentIds.length
    ? (
        await q.execute<{ id: string; key: string; status: string; built_by_owner: boolean }>(sql`
          select par.id, par.key, par.status, exists (
            select 1 from tasks i join events e on e.task_id = i.id and e.type = 'pedido.construir'
            where i.project_id = par.project_id and i.kind = 'idea' and i.promoted_to = par.key
          ) as built_by_owner
          from tasks par where par.id in (${ids(parentIds)})`)
      ).rows
    : [];
  const parents = new Map(parentRows.map((p) => [p.id, p]));

  // 8. Ready tickets' blockers, and each blocker's status moves, newest first (PR #20: when it began to hold).
  const blockerRows = readyIds.length
    ? await q
        .select({ taskId: taskBlockers.taskId, blockerId: tasks.id, statusChangedAt: tasks.statusChangedAt, createdAt: tasks.createdAt })
        .from(taskBlockers)
        .innerJoin(tasks, eq(tasks.id, taskBlockers.blockerId))
        .where(inArray(taskBlockers.taskId, readyIds))
    : [];
  const blockerIds = [...new Set(blockerRows.map((b) => b.blockerId))];
  const blockerMoves = blockerIds.length
    ? await q
        .select({ taskId: events.taskId, to: sql<string | null>`${events.payload}->>'to'`, createdAt: events.createdAt })
        .from(events)
        .where(and(inArray(events.taskId, blockerIds), eq(events.type, "task.status")))
        .orderBy(events.taskId, desc(events.id))
    : [];
  const movesOf = new Map<string, { to: string | null; at: number }[]>();
  for (const m of blockerMoves) {
    let list = movesOf.get(m.taskId!);
    if (!list) movesOf.set(m.taskId!, (list = []));
    list.push({ to: m.to, at: m.createdAt.getTime() });
  }
  // The moment a blocker began to hold: its oldest move in the newest run of holding statuses, so a landed blocker moving
  // on (Merged, Released, Done) does not make the ticket wanted again.
  const heldSince = (b: (typeof blockerRows)[number]): number => {
    let at = (b.statusChangedAt ?? b.createdAt).getTime();
    for (const m of movesOf.get(b.blockerId) ?? []) {
      if (!isIn(SETTLED, m.to)) break;
      at = m.at;
    }
    return at;
  };
  const unblockedAtOf = new Map<string, number>();
  for (const b of blockerRows) unblockedAtOf.set(b.taskId, Math.max(unblockedAtOf.get(b.taskId) ?? 0, heldSince(b)));

  // 9. Hand-back (PLA-188, PR #20): each Ready ticket's newest change of hands. A release a status move writes beside it
  // (reason "status") is part of that move, not a change of its own. One lateral read for all of them.
  const handRows = readyIds.length
    ? (
        await q.execute<{ task_id: string; type: string; actor: Actor; to: string | null }>(sql`
          select r.id as task_id, m.type, m.actor, m.payload->>'to' as "to"
          from tasks r
          cross join lateral (
            select e.type, e.actor, e.payload from events e
            where e.task_id = r.id and e.type in (${sql.join(HAND_MOVES.map((t) => sql`${t}`), sql`, `)})
              and not (e.type = 'claim.released' and e.payload->>'reason' = 'status')
            order by e.id desc limit 1
          ) m
          where r.id in (${ids(readyIds)})`)
      ).rows
    : [];
  const handedBackOf = new Map<string, string | null>();
  for (const h of handRows) {
    if ((h.type === "task.status" || h.type === "claim.released") && h.to === ST.ready) handedBackOf.set(h.task_id, runOfSession(h.actor?.session_id)?.agentId ?? null);
  }

  // 10. In review: the newest red CI and the newest review on each PR.
  const reviewRows = inReviewIds.length
    ? await q
        .select({ taskId: events.taskId, type: events.type, at: sql<Date>`max(${events.createdAt})` })
        .from(events)
        .where(and(inArray(events.taskId, inReviewIds), inArray(events.type, ["pr.ci_failed", "pr.reviewed"])))
        .groupBy(events.taskId, events.type)
    : [];
  const reviewOf = new Map<string, number>();
  for (const r of reviewRows) reviewOf.set(`${r.taskId}:${r.type}`, ms(r.at)!);

  // 10b. PLA-I84-1 (El mundo): Ready tickets of projects with the world on that have an approved behaviour with no hidden
  // scenario (rule scenarios-first). No query when no project has the world on.
  const worldProjects = new Set(projectRows.filter((p) => worldOn(p.settings)).map((p) => p.id));
  const worldReady = ticketRows.filter((t) => t.status === ST.ready && worldProjects.has(t.project_id)).map((t) => t.id);
  const pendingRows = worldReady.length
    ? await q
        .selectDistinct({ taskId: behaviours.taskId })
        .from(behaviours)
        .where(and(inArray(behaviours.taskId, worldReady), eq(behaviours.state, "approved"), sql`not exists (select 1 from scenarios s where s.behaviour_id = ${behaviours.id})`))
    : [];
  const scenariosPendingOf = new Set(pendingRows.map((r) => r.taskId));
  // PLA-I86-4: tickets a night mission is working or verifying.
  const inMissionOf = new Set((await q.select({ taskId: nightMissions.taskId }).from(nightMissions).where(inArray(nightMissions.state, ["working", "verifying"]))).map((r) => r.taskId));

  const tasksOut: LTask[] = [];
  for (const t of ticketRows) {
    const parent = t.parent_id ? parents.get(t.parent_id) : undefined;
    const owner = t.owner_agent && runnerIds.has(t.owner_agent) ? t.owner_agent : null;
    const leaseLive = !t.no_live_lease;
    let heldByEndedRun: string | null = null;
    if (t.status === ST.inProgress) {
      // PLA-16, PLA-167: held by a runner run that is no longer live, or whose lease lapsed. PR #20: not a run that failed
      // or was stopped holding it (src/runner/failed.ts owns those).
      const run = runOfSession(t.owner?.session_id);
      if (run && !["fail", "stopped"].includes(run.status) && (!leaseLive || !["starting", "running"].includes(run.status))) heldByEndedRun = run.agentId;
    }
    tasksOut.push({
      id: t.id,
      key: t.key,
      projectId: t.project_id,
      kind: "ticket",
      status: t.status,
      owner,
      workType: t.work_type,
      priority: t.priority,
      origin: t.origin,
      parentKey: parent?.key ?? null,
      prueba: t.title.includes("[PRUEBA]"),
      blocked: !t.unblocked,
      leaseLive,
      personOwned: !t.not_person_owned,
      parentHeld: !t.parent_not_on_hold,
      parentStarted: parent ? parent.status === ST.active || (parent.status !== ST.onHold && !!parent.built_by_owner) : null,
      statusAt: ms(t.status_changed_at ?? t.created_at)!,
      unblockedAt: t.status === ST.ready ? (unblockedAtOf.get(t.id) ?? null) : null,
      handedBackBy: t.status === ST.ready ? (handedBackOf.get(t.id) ?? null) : null,
      heldByEndedRun,
      ciRedAt: reviewOf.get(`${t.id}:pr.ci_failed`) ?? null,
      reviewAt: reviewOf.get(`${t.id}:pr.reviewed`) ?? null,
      ...(scenariosPendingOf.has(t.id) ? { scenariosPending: true } : {}),
      ...(inMissionOf.has(t.id) ? { inMission: true } : {}),
    });
  }

  // 11. Open ideas, then each one's newest stage change (task.updated whose changes.stage is a pair) and newest
  // «Constrúyelo» (pedido.construir), in one read.
  const ideaRows = await q
    .select({ id: tasks.id, key: tasks.key, projectId: tasks.projectId, status: tasks.status, title: tasks.title, workType: tasks.workType, ownerAgent: tasks.ownerAgent, stage: tasks.stage, origin: tasks.origin, promotedTo: tasks.promotedTo, createdAt: tasks.createdAt })
    .from(tasks)
    .where(and(eq(tasks.kind, "idea"), eq(tasks.status, ST.open)));
  const ideaIds = ideaRows.map((t) => t.id);
  // PLA-I92-5: in the same read, the owner's newest write on each (an old idea he has not touched since a pause stays put).
  const ideaEvents = ideaIds.length
    ? (
        await q.execute<{ task_id: string; type: string; created_at: Date }>(sql`
          select distinct on (task_id, type) task_id, type, created_at from (
            select task_id, type, created_at, id from events
            where task_id in (${ids(ideaIds)})
              and (type = 'pedido.construir' or (type = 'task.updated' and jsonb_typeof(payload->'changes'->'stage') = 'array'))
            union all
            select task_id, 'owner' as type, created_at, id from events
            where task_id in (${ids(ideaIds)}) and lower(actor->>'agent') in (${OWNER}, ${LEGACY.agent})
          ) e
          order by task_id, type, id desc`)
      ).rows
    : [];
  const ideaAt = new Map(ideaEvents.map((e) => [`${e.task_id}:${e.type}`, ms(e.created_at)!]));
  for (const t of ideaRows) {
    const createdAt = t.createdAt.getTime();
    tasksOut.push({
      id: t.id,
      key: t.key,
      projectId: t.projectId,
      kind: "idea",
      status: t.status,
      owner: t.ownerAgent && runnerIds.has(t.ownerAgent) ? t.ownerAgent : null,
      workType: t.workType,
      prueba: t.title.includes("[PRUEBA]"),
      blocked: false,
      leaseLive: false,
      personOwned: false,
      parentHeld: false,
      parentStarted: null,
      statusAt: createdAt,
      createdAt,
      handedBackBy: null,
      heldByEndedRun: null,
      ciRedAt: null,
      reviewAt: null,
      stage: t.stage,
      stageAt: ideaAt.get(`${t.id}:task.updated`) ?? createdAt,
      origin: t.origin,
      promotedTo: t.promotedTo,
      buildAskedAt: ideaAt.get(`${t.id}:pedido.construir`) ?? null,
      ownerTouchedAt: ideaAt.get(`${t.id}:owner`) ?? null,
    });
  }

  // 12. Questions still open, and the ones answered recently enough to be waiting for their asker.
  const questionRows = await q
    .select({ id: questionsTable.id, projectId: questionsTable.projectId, key: tasks.key, askedBy: questionsTable.askedBy, humanOnly: questionsTable.humanOnly, answer: questionsTable.answer, askedAt: questionsTable.askedAt, answeredAt: questionsTable.answeredAt })
    .from(questionsTable)
    .innerJoin(tasks, eq(tasks.id, questionsTable.taskId))
    .where(or(isNull(questionsTable.answeredAt), gt(questionsTable.answeredAt, since)));
  const questions: LQuestion[] = questionRows.map((x) => ({
    id: x.id,
    projectId: x.projectId,
    taskKey: x.key,
    askedBy: agentOfActor(x.askedBy),
    humanOnly: x.humanOnly,
    state: x.answeredAt == null ? "open" : x.answer === DISMISSED_ANSWER ? "dismissed" : "answered",
    askedAt: x.askedAt.getTime(),
    answeredAt: ms(x.answeredAt),
  }));

  // 13. The owner's newest message in the company thread.
  const [msg] = await q
    .select({ projectId: events.projectId, createdAt: events.createdAt })
    .from(events)
    .where(and(eq(events.type, "thread.message"), gt(events.createdAt, since), sql`${events.payload}->>'thread_kind' = 'company'`, sql`${events.payload}->>'author' = 'owner'`))
    .orderBy(desc(events.id))
    .limit(1);
  const ownerMessage = msg ? { projectId: msg.projectId, at: msg.createdAt.getTime() } : null;

  // PLA-I86-1: role → the function that replaces it (kit/functions/functions.json).
  const crewMap: Record<string, string> = {};
  for (const def of Object.values(functionDefs())) for (const role of def!.replaces) crewMap[role] ??= def!.name;
  return { companyPaused: !!settings?.companyPaused, projects, agents, tasks: tasksOut, runs, questions, ownerMessage, crewMap };
}
