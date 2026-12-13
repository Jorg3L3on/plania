-- PLA-I108-8: the verification lane. finish no longer runs the project's verify list inside the builder's turn; it
-- records the delivery and asks for a verification of the delivered commit (src/runner/verification-lane.ts). One row
-- per project, commit and scope holds that commit's one result, read by the QA lane, the close, a redelivery of the
-- same commit and the landing.
--   scope        step: the list a delivery runs (on an initiative's one branch, its quick part); full: the whole list
--                and the build, as the close of an initiative runs it on its final commit (PLA-I108-9).
--   status       queued | running | pass | fail | error (the machine could not run it) | replaced (a newer commit of
--                the same branch took its place in the queue: replaced_by names it).
--   source       who produced the result: lane (a local run), github (a green run that covers the same commands),
--                close (the initiative's close).
--   items        the list to run; checks: one outcome per check that ran; output: the failing check's last lines.
-- A queued or running row survives a server restart: the sweep puts a running row nobody holds back in the queue.
-- Additive only. Safe to run twice. Written here, applied by the owner; never applied by an agent to a real database.

create table if not exists verifications (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  commit text not null,
  scope text not null default 'step',
  status text not null default 'queued',
  source text,
  task_id uuid references tasks(id) on delete set null,
  task_key text,
  branch text,
  range_from text,
  items jsonb not null default '[]'::jsonb,
  checks jsonb not null default '[]'::jsonb,
  output text,
  hold text,
  tries integer not null default 0,
  replaced_by text,
  retry_at timestamptz,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  ended_at timestamptz,
  constraint verifications_scope_check check (scope in ('step', 'full')),
  constraint verifications_status_check check (status in ('queued', 'running', 'pass', 'fail', 'error', 'replaced'))
);
create unique index if not exists verifications_commit_idx on verifications (project_id, commit, scope);
create index if not exists verifications_status_idx on verifications (status);
create index if not exists verifications_task_idx on verifications (task_id, created_at);
