-- PLA-I105-1: a builder's look. A build run asks Plania to photograph the app running from its own worktree
-- (src/captures/look.ts). Those stills are side 'mira', and dirty says the worktree had uncommitted changes, so the
-- photo is not the commit's and is never used as a delivery's "after".
-- Additive only. Safe to run twice. Written here, applied by the owner; never applied by an agent to a real database.

alter table capture_stills add column if not exists dirty boolean not null default false;
alter table capture_stills drop constraint if exists capture_stills_side_check;
alter table capture_stills add constraint capture_stills_side_check check (side is null or side in ('antes', 'despues', 'mira'));

-- A look also photographs the sizes a project names (settings.capture.viewports), so viewport is any short name.
alter table capture_stills drop constraint if exists capture_stills_viewport_check;
alter table capture_stills add constraint capture_stills_viewport_check check (viewport ~ '^[a-z][a-z0-9-]{0,23}$');

-- PLA-I105-3: a visual Done-when item delivered without photos waits for the photo pass instead of stopping the step.
alter table checks add column if not exists waiting_photos_at timestamptz;
