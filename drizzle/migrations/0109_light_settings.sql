-- Plania Light set up from the screen: the address of the owner's Light and the secret both sides sign with, kept in
-- install_state beside the tokens first start makes (src/install-state.ts). PLANIA_LIGHT_URL and PLANIA_LIGHT_SECRET
-- in .env still win, so an install configured by hand is unchanged. Both null: light-sync off.
-- Additive only. Safe to run twice. Written here, applied by the owner; never applied by an agent to a real database.

alter table install_state add column if not exists light_url text;
alter table install_state add column if not exists light_secret text;
