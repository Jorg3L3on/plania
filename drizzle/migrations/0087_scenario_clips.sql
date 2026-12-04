-- PLA-I84-4 (Video de prueba, the fork's PLA-I3-10, docs/world.md "Video de prueba"): a short clip per approved
-- behaviour: the old version failing beside the new one passing, frames taken by Plania during its own pass of the
-- checks. No video encoder: frames is the manifest [{ms, old: {file, width, height, bytes, stuck?}, new: {…}}]; the
-- PNGs live in the capture folder under <slug>/clips/, named by sha256. It cites the two results it shows, of one
-- scenario of the behaviour.
-- Additions to the fork's shape: source (plania, or verifier: a verifier's record_clip, kept as a note and never
-- shown), run_id nullable (Plania's pass has no run id, as its results; a verifier's clip names its run; no foreign
-- key, as in the fork), and the duration check, which matches what checkClip already refuses (100 ms is the shortest
-- single frame; 30 000 ms or more is refused). No unique rule: a behaviour may have several clips; the read takes the
-- latest. Additive only.
-- Safe to run twice. Written here, applied by the owner; never applied by an agent to a real database.

create table if not exists scenario_clips (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  task_id uuid not null references tasks(id) on delete cascade,
  behaviour_id uuid not null references behaviours(id) on delete cascade,
  scenario_id uuid not null references scenarios(id) on delete cascade,
  old_result_id uuid not null references scenario_results(id) on delete cascade,
  new_result_id uuid not null references scenario_results(id) on delete cascade,
  source text not null default 'plania' check (source in ('plania', 'verifier')),
  run_id uuid,
  duration_ms integer not null check (duration_ms between 100 and 29999),
  frames jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists scenario_clips_task_idx on scenario_clips (task_id, behaviour_id);
