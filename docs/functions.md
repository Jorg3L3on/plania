# Four functions instead of ten seats

PLA-I86-1 (Plania 2, fork PLA-I3-12). A project works either with the ten roles (product owner, Research, Artist, Taller, QA, Seguridad, Copy,
Marketing, Data, and the company's Asistente) or with four functions. The owner chooses per project; the default is
the ten roles, and a project left on them behaves exactly as before. Why it is built this way: [ADR 0012](adr/0012-functions-are-seats-the-runner-already-knows.md).

| Function | Does | Never | Replaces | Runs as |
|---|---|---|---|---|
| planner | turns the owner's ask into small cards, at most three behaviours each in his words, split so one worker delivers each | codes, opens a pull request, writes a scenario | product owner, Research, Artist, Copy, Marketing, Data | `product-owner` |
| worker | builds one card from clean context, in its own workspace, to the behaviours | judges its own work | Taller | `taller` |
| verifier | writes and repairs the hidden scenarios, reviews the delivery | saw the build, or gives the scenario verdict (Plania measures it) | QA, Seguridad | `qa` |
| tender | the scheduled upkeep: stale cards, audit findings, footprints, out-of-date documents and tidy-ups proposed as ordinary tickets ([maintenance.md](maintenance.md)) | codes, claims a card, lands its own proposal | nothing (a seat's cadence) | `product-owner` |

Asistente stays the company's: no function replaces it, in either mode.

## Where they live

`kit/functions/functions.json` holds the data, `kit/functions/<name>.md` each prompt (see `kit/README.md`). The runner
reads them the way it reads the rest of the kit (`src/runner/functions.ts`), and stamps a function run's prompt
version as `git:<sha>` of the file, as for a kit role prompt.

## The setting

`settings.crew`, in Ajustes › Avanzado, «Quién trabaja en el proyecto»: `roles` («Los diez puestos», the default; an
unset value means it) or `functions` («Cuatro funciones»). It is **owner-only**: it decides who works on the project and
which tools each run is offered, so an agent's `set_project` gets `INVALID_FILTER`, like `sealed`, `world` and
`asking`. A bad value is `INVALID_FILTER` too.

Switching to `functions` makes the project's four function seats in the same write (`planner-<slug>`,
`worker-<slug>`, `verifier-<slug>`, `tender-<slug>`, agent rows with `role_template` set to the function,
`src/runner/function-seats.ts`). Switching back leaves them, unused: on the ten roles no function seat is picked or
wanted. The role seats are never removed, so switching back needs no data step.

## Who takes the work

A function seat runs as the role in its `runs_as` (`roleOf` in `src/runner/limits.ts`), so the runner's role mechanics
apply unchanged: the worker gets Taller's worktree, holds and test database; the planner and the tender run read-only
like the PO; the verifier gets QA's review brief. On a sealed project (`settings.sealed.runs`, the Mac wall of
[sealed-runs.md](sealed-runs.md)) the wall follows the function, not the role: the verifier gets the verifier's wall
(its project's scenarios readable), the worker, planner and tender a worker's (never the scenarios); under
`verifiers` only the verifier is walled (`sealedKindOf` in `src/runner/sealed.ts`). Each run records the function it plays in `agent_runs.function` (null on the ten roles).

On the four functions:

- **The loop** (El bucle manda, `src/runner/loop/model.ts`) wants functions: `crewAgentOf` maps every want of a role
  seat to the function that replaces it, so the planner is wanted where the PO was, the worker where Taller was, the
  verifier where QA was (scenarios-first included). Asistente keeps its seat, except for a planner's question, which
  goes to the owner. On the ten roles the loop reads the function seats (`LAgent.fn`) and never wants one.
- **Scenarios first** (El mundo): admission holds a worker run on a card with approved behaviours and no scenario,
  and queues the verifier seat for it.
- **Every way in** (the screen's buttons, the brief, consultas, the QA lane, the heartbeat, the loop) goes through
  `insertRun`, which hands work queued for a role seat to the function that replaces it, making the seat if it is
  missing. A seat's cadence wake is upkeep and goes to the tender. A skill trial stays on the seat it tries.
  `serviceAgent` picks the function seat directly (`seatForRole`), so the QA lane's seat is the verifier's.
- **On the ten roles** a function seat is never picked: `seatForRole` leaves them out, and so do the PO pickers
  (`isFunctionSeat` in `src/runner/limits.ts`), so a project switched back finds its PO, never the planner whose slug
  sorts first.

## What a run is offered

Each function's run is offered its allow-list from `functions.json`, and only that, of Plania's tools:

| Function | Tools |
|---|---|
| planner | `start`, `get_task`, `list_tasks`, `create_task`, `set_task`, `propose_behaviour`, `list_behaviours`, `propose`, `deliver_stage`, `ask`, `deliberate` |
| worker | `start`, `claim`, `get_task`, `list_behaviours`, `open_world`, `close_world`, `add_result`, `open_pr`, `finish`, `ask` |
| verifier | `get_task`, `list_behaviours`, `open_world`, `close_world`, `write_scenario`, `record_scenario_result`, `record_clip`, `record_walk_replay`, `repair_walk_step` |
| tender | `get_resume`, `audit`, `list_tasks`, `get_task`, `list_events`, `create_task`, `set_task`, `comment`, `release_footprint` |

The planner has no code or pull-request tool, the worker none of the verifier's, and nobody a tool that lands or
releases (no agent tool does either). The runner passes the list to the Claude process as `--allowedTools`, and every
other registered Plania tool as `--disallowedTools` (read from the server's own tool list, `planiaToolNames`). If that
list cannot be read the run fails before it starts. Claude's own tools (files, shell) are left as the role has them. A
tool on the allow-list the server does not register is left out of the offer (the world's tools, until El mundo
lands). A Preguntar run (consulta) keeps the read-only lane it always had and is offered every tool: the planner's list
has no `answer_consulta`, which that run must call.

The server still serves every tool to every connection; the offer only narrows what a run is shown. Sessions outside
Compañía, and runs on the ten roles, are offered everything as before.

## Why the worker cannot judge

The offer is a convenience; the server is the control. `src/runner/judge.ts` holds the rule: a run judges as the
verifier only when it plays the verifier function, or is a QA run with no function (`judgesAsVerifier`); and never the
run whose session holds the card's claim, the one building it (`judgeRefusal`, reason `built_by_this_run`). Both
spellings of a run's session count (`isSessionOf`), so a claim taken under the older 8-hex session is caught too.

Today the QA lane uses it: a review run the rule refuses ends the lane with no verdict («La revisión la hizo quien
construyó la entrega o alguien que no comprueba, y no cuenta», `driveReview` in `src/runner/qa.ts`). With El mundo,
every verifier write (`write_scenario`, `record_scenario_result`, `record_clip`, `record_walk_replay`,
`repair_walk_step`) takes the same rule in `callerOf` and `verifierFor`, so a worker's run, or the verifier run that
holds the card, gets `VERIFIER_ONLY` (reason `built_by_this_run`). No new error code.

**On this Mac the verifier never gives the scenario verdict** (00-macbook M3). Plania itself runs each scenario's check
on the old version and then on the new one, and that measured result is the proof. The verifier writes and repairs
scenarios and reviews the delivery; a `record_scenario_result` it sends is a note beside Plania's own result, never the
proof. `kit/functions/verifier.md` says so.

## Hooks into El mundo and the loop

El mundo (PLA-I84) is on this branch and its hooks are in:

- `callerOf` (`src/world/records.ts`) names a verifier by the judge rule (`judgesAsVerifier`), so a worker function never
  is one, whatever role it runs as.
- `verifierFor` refuses the run whose session holds the ticket's claim with `VERIFIER_ONLY`, detail reason
  `built_by_this_run`.
- The scenarios-first hold queues the verifier seat (not QA): `verifierAgent` is `serviceAgent`, which goes through
  `seatForRole`.
- A refused caller's `record_scenario_result` is never stored. A verifier's own result is a note: Plania's runs are the
  proof (PLA-I84-2).

The loop's hooks are in too (El bucle manda, PLA-I85): `loadLoopState` reads each seat's function (`fn`), each
project's crew and the role → function map from the kit; `serviceAgentOf`, `poOf`, `asistenteOf`, `workerOf` and every
want go through `crewAgentOf`. `test/functions.test.ts` proves it from the owner's behaviour to the delivery ("check 1").

The verifier's `record_clip`, `record_walk_replay` and `repair_walk_step` are on its allow-list but not registered
until El Probador's clips and the owner's walks land (`AWAITING_WORLD` in the test).

## Tests

`test/functions.test.ts` checks the kit, the owner-only switch and its four seats, the loop's wants on the four functions
from the owner's behaviour to the delivery, that every role seat's work goes to
a function with no run of the ten roles, each function run's flags against its allow-list and the server's tool list
against a plain connection's, the judge rule and the QA lane's refusal, sealed kinds, and the switch back to the ten
roles. It also lists the tools with a database that throws on any query, which proves the tool list needs none. The Claude process,
git and the clock are fakes there, as everywhere.
