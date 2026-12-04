// PLA-I83-5: what one shadow pass of the loop costs (loadLoopState + desired + diff), measured on a throwaway
// plania_test_* database seeded at twice the live plan's size. Never a real database: it builds its own
// <checkout's test db>_loop, refuses any name that does not start with plania_test_, and drops it at the end.
//
//   pnpm exec tsx scripts/loop-measure.ts            twice the live counts (below), 3 warm-ups, 30 passes
//   LOOP_MEASURE_SCALE=0.5 pnpm exec tsx ...          a smaller seed, for a quick look
//
// The sizes: the live counts read through MCP on 2026-12-04 (6 projects, about 1,800 tickets, about 41,000 events),
// doubled, and never below the plan's floor (4 projects, 3,000 tasks of which 600 open, 80,000 events, 6,000 runs, 300
// questions). It prints p50, p95 and max, the number of queries a pass makes, and EXPLAIN (ANALYZE, BUFFERS) for the
// three reads by event type that have no index by type.
import { performance } from "node:perf_hooks";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { ADMIN_URL, PG_USER, TEST_DB } from "../test/helpers.js";
import { migrate } from "../src/db/migrate.js";
import * as schema from "../src/db/schema.js";

const DB = `${TEST_DB}_loop`;
if (!/^plania_test_[0-9a-f]{6}_loop$/.test(DB)) throw new Error(`refusing to measure on ${DB}`);
const URL_ = `postgres://${PG_USER}@localhost:5432/${DB}`;
const scale = Number(process.env.LOOP_MEASURE_SCALE) > 0 ? Number(process.env.LOOP_MEASURE_SCALE) : 1;
const SIZE = {
  projects: 12,
  tasks: Math.round(3_600 * scale),
  open: Math.round(600 * scale),
  ideas: Math.round(120 * scale),
  events: Math.round(82_000 * scale),
  runs: Math.round(6_000 * scale),
  questions: Math.round(300 * scale),
};
const WARM = 3;
const PASSES = 30;

async function admin(q: string): Promise<void> {
  const c = new pg.Client({ connectionString: ADMIN_URL });
  await c.connect();
  try {
    await c.query(q);
  } finally {
    await c.end();
  }
}

async function seed(c: pg.Client): Promise<void> {
  const s = SIZE;
  await c.query(`insert into projects (slug, title, key_prefix, runs_paused, settings)
    select 'lp' || n, 'Proyecto ' || n, 'L' || n || 'X', n % 3 = 0, case when n % 4 = 0 then '{"auto_accept": true}'::jsonb else '{}'::jsonb end
    from generate_series(1, ${s.projects}) n`);
  await c.query(`insert into agents (slug, name, role, kind, adapter, project_id, role_template)
    select 'taller-lp' || p.n, 'Taller', 'taller', 'coder', 'claude_code', p.id, 'taller' from (select id, row_number() over (order by slug) n from projects where slug like 'lp%') p
    union all
    select 'po-lp' || p.n, 'PO', 'product-owner', 'coder', 'claude_code', p.id, 'product-owner' from (select id, row_number() over (order by slug) n from projects where slug like 'lp%') p
    union all
    select 'asistente', 'Asistente', 'chief-of-staff', 'coder', 'claude_code', null, 'asistente'`);
  await c.query(`create temp table lp as select id, row_number() over (order by slug) - 1 as i from projects where slug like 'lp%'`);
  // Initiatives (a twentieth of the tickets), then tickets: the first ones open, the rest Done. Batches of 5,000 rows.
  const inits = Math.max(1, Math.round(s.tasks / 20));
  await c.query(`insert into tasks (project_id, kind, key, title, status, created_at, status_changed_at)
    select (select id from lp where i = n % ${s.projects}), 'initiative', 'LI-' || n, 'Iniciativa ' || n,
      (array['Active', 'Planning', 'On hold', 'Done'])[1 + n % 4], now() - interval '60 days', now() - (n % 50) * interval '1 day'
    from generate_series(1, ${inits}) n`);
  const OPEN = ["Ready", "Ready", "In progress", "In review", "Blocked", "Needs owner"];
  for (let from = 1; from <= s.tasks; from += 5_000) {
    const to = Math.min(s.tasks, from + 4_999);
    await c.query(
      `insert into tasks (project_id, kind, key, title, status, work_type, parent_id, owner, lease_until, created_at, status_changed_at)
       select (select id from lp where i = n % ${s.projects}), 'ticket', 'LT-' || n, 'Paso ' || n,
         case when n <= ${s.open} then ($1::text[])[1 + n % ${OPEN.length}] else 'Done' end,
         (array['code', 'code', 'bug', 'ops', 'research'])[1 + n % 5],
         case when n % 3 = 0 then (select id from tasks where key = 'LI-' || (1 + n % ${inits})) end,
         case when n <= ${s.open} and n % ${OPEN.length} = 2 then jsonb_build_object('agent', 'taller', 'session_id', 'run-' || lpad(to_hex(n), 16, '0')) end,
         case when n <= ${s.open} and n % ${OPEN.length} = 2 then now() + (n % 2 * 2 - 1) * interval '20 minutes' end,
         now() - (n % 60) * interval '1 day', now() - (n % 600) * interval '1 hour'
       from generate_series(${from}, ${to}) n`,
      [OPEN],
    );
  }
  await c.query(`insert into tasks (project_id, kind, key, title, status, stage, origin, created_at)
    select (select id from lp where i = n % ${s.projects}), 'idea', 'LD-' || n, 'Idea ' || n, case when n % 4 = 0 then 'Done' else 'Open' end,
      (array['idea', 'research', 'design', 'planning', 'ready'])[1 + n % 5], case when n % 2 = 0 then 'owner' else 'agent' end, now() - (n % 40) * interval '1 day'
    from generate_series(1, ${s.ideas}) n`);
  // A third of the Ready tickets wait on a Done ticket.
  await c.query(`insert into task_blockers (task_id, blocker_id)
    select r.id, d.id from (select id, row_number() over () k from tasks where key like 'LT-%' and status = 'Ready') r
    join (select id, row_number() over () k from tasks where key like 'LT-%' and status = 'Done') d on d.k = r.k
    where r.k % 3 = 0`);
  // Events: most on tickets (status moves, claims, notes, PR events), some by type across projects.
  await c.query(`create temp table lt as select id, key, project_id, row_number() over (order by key) - 1 as i from tasks where kind <> 'initiative'`);
  const nTasks = Number((await c.query(`select count(*)::int as n from lt`)).rows[0].n);
  const TYPES = ["task.status", "task.status", "claim.acquired", "claim.released", "note", "note", "pr.reviewed", "pr.ci_failed", "task.updated", "result.added", "doc.put", "claim.expired"];
  for (let from = 1; from <= s.events; from += 5_000) {
    const to = Math.min(s.events, from + 4_999);
    await c.query(
      `insert into events (project_id, task_id, task_key, type, actor, payload, created_at)
       select t.project_id, t.id, t.key, ($1::text[])[1 + n % ${TYPES.length}],
         jsonb_build_object('agent', 'taller', 'session_id', case when n % 5 = 0 then 'run-' || lpad(to_hex(n % 4000), 16, '0') else 's' || n % 40 end),
         case when n % ${TYPES.length} in (0, 1) then jsonb_build_object('to', (array['Ready', 'In progress', 'In review', 'Merged', 'Done'])[1 + n % 5])
              when n % ${TYPES.length} = 8 and n % 7 = 0 then '{"changes": {"stage": ["idea", "research"]}}'::jsonb
              else '{}'::jsonb end,
         now() - (n % (60 * 24)) * interval '1 hour'
       from generate_series(${from}, ${to}) n join lt t on t.i = n % ${nTasks}`,
      [TYPES],
    );
  }
  await c.query(`insert into events (project_id, type, actor, payload, created_at)
    select (select id from lp where i = n % ${s.projects}), (array['project.runs_resumed', 'thread.message', 'thread.message', 'wake.queued'])[1 + n % 4],
      '{"agent": "owner", "session_id": "web"}'::jsonb,
      jsonb_build_object('thread_kind', case when n % 3 = 0 then 'company' else 'project' end, 'author', case when n % 2 = 0 then 'owner' else 'asistente' end),
      now() - (n % (60 * 24)) * interval '1 hour'
    from generate_series(1, ${Math.round(s.events / 40)}) n`);
  await c.query(`insert into events (project_id, task_id, task_key, type, actor, payload, created_at)
    select project_id, id, key, 'pedido.construir', '{"agent": "owner", "session_id": "web"}'::jsonb, '{}'::jsonb, now() - interval '3 days'
    from tasks where key like 'LD-%' and right(key, 1) in ('3', '7')`);
  // Runs: ended over 60 days, a few active.
  await c.query(`create temp table la as select id, project_id, row_number() over (order by slug) - 1 as i from agents where slug like 'taller-lp%' or slug like 'po-lp%'`);
  for (let from = 1; from <= s.runs; from += 5_000) {
    const to = Math.min(s.runs, from + 4_999);
    await c.query(`insert into agent_runs (agent_id, project_id, task_key, work_key, role, status, trigger, reason, queued_at, stop_reason)
      select a.id, a.project_id, 'LT-' || (1 + n % ${s.open}), 'task:LT-' || (1 + n % ${s.open}) || ':' || n, 'taller',
        case when n <= 15 then 'queued' else (array['ok', 'ok', 'ok', 'fail', 'skipped', 'stopped'])[1 + n % 6] end, 'event', 'medida',
        now() - (n % (60 * 24)) * interval '1 hour', case when n % 6 = 3 then 'worker_lost' end
      from generate_series(${from}, ${to}) n join la a on a.i = n % ${s.projects * 2}`);
  }
  await c.query(`insert into questions (project_id, task_id, question, asked_by, asked_at, answer, answered_at, human_only)
    select t.project_id, t.id, '¿?', jsonb_build_object('agent', 'po-lp1', 'session_id', 'po'), now() - (n % 40) * interval '1 day',
      case when n % 2 = 0 then 'Sí' end, case when n % 2 = 0 then now() - (n % 30) * interval '1 day' end, n % 5 = 0
    from generate_series(1, ${s.questions}) n join lt t on t.i = n % ${nTasks}`);
  await c.query(`analyze`);
}

const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))]!;

async function main(): Promise<void> {
  await admin(`drop database if exists ${DB} with (force)`);
  await admin(`create database ${DB}`);
  const c = new pg.Client({ connectionString: URL_ });
  await c.connect();
  const pool = new pg.Pool({ connectionString: URL_, max: 2 });
  try {
    await migrate(c, { named: true });
    const t0 = performance.now();
    await seed(c);
    const counts = (
      await c.query(`select (select count(*) from projects) projects, (select count(*) from tasks) tasks,
        (select count(*) from tasks where kind = 'ticket' and status <> 'Done') open_tickets, (select count(*) from events) events,
        (select count(*) from agent_runs) runs, (select count(*) from questions) questions`)
    ).rows[0];
    console.log(`seeded in ${Math.round(performance.now() - t0)} ms:`, counts);

    process.env.DATABASE_URL = URL_;
    const { loadLoopState } = await import("../src/runner/loop/state.js");
    const { desired, diff } = await import("../src/runner/loop/model.js");
    let queries = 0;
    const db = drizzle(pool, { schema, logger: { logQuery: () => void queries++ } });
    // Where a pass goes: the reads (loadLoopState) and the model (desired + diff) apart, and each statement's time.
    const perQuery = new Map<string, number[]>();
    pool.on("connect", (client) => {
      const orig = client.query.bind(client) as (...a: unknown[]) => Promise<unknown>;
      (client as unknown as { query: unknown }).query = async (...a: unknown[]) => {
        const text = typeof a[0] === "string" ? a[0] : ((a[0] as { text?: string })?.text ?? "");
        const t = performance.now();
        try {
          return await orig(...a);
        } finally {
          const key = text.replace(/\s+/g, " ").slice(0, 90);
          const list = perQuery.get(key) ?? [];
          list.push(performance.now() - t);
          perQuery.set(key, list);
        }
      };
    });
    const readTimes: number[] = [];
    const modelTimes: number[] = [];
    const pass = async () => {
      const r0 = performance.now();
      const state = await loadLoopState(db as never, new Date());
      const r1 = performance.now();
      const out = diff(desired(state), state.runs);
      readTimes.push(r1 - r0);
      modelTimes.push(performance.now() - r1);
      return out;
    };
    for (let i = 0; i < WARM; i++) await pass();
    const times: number[] = [];
    let last: Awaited<ReturnType<typeof pass>> = [];
    for (let i = 0; i < PASSES; i++) {
      queries = 0;
      const a = performance.now();
      last = await pass();
      times.push(performance.now() - a);
    }
    const f = (x: number) => `${x.toFixed(1)} ms`;
    console.log(`pass (loadLoopState + desired + diff), ${PASSES} runs after ${WARM} warm-ups: p50 ${f(pct(times, 50))}, p95 ${f(pct(times, 95))}, max ${f(Math.max(...times))}`);
    console.log(`queries per pass: ${queries} (begin and commit included); differences found: ${last.length}`);
    const tail = (xs: number[]) => xs.slice(-PASSES);
    console.log(`of which reads p50 ${f(pct(tail(readTimes), 50))}, model p50 ${f(pct(tail(modelTimes), 50))}`);
    const slowest = [...perQuery].map(([q, ts]) => [q, pct(ts.slice(-PASSES), 50)] as const).sort((a, b) => b[1] - a[1]).slice(0, 5);
    console.log(`statements: ${perQuery.size}, sum of their p50 ${f([...perQuery.values()].reduce((a, ts) => a + pct(ts.slice(-PASSES), 50), 0))}`);
    console.log("slowest statements (p50):");
    for (const [q, t] of slowest) console.log(`  ${f(t)}  ${q}`);

    for (const [name, q] of [
      ["project.runs_resumed", `select project_id, max(created_at) from events where type = 'project.runs_resumed' group by project_id`],
      ["thread.message", `select project_id, created_at from events where type = 'thread.message' and created_at > now() - interval '14 days' and payload->>'thread_kind' = 'company' and payload->>'author' = 'owner' order by id desc limit 1`],
      [
        "pedido.construir (built_by_owner)",
        `select par.id, exists (select 1 from tasks i join events e on e.task_id = i.id and e.type = 'pedido.construir' where i.project_id = par.project_id and i.kind = 'idea' and i.promoted_to = par.key) from tasks par where par.kind = 'initiative'`,
      ],
    ] as const) {
      const plan = (await c.query(`explain (analyze, buffers) ${q}`)).rows.map((r) => r["QUERY PLAN"]).join("\n  ");
      console.log(`\nEXPLAIN ${name}:\n  ${plan}`);
    }
  } finally {
    await pool.end();
    await c.end();
    await admin(`drop database if exists ${DB} with (force)`);
  }
}

await main();
