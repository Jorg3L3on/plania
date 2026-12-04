-- PLA-I84-2 (El mundo, Plania runs the hidden checks, docs/world.md): who measured a scenario result and how it ended.
--   scenario_results.by          plania: Plania ran the check itself, walled, on the copy at that commit (the only
--                                kind that counts as proof); verifier: a verifier run's own report, kept as a hidden note.
--                                Rows written before this migration were verifiers' reports.
--   scenario_results.outcome     passed (exit 0), failed (exit 1-125), error (timeout, signal, not runnable, wall or copy
--                                trouble; never counts).
--   scenario_results.exit_code, duration_ms, tail (scrubbed, hidden like the scenario), lane (the copy it ran on).
-- Safe to run twice. Written here, applied by the owner; never applied by an agent to a real database.
alter table scenario_results add column if not exists "by" text not null default 'verifier';
alter table scenario_results add column if not exists outcome text;
alter table scenario_results add column if not exists exit_code integer;
alter table scenario_results add column if not exists duration_ms integer;
alter table scenario_results add column if not exists tail text;
alter table scenario_results add column if not exists lane text;
alter table scenario_results drop constraint if exists scenario_results_by_check;
alter table scenario_results add constraint scenario_results_by_check check ("by" in ('plania', 'verifier'));
alter table scenario_results drop constraint if exists scenario_results_outcome_check;
alter table scenario_results add constraint scenario_results_outcome_check check (outcome is null or outcome in ('passed', 'failed', 'error'));
alter table scenario_results drop constraint if exists scenario_results_tail_check;
alter table scenario_results add constraint scenario_results_tail_check check (tail is null or char_length(tail) <= 4000);
alter table scenario_results drop constraint if exists scenario_results_lane_check;
alter table scenario_results add constraint scenario_results_lane_check check (lane is null or lane in ('sandbox', 'entrega', 'iniciativa'));
create index if not exists scenario_results_counting_idx on scenario_results (scenario_id, "by", version, "commit", at);
