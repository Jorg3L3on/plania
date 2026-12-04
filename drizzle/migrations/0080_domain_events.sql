-- PLA-I83-4 (Plania 2, fork PLA-I3-3): domain events, the facts Plania 2 reads about the product's work
-- (src/store/domain-events.ts).
--   domain_events              one row per fact from the typed list: a run wanted, started or ended; a change approved,
--                              delivered, accepted or landed; a scenario passed or failed. seq rises with every event.
--                              A row is written in the same transaction as the rows it explains. project_id null: the
--                              fact belongs to no project. Nothing is filled in for the past.
--   xid                        the writing transaction's id (pg_current_xact_id()); readers resume at (xid, seq) below
--                              pg_snapshot_xmin(pg_current_snapshot()), never by seq alone (readDomainEventsSince).
--   domain_events_from_run()   agent_runs: started_at set → run.started; status reaches ok, fail, skipped or stopped →
--                              run.ended (an inserted run only if it had started).
--   domain_events_from_task()  tasks: status moves to In review → change.delivered; to Merged → change.landed.
-- These are the schema's first triggers: they fire for every writer, in or out of writeTx. Facts only a writer knows
-- (change.accepted, run.wanted, scenario.*) are inserted by the code (emitDomainEvent).
-- Additions to the fork: the type check (the fork checked the type in code only), the xid column and
-- domain_events_xid_idx. Additive only: no existing row or column is touched; the triggers fire on future writes.
-- Safe to run twice. Never applied by an agent to a real database.

create table if not exists domain_events (
  seq bigint generated always as identity primary key,
  project_id uuid references projects(id) on delete cascade,
  type text not null,
  task_key text,
  run_id uuid,
  payload jsonb not null default '{}'::jsonb,
  at timestamptz not null default now(),
  xid xid8 not null default pg_current_xact_id()
);
alter table domain_events drop constraint if exists domain_events_type_check;
alter table domain_events add constraint domain_events_type_check check (type in ('change.approved', 'run.wanted',
  'run.started', 'run.ended', 'scenario.passed', 'scenario.failed', 'change.delivered', 'change.accepted', 'change.landed'));
create index if not exists domain_events_project_idx on domain_events (project_id, seq);
create index if not exists domain_events_type_idx on domain_events (type, seq);
create index if not exists domain_events_xid_idx on domain_events (xid, seq);

create or replace function domain_events_from_run() returns trigger language plpgsql as $$
declare
  was_started boolean := false;
  was_ended boolean := false;
begin
  if tg_op = 'UPDATE' then
    was_started := old.started_at is not null;
    was_ended := old.status in ('ok', 'fail', 'skipped', 'stopped');
  end if;
  if new.started_at is not null and not was_started then
    insert into domain_events (project_id, type, task_key, run_id, payload)
    values (new.project_id, 'run.started', new.task_key, new.id,
            jsonb_build_object('role', new.role, 'agent_id', new.agent_id, 'trigger', new."trigger"));
  end if;
  if new.status in ('ok', 'fail', 'skipped', 'stopped') and not was_ended
     and (tg_op = 'UPDATE' or new.started_at is not null) then
    insert into domain_events (project_id, type, task_key, run_id, payload)
    values (new.project_id, 'run.ended', new.task_key, new.id,
            jsonb_build_object('status', new.status, 'started', new.started_at is not null, 'stop_reason', new.stop_reason));
  end if;
  return null;
end $$;

drop trigger if exists agent_runs_domain_events on agent_runs;
create trigger agent_runs_domain_events after insert or update of status, started_at on agent_runs
  for each row execute function domain_events_from_run();

create or replace function domain_events_from_task() returns trigger language plpgsql as $$
begin
  if new.status = 'In review' then
    insert into domain_events (project_id, type, task_key, payload)
    values (new.project_id, 'change.delivered', new.key,
            jsonb_build_object('from', old.status, 'pr_url', new.pr_url, 'branch', new.branch));
  elsif new.status = 'Merged' then
    insert into domain_events (project_id, type, task_key, payload)
    values (new.project_id, 'change.landed', new.key, jsonb_build_object('from', old.status, 'pr_url', new.pr_url));
  end if;
  return null;
end $$;

drop trigger if exists tasks_domain_events on tasks;
create trigger tasks_domain_events after update of status on tasks
  for each row when (old.status is distinct from new.status) execute function domain_events_from_task();
