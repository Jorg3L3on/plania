# The loop (PLA-I83-5; the fork's PLA-I3-4)

Plania 1 wakes agents from a **wake table**: `src/runner/events.ts` reads each event a write emits and, when a rule
matches, queues one run (`queueWake`, logged as `wake.queued`). A wake that is lost (a coalesced run, a crash between a
run's end and the wake after it, an event no rule reads) is lost for good; the watchdog (`src/jobs/turns.ts`) and the
cadence pick some of it up later.

Plania 2 replaces the table with **one loop**: from the plan as it is now, work out the runs that should exist, compare
them with the runs there are, and close the difference. Nothing is remembered between passes, so a lost event, a crash
or a restart costs one pass, not a run.

This step builds the loop and runs it **in shadow** beside the wake table. It starts nothing. The loop taking over the
wakes is the initiative «Plania 2 · El bucle manda» (PLA-I85), which follows Cimientos straight away: the owner dropped
the planned week of shadow before it (2026-12-04), so `loop.diff` is read while that initiative is built, not waited on
first.

The model carries the fork's PR #20 rule changes already (a company-wide PO found by its capabilities, questions read
before tickets so an answer wins a slot an idea's stage also wants, a resumed project's PO not wanted a second time,
PR #20's blocker hold time and hand-back reading), so what shadow records is the loop that will be switched on, not
an older one.

## The parts

| Part | Where | What |
|---|---|---|
| `desired(state)` | `src/runner/loop/model.ts` | The runs that should exist: one *want* per (agent, project, work key), each naming the rule (state condition) that wants it and the time since when |
| `diff(desired, runs)` | same | `missing`: a want no active run meets (the loop would queue it, nothing did). `extra`: a run the wake table queued (trigger `event`, still queued) that nothing wants |
| `checkInvariants(state, landings)` | same | The three invariants, below |
| `turnOf(state, ticket)` | same | Whose turn an open step is, from the facts (a run, the owner, another step), apart from `desired` |
| `loadLoopState(db, now)` | `src/runner/loop/state.ts` | The snapshot `desired` reads, from Postgres: one read-only repeatable-read transaction, a fixed number of queries (about 15) whatever the plan's size, each bounded by status, a 14-day window or a set of ids |
| `shadowPass(db, now)` | `src/runner/loop/shadow.ts` | One pass in shadow: read, compute, record each new difference as `loop.diff` |
| The simulation | `src/runner/loop/sim.ts`, `test/loop-sim.test.ts` | Seeded histories over an in-memory model: random writes, lost wakes, crashes |

A want is **met** by any active run (queued, starting, running) on its slot, whoever queued it. It is **answered** once
a run of that agent on that work, queued at or after the want's time, ended having had its turn: `ok`, `skipped`, or a
`fail`/`stopped` that was not a crash (`start_lost`, `worker_lost`, `orphaned`). A crashed run answers nothing, so the
want comes back on the next pass. That is how the loop gets past lost wakes and crashes without remembering anything.

## `PLANIA_LOOP`

| Value | What happens |
|---|---|
| unset, `off`, anything else | Nothing. No pass at admission, no timer, nothing read or written. Plania behaves exactly as without this step |
| `shadow` | Admission (`admit` in `src/runner/runner.ts`) runs one pass before it takes any run, and a timer runs one every 60 s (`startAdmissionLoop`). Each pass records the differences it has not recorded yet. It queues, starts and changes no run; the wake table keeps waking |
| `on` | Parsed, and **today the same as `shadow`**. The loop taking over the wakes (queuing what is missing, the wake table switched off) is «Plania 2 · El bucle manda» |

A pass that fails is swallowed: it never fails admission. «Que empiece ya» (an admission for one run, `admit(..., { only })`)
runs no pass.

## `loop.diff`: where it goes and why

`loop.diff` rows go in the **events log** (the `events` table), one per difference, written by Plania (actor
`{agent: "plania", session_id: "loop"}`) in one multi-row insert per pass under `writeTx`'s global advisory lock
(`WRITE_LOCK`, so event ids still commit in order across projects, as `list_events` promises), with no task id (the
task key is kept):

```json
{"kind": "missing", "mode": "shadow", "source": "admission", "agent": "taller", "role": "taller", "task_key": "ZIG-12", "rule": "ready-taller", "since": "…"}
{"kind": "extra", "mode": "shadow", "source": "timer", "agent": "taller", "role": "taller", "task_key": "ZIG-9", "run_id": "…", "trigger": "event", "queued_at": "…"}
```

Why the events log and not a domain event (`src/store/domain-events.ts`):

- Domain events are the facts the loop *reads*. A record of what the loop itself thought is not a fact about the plan,
  and putting it among them would feed the loop its own output.
- What it is compared with, `wake.queued`, is already in the events log: both read side by side with `list_events`.
- It is inserted straight, not through `writeTx` (whose `emit` calls `onWriteEvent`), so it never passes through the
  wake hook and no rule reads it. It adds no domain-event type, no table and no column, so there is nothing to migrate.
- It is not activity: the screen's feeds and activity bars, Compañía's «last activity», `get_resume`'s recent list and
  readiness's quiet check leave it out (`src/state/activity.ts`). Turning shadow on changes nothing the owner sees.

A difference is recorded once while it lasts (the pass keeps the ones it recorded in memory) and again if it goes away
and comes back; a restart records the ones still there once more. At most 50 rows per pass.

## The invariants

| Invariant | As code |
|---|---|
| At most one writer per workspace | No two live (starting, running) work runs on the same ticket's worktree, or on the same agent's scratch folder of a project; and no two active runs on one (agent, project, work key) slot |
| Every open step is someone's turn | Every ticket in Ready, In progress, Blocked, Needs owner or In review has a turn (`turnOf`): a run on it, the owner (a delivery, a question, Needs owner, a person's step, a paused project, a plan not started, a step handed back, a run that already had its turn), or another step it waits on. Checked right after the loop acts: between a lost wake and the next pass a step may be nobody's, and that gap is what the loop closes |
| Nothing lands above its level | Every landing was the owner's, or Plania's automatic accept where the project's level allowed what it needed (level 0 nothing, 1 what the screen does not show, 2 everything). An agent never lands |

## The simulation

`runHistory(seed)` plays one history: two projects (a PO and a Taller each), a company Asistente, a few tickets, some
chained, then 120 random steps. Each step is one atomic write: the owner's (move to Ready, answer, accept, send back,
CI red, park a handed-back step, a level, a pause or resume, a message), Plania's automatic accept, admission (one live
writer per workspace), an agent run's (claim, deliver, ask, hand back, hand to Taller, fail), or a fault:

- a **lost wake**: the write lands, its wake does not (one write in five);
- a **crash in the middle of a write**: the write is worked out and never commits, then the process dies;
- a **crash between a run's end and its wake** (`finishRun` and `wakePoIfWaiting` are two writes): the end lands, the
  wake does not;
- a **process crash**: live runs end `fail` with stop reason `crash`; nothing in memory survives the restart.

The wake table queues as `events.ts` does; the loop ticks now and then. In `on` the loop queues what is missing and
ends queued runs nobody wants (stop reason `not_wanted`, which answers no want). Then the faults and the owner stop and
the history must converge within 200 rounds: no live run, nothing queued outside a paused project, `diff` empty, every
open step someone's turn. In `shadow` every tick must leave the world unchanged. In `off` (no loop) the same faults leave
steps nobody's: the test shows the checks catch them. The time is the step number; one seed always plays the same
history. `test/loop-sim.test.ts` runs 1,000 seeds in `on` and 1,000 in `shadow`, in about three seconds.

## Every wake rule and the state condition that replaces it

Rules of `src/runner/events.ts`, in the order of its header, then the ones its code adds. *Rule* is the `RuleId` in
`model.ts` that `loop.diff` names.

| # | Wake rule (event → who) | State condition that replaces it | Rule |
|---|---|---|---|
| 1 | Ticket moved to Ready → Taller, on it (Taller's own, or unowned code/bug/debt/ops; never `[PRUEBA]`) | A ticket is Ready and workable (no live lease, unblocked, its initiative not On hold, not a person's), not `[PRUEBA]`, its worker is Taller, its plan has started, and Taller has had no turn on it since it became workable | `ready-taller` |
| 2 | Ticket Ready owned by a PO, moved or created Ready → that PO (PLA-I30-6) | The same, its worker the PO that owns it | `ready-owner` |
| 3 | …and once the PO has run on it, a code/bug/debt ticket goes to Taller (PLA-211; the rule also reassigns it) | The same, the PO has a live or ok run on it and its work type is code/bug/debt: Taller is wanted. The loop does not reassign the ticket; that write stays with the wake table until the loop takes over | `po-scoped-code` |
| 4 | Question answered → whoever asked it (not when the owner dismissed it, PLA-197) | A question is answered (not dismissed), its asker is a runner agent, and the asker has had no turn on that ticket since the answer | `answer-waiting` |
| 5 | `pr.reviewed` / `pr.ci_failed` → Taller, on the PR's ticket | A ticket is In review with a red CI or a review newer than Taller's last turn on it | `pr-feedback` |
| 6 | Idea stage moved → the stage's owner: research → Research, design → Artist, idea/planning → the PO (PLA-I60-4) | An open, unpromoted idea is in a stage with an owner, and that owner (the idea's PO for a PO stage) has had no turn on it since the stage was set. Stage idea only for an owner's idea its PO owns (see 17) | `idea-stage` |
| 7 | Project's runs resumed → its PO (a new project's first wake) | The project was resumed (the newest `project.runs_resumed`) and its PO has had no run in the project since | `project-resumed` |
| 7b | …and the Artist or Research who own a Ready owner's request there, once each (PLA-I49-6) | Rule 2: a Ready ticket an Artist or Research owns wants its owner | `ready-owner` |
| 8 | Question asked by a PO, not human-only → Asistente, on that ticket (PLA-I32-5) | A question is open, not human-only, asked by a PO, and Asistente has had no turn on that ticket since it was asked | `po-question` |
| 9 | Owner's message in the company thread → Asistente (PLA-I32-3) | The owner's newest company-thread message is newer than Asistente's last turn there. (A project-thread message makes a Ready PO ticket: rule 2) | `owner-message` |
| 10 | Ticket landed (Merged, Released or Done, once) → Taller, on the first Ready ticket it freed (PLA-15); a chain step the landing moved from Backlog to Ready wakes as a move to Ready (PLA-54) | Rule 1 on every ticket it freed: a ticket's want starts when its last blocker landed, so a run that found it still blocked does not answer it. The order among several is admission's (questions, the owner's asks, priority, age), not the wake's | `ready-taller` |
| 11 | A runner run's lease expired (reaper) → Taller or the PO that owns it, on that ticket (PLA-16) | A ticket is In progress held by a runner run that is no longer live (it ended, or its lease lapsed), and that agent has had no turn on it since it was claimed; once the lease is cleared and it is Ready, rule 1 or 2 | `held-by-ended-run` |
| 12 | A run moving its own ticket back to Ready wakes nobody (PLA-188) | Rules 1-3 skip a ticket whose newest move to Ready was a run of its worker (it handed it back); it is the owner's turn (a card) | none |
| 13 | Initiative moved to Active → Taller, on its first Ready unblocked step (PLA-151) | Rule 1: a step's plan has started once its initiative is Active | `ready-taller` |
| 14 | Idea's `promoted_to` set after «Constrúyelo» → Taller, on the initiative's first step (PLA-164) | Rule 1: a step's plan has started once its initiative was built from an idea the owner said «Constrúyelo» to (and is not On hold) | `ready-taller` |
| 15 | Ticket created Ready: a standalone one given to Taller (PLA-103), a step of a started plan (PLA-151, PLA-164), or an unowned code ticket a PO run made (PLA-I82-35) → Taller | Rule 1, whoever created it: the state does not say how a ticket became Ready. **Difference:** an unowned Ready ticket of Taller work that someone other than a PO run created is wanted too; the wake table leaves it to the watchdog | `ready-taller` |
| 16 | Run ended well → the PO's oldest other workable ticket, else a «Constrúyelo» idea still waiting (PLA-I54-4), else an owner's idea to shape that no run took (PLA-I54-1); code it scoped goes to Taller (`wakePoIfWaiting`, PLA-I40-6, PLA-211) | Rules 2, 3; `build-asked` (an open idea its PO owns, unpromoted, with a «Constrúyelo» newer than the PO's last turn on it); `idea-stage` on stage idea. Every ticket waiting, not only the oldest; a coalesced wake has nothing to lose | `ready-owner`, `po-scoped-code`, `build-asked`, `idea-stage` |
| 17 | Run ended well → Taller's oldest other workable ticket it owns (`wakeTallerIfWaiting`, PLA-104) | Rule 1 | `ready-taller` |
| 18 | A switch that is off queues nothing: the company's, a project's for all but Asistente | `desired` wants nothing under a switch that is off, with the same exception | (all) |
| 19 | One active run per (agent, project, work key); a second wake coalesces (PLA-I60-1) | One want per slot, the first rule that wants it naming it; a want is met by any active run on the slot | (all) |
| 20 | No wake rule: admission holds a worker (held code `scenarios`) and queues the verifier (PLA-I84-1, `src/world/admission.ts`) | A workable ticket of a project with the world on has an approved behaviour with no hidden scenario: the verifier (role qa) is wanted on it instead of its worker; once it ran without writing, it is the owner's turn | `scenarios-first` |

Not wake rules, and left as they are:

- `src/runner/failed.ts` sweeps runs that ended in `fail` holding their ticket. In the loop a non-crash fail is a turn
  had; the step becomes the owner's (a card), as `src/state/turn.ts` reads it.
- `src/jobs/turns.ts`, the watchdog, heals steps that are nobody's. Rules 1, 2, 5 and 11 are its state conditions; once
  the loop is on the watchdog's «not woken» heal has nothing left to do.
- Wakes queued by jobs, not by `events.ts`: the Morning brief's plan (`src/brief/plan.ts`) and Asistente's job
  (`src/runner/asistente.ts`). Their runs are not trigger `event`, so `diff` never calls them extra.

## What shadow will show

Expected differences, by design, before anyone reads the numbers: rule 15's unowned tickets (`missing`), every freed
ticket after a landing instead of the first (`missing`), and wakes on a ticket that is not workable when the wake table
queued it (a move to Ready of a blocked ticket: `extra`). Anything else in `loop.diff` is a gap one of the two has, and
the input to «Plania 2 · El bucle manda».

## Reading loop.diff after Cimientos goes live

**Turning it on is the owner's step**, after «Plania 2 · Cimientos» is merged and deployed (its closing step): add
`PLANIA_LOOP=shadow` to the service's env file (the same file as `DATABASE_URL`), then `pnpm server:restart`. To stop it,
set `PLANIA_LOOP=off` (or remove the line) and restart. A build session never touches the live service.

**Reading it** is a session's job, with MCP:

```
list_events {project: "all", types: ["loop"]}           # "loop" matches loop.diff by prefix
list_events {project: "all", types: ["loop"], since: <the last id you read>}
```

Page with `since` (the highest `id` already read). Read `wake.queued` the same way to set each `extra` beside the wake
that queued it.

| Field | Meaning |
|---|---|
| `kind` | `missing`: the loop would queue this run and nothing queued it. `extra`: the wake table queued a run (trigger `event`, still queued) the loop would not |
| `mode`, `source` | `shadow` (or `on`, which only observes today); `admission` (the pass before an admission) or `timer` (the 60 s pass) |
| `agent`, `role` | The runner seat (slug) and its role |
| `task_key` | The ticket or idea, or null for a general run (a project resumed, the owner's message) |
| `rule`, `since` | `missing` only: the `RuleId` that wants the run (table above) and since when it is wanted |
| `run_id`, `trigger`, `queued_at` | `extra` only: the queued run nothing wants |

A difference is logged once while it lasts, again when it comes back, and once more after a restart, so a count of rows
is a count of appearances, not of passes.

**Expected by design** (see «What shadow will show»): rule 15's unowned Ready tickets (`missing`, `ready-taller`), every
ticket a landing freed instead of the first (`missing`, `ready-taller`), and wakes on a ticket that was not workable when
queued (`extra`).

**Explained, before the loop takes over:** while «El bucle manda» is built (there is no week of shadow first), group the rows by `rule` × `kind` (and `trigger` for `extra`).
Every pair seen is either in the expected list above or has a ticket under «Plania 2 · El bucle manda» that says which
side is wrong and what changes. A pair with neither is a blocker for switching the loop on.

**What a pass costs** (measured on the MacBook, `pnpm exec tsx scripts/loop-measure.ts`, a `plania_test_*` copy seeded
at twice the live plan: 12 projects, 3,900 tasks with 600 open tickets, 84,000 events, 6,000 runs, 300 questions; 3
warm-ups, 30 passes; 2026-12-04):

| | p50 | p95 | max |
|---|---|---|---|
| First build | 194 ms | 259 ms | 285 ms |
| With `events_type_created_at_idx` (migration 0085) | 99 ms | 115 ms | 117 ms |
| And two quadratic loops in `loadLoopState` made linear | 43 ms | 51 ms | 60 ms |

17 queries a pass (begin and commit included), whatever the number of tickets. Of the last 43 ms, about 27 are the
statements, 15 are building the state in memory, and under 2 are the model (`desired` and `diff`). Before the index,
the reads by event type across every project (`project.runs_resumed`, `pedido.construir`, the owner's company
`thread.message`) each scanned the whole events table (about 17 ms each); with it each takes under 0.5 ms. The script
prints the split and the slowest statements, so a later regression shows where it is. A pass runs once per admission
tick and once a minute.
