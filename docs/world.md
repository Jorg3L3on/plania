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
| `on` | off | Off (or unset): the project flows exactly as before. No ticket is held, no proof is asked, no data step is needed. On needs `settings.sealed.runs: all` (below). |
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

## The proof before In review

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
- `plania:replay-walk` scenarios (a recorded walk, not a shell command) are skipped: nothing is recorded for them.
- A project with no database of its own for its copies (`capture.database` empty) cannot prove a behaviour:
  `reason: no_database`.
- `/usr/bin/sandbox-exec` is deprecated by Apple. If it goes, the checks stop (they fail closed), and so does Claude
  Code's own sandbox.
- No screen page shows the passes yet.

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
- No screen page uses the owner's routes yet.
