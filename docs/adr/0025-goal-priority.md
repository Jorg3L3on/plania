# 0025. Goals have a level the owner sets, and one order names each project's main goal

Status: Accepted
Recorded: 2026-12-04

## Context

A project may have several active goals, but nothing ordered them: every reader took the oldest one (`position` was
only ever appended), so the project's main goal was first in, first out. The runner told agents about that goal,
Compañía showed it, and each read it with its own query, so the two could even disagree (a sub-goal of the same
project, PLA-I46-4). A new goal under an urgent company goal had to wait behind older ones, and one project goal
could serve only one company goal.

## Decision

- **Three levels, set by the owner:** `urgent`, `important`, `normal` (Urgente, Importante, Normal), default
  `normal`. `set_goal` ignores `priority`; only the screen's API sets it. An agent that thinks a level is wrong
  proposes the change to the owner (`propose` kind `priority`, protocol 2.41: the goal, the level, the reason) and
  never writes it. Te toca shows it as Sí / No; on Sí Plania sets the level, on No nothing changes. One open per goal.
- **A project goal inherits upwards only.** Its effective level is the higher of its own and its *active* company
  goals' levels, named in `priority_from`. A company goal never lowers a project goal; a closed one lifts nothing.
- **One order, in `src/mcp/goal-order.ts`:**
  - company goals: level, then `position`, then title;
  - one project's goals: effective level; a level set on the goal before one it only inherits; the order of its
    first active company goal; its position under that company goal; a goal with no active company goal last in its
    level; then the oldest;
  - siblings under a company goal: effective level, set before inherited, position under that parent.
- **The project's #1 is the first of that order among its active goals**, skipping a same-project sub-goal
  (PLA-I46-4). The runner (`projectGoal`), Compañía's heading (`goalOf`), the screen's project facts and
  `list_goals(project)` all read it through `src/mcp/goal-top.ts`. Agents are still told only #1.
- **Goals are parallel, not a queue.** Every active goal is open; the level orders them, it holds none back.
- **A project goal may sit under several company goals** (`goal_parents`). It counts in the progress of each; a
  total across company goals must count it once. `goals.parent_id` is kept equal to the first of them until a later
  migration drops it, and a `parent_id` with no `goal_parents` row still reads as a link.
- **Subir / Bajar** swaps a goal with the nearest sibling of the same effective level, the same source of it and the
  same open or closed state, so a move never crosses what the order puts first. A closed goal between two active ones
  is skipped and keeps its place.
- **No delete.** `dropped` stays the stored status; the screen calls it Archivada.

## Consequences

- Marking a goal Urgente can change which goal agents are told about, and what Compañía's heading shows.
- The loop does not read goal levels yet: ticket order stays questions, owner's asks, ticket P0–P3, age. Using the
  goal's effective level as the tie-break inside a ticket's P level is the next step, recorded here so it keeps
  that place: it never outranks a P level.
- Telling agents about goals beyond #1 waits for a run that shows it is needed (CLAUDE.md rule 10).
- Every reader loads all goals to sort them. The table is small (tens of rows); a slow read here means it grew.

## Where it shows

- `drizzle/migrations/0112_goal_priority.sql`, `src/db/schema.ts` (`goals.priority`, `goal_parents`)
- `src/mcp/goal-order.ts`, `src/mcp/goal-top.ts`, `src/mcp/goals.ts` (`set_goal`, `list_goals`, `moveGoal`)
- `src/runner/hold.ts` (`projectGoal`), `src/api/company-org.ts` (`goalOf`), `src/api/company-extra.ts`
- `src/api/goals.ts` (`priority`, `parent_ids`, `POST /api/goals/:id/move`)
- `src/mcp/proposals.ts` (kind `priority`), `src/api/company-decisions.ts` (`actOnPriority`)
- `test/goal-priority.test.ts`, `test/goal-priority-proposal.test.ts`
