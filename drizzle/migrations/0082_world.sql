-- PLA-I84-1 (El mundo, step 8 of Plania 2, docs/world.md): behaviours, hidden scenarios and their results, each
-- hanging from its ticket.
--   behaviours        the owner's own words for what a change must do («Cuando yo… veo…»): proposed when an agent
--                     records them, approved only on the owner's screen, or retired.
--   scenarios         written by a verifier run from one approved behaviour before any worker starts: steps (intent)
--                     and one fixed check command. Hidden from every worker. Never edited.
--   scenario_results  one run of a scenario's check on the change's old version (the merge base) or new one (its
--                     branch head).
-- The check constraints and scenario_results_task_idx are additions to the fork's shape. run_id has no foreign key
-- (a scenario outlives its run row). Additive only. Safe to run twice. Never applied by an agent to a real database.

create table if not exists behaviours (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  task_id uuid not null references tasks(id) on delete cascade,
  text text not null check (char_length(text) between 1 and 500),
  state text not null default 'proposed' check (state in ('proposed', 'approved', 'retired')),
  recorded_by jsonb not null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists behaviours_task_idx on behaviours (task_id, state);

create table if not exists scenarios (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  task_id uuid not null references tasks(id) on delete cascade,
  behaviour_id uuid not null references behaviours(id) on delete cascade,
  steps jsonb not null default '[]'::jsonb,
  "check" text not null check (char_length("check") between 1 and 1000),
  run_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists scenarios_task_idx on scenarios (task_id);
create index if not exists scenarios_behaviour_idx on scenarios (behaviour_id);

create table if not exists scenario_results (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  task_id uuid not null references tasks(id) on delete cascade,
  scenario_id uuid not null references scenarios(id) on delete cascade,
  version text not null check (version in ('old', 'new')),
  "commit" text not null,
  passed boolean not null,
  note text,
  run_id uuid,
  at timestamptz not null default now()
);
create index if not exists scenario_results_scenario_idx on scenario_results (scenario_id, at);
create index if not exists scenario_results_task_idx on scenario_results (task_id);
