-- PLA-I109-2: «Fotos del cambio». A builder's look still records where the part of the page the change is in sits
-- (part: {x, y, w, h} in CSS pixels of the whole-page photo), so the owner's review frames that part instead of the
-- page's top. A ticket carries the plan's mark of whether the owner sees something change on a screen (se_ve): a step
-- planned se_ve false delivers no photos even when it touches screen files.
-- Additive only. Safe to run twice. Written here, applied by the owner; never applied by an agent to a real database.

alter table capture_stills add column if not exists part jsonb;
alter table tasks add column if not exists se_ve boolean;
