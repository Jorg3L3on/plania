-- PLA-I86-11 (the new screen; docs/screen.md):
--   owner_profile.screen  which screen the owner uses: 'compania' (the default, and what null means) or 'nueva'
--                         (Te toca, Pedir, Producto). Only his screen writes it (PUT /api/screen/setting).
-- Additive and nullable, no default: Plania 1's code never writes it. Safe to run twice. Never applied by an agent to a
-- real database.

alter table owner_profile add column if not exists screen text;
alter table owner_profile drop constraint if exists owner_profile_screen_check;
alter table owner_profile add constraint owner_profile_screen_check
  check (screen is null or screen in ('compania', 'nueva'));
