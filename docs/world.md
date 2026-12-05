# El mundo: old and new on the copies, a data copy and hidden scenarios (PLA-I84-1)

Ported from the Plania 2 fork's step 8 (PLA-I3-8), rebuilt on the copies Plania already runs. For a product whose
owner turns it on, each change gets:

- **old and new**: the product at the version before the change and at the change's head, served one after the other
  by the start copy and the delivery copy (no copy of its own);
- a **data copy**: a database of its own, filled with invented people (the app's real data only if the owner says so);
- **hidden scenarios**: tests a verifier writes from the owner's approved behaviours before any worker starts. The
  worker never reads them, and the ticket reaches In review only when each one failed on the old version and passed
  on the new one.

Code: `src/world/` (records, people, template, settings, admission, the world itself), `src/mcp/world.ts` (tools),
`src/api/world.ts` (the owner's routes). Tests: `test/world.test.ts` (records, rules, hiding) and
`test/world-copies.test.ts` (old and new on the copies). Migration `0082_world.sql`.

## The setting

`settings.world`, in the settings registry like `sealed`. Owner-only as a whole: an agent's `set_project` with any
`world` value, `null` included, gets `INVALID_FILTER`.

| Key | Default | Meaning |
|---|---|---|
| `on` | off | Off (or unset): the project flows exactly as before. No ticket is held, no hold applies, no data step is needed. On needs `settings.sealed.runs: all` (below). |
| `real_data` | off | Off: the data copy is filled from the template with invented people and the app's database is never opened. On: the copy is a dump of the app's local database. |
| `people` | 12 | How many invented people (1 to 200). |
| `seed` | the ticket's key | The seed of the invented people. The same seed always gives the same people. |
| `template` | `DEFAULT_TEMPLATE` | The data template (below), up to 20 000 characters. |

### The wall rule

Hidden scenarios a worker could read are not hidden, so the world needs every run sealed
([sealed-runs.md](sealed-runs.md)). `set_project` and the screen refuse with `INVALID_FILTER`:

- turning `world.on` on while `sealed.runs` is not `all` (field `settings.world.on`);
- lowering `sealed.runs` below `all` while the world is on (field `settings.sealed.runs`).

The screen says it in Spanish under «Pruebas ocultas de cada cambio» in Ajustes › Avanzado.

## Records

Three tables in `src/db/schema.ts`, each linked to its project and ticket with `on delete cascade` (deleting a
project or ticket removes them). An existing store needs no data step: the tables start empty.

| Table | Written by | Holds |
|---|---|---|
| `behaviours` | The owner's screen (approved as he writes them), or an agent recording his words (`proposed` until he approves) | `text`, `state` (proposed, approved, retired), who recorded it, when it was approved |
| `scenarios` | A verifier run only | `behaviour_id`, `steps` (intent, plain lines), `check` (one fixed command that exits 0 when the behaviour holds), the run |
| `scenario_results` | Plania itself (`by: plania`, the proof) or a verifier run (`by: verifier`, a note) | `scenario_id`, `version` (old or new), `commit`, `passed`, `note`, the run; since 0084 `by`, `outcome`, `exit_code`, `duration_ms`, `tail`, `lane` |

A scenario is never edited. To change one, the verifier writes a new one.

## Who may do what

The server decides who the caller is (`callerOf` in `src/world/records.ts`). It never trusts the actor a caller sends.

- **Owner**: the screen's cookie (`/api/projects/:slug/world/:key`). Reads everything, the hidden parts included.
  Adds behaviours, which are approved as he writes them, and approves or retires the ones an agent recorded.
- **Verifier**: an MCP connection whose run token (`identity.runId`, `src/auth/tokens.ts`) names a live run of role
  `qa`, on the work lane, not a trial, on this project, and on this ticket when the run has one. The
  `x-plania-run` header is not used, because anyone can send it.
- **Worker**: everyone else. That includes agent tokens, static tokens and other runs.
  - `write_scenario` and `record_scenario_result` answer `VERIFIER_ONLY`.
  - `propose_behaviour` records a behaviour as `proposed`. No agent can approve one.

## The order: scenarios before any worker

Two pieces express the order as a state condition. Neither uses the wake table.

- **Admission** (`worldHolds` in `src/world/admission.ts`, called from `admit` in `src/runner/runner.ts`).
  - It holds a work-lane run on a ticket with held code `scenarios`, as long as the project has the world on and the
    ticket has an approved behaviour without a scenario.
  - The roles qa, product-owner and asistente are never held.
  - On the first hold it queues the project's verifier seat (role qa) for the ticket. It queues it only once for each
    approval, so a verifier that ended without writing becomes a card for the owner instead of looping.
  - Once every approved behaviour has a scenario, the worker is admitted as before.
- **The loop's model** (`src/runner/loop/model.ts`, rule `scenarios-first`; `loadLoopState` reads it in one bounded
  query, only when a project has the world on).
  - A workable ticket with pending scenarios wants the verifier instead of its worker.
  - `turnOf` makes it the verifier's turn. After the verifier has run without writing, it is the owner's turn.

## The proof rule

- **Versions.** "Old" is the commit the change branched from: the merge base of the ticket's branch with
  `origin/<start branch>`, or with `<start branch>` when there is no remote. "New" is the head of the ticket's
  branch, read from `origin/<branch>` first. Both come from `changeRefs` in `src/runner/trial.ts`, the same reading a
  skill trial uses.
- **Recording a result.** Plania records its own runs of the checks (below, "Plania runs the checks"), with the
  domain event `scenario.passed` or `scenario.failed` in the same write; the payload holds ids only.
  `record_scenario_result`, a verifier's own report, checks that the commit is the named version's
  (`SCENARIO_WRONG_VERSION`), answers `WORLD_UNAVAILABLE` when the versions cannot be read, and is kept as a note.
- **Proof.** A scenario proves its behaviour when Plania's latest old result at the current merge base failed and its
  latest new result at the current head passed.
  - A scenario that passes on the old version is answered `rejected: "passes_on_old"` and never counts.
  - A ticket with approved behaviours cannot move to In review by an agent (`finish`, `set_task`, `batch`) until each
    approved behaviour has a proven scenario: `SCENARIO_NOT_PROOF`.
  - That error names each behaviour, by id and the owner's text, and says where it stands. It never names a step.
  - The owner's own moves are not held, as with evidence.

## Hiding

A scenario's steps, check and result notes leave the server only to the verifier and to the owner's screen.

- **Tools.** `list_behaviours` gives a worker each behaviour's text, state and status (waiting_owner,
  waiting_scenarios, unproven, failing, not_proof, proven, retired) and how many scenarios it has, nothing more.
- **Prompts.** A worker's run prompt gets the same: when a scenario failed on its branch, which behaviour failed.
- **Events.** Event and domain-event payloads carry ids, versions and pass/fail only.
- **Other reads.** Export, search, digest, context and resume read none of the new tables.
- **Screen routes.** The owner's route sits behind the session cookie, which a Bearer never opens.
- **The test.** `test/world.test.ts` puts a marker string in a scenario's steps, check and note. It then reads
  everything a worker can, with a run token and with a static token, and checks the marker appears nowhere:
  - every read-only MCP tool;
  - `start`, `get_context`, `list_events` and `get_digest`;
  - the worker's prompt block;
  - every event and domain event;
  - the `/bot/v1` routes, the export routes and the owner's route with a Bearer.

## Old and new on the copies

`open_world {project, key, version}` (any agent working the change; `version` is `old` or `new`, default `new`) and
`close_world {project, key}`. Code: `src/world/world.ts`.

| Version | Commit | Served by | Worktree | Database |
|---|---|---|---|---|
| old | the merge base (`changeRefs`) | the start copy (lane sandbox), pinned to that commit | `<root>/<slug>/_prueba` | `<db>_prueba` |
| new | the branch head | the delivery copy (lane entrega) | `<root>/<slug>/_entrega` | `<db>_entrega` |
| new, ticket on its initiative's branch | the branch head | the initiative's copy (lane iniciativa) | `<root>/<slug>/_ini_<key>` | `<db>_ini_<key>` |

- **No copy of its own.** No other worktree or database is made; there is no `_mundo` anything. The copies are the
  ones `src/captures/prueba.ts` already runs for El Probador and Máquinas, with their footprints, idle sweep and
  restart recovery. A world copy's server footprint carries `details.world: true`, the version and the ticket.
- **Pinned start copy.** `encender(db, slug, {at})` checks out a commit instead of `origin/<start branch>` and checks
  the head against it. A pinned copy takes no stills (the Ventana shows the start branch, not an old commit). If the
  owner's start copy was live at its head when the world pinned it, `close_world` turns it on there again (and keeps
  «No apagarla sola» as it was).
- **One at a time.** Old and new never run together: opening new turns old off first. One world copy runs on the whole
  machine (`world_busy`, with `held_by`, for another change). Concurrent calls are served in order.
- **Memory.** Before a copy starts, the machine's free memory is read the way admission reads it (`memoryRoom`, floor
  `PLANIA_MIN_FREE_MB` or `runner_settings.min_free_mb`): `machine_short` when there is no room. While the slot is
  held a `runner_reservations` row (holder `world:<slug>:<key>`, «Copia del mundo <KEY>», 30 minutes, renewed every
  10) makes admission count it. The row goes when the copy goes off for any reason (close, Apagar, the idle sweep, a
  failure) and rows left by an earlier server are swept at the first open.
- **Failures.** `WORLD_UNAVAILABLE` with reason `no_branch`, `no_capture`, `no_repo`, `versions_unknown`,
  `template_invalid`, `world_busy`, `machine_short` or `copy_failed` (`error`, or `wrong_commit` with the expected and
  running commits).

### The data copy

- **Blank (default).** A copy the world starts gets an empty database (`makeCopyDatabase` with `source: "blank"`):
  created and dropped through the same server's `postgres` database (`adminUrl`), so the app's database is never
  opened, not even to read its name. The version's own `migrate_command` builds the schema, then the filled template
  is loaded once (`cargarGente`): one transaction, the SQL on psql's stdin, never on the command line, skipped when
  the same people are already there. On the old version a custom template is loaded best-effort (a table the change
  adds is not there yet), with a warning.
- **real_data on.** The copies keep today's copy of the app's local database (template or dump), as El Probador's.
- **No `settings.capture.database`.** The copy runs on the app's own database, `data` is null and a warning says so.
- The initiative's copy keeps what was tried in it between starts; the people are added to it.

## Plania runs the checks (PLA-I84-2)

A verifier writes scenarios; Plania runs their checks itself and only Plania's own runs count as proof. Code:
`src/world/checks.ts` (the pass), `src/world/wall.ts` (the wall). Tests: `test/world-checks.test.ts`.

**When a pass runs**

- Right after `write_scenario`: a background pass on the old version only (when the ticket has a branch, and
  `PLANIA_JOBS` is not `0`). A scenario that passes on old is known before any build.
- Inside `finish` of a world-on ticket with approved behaviours, when the caller is not the owner: `worldCheck` runs
  old then new after the verify list and before the write. `finish` can take minutes longer on such a ticket (one copy
  start plus the checks), as the verify list already can.
- `POST /api/projects/:slug/world/:key/checks` (the owner's cookie only) runs one now. It is not an MCP tool.
- `set_task` and `batch` to In review never run a pass: they read the change's versions and hold the move to them.

A pass takes the verify heavy lane (`inHeavyLane`, `src/runner/verify.ts`), so a pass and a verify list never run
together, and the world's one slot (old and new never together). Its budget is 20 minutes for the checks; past it the
rest are not run and the pass ends `incomplete`.

**Where a check runs**

- From its own scratch folder, `~/.plania/scenarios/<slug>/runs/<id>` (mode 700, deleted after the run).
- With the copy's database variable (`settings.capture.database.env_var`), `PLANIA_WORLD_URL` (the app on this
  machine), `PLANIA_WORLD_CHECKOUT` (the copy's worktree), `PLANIA_WORLD_VERSION` (`old` or `new`) and `PORT`.
  Nothing of Plania's (`checkoutEnv` is the allow-list).
- The check's text goes to `sh -s` on stdin, inside a heredoc whose end word is random, never in argv or env: a
  worker is the same OS user and could read `ps`.
- 120 s at most; on timeout the whole process tree is killed.

**Outcomes.** Exit 0 is `passed`; 1 to 125 `failed`; anything else `error`: a timeout, a signal, 126 or 127 (not
runnable), the wall refusing to start it (the script's first line never ran), a copy that went off. An error is kept
with its tail but never counts, on either version, so a check that cannot run on old is never taken for "fails on old".
The script writes the check's own exit status beside it, because srt reports a signal as 1.

**Records.** Each run is written as soon as it is known (`recordPlaniaResult`, migration 0084): `by: plania`, the
outcome, exit code, duration, a scrubbed tail of at most 4000 characters (hidden like the scenario) and the copy's lane,
with the commit the copy ran. A non-error result also writes the domain event `scenario.passed` or `scenario.failed`
(`run_id` null). Each version of a pass logs `world.checks` with counts only.

**The proof.** `proofOf` counts Plania's rows that did not error, and with the change's versions only those at its
current merge base and head: a new push un-proves until the next pass. Old results are cached per merge base: a pass
skips a scenario with a counting result at that commit. `assertScenarioProof` gets the versions from its caller (read
with git before the write); unreadable versions are `SCENARIO_NOT_PROOF` with `reason: versions_unknown`. From
`finish`, the refusal also carries `checks` (ran, passed, failed, errors, and the pass's reason when it could not run).

**A verifier's report** (`record_scenario_result`) keeps every check it had, is stored `by: verifier` as a hidden note,
answers `counted: false`, writes no domain event and never a ticket note. Its `rejected: passes_on_old` comes from
Plania's own latest old run.

**The wall** (`src/world/wall.ts`). `srt`, from `@anthropic-ai/sandbox-runtime` (Apache-2.0, free, pinned), the library
Claude Code's own sandbox is built on; on macOS it writes a Seatbelt profile and runs the command under
`sandbox-exec`. Its settings come from the verifier's sealed rules (`macWall`, kind verifier), narrowed:

| Rule | Value |
|---|---|
| denyRead | the scenarios root and Plania's checkout |
| allowRead | this project's scenarios folder and the copy's worktree |
| allowWrite | the check's scratch folder only |
| network | no domains; loopback only (`allowLocalBinding`), so the copy's port and its database |

The settings file sits beside the scratch folder, where the check cannot write. A self-test (`wallProbe`) runs once per
server: a walled shell must be refused Plania's checkout and a write outside its folder, and must run a plain command.
With no srt, on another system, or a failed self-test, no check runs (`reason: no_wall`).

The spike on the MacBook (PLA-I84-2's results): planted secrets in another project's scenarios folder and a fake
Plania `.env` were refused, the project's own folder and the copy were readable, writes outside the scratch folder and
in the home folder were refused, the internet was refused, loopback HTTP and Postgres over TCP were allowed, exit codes
came through (a signal as 1), and a bad settings file refused to run. One walled call costs about half a second.

**Gaps.**

- The sandbox cannot tell the copy's database from Plania's on the same Postgres (PLA-I83-2). The owner's password
  rule on the `plania` database is the database wall (docs/sealed-runs.md).
- `plania:replay-walk` scenarios are not shell commands: since PLA-I84-3 the pass replays them in Chrome (see "Walks").
  One whose walk is not saved has nothing to replay and is skipped.
- A project with no database of its own for its copies (`capture.database` empty) cannot prove a behaviour:
  `reason: no_database`.
- `/usr/bin/sandbox-exec` is deprecated by Apple. If it goes, the checks stop (they fail closed), and so does Claude
  Code's own sandbox.
- No screen page shows the passes yet.

## Walks: «Tu uso es la ley» (PLA-I84-3)

The owner's own use of a change's preview becomes a hidden scenario, and Plania replays it itself. Code:
`src/world/walks.ts` (records and rules), `src/world/recorder.ts` (the script), `src/world/walk-proxy.ts` (the preview
through Plania), `src/world/walk-rules.ts` (how walks change what counts), `src/world/replay.ts` (Plania's replayer),
`src/mcp/walks.ts` (the verifier's tools), `src/api/walks.ts` (the owner's routes),
`ui/src/components/corriente/recorrido.tsx` (the delivery card's block) and `ui/src/lib/walk.ts` (the words and step
lines). Tests: `test/walks.test.ts`. Migration: `0086_walks.sql`. Everything is behind `settings.world.on`: without
it every route answers `WORLD_OFF`, the card shows nothing, and nothing is recorded.

### The preview through Plania

`POST /api/projects/:slug/world/:key/walks {behaviour_id}` (cookie only) starts a walk for an approved behaviour and
answers a `url`: a small proxy on a loopback port in front of the change's new copy while it is live (the delivery's
copy of the same ticket, or its initiative's copy; `newCopyPort` in `src/world/world.ts`). No copy is started for a
walk: with none live the answer is `WORLD_UNAVAILABLE` with reason `no_preview_running`, and the owner turns the
delivery's copy on first, as for «Pruébala en vivo».

- It binds 127.0.0.1 and refuses any other peer, like En vivo's proxy.
- Every request needs the screen's session cookie. Cookies are per host, not per port, so the browser signed in to
  Plania sends it; the proxy removes it before the request reaches the preview.
- Every HTML page gets `<script src="/__plania/walk/recorder.js">` right after `<head>`, served by the proxy on the
  page's own origin, so a same-origin script rule still lets it run. Other files pass through untouched.
- The recorder posts batches to `/__plania/walk/events` on the same origin; the proxy hands them to
  `appendWalkEvents`. The owner's route `POST …/walks/:id/events` takes the same body.
- Proxies live in memory. A server restart leaves a walk `recording` with no proxy: the owner discards it or starts
  another.

On the screen, the delivery card has a «Grabar mi recorrido» block under the copy's state: pick an approved behaviour,
the walk's address opens in a new tab, the block says «Grabando tu recorrido» with the step count, then «Así está bien»
or «Descartar». Per behaviour with a walk it shows its status («sin revisar» when a replay could not find a step) and
every repair as before and now.

### Intent, not coordinates

The recorder turns DOM events into steps that name what was acted on by role and visible name or label:

| Step | Line the scenario stores |
|---|---|
| `{action: "open", path}` | abre la página /clientes |
| `{action: "click", role: "button", name}` | pulsa el botón "Guardar" |
| `{action: "type", role: "textbox", name, text}` | escribe "Ana" en "Nombre" |
| `{action: "type", …, secret: true}` | rellena "Contraseña" (lo escrito no se guarda) |
| `{action: "choose", name, text}`, `check`, `uncheck` | elige "Madrid" en "Ciudad", marca "Acepto" |
| `{action: "see", text}` (an alert, status, dialog, live region or h1–h3 that appeared) | aparece "Guardado" |

No x/y position, selector or raw value is kept: the server whitelists the fields of each step (`cleanWalkEvent`),
keeps only the path of an opened page (no query string or hash), and never stores the raw event trail. Typing twice
in the same field keeps the last value; at most 60 steps per walk and 100 events per post.

### Secret fields

A field is secret when it is `type=password`, when its `autocomplete` names a credential, a one-time code or a card
(`current-password`, `new-password`, `one-time-code`, `cc-*`), or when its label, name or id reads like one
(contraseña, clave, password, PIN, CVV, código, tarjeta, card…).

- **The recorder** decides that before it reads anything else of the field and never reads its `.value`: the step
  says only that the field was filled (`secret: true`).
- **The server** applies the same rule again to every posted event. A value that arrives anyway is stripped and counted
  (`walks.stripped`).
- **A repair** cannot give a secret step a value (`WALK_STEP_INVALID`).
- **A replay** fills a secret step with a fresh random password that the project's own
  `capture.session.password_command` sets on `capture.session.user` right before it (El Probador's rule). The password
  is never stored, logged or put in a note. Without `capture.session` the replay is an `error` with note
  `secret_unreplayable`, which never counts, and the card says why.

### «Así está bien»

`POST …/walks/:id/ok`, the owner's act only (the cookie; no MCP tool, no agent).

- It creates a scenario for the walk's behaviour. Its steps are the walk's lines, its check is
  `plania:replay-walk <walk id>`, and its `run_id` is empty.
- Every other live scenario of that behaviour (the verifier's) is listed in the walk's `supersedes`. Superseded
  scenarios and their results stay as history; they are never counted or run again. A behaviour with no scenario
  simply gets its first one.
- `saved_at`, `changed_at` and the scenario's `created_at` are one clock reading taken inside the write.
- `WALK_EMPTY` for a walk with no steps, `WALK_CLOSED` once it is saved or discarded. `POST …/walks/:id/discard`
  drops a walk. Both stop the walk's proxy.

### Plania replays the walk

A `plania:replay-walk` check never reaches the shell. Plania's pass of the checks (above) hands it to `replayWalk`
(`src/world/replay.ts`) on the copy the pass has up for that version, one at a time, on El Probador's lane of the
project (`onLane`), so a replay never meets a photo pass on the same copy. The wall probe runs only when a pass has a
shell check.

- One headless Chrome tab (upstream's DevTools launcher, a throwaway profile, the basics of the environment only).
- Each step's target is found by role and accessible name: a button or link by its text, `aria-label` or
  `aria-labelledby`; a field by its `<label>`, `aria-label`, `placeholder` or `name`. Exact name first, then one that
  contains it. A field gets its value through the native setter plus `input` and `change` events.
- A target still missing after `ACTION_WAIT_MS`: `target_not_found` with that step. A `see` whose text never appears:
  `failed`. Every step done: `passed`. No Chrome, the copy gone, no test user for a secret step: `error`.
- `onStep(i, png)` is called after each step, for proof clips.

`recordWalkReplay` with source `plania` writes a `walk_replays` row and:

- `passed` or `failed`: the scenario's result (`scenario_results`, `by: plania`, the lane of the copy), with
  `scenario.passed` / `scenario.failed`. A replay on new that finds every step clears `needs_review`.
- `target_not_found` on the **new** version: no result. The walk becomes `needs_review` («sin revisar»), the
  behaviour's status is `needs_review`, it counts neither as passing nor as proof, and the ticket cannot reach In review
  on it (`SCENARIO_NOT_PROOF`).
- `target_not_found` on the **old** version is the behaviour missing there: a failed result.
- `error`: a result with outcome `error`, kept with its note, never counted.

A walk-made scenario counts, and is cached by the pass, only from its steps' last change (`walks.changed_at`, saved or
repaired). Every one of these stamps is a reading taken inside `writeTx` after the write lock, never a column default
(the transaction's start), so a result written after a repair is never older than the repair.

### The verifier's tools

Two tools, for a live run of role `qa` by its run token (`VERIFIER_ONLY` for anyone else). The verifier reads a walk's
steps in `list_behaviours` (hidden part, `walk`).

- `record_walk_replay {scenario_id, version, commit, outcome, step?, note?}` on a walk-made scenario (`WALK_NOT_FOUND`
  for a verifier-written one; the commit is checked as in `record_scenario_result`). It is a note: a `walk_replays` row
  with source `verifier`, no result, no review change, never proof.
- `repair_walk_step {scenario_id, step, after, note?}` replaces one step whose target moved. `walk_repairs` keeps the
  step before and after, the run and actor, and when; the owner's route shows each repair as data and as lines; the
  behaviour's words never change. Results from before it stop counting, and it queues Plania's pass on old and new.

The owner's `GET /api/projects/:slug/world/:key` shows each walk-made scenario with `walk` {steps, lines, review,
review_step, stripped, repairs}; a superseded scenario has `superseded: true`. `GET …/walks` lists every walk with its
replays (with `source`) and repairs.

### Records

Three tables, each cascading from its project, ticket and behaviour (0086).

| Table | Written by | Holds |
|---|---|---|
| `walks` | The owner's screen | `behaviour_id`, `state` (recording, saved, discarded), `steps` (intent), `stripped`, `scenario_id` (one walk per scenario), `supersedes`, `review` (ok, needs_review), `review_step`, `changed_at` |
| `walk_replays` | Plania's pass; a verifier's note | `walk_id`, `version`, `commit`, `outcome` (passed, failed, target_not_found, error), `step`, `note`, `source` (plania, verifier) |
| `walk_repairs` | A verifier run | `walk_id`, `step`, `before`, `after`, `note`, the run and actor, `at` |

### Hiding

Walks are hidden like every scenario. Steps, replay notes and repairs leave the server only to a verifier run and to
the owner's screen. Events (`walk.started`, `walk.saved`, `walk.needs_review`, `walk.repaired`, `walk.discarded`,
`walk.replay_noted`) carry ids, step indexes and outcomes only. `test/walks.test.ts` puts a marker in what the owner
typed, a replay's note and a repair, and scans everything a worker or tokenless connection can read: it appears
nowhere. Like `walks.steps`, a walk is only as hidden as the database is (the owner's `pg_hba` step).

### Not covered yet (walks)

- No real Chrome has replayed a walk in a test; the tests use a fake page. Intent matching is a heuristic: a page with
  two «Guardar» buttons picks the first visible one, and a redesign gives «sin revisar», as designed.
- A walk that logs in as someone other than `capture.session.user` cannot be replayed (its password is not known).
- A page whose Content-Security-Policy forbids same-origin scripts runs no recorder: nothing is recorded, nothing leaks.
- The proxy is reachable from this Mac only; walking from the phone is not in scope.

## Video de prueba (PLA-I84-4)

On the delivery card, each approved behaviour gets a short clip: the old version failing on the left, the new one
passing on the right, the behaviour's own words as caption, with «Lo comprobó Plania, no el que lo construyó» and
«Nada más cambió: N de N siguen bien». It is the proof of a change in a form the owner judges in seconds.

The machine has no video encoder (no `ffmpeg`, no encoder package) and Plania adds no dependency, so a clip is an
ordered set of paired PNG frames (old | new) with a duration each, under 30 seconds in all and at most 60 frames
(`checkClip`, `src/captures/clip.ts`). The card plays them in order. The PNGs are stored like stills, in the capture
folder under `<slug>/clips/`, named by their sha256; the stills' prune lists only `<slug>/`'s top level, so it never
touches them.

### Plania takes the frames

The frames are taken by Plania itself, during its own pass of the checks, never by a verifier's shell
(`src/world/clip-frames.ts`). On a pass over both versions, after each scenario is measured on a version and while that
version's copy is still the live one, the pass calls its clip hook (`onVersionMeasured`):

- **Walk-made scenario**: one frame per step of the replay itself (`replayWalk`'s `onStep`, 1440×900, the viewport
  only), and the tab as it stopped when a target was not found (`onStop`).
- **Command scenario**: right after its check ran, one frame per view of the delivery (its muestra), narrowed to the
  paths the scenario's steps name when they name any. On old, a view the version does not have yet is photographed as
  it answers: that is the before. Inside finish the pass runs before finish writes the muestra it brings, so finish
  hands that muestra to the pass (PLA-I88-9: a first delivery had no views stored yet and got no clip).
- **Cached scenario**: old is usually measured earlier (right after the scenario is written). When its clip is still to
  take, the pass photographs it on the copy without running its check again (a cached walk is replayed for its frames
  only, and that replay is not recorded).

El Probador's machinery takes the pictures: the Mac's Chrome over DevTools (`launchChrome`), the same sign-in (a fresh
password on the test user, never kept) and the same way of opening a view (`shoot`: follow, acciones, scroll), on El
Probador's lane (one Chrome per project at a time). Nothing goes into `capture_stills`, so El Probador's pairs and the
project's stills never see these pictures.

Frames are held in memory per scenario and version until the pass ends. Then, for each scenario Plania's own results
prove at the change's current versions (latest counting old failed, latest counting new passed), `recordPlaniaClip`
pairs frame i of old with frame i of new. When one side stopped earlier, its last frame is held and marked `stuck` (the
card says «Se quedó aquí»). Each pair stays 1.5 s; past 19 pairs the first, the last and evenly spaced middle pairs are
kept. No clip is made when:

- old passes or new fails (there is nothing to show);
- the delivery has no view to photograph and the scenario is a command: the card says «Sin video: la entrega no tiene
  vistas para fotografiar» (the proof rule is unaffected);
- the world copies the app's real data (`world.real_data`): the card says «Sin video: el proyecto trabaja con datos
  reales y Plania no lo graba»;
- a clip already cites the same two results.

A proven behaviour with views to photograph and still no clip (the pictures could not be taken) says «Sin video: Plania
no pudo fotografiar la prueba» (PLA-I88-9: the card said nothing).

### El Probador and the world's copies

00-macbook M4 says old and new never run together. That holds for the world's pass: old, then new, one copy live at a
time. El Probador's own pass is unchanged and still runs both copies side by side for its before/after pairs.

### Records

`scenario_clips` (migration 0087): project, ticket, behaviour, scenario, the two cited results (`old_result_id`,
`new_result_id`), `source`, `run_id`, `duration_ms`, `frames` (the manifest `[{ms, old: {file, width, height, bytes,
stuck?}, new: {…}}]`) and `created_at`. Deleting the project, ticket, behaviour, scenario or a cited result removes
the row (cascades). `source` is `plania` for Plania's clip, with `run_id` null (its pass has no run, as its results);
`verifier` for a verifier's.

### A verifier's clip is a note

`record_clip {project, key, behaviour_id, old_result_id, new_result_id, frames: [{old, new, ms}]}` stays in the MCP for
the contract. Only a verifier run may call it, never the run holding the ticket (`VERIFIER_ONLY`, reason
`built_by_this_run`). The frames are PNG files in the change's video folder
(`<worktrees root>/<slug>/_mundo-<KEY>-video/`), and the clip must cite Plania's latest counting old-failing and
new-passing results of one scenario of the behaviour (`CLIP_NOT_PROOF`); `CLIP_INVALID` refuses a clip that is too
long, one-sided, not PNG, outside the folder, or on real data. It is stored with `source: verifier` and never shown:
not in `GET …/clips`, not on the card (00-macbook M3: a verifier's word is a note). The verifier's prompt says nothing
about it; Plania takes the clip.

### The owner's read

Cookie only (a Bearer gets 401, like every `/api` route):

- `GET /api/projects/:slug/world/:key/clips` → `{key, on, clips, missing}`. Per approved behaviour, its latest Plania
  clip: the frames' image links, the behaviour's text as caption, `current` (the cited results are still its latest
  proof; the card hides a clip that is not), and `others` («Nada más cambió», or «Ojo: solo N de M siguen bien») from
  the ticket's other proof-shaped scenarios on the new version. `missing` names proven behaviours with no clip and why
  (`reason`: `no_views`, `real_data` or `not_taken`). With the world off: `{on: false, clips: [], missing: []}`.
- `GET /api/projects/:slug/world/:key/clips/:id/:n/:side.png`: one frame side (`private, max-age=86400`); 404 for a
  verifier's clip, another ticket's, or a frame or side that does not exist.

No MCP tool reads a clip; the event `clip.recorded` carries `{behaviour_id, clip_id, source}` only.

### The card

`ui/src/components/corriente/video-prueba.tsx`, mounted on the delivery card after the automatic switches. It plays the
frames by their timings (play, pause, «Siguiente»). With `prefers-reduced-motion` it does not play by itself: the first
pair shows still and «Ver paso a paso» walks the frames. Its words live in `ui/src/lib/video-prueba.ts`.

### Open questions (Video de prueba)

1. The reviewer line. The fork said «Lo revisó otro agente, no el que lo construyó», which is no longer true: Plania
   takes the clip. Built with the safe default «Lo comprobó Plania, no el que lo construyó» until the owner words it.

### Not covered yet (Video de prueba)

- No real Chrome has taken a clip's frames in a test; the tests inject the frame taker with known PNG bytes.
- A command scenario's frames show the page after its check, not the check's own moments; only walk replays give
  step-by-step frames.
- Taking the frames adds Chrome time to a pass (roughly 10 to 40 s per version); not measured yet.
- Orphan frame files: frames are written before the row, and a cascade removes rows but not files. Content
  addressing keeps the cost small; nothing sweeps `<slug>/clips/` yet.

## The data template

Plain SQL, run on the migrated copy in one transaction.

```sql
create table if not exists clientes_demo (id text primary key, nombre text, correo text);
-- plania:each person
insert into clientes_demo values ('{{person.id}}', '{{person.name}}', '{{person.email}}');
-- plania:end
select {{people.count}};
```

- A block between a line `-- plania:each person` and a line `-- plania:end` is written once per person.
- Inside a block, `{{person.FIELD}}` is that person's value with single quotes doubled, so it goes between quotes.
  FIELD is one of `n`, `id`, `first`, `last`, `name`, `email`, `phone`, `birthdate` (YYYY-MM-DD) and `city`.
- Anywhere in the template, `{{people.count}}` is the number of people and `{{seed}}` is the seed.
- Any other `{{…}}` is refused (`template_invalid`), so a typo never reaches the database.
- With no template, `DEFAULT_TEMPLATE` creates and fills a table of its own, `plania_people`.

Invented people (`src/world/people.ts`) are made on the machine with no network:

- Names and cities are built from syllables, so they belong to nobody.
- Emails are at `example.com`, phones are in `555-01xx` and birthdates fall between 1950 and 2005.
- A seeded generator (mulberry32 over a SHA-256 of the seed) gives the same people in the same order on every
  machine.

## Not covered yet

- The verifier is the project's QA seat, started as a work-lane run with trigger `qa` and its own reason. Its prompt
  carries the world's instructions. No real `claude` run has written a scenario yet; the tests use fakes.
- Behaviours reach the screen through the plan card only (PLA-259). The PO, answering one of the owner's orders,
  gets a world block asking it to record the behaviour on the order with `propose_behaviour` before it proposes the
  plan. The card lists the order's behaviours under «Así sabrás que funciona» as editable lines, or one empty line
  when none was recorded. «Empezar» (`adoptBehaviours`) moves the kept ones to the plan's last step, approved, and
  retires an emptied one, before anything wakes; the verifier is then wanted first (scenarios-first). The owner's
  behaviour routes have no other page yet; the delivery card's «Grabar mi recorrido» block (PLA-I84-3) uses the walk
  routes and the world read, and its «Video de prueba» block (PLA-I84-4) the clip routes.
- No real walk by the owner and no clip from a real product yet: the guided test (PLA-I84-6) is the first.
- El Probador's own pass still runs both copies side by side; only the world's pass is one copy at a time.

## Going back

Main's code from before El mundo runs on a database El mundo migrated and wrote to (`test/plania1-db.test.ts` forward,
`test/fixtures/plania1-back.check.ts` back, on main's code). The steps and what stops holding are in
[upgrading.md](upgrading.md#upgrading-to-plania-2-el-mundo).

## Open questions for the owner

- The words «Lo comprobó Plania, no el que lo construyó» on the card, in place of «Lo revisó otro agente».
- «Grabar mi recorrido» lives on the delivery card for now; the world has no page of its own.
- A verifier's clip is kept and never shown.
- El Probador still runs old and new side by side (only the world's pass is sequential).
- The password rule for the `plania` database is the owner's step; turning the world on does not require it.
- Frame files of a clip removed by a cascade stay in the capture folder until a later sweep.
