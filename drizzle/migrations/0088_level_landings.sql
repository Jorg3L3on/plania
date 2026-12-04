-- PLA-I86-10 (Cuándo me pregunta, fork PLA-I3-15): the changes Plania's server landed by itself under «Solo si falla»
-- (src/asking/land.ts).
--   level_landings  one row per landing: the ticket, its kind of work, the PR and merge commit, whether the server drew
--                   it for the sample that reaches the owner one by one (seen_at once he looked); the others are the
--                   day's reel. The accept itself is recorded as for any merge (pr.merged, change.accepted, by "level").
-- settings.asking lives in projects.settings (jsonb): no column.
-- Safe to run twice. Never applied by an agent to a real database.

create table if not exists level_landings (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  task_id uuid not null references tasks(id) on delete cascade,
  task_key text not null,
  kind text not null,
  pr_url text not null,
  merge_sha text,
  sampled boolean not null default false,
  seen_at timestamptz,
  landed_at timestamptz not null default now()
);
create index if not exists level_landings_project_idx on level_landings (project_id, landed_at);
