// PLA-I102-5 (PLA-IDEA46): «Llegando» as data: what a running stage found so far and what it looks at now. Pure.
// STUB: filled by PLA-I102-5.
import type { IdeaDetail, IdeaFinding } from "./api.js";

/** The findings of the stop being worked now (none when nothing runs). */
export function arrivingOf(d: Pick<IdeaDetail, "findings" | "stop" | "state">): IdeaFinding[] {
  return d.state === "trabajando" ? (d.findings ?? []).filter((f) => f.stop === d.stop) : [];
}
