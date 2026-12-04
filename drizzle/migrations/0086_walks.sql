-- PLA-I84-3 (Tu uso es la ley, the fork's PLA-I3-9, docs/world.md "Walks"): the owner's walk through a change's
-- preview, recorded as intent.
--   walks         one walk per recording: its behaviour, state (recording, saved, discarded), steps (intent, never
--                 coordinates or a secret value), how many events were stripped, the scenario «Así está bien» made
--                 from it and the scenarios it superseded, review (ok, needs_review: «sin revisar») and when its
--                 steps last changed (only results since then count).
--   walk_replays  one replay on the old or new version: passed, failed, target_not_found or error. source plania is
--                 Plania's own replay (the only kind that writes a result); verifier is a run's report, kept as a note.
--   walk_repairs  a verifier's repair of one step: before and after, the run, the actor and when. Never deleted.
-- Additions to the fork's shape: walk_replays.source, the 'error' outcome, the task_id indexes on walk_replays and
-- walk_repairs, the check constraints, and walks_scenario_once (one walk per scenario, unique by construction in the
-- fork). walks.scenario_id and every run_id have no foreign key (as in the fork). Additive only.
-- Safe to run twice. Written here, applied by the owner; never applied by an agent to a real database.

create table if not exists walks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  task_id uuid not null references tasks(id) on delete cascade,
  behaviour_id uuid not null references behaviours(id) on delete cascade,
  state text not null default 'recording' check (state in ('recording', 'saved', 'discarded')),
  steps jsonb not null default '[]'::jsonb,
  stripped integer not null default 0,
  scenario_id uuid,
  supersedes jsonb not null default '[]'::jsonb,
  review text not null default 'ok' check (review in ('ok', 'needs_review')),
  review_step integer,
  changed_at timestamptz not null default now(),
  recorded_by jsonb not null,
  saved_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists walks_task_idx on walks (task_id);
create index if not exists walks_scenario_idx on walks (scenario_id);
create unique index if not exists walks_scenario_once on walks (scenario_id) where scenario_id is not null;

create table if not exists walk_replays (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  task_id uuid not null references tasks(id) on delete cascade,
  walk_id uuid not null references walks(id) on delete cascade,
  version text not null check (version in ('old', 'new')),
  "commit" text not null,
  outcome text not null check (outcome in ('passed', 'failed', 'target_not_found', 'error')),
  step integer,
  note text,
  run_id uuid,
  source text not null default 'plania' check (source in ('plania', 'verifier')),
  at timestamptz not null default now()
);
create index if not exists walk_replays_walk_idx on walk_replays (walk_id, at);
create index if not exists walk_replays_task_idx on walk_replays (task_id);

create table if not exists walk_repairs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  task_id uuid not null references tasks(id) on delete cascade,
  walk_id uuid not null references walks(id) on delete cascade,
  step integer not null,
  before jsonb not null,
  after jsonb not null,
  note text,
  run_id uuid,
  actor jsonb not null,
  at timestamptz not null default now()
);
create index if not exists walk_repairs_walk_idx on walk_repairs (walk_id, at);
create index if not exists walk_repairs_task_idx on walk_repairs (task_id);
