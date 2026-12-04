-- PLA-I86-8 (fork PLA-I3-19, Mantenimiento y usuarios simulados, docs/maintenance.md): the owner's simulated users and
-- their walks.
--   simulated_users          a goal in the owner's plain words, the part of the product it belongs to (task_id: an
--                            initiative or a ticket with none; goal_id: a goal; the parts of the Producto map) and the
--                            steps it may take, one plain line each. Written only from the owner's screen; an agent
--                            never writes one. state active or retired (a retired one walks no more and leaves the count).
--   simulated_user_results   whether one walk reached the goal. Written only by the run that walked, through
--                            record_simulated_result; one row per run (a second call replaces it). A count on the map
--                            only: never proof, never a colour.
-- The goal-length and exactly-one-part checks are additions of the port: the fork enforced them in code only.
-- Safe to run twice. Never applied by an agent to a real database.

create table if not exists simulated_users (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  task_id uuid references tasks(id) on delete cascade,
  goal_id uuid references goals(id) on delete cascade,
  goal text not null constraint simulated_users_goal_check check (char_length(goal) between 1 and 300),
  steps jsonb not null default '[]'::jsonb,
  state text not null default 'active' constraint simulated_users_state_check check (state in ('active', 'retired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint simulated_users_one_part_check check (num_nonnulls(task_id, goal_id) = 1)
);
create index if not exists simulated_users_project_idx on simulated_users (project_id, state);

create table if not exists simulated_user_results (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  user_id uuid not null references simulated_users(id) on delete cascade,
  run_id uuid not null,
  reached boolean not null,
  note text not null default '',
  at timestamptz not null default now()
);
create index if not exists simulated_user_results_user_idx on simulated_user_results (user_id, at);
create unique index if not exists simulated_user_results_run_unique on simulated_user_results (run_id);
