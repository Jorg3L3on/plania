# El turno de noche (PLA-I86-4)

At night, approved changes run as long missions against their hidden scenarios, inside a weekly share of the plan
the owner sets. Nothing is published at night and nothing of an always-ask kind lands. A mission that fails lands
nothing and leaves one card. On the MacBook, Plania keeps the Mac awake while a mission works, starts nothing on
battery, and says in the morning if the Mac slept. Why it is built this way:
[ADR 0016](adr/0016-night-missions-are-a-code-cycle-inside-a-share.md).

## The setting

`settings.night`, per project, owner-only (an agent's `set_project` gets `INVALID_FILTER`, like `world`). The owner
sets it in Ajustes › «Turno de noche» (share, hours, attempts), or whole in Ajustes › Avanzado.

| Field | Values | Default | What it does |
|---|---|---|---|
| `share_pct` | 0..100 | 0 | The share of the plan's seven-day window this project's night missions may use each week. 0 is no night work: nothing changes for a project that never set it. |
| `from_hour`, `to_hour` | 0..23 | 23, 7 | The night, on the screen's clock (`PLANIA_TZ`, UTC when unset). A night that crosses midnight wraps; equal hours are a night of no hours. |
| `attempts` | 1..10 | 3 | A mission's budget of attempts. |
| `plan_tokens` | 10 000..50 000 000 | 2 000 000 | A mission's budget of plan used: input and output tokens of all its runs. |

A mission copies `attempts` and `plan_tokens` when it is made; changing them later applies to new missions.

## A mission

A record of its own (`night_missions`, migration 0089, `src/db/schema.ts`): the ticket, its budget, its attempts, its
state, why it ended, and the sleeps of its nights.

- **Which tickets.** A code ticket (work type code, bug or debt), Ready and free (no live lease, every blocker landed),
  in a project with the world on, with at least one behaviour the owner approved, a hidden scenario for each, and at
  least one not proven yet. At night, in a project with a share, each such ticket gets a waiting mission. A ticket
  with a failed mission gets no new one until the owner acts on the card.
- **States.** `waiting` (made, not started) → `working` (its worker run) → `verifying` (Plania's check pass) → back to
  `working` for the next attempt, or `passed` (every approved behaviour has a proof), `failed` (the budget ended or it
  cannot go on) or `stopped` (at a boundary).
- **Why it ended** (`end_reason`): `proven`; failed with `attempts`, `plan`, `no_seat` (no seat builds),
  `world_off`, `no_behaviours`; stopped with `day`, `battery` (the Mac was not on AC power), `share`, `window`,
  `unknown` (the plan's use cannot be read), `held` (the runner did not start its run), `owner`, `moved_on` (the
  ticket went In review, landed or closed meanwhile). A mission stopped for `day`, `battery`, `share`, `window`,
  `unknown` or `held` is picked again later; `owner` and `moved_on` are final.

### The cycle

Orchestrated in code (`src/runner/night/missions.ts`), not by a prompt, with the runs and seats that exist. Every run
is queued through `insertRun` and started by admission like any other run; the night code starts no Claude process.

1. **Work.** A worker run: the project's Taller seat, or the worker function on the four functions.
2. **Verify.** Plania's own check pass (`runScenarioChecks`, `src/world/checks.ts`) runs every hidden scenario on the
   old and the new version and records the results itself. That measured result is the verdict: no verifier run
   judges a mission, and a verifier's report never proves (00-macbook M3).
3. **Judge.** The mission reads the behaviours as a worker may (`listBehaviours` at the change's versions, without the
   hidden part): every approved behaviour proven is `passed`; otherwise the attempt is `failing`, with the behaviours
   not proven yet.
4. **Restart clean.** The next attempt is a new worker run. Every mission run's reason starts with
   `[night mission]`, and the runner never resumes such a run's earlier Claude session (`isMissionRun` in
   `src/runner/runner.ts`). The new worker is told only the ticket, the behaviours and which of them are still
   failing, in the owner's words. Never a scenario's steps, its check, or the pass's output.
5. **Repeat** until every approved behaviour has a passing proof or the budget ends: `attempts` reached, or the plan
   its runs used at or over `plan_tokens`.
6. **Deliver.** On `passed`, one more fresh worker run opens the pull request if there is none and finishes the ticket
   (In review). From there the delivery is the asking levels' or the owner's ([asking.md](asking.md)): Plania lands it
   only under «Solo si falla» with its landing check. The mission never lands, merges or publishes anything.

While a mission is working or verifying a ticket, the loop wants nothing for it (`inMission`, `src/runner/loop/`) and
the failed-run sweeps leave it alone (`src/runner/failed.ts`): the mission queues every run the ticket gets.

## The scheduler

`nightTick` (`src/runner/night/index.ts`), from the heartbeat, every minute, right after the switches stop live runs.
It reads nothing more while no project has a share above 0.

- **Order: value per plan used.** Value = the ticket's priority (P0 8, P1 4, P2 2, P3 or none 1) × 1.5 when it is the
  owner's own request. Plan used = one attempt as similar worker runs cost it (the median of the last 30 days in the
  project, else across the company, else 200 000 tokens). Score = value ÷ that estimate in millions; ties go to the
  older mission.
- **One mission at a time**, company-wide (`NIGHT_PARALLEL`, 8 GB on this Mac).
- **The week's share.** Night used = the plan used by this project's mission runs started this week, in points of
  the seven-day window (`src/runner/night/plan.ts`). Unknown use starts nothing.
- **The window.** The plan's current window with the company's guard, the screen's override ignored: a stopped or
  unknown window starts nothing at night.
- **Stops.** Between any two runs of a mission is a boundary. Past the night's hours, off AC power, at the share, at
  the window's limit or on the owner's stop, the mission stops there: nothing new starts, and a running run is never
  killed.
- **Plan left over.** After the night's tick, `peopleTick` may start one simulated user's walk, only when this
  scheduler's readings say the project has plan left over: night, AC power, share and window not at their stop, and no
  mission that could still run (`planLeftOver`, `src/runner/night/people.ts`), and only while the Mac has memory and
  disk to spare. Walks count in the project's night share ([maintenance.md](maintenance.md)).

## On the MacBook (00-macbook M6)

`src/runner/night/power.ts`; every outside call is injected in tests (`setPowerDeps`).

- **Kept awake.** While a mission works, its check pass runs or its delivery run is live, Plania holds one
  `caffeinate -i -s -w <Plania's pid>`, and lets it go when nothing of a mission is at work. `-i` stops idle sleep,
  `-s` holds only on AC power, and `-w` ends it if Plania dies, so a crash never leaves the Mac awake. The pid is in
  `machine_state` `night.awake`.
- **Open and plugged in.** A closed lid with no external display still sleeps a MacBook, whatever the assertion says.
  The Ajustes section always says «Deja la MacBook abierta y conectada».
- **Not on battery.** The power source is read with `pmset -g ps`; anything but AC power (battery, or unreadable)
  starts nothing, and a working mission stops at its next boundary (`battery`). When a mission could have started and
  did not for that reason, the tick records it (`machine_state` `night.power_skip`): the Ajustes section and the
  morning brief say the night did not start because the Mac was not plugged in.
- **Slept.** Each tick writes `night.last_tick`. A gap over five minutes inside the night with a mission at work is
  recorded on the mission (`sleeps`): a sleep when `sysctl kern.sleeptime kern.waketime` says the Mac slept then,
  otherwise Plania was stopped. The mission's state is in the database, never only in memory, so it goes on from where
  it was on the next tick; the morning brief and the Ajustes section say it slept.

## Nothing is published at night

- The night code imports nothing that releases, deploys, merges or lands (`test/night-shift.test.ts` reads its
  imports), and writes only its own records and the runs it queues.
- Every mission run is told not to merge, release, deploy or publish, and no agent tool lands or releases.
- The test walks every night path and finds no release, deploy, merge or accept event.

## A failed mission

It lands nothing, leaves its branch and every record as they are, and raises exactly one card: a question only the
owner answers, in plain Spanish, saying how many times it was tried, why it stopped, which behaviours still fail (his
words), that nothing went in, and what he can do. The ticket waits in Needs owner. Running the failed path again
raises nothing.

## The screen and the brief

- **Ajustes › «Turno de noche»** (`ui/src/components/corriente/turno-noche.tsx`, words in `ui/src/lib/turno-noche.ts`):
  the Mac line (open and plugged in, its power, whether Plania holds it awake), a night that did not start off power,
  the last sleeps, the share, hours and attempts, and the missions with «Detener».
- **Routes**, cookie only, under `/api/projects` (`src/api/night.ts`); the stop refuses any Bearer (403 `HUMAN_ONLY`).

| Route | What |
|---|---|
| `GET /api/projects/:slug/night` | The setting, whether it is night now, the Mac's power and whether it is held awake, a night blocked by power, the last sleeps, the week's share used, the window, every mission with its attempts, and tonight's order |
| `POST /api/projects/:slug/night/missions/:id/stop` | The owner stops a mission at its next boundary (final) |

- **The morning brief** gets a `night` fact per project with a share (`src/brief/facts.ts`): the missions that moved,
  `off_power` and `sleeps`. The brief's prompt says to tell the owner, in plain words, when the night did not start
  because the Mac was not plugged in, and when it slept.

## Tests

`test/night-shift.test.ts` (the cycle with Plania's check pass as the judge, the stops, one card, nothing published,
caffeinate held and released, battery, sleeps) and `test/night-words.test.ts` (the screen's words).
