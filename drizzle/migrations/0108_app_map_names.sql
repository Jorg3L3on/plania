-- PLA-I110-5: the names of an app map's parts, kept apart from the map so they survive every new read (a read replaces
-- the map whole, PLA-I110-1). One row per project and part key: a name the product owner proposed (name_by po) or the
-- owner's own (name_by owner). The owner's name wins: a later proposal never replaces it. A part the reader names
-- alone has no row.
-- Additive only. Safe to run twice. Written here, applied by the owner; never applied by an agent to a real database.

create table if not exists app_map_part_names (
  project_id uuid not null references projects(id) on delete cascade,
  part_key text not null,
  name text not null,
  name_by text not null,
  updated_at timestamptz not null default now(),
  primary key (project_id, part_key),
  constraint app_map_part_names_by_check check (name_by in ('po', 'owner'))
);
