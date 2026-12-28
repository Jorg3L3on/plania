// PLA-I126-1: what Plomería says about each project right now: who works in it and on what, what waits for a turn, the
// steps it has saved, who spent this week; and the starts that failed and still need something. What waits on the owner is
// not here: it is Te toca's own read (src/screen/read.ts), so the two counts can never differ.
import { sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { runTokensSql } from "../lib/run-tokens.js";
import { startFailureOf } from "../runner/start-failures.js";
import { CLOSED, LANDED, ST, sqlIn, sqlNotIn } from "../state/status.js";
import type { PlomeriaAviso, PlomeriaNow, PlomeriaPaso, PlomeriaProyecto } from "../../ui/src/lib/plomeria.js";

// An older failed start is history: the log has it.
const NOTICE_DAYS = 7;

export async function plomeriaNow(db: Db, weekStart: Date, now = new Date()): Promise<PlomeriaNow> {
  const at = sql`${now.toISOString()}::timestamptz`;
  const [projectRows, runs, claims, saved, spent, starts] = await Promise.all([
    db.execute<{ id: string; slug: string; title: string; paused: boolean }>(sql`select id, slug, title, runs_paused as paused from projects order by slug`),
    db.execute<{ project_id: string; role: string; agent: string; status: string; key: string | null; title: string | null; kind: string | null }>(sql`
      select r.project_id, r.role, a.name as agent, r.status, r.task_key as key, t.title, t.kind
      from agent_runs r join agents a on a.id = r.agent_id left join tasks t on t.project_id = r.project_id and t.key = r.task_key
      where r.status in ('queued', 'starting', 'running') order by r.queued_at`),
    // A live lease of somebody who is not one of Plania's own seats: a session of Claude Code, or another client.
    db.execute<{ project_id: string; who: string; key: string; title: string; kind: string }>(sql`
      select t.project_id, t.owner->>'agent' as who, t.key, t.title, t.kind from tasks t
      where t.owner is not null and t.lease_until > ${at}
        and not exists (select 1 from agents a where a.slug = t.owner->>'agent' or a.name = t.owner->>'agent') order by t.key`),
    db.execute<{ project_id: string; n: number }>(sql`select project_id, count(*)::int as n from tasks where kind = 'ticket' and ${sqlIn(sql`status`, [ST.backlog, ST.ready, ST.blocked])} group by 1`),
    db.execute<{ project_id: string; role: string; used: string }>(sql`
      select r.project_id, r.role, sum(${runTokensSql()})::bigint as used from agent_runs r
      where r.status in ('running', 'ok', 'fail', 'stopped') and r.role <> 'asistente' and coalesce(r.started_at, r.queued_at) >= ${weekStart.toISOString()}::timestamptz
      group by 1, 2 having sum(${runTokensSql()}) > 0 order by 3 desc`),
    // Newest first per seat and step. A run that only waits its turn, or was ended while it waited, says nothing about the start.
    db.execute<{ project_id: string; slug: string; project: string; role: string; agent: string; key: string | null; title: string | null; status: string; summary: string; who: string | null }>(sql`
      select r.project_id, p.slug, p.title as project, r.role, a.name as agent, r.task_key as key, t.title, r.status, r.summary,
             case when t.lease_until > ${at} and not exists (select 1 from agents b where b.slug = t.owner->>'agent' or b.name = t.owner->>'agent') then t.owner->>'agent' end as who
      from agent_runs r join agents a on a.id = r.agent_id join projects p on p.id = r.project_id
        left join tasks t on t.project_id = r.project_id and t.key = r.task_key
      where r.queued_at > ${at} - make_interval(days => ${NOTICE_DAYS}) and not p.runs_paused
        and r.status <> 'queued' and not (r.status = 'stopped' and r.started_at is null)
        and (t.id is null or ${sqlNotIn(sql`t.status`, [...CLOSED, ...LANDED, ST.inReview])})
      order by r.queued_at desc limit 500`),
  ]);

  // PLA-412: a seat named after its project («Taller Demo») is just «Taller» where the project is already said.
  const seat = (agent: string, project: string) => (agent.endsWith(` ${project}`) ? agent.slice(0, -project.length - 1) : agent);
  const projects = projectRows.rows.map((p): PlomeriaProyecto => {
    const mine = <T extends { project_id: string }>(rows: T[]) => rows.filter((r) => r.project_id === p.id);
    const working: PlomeriaProyecto["working"] = [];
    const add = (who: string, role: string | null, step: PlomeriaPaso | null) => {
      const w = working.find((x) => x.who === who) ?? working[working.push({ who, role, steps: [] }) - 1]!;
      if (step && !w.steps.some((s) => s.key === step.key)) w.steps.push(step);
    };
    for (const r of mine(runs.rows)) if (r.status !== "queued") add(seat(r.agent, p.title), r.role, r.key ? { key: r.key, title: r.title ?? r.key, kind: r.kind ?? "ticket" } : null);
    for (const c of mine(claims.rows)) add(c.who, null, { key: c.key, title: c.title, kind: c.kind });
    return {
      slug: p.slug,
      working,
      queued: mine(runs.rows).filter((r) => r.status === "queued").length,
      saved: Number(mine(saved.rows)[0]?.n ?? 0),
      spent: mine(spent.rows).map((r) => ({ role: r.role, used: Number(r.used) })),
    };
  });

  const seen = new Map<string, { open: boolean; notice: PlomeriaAviso | null }>();
  for (const r of starts.rows) {
    const id = `${r.project_id}:${r.role}:${r.key ?? ""}`;
    const s = seen.get(id) ?? { open: true, notice: null };
    seen.set(id, s);
    if (!s.open) continue;
    const reason = r.status === "fail" ? startFailureOf(r.summary) : null;
    // The first run that got past its start ends the count.
    if (!reason) s.open = false;
    else if (s.notice) s.notice.times += 1;
    else s.notice = { project: r.slug, title: r.project, agent: seat(r.agent, r.project), step: r.key ? { key: r.key, title: r.title ?? r.key } : null, reason, times: 1, held_by: reason === "branch in another folder" ? r.who : null };
  }
  return { projects, notices: [...seen.values()].flatMap((s) => (s.notice ? [s.notice] : [])) };
}
