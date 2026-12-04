-- PLA-I86-3 (Tres borradores, fork PLA-I3-13; «Qué va a pasar»; docs/sketches.md):
--   sketch_rounds  the owner's ask for up to three throwaway versions of one idea; open, kept or discarded. The kept
--                  sketch, the owner's pins and the planner run queued to propose behaviours once one was kept.
--   sketches       one sketch of a round: its number, the direction it was told to take (a, b, c), its local branch
--                  borrador/<key>-<n> (never pushed), its run, its worktree, its status, what it said and its diff.
--   what_happens   «Qué va a pasar» for work with no screen and every risky kind: what changes, the worst case, how to
--                  undo it, plus a dry run on a copy of the data and a test connection against a twin when they apply.
--   agent_runs.lane  a sketch run has lane 'sketch', admitted on SKETCH_SLOTS of its own. The check is widened (dropped
--                  and added back accepting more), as 0073 did; Plania 1 never writes 'sketch', and its preflight ends a
--                  queued one as skipped (test/way-back-sketch-lane.test.ts).
-- Additions not in the fork: the status/angle/count checks and the one-open-round partial unique index.
-- Safe to run twice. Never applied by an agent to a real database.

alter table agent_runs drop constraint if exists agent_runs_lane_check;
alter table agent_runs add constraint agent_runs_lane_check check (lane in ('work', 'consulta', 'sketch'));

create table if not exists sketch_rounds (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  task_id uuid not null references tasks(id) on delete cascade,
  task_key text not null,
  status text not null default 'open' check (status in ('open', 'kept', 'discarded')),
  count integer not null check (count between 1 and 3),
  kept_sketch_id uuid,
  pins text[] not null default '{}'::text[],
  planner_run_id uuid,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create index if not exists sketch_rounds_task_idx on sketch_rounds (project_id, task_key);
-- One open round per idea; the route also refuses with ROUND_OPEN inside its write.
create unique index if not exists sketch_rounds_open_idx on sketch_rounds (project_id, task_key) where status = 'open';

create table if not exists sketches (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  round_id uuid not null references sketch_rounds(id) on delete cascade,
  task_key text not null,
  n integer not null,
  angle text not null check (angle in ('a', 'b', 'c')),
  branch text not null,
  run_id uuid,
  worktree_path text,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'stopped', 'kept', 'discarded')),
  summary text not null default '',
  output text,
  diff text,
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists sketches_round_idx on sketches (round_id, n);

create table if not exists what_happens (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  task_id uuid not null references tasks(id) on delete cascade,
  task_key text not null,
  kind text not null,
  fixed text[] not null default '{}'::text[],
  reasons text[] not null default '{}'::text[],
  changes text not null,
  worst_case text not null,
  undo text not null,
  dry_run jsonb,
  service_check jsonb,
  created_at timestamptz not null default now()
);
create index if not exists what_happens_task_idx on what_happens (project_id, task_key, created_at);
