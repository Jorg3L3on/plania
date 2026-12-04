-- PLA-I86-4 (fork PLA-I3-14, El turno de noche; docs/night-shift.md):
--   night_missions  one approved change worked overnight against its hidden scenarios: its ticket, budget (attempts
--                   and plan used), attempts (one worker run, then Plania's own check pass), state, why it ended, the
--                   run that delivers it and the one owner card a failed mission raises.
--   night_missions.sleeps  new on the MacBook (00-macbook M6): when the Mac slept or Plania stopped during the
--                   mission's night, [{from, to, cause}], for the morning brief and the night section.
--   settings.night lives in projects.settings (jsonb) and needs no column.
-- The state check is an addition of the port (values: NIGHT_MISSION_STATES in src/db/schema.ts).
-- Safe to run twice. Never applied by an agent to a real database.
create table if not exists night_missions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  task_id uuid not null references tasks(id) on delete cascade,
  task_key text not null,
  state text not null default 'waiting',
  budget_attempts integer not null default 3,
  budget_tokens bigint not null default 2000000,
  attempts jsonb not null default '[]'::jsonb,
  used_tokens bigint not null default 0,
  end_reason text,
  ended_at timestamptz,
  delivery_run_id uuid,
  card_question_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table night_missions add column if not exists sleeps jsonb not null default '[]'::jsonb;
do $$ begin
  alter table night_missions add constraint night_missions_state_check
    check (state in ('waiting', 'working', 'verifying', 'passed', 'failed', 'stopped'));
exception when duplicate_object then null;
end $$;
create index if not exists night_missions_project_idx on night_missions (project_id, state);
create index if not exists night_missions_task_idx on night_missions (task_id);
