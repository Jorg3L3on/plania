-- PLA-I111-1: «La ruta a medida». An idea carries its own route: the stages it goes through, an ordered subsequence of
-- idea, research, design, planning, ready that always holds idea, planning and ready. Null means the full path, so
-- every idea that exists keeps behaving as before. A stage left out of the route is skipped with a reason (event
-- stage.skipped {stage, why, by}); the idea's rail draws it struck through.
-- Additive only. Safe to run twice. Written here, applied by the owner; never applied by an agent to a real database.

alter table tasks add column if not exists route text[];
