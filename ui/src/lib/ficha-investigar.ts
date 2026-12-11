// PLA-I102-4 (PLA-IDEA46): «Investigar» as data: his questions to Research and the unknowns offered as one tap. Pure.
// STUB: filled by PLA-I102-4.
import type { IdeaDetail } from "./api.js";

/** The count on the tab (null: none). */
export function investigarCount(d: Pick<IdeaDetail, "consultas">): number | null {
  return d.consultas?.length || null;
}
