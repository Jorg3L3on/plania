-- PLA-I96-2: what a run cost at list price, from the CLI's own figure for the run (costUSD of
-- model_usage_since_last_result, summed over the models). It is a list-price figure: on a subscription it is notional,
-- and every place that shows it says so. Null when the run's result line carried no cost (old rows, a crash).
-- Additive only. Safe to run twice. Written here, applied by the owner; never applied by an agent to a real database.

alter table agent_runs add column if not exists cost_usd double precision;
