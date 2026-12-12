-- PLA-I104: what keeps coming back becomes a check («Revisiones» on the screen). A lesson that repeats can become a
-- check the owner approves; a check runs on every step and records what it caught.
--   review_checks   one per check of a project: what it checks in plain words, where it runs (product_test: an
--                   ordinary test in the product that Taller writes; plania_step: a command Plania runs in finish;
--                   photo: holds only the automatic accept), the command for plania_step, the test file for
--                   product_test, the message the agent gets when caught, the lesson and seat it came from, its state
--                   (proposed | active | off | retired) and its time limit. off_reason and fix: why it went off and the
--                   PO's proposed fix. task_key: the Taller step an approved product_test made.
--   review_catches  one per run of a check on a step: caught or passed, the failing lines, and «No sirve» (who
--                   marked it and when).
--   review_requests one per time the project's PO was asked to write something for a check: a proposal for a lesson
--                   («Volverla revisión», PLA-I104-3) or a fix for a check that turned itself off (PLA-I104-5).
--                   At most one open per lesson or check, so the button queues one PO turn.
--   feedback_events  a QA send-back is now read as a correction too (kind qa, PLA-I104-2): the kind check of 0069 is
--                   widened. It only ever suggests that an active lesson repeated; it never makes a lesson.
-- Separate from the project's verify list (qa-settings, 8 entries) on purpose. Additive only. Safe to run twice.
-- Written here, applied by the owner; never applied by an agent to a real database.

create table if not exists review_checks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  name text not null,
  what text not null,
  runs_on text not null,
  command text,
  test_file text,
  message text not null,
  lesson_id uuid references lessons(id) on delete set null,
  agent_id uuid references agents(id) on delete set null,
  state text not null default 'proposed',
  timeout_s integer not null default 300,
  proposed_by text not null default 'product-owner',
  task_key text,
  off_reason text,
  fix jsonb,
  postponed_at timestamptz,
  approved_at timestamptz,
  first_run_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint review_checks_runs_on_check check (runs_on in ('product_test', 'plania_step', 'photo')),
  constraint review_checks_state_check check (state in ('proposed', 'active', 'off', 'retired')),
  constraint review_checks_off_reason_check check (off_reason is null or off_reason in ('noisy', 'owner')),
  constraint review_checks_name_check check (char_length(name) between 3 and 120),
  constraint review_checks_timeout_check check (timeout_s between 5 and 1800)
);
create index if not exists review_checks_project_idx on review_checks (project_id, state);
create index if not exists review_checks_lesson_idx on review_checks (lesson_id) where lesson_id is not null;

create table if not exists review_catches (
  id uuid primary key default gen_random_uuid(),
  check_id uuid not null references review_checks(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  task_key text,
  run_id uuid,
  outcome text not null,
  detail text,
  not_useful_at timestamptz,
  not_useful_by text,
  created_at timestamptz not null default now(),
  constraint review_catches_outcome_check check (outcome in ('caught', 'passed'))
);
create index if not exists review_catches_check_idx on review_catches (check_id, created_at);
create index if not exists review_catches_project_idx on review_catches (project_id, created_at);

-- PLA-I104-2: QA returns count as corrections. Dropped and added again so a second run changes nothing.
alter table feedback_events drop constraint if exists feedback_events_kind_check;
alter table feedback_events add constraint feedback_events_kind_check check (kind in ('changes', 'idea', 'dile', 'qa'));

-- PLA-I104-3: why the PO proposes the check, in plain words (frame A2), and the requests the PO was queued for.
alter table review_checks add column if not exists why text;
create table if not exists review_requests (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  kind text not null,
  lesson_id uuid references lessons(id) on delete cascade,
  check_id uuid references review_checks(id) on delete cascade,
  state text not null default 'open',
  run_id uuid,
  created_at timestamptz not null default now(),
  done_at timestamptz,
  constraint review_requests_kind_check check (kind in ('proposal', 'fix')),
  constraint review_requests_state_check check (state in ('open', 'done', 'stale'))
);
create unique index if not exists review_requests_lesson_open on review_requests (lesson_id) where state = 'open' and kind = 'proposal';
create unique index if not exists review_requests_check_open on review_requests (check_id) where state = 'open' and kind = 'fix';

-- PLA-I104-4: who a catch caught (the seat's slug, for «No sirve»), and the check a lesson retired for: the lesson
-- retires by itself after its check's first run and becomes active again when that check goes off.
alter table review_catches add column if not exists agent text;
alter table lessons add column if not exists check_id uuid;
