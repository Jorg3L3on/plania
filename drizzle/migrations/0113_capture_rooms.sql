-- PLA-I125-1: one room per version. A room is where one exact commit of an initiative is tried and photographed: a fresh
-- detached checkout of that commit and a database of its own, cloned from the app's template, shared with no other room
-- (src/captures/rooms.ts). What the owner's final review shows is proof taken of the room's commit
-- (src/captures/proof.ts).
--   task_id    the initiative.
--   commit     the whole 40 characters, never a branch name.
--   data       a fingerprint of what its database was made from (the template, the seed, the fake rows); null when the
--              project has no database settings.
--   state      preparing | ready | failed | expired (the branch moved on, or the initiative closed: its folder and its
--              database are gone, its photos stay).
--   reason, owner   why it failed and whose failure it is, from the closed list in src/captures/reasons.ts.
--   detail     the failure's own last lines, for whoever fixes it.
--   timings    milliseconds of each part of the preparation: {checkout, modules, database, total}.
-- capture_stills.room_id: the room a still was taken in; null for a builder's own look and for the Mapa.
-- capture_stills.reason: why a still that failed did, one of the same reasons; null on a good one.
-- capture_stills.proof: what was shot: {url, http_status, console_errors, failed_requests}; null when nobody recorded it.
-- A new still always names its commit. The store refuses one without it (src/captures/store.ts), not a constraint: rows
-- from before may lack it, and a check would refuse the update that unties them from a deleted ticket.
-- Additive only. Safe to run twice. Written here, applied by the owner; never applied by an agent to a real database.

create table if not exists capture_rooms (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  task_id uuid not null references tasks(id) on delete cascade,
  commit text not null,
  data text,
  state text not null default 'preparing',
  reason text,
  owner text,
  detail text,
  path text,
  database text,
  timings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  ready_at timestamptz,
  ended_at timestamptz,
  constraint capture_rooms_commit_check check (commit ~ '^[0-9a-f]{40}$'),
  constraint capture_rooms_state_check check (state in ('preparing', 'ready', 'failed', 'expired')),
  constraint capture_rooms_reason_check check (reason is null or reason in ('camera_not_ready', 'camera_crashed', 'setup_failed', 'data_failed', 'page_error', 'page_not_found', 'login_required', 'wrong_address', 'change_broke_page')),
  constraint capture_rooms_owner_check check (owner is null or owner in ('camera', 'setup', 'data', 'change')),
  constraint capture_rooms_failed_check check ((reason is null) = (owner is null) and (state <> 'failed' or reason is not null))
);
-- One live room per version of an initiative; a failed or expired one may be made again.
create unique index if not exists capture_rooms_live_idx on capture_rooms (task_id, commit) where state in ('preparing', 'ready');
create index if not exists capture_rooms_task_idx on capture_rooms (task_id, created_at);

alter table capture_stills add column if not exists room_id uuid references capture_rooms(id) on delete set null;
create index if not exists capture_stills_room_idx on capture_stills (room_id) where room_id is not null;

alter table capture_stills add column if not exists reason text constraint capture_stills_reason_check check (reason is null or reason in ('camera_not_ready', 'camera_crashed', 'setup_failed', 'data_failed', 'page_error', 'page_not_found', 'login_required', 'wrong_address', 'change_broke_page'));
alter table capture_stills add column if not exists proof jsonb;
