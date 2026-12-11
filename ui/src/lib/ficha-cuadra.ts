// PLA-I102-2 (PLA-IDEA46): «No cuadra» and «Supuestos» as data: where the stages answer one of the idea's assumptions
// differently, and the map of assumptions by importance and evidence. Pure. STUB: filled by PLA-I102-2.
import type { IdeaDetail } from "./api.js";

export type Disagreement = { id: string; question: string };
/** The assumptions the stages answer differently and he has not settled. */
export function disagreements(_d: Pick<IdeaDetail, "assumptions">): Disagreement[] {
  return [];
}
/** How many assumptions the map draws (null: no tab). */
export function supuestosCount(d: Pick<IdeaDetail, "assumptions">): number | null {
  return d.assumptions?.length ?? null;
}
