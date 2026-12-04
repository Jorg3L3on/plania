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
| `on` | off | Off (or unset): the project flows exactly as before. No ticket is held, no gate applies, no data step is needed. On needs `settings.sealed.runs: all` (below). |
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
| `scenario_results` | A verifier run only | `scenario_id`, `version` (old or new), `commit`, `passed`, `note`, the run |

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

## The proof gate

- **Versions.** "Old" is the commit the change branched from: the merge base of the ticket's branch with
  `origin/<start branch>`, or with `<start branch>` when there is no remote. "New" is the head of the ticket's
  branch, read from `origin/<branch>` first. Both come from `changeRefs` in `src/runner/trial.ts`, the same reading a
  skill trial uses.
- **Recording a result.** `record_scenario_result` checks that the commit is the named version's
  (`SCENARIO_WRONG_VERSION`), and answers `WORLD_UNAVAILABLE` when the versions cannot be read. It stores the result and
  emits the domain event `scenario.passed` or `scenario.failed` in the same write. The event payload holds ids only.
- **Proof.** A scenario proves its behaviour when its latest old result failed and its latest new result passed.
  - A scenario that passes on the old version is answered `rejected: "passes_on_old"` and never counts.
  - A ticket with approved behaviours cannot move to In review by an agent (`finish`, `set_task`, `batch`) until each
    approved behaviour has a proven scenario: `SCENARIO_NOT_PROOF`.
  - That error names each behaviour, by id and the owner's text, and says where it stands. It never names a step.
  - The owner's own moves are not gated, as with evidence.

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
- Running a scenario's check is still the verifier's job, from its shell (PLA-I84-2 moves it to Plania).
- No screen page uses the owner's routes yet.
