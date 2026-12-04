// PLA-I84-3 (Tu uso es la ley, the fork's PLA-I3-9): how a saved walk changes the way a behaviour's scenarios count
// (src/world/records.ts views). Pure, over rows already read, so records.ts, walks.ts and checks.ts share it without
// importing each other.
//
//   superseded    a scenario «Así está bien» replaced: kept as history, never counted.
//   needs_review  a walk-made scenario whose replay on the new version could not find a step's target («sin
//                 revisar»): not passing, not proof, until a verifier repairs the step or a replay finds it again.
//   since         a walk-made scenario counts only the results recorded since its steps last changed (saved or
//                 repaired), so a repair always needs a fresh old-fails / new-passes. Both stamps come from the same
//                 kind of reading (new Date() inside writeTx, after the write lock), so >= keeps a result written in
//                 the same millisecond as the repair.
import type { ScenarioResultRow, WalkRow } from "../db/schema.js";

/** The check a walk-made scenario carries: Plania replays the walk's steps in the copy (src/world/replay.ts). */
export const WALK_CHECK_PREFIX = "plania:replay-walk ";

/** A scenario's check names a walk to replay, not a shell command. */
export const isWalkCheck = (check: string): boolean => check.trim().startsWith(WALK_CHECK_PREFIX.trim());

/** The scenario ids saved walks replaced. */
export const supersededIds = (walks: WalkRow[]): Set<string> => new Set(walks.filter((w) => w.state === "saved").flatMap((w) => w.supersedes ?? []));

/** The saved walk a scenario was made from, if any. */
export const walkOfScenario = (walks: WalkRow[], scenarioId: string): WalkRow | undefined => walks.find((w) => w.state === "saved" && w.scenarioId === scenarioId);

/** The results that count: for a walk-made scenario, only those recorded since its steps last changed. */
export const countingResults = (results: ScenarioResultRow[], walk: Pick<WalkRow, "changedAt"> | undefined): ScenarioResultRow[] =>
  walk ? results.filter((r) => r.at.getTime() >= walk.changedAt.getTime()) : results;
