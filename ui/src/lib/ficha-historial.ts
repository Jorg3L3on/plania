// PLA-I94-5: Historial of the initiative ficha as data: the idea's trail and the initiative's activity in one list,
// and which of its rows are machine notices (folded on Resumen's «Lo último», shown on «Todo, con máquinas»).
// Pure, tested without a browser. PLA-I94-2 imports isMachine and historyOf from here.
import type { IdeaActivity, IdeaDetail, PedidoTrailItem } from "./api.js";

export type HistoryRow = { at: string; who: string; text: string; stop: string | null; step: string | null; pr: number | null; machine: boolean };

/** A trail item written by Plania's own machinery rather than by a person or an agent's work. */
export const isMachine = (t: Pick<PedidoTrailItem, "kind" | "who">): boolean => t.kind === "despertar" || t.kind === "valvula" || t.who === "plania";

/** Every row, newest first. */
export function historyOf(d: Pick<IdeaDetail, "trail" | "built">): HistoryRow[] {
  const trail: HistoryRow[] = (d.trail ?? []).map((t) => ({ at: t.at, who: t.who, text: t.text, stop: t.stop ?? null, step: null, pr: null, machine: isMachine(t) }));
  const act: HistoryRow[] = (d.built?.activity ?? []).map((a: IdeaActivity) => ({ at: a.at, who: a.who, text: a.text, stop: null, step: a.step, pr: a.pr, machine: a.machine }));
  return [...trail, ...act].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
