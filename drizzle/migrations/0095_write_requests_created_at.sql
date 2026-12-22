-- PLA-I87-1: request ids (write_requests) are trimmed by created_at once a minute by the leases job, outside the write
-- lock; until now every write that carried one deleted its project's expired rows inside the lock, with no index.
-- Additive only. Safe to run twice. Written here, applied by the owner; never applied by an agent to a real database.

create index if not exists write_requests_created_at_idx on write_requests (created_at);
