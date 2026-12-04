-- PLA-I86-1 (Cuatro funciones, fork PLA-I3-12): the function a run's seat plays (src/runner/functions.ts).
--   agent_runs.function  planner, worker, verifier or tender; null for a run of the ten roles. The judge rule
--                        (judgeRefusal, src/runner/judge.ts) and «Pensarlo mejor» (PLA-I86-5) read it.
-- Function seats need no table: agents rows with role_template set to the function's name, made by the server when
-- the owner switches settings.crew to functions. settings.crew lives in projects.settings (jsonb).
-- Addition to the fork: the check on the four names (the fork keeps the list in code only).
-- Safe to run twice. Never applied by an agent to a real database.

alter table agent_runs add column if not exists "function" text;
do $$ begin
  alter table agent_runs add constraint agent_runs_function_check
    check ("function" is null or "function" in ('planner', 'worker', 'verifier', 'tender'));
exception when duplicate_object then null; end $$;
