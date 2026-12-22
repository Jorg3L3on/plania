-- PLA-I119-1: Artist's frames are kept per round. A delivery after the owner answered Diseño with changes or an
-- option is a new round; the earlier rounds stay to look at and compare. Every existing frame is round 1.
-- The frame label is unique within a round, not across the idea.
-- Additive only. Safe to run twice. Written here, applied by the owner; never applied by an agent to a real database.

alter table idea_frames add column if not exists ronda integer not null default 1;
drop index if exists idea_frames_task_frame_unique;
create unique index if not exists idea_frames_task_ronda_frame_unique on idea_frames (task_id, ronda, frame_id);
