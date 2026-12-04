-- PLA-I86-5 (Pensarlo mejor, fork PLA-I3-16): one row per use of the procedure on a step that cannot be undone, and
-- one row per run it started (two or three drafts, a critic, a judge), kept for audit with exactly what each run was
-- given and what it answered (src/runner/deliberate/, docs/deliberate.md).
--   deliberations       the use: question, facts, sides, status, why it failed, the result the owner may see (at most
--                       two options with their worst case, and the judge's pick), the human-only question it became
--   deliberation_runs   each run of a use, in order
-- Both go with their project and ticket (on delete cascade). question_id has no foreign key, as in the fork.
-- Additions to the fork: the checks on question length, status, runs, via and step, and deliberations_task_idx.
-- Safe to run twice. Never applied by an agent to a real database.

create table if not exists deliberations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  task_id uuid not null references tasks(id) on delete cascade,
  task_key text not null,
  question text not null check (char_length(question) between 1 and 600),
  facts jsonb not null default '[]'::jsonb,
  sides text[] not null default '{}'::text[],
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  reason text,
  detail text,
  result jsonb,
  question_id uuid,
  runs integer not null default 0 check (runs >= 0),
  via text not null check (via in ('screen', 'planner')),
  requested_by jsonb not null,
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists deliberations_project_idx on deliberations (project_id, created_at);
create index if not exists deliberations_task_idx on deliberations (task_id);

create table if not exists deliberation_runs (
  id uuid primary key default gen_random_uuid(),
  deliberation_id uuid not null references deliberations(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  task_id uuid not null references tasks(id) on delete cascade,
  seq integer not null,
  step text not null check (step in ('draft', 'critic', 'judge')),
  label text not null,
  side text,
  system_version text not null,
  prompt text not null,
  output jsonb,
  tokens integer,
  ok boolean not null,
  error text,
  at timestamptz not null default now()
);
create index if not exists deliberation_runs_use_idx on deliberation_runs (deliberation_id, seq);
