// PLA-I102-3 (PLA-IDEA46): «De dónde sale» as data: the idea's sources numbered by kind, and which numbers each part of
// the sheet cites. Pure. STUB: filled by PLA-I102-3.
import type { IdeaDetail, IdeaSource } from "./api.js";
import type { PartKey } from "./ficha-mesa.js";

export function sourcesOf(d: Pick<IdeaDetail, "sources">): IdeaSource[] {
  return d.sources ?? [];
}
/** The source numbers a part of the sheet cites. */
export function citesOf(d: Pick<IdeaDetail, "sources">, part: PartKey): number[] {
  return sourcesOf(d).filter((s) => s.parts.includes(part)).map((s) => s.n);
}
