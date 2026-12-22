-- PLA-I110-1: «El mapa de la app». A project's map, read from its code (PLA-I110-2 writes it): the screens, the parts
-- they group into, the links between screens, the pieces several screens share, and each screen's files. One current
-- map per project: a new read replaces the old one whole (its rows go with it, on delete cascade).
-- Additive only. Safe to run twice. Written here, applied by the owner; never applied by an agent to a real database.

create table if not exists app_maps (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  status text not null,
  framework text,
  commit text,
  home_route text,
  error text,
  read_at timestamptz not null default now(),
  constraint app_maps_status_check check (status in ('ok', 'sin_pantallas', 'error'))
);
create unique index if not exists app_maps_project_idx on app_maps (project_id);

create table if not exists app_map_parts (
  map_id uuid not null references app_maps(id) on delete cascade,
  key text not null,
  name text not null,
  place text not null,
  menu_order integer,
  primary key (map_id, key),
  constraint app_map_parts_place_check check (place in ('inicio', 'barra', 'abre', 'fuera', 'pocos'))
);

create table if not exists app_map_screens (
  map_id uuid not null references app_maps(id) on delete cascade,
  route text not null,
  file text not null,
  part_key text not null,
  files text[] not null default '{}',
  primary key (map_id, route)
);
create index if not exists app_map_screens_files_idx on app_map_screens using gin (files);

create table if not exists app_map_links (
  map_id uuid not null references app_maps(id) on delete cascade,
  from_route text not null,
  to_route text not null,
  primary key (map_id, from_route, to_route)
);

create table if not exists app_map_pieces (
  map_id uuid not null references app_maps(id) on delete cascade,
  file text not null,
  name text not null,
  routes text[] not null default '{}',
  primary key (map_id, file)
);
