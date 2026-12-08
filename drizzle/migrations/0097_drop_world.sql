-- PLA-I93-5 (Quitar El mundo y Producto): drops the tables of El mundo (0082, 0084, 0086, 0087), the «Solo si falla»
-- landings (0088), the night shift (0089) and the simulated users (0093), and takes the two scenario event types out of
-- the domain events' check (0080). No code reads or writes any of them any more.
-- Destructive on purpose: the rows go with the feature. Safe to run twice (if exists everywhere).
-- Written here, applied by the owner; never applied by an agent to a real database.
--
-- Not touched: the folders El mundo kept outside the database (~/.plania/scenarios/ and a capture's <slug>/clips/).
-- The owner may delete them by hand.

-- Children first, though every foreign key is on delete cascade.
drop table if exists walk_repairs;
drop table if exists walk_replays;
drop table if exists walks;
drop table if exists scenario_clips;
drop table if exists scenario_results;
drop table if exists scenarios;
drop table if exists behaviours;
drop table if exists level_landings;
drop table if exists night_missions;
drop table if exists simulated_user_results;
drop table if exists simulated_users;

-- No writer ever emitted these two; a row of them would stop the new check, so any are removed first.
delete from domain_events where type in ('scenario.passed', 'scenario.failed');
alter table domain_events drop constraint if exists domain_events_type_check;
alter table domain_events add constraint domain_events_type_check check (type in ('change.approved', 'run.wanted',
  'run.started', 'run.ended', 'change.delivered', 'change.accepted', 'change.landed'));
