-- PLA-I100-1: what a run tripped on that was its environment, not the product, counted by kind from the failed and
-- refused tool calls its stream showed (src/runner/env-failures.ts), e.g. {"denied": 2, "test_timeout": 1}. Null when
-- nothing was the environment's (and on every earlier row). Máquinas sums it by kind for a project.
-- Additive only. Safe to run twice. Written here, applied by the owner; never applied by an agent to a real database.

alter table agent_runs add column if not exists env_failures jsonb;
