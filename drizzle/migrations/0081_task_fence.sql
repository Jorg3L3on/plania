-- PLA-I83-6 (Plania 2, fork PLA-I3-5): fencing. A session that lost its lease must not keep writing.
--   tasks.fence  counts the claims that gave the ticket to a holder (the same session claiming again after its lease
--                lapsed counts too); claim.acquired records the value, and writeTx refuses a task event from a session
--                whose lease was lost and taken over (CLAIM_FENCED, src/mcp/tx.ts assertFence). Rows stored before this
--                read 0; claims recorded before it carry no number and are judged by claim order.
-- A constant default adds the column without rewriting the table. Plania 1 code ignores the column.
-- Safe to run twice. Never applied by an agent to a real database.
alter table tasks add column if not exists fence integer not null default 0;
