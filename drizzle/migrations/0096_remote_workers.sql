-- PLA-I60-8 (T8): runner workers on other machines. A remote worker has its own token (stored as a sha256 only), the
-- projects it hosts (project ids; it is offered runs of those alone) and the folder its copies live under. Admission
-- stays the server's one transaction, so the runner's invariants do not change.
-- Additive only. Safe to run twice. Written here, applied by the owner; never applied by an agent to a real database.

alter table runner_workers add column if not exists remote boolean not null default false;
alter table runner_workers add column if not exists projects text[];
alter table runner_workers add column if not exists token_hash text;
alter table runner_workers add column if not exists root text;
-- The projects the worker last said it has a copy of (within projects): only these are kept for it.
alter table runner_workers add column if not exists serving text[];
create unique index if not exists runner_workers_token_hash_idx on runner_workers (token_hash) where token_hash is not null;
