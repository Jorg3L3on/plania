// La máquina drawn as a small city at night (components/home/la-maquina.tsx): a tower per kind of thing, a window per
// thing. Which windows each tower shows, which ones need a look, and in what order those are gone through. Pure over
// GET /api/machine, no "@/" imports, so test/ciudad.test.ts loads it.
import type { FootprintItem, FootprintKind } from "./types.js";

/** viva: a live port. casa: it has an owner (or is the machine's own). suelta: nobody's, or stale: it needs a look. */
export type Luz = "viva" | "casa" | "suelta";
export type TorreId = "puertos" | "bases" | "copias" | "otros";
export type Ventana = { id: string; luz: Luz; item: FootprintItem };
export type Torre = {
  id: TorreId;
  /** What it holds, as its label counts it: the windows drawn plus `mas`. */
  total: number;
  /** Unlit windows: the room left over. */
  apagadas: number;
  ventanas: Ventana[];
  /** Things that have no window of their own: the last one says «+N». */
  mas: number;
};
export type Ciudad = { torres: Torre[]; sueltas: Ventana[] };

/** Windows a tower has room for. */
export const CABEN: Record<TorreId, number> = { puertos: 4, bases: 12, copias: 2, otros: 2 };

const TORRE: Partial<Record<FootprintKind, TorreId>> = { server: "puertos", database: "bases", worktree: "copias" };
const ORDEN: TorreId[] = ["puertos", "bases", "copias", "otros"];

const necesita = (it: FootprintItem) => it.state === "orphan" || it.state === "stale";

/**
 * Whether a thing has a window. What stopped or was never seen has none (machineTotals leaves them out too). Plania's own
 * server and the shared ones are not «live ports», and services, browsers and the rest only show when they need a look.
 */
function seVe(it: FootprintItem, torre: TorreId): boolean {
  if (it.state === "gone" || it.state === "ghost" || it.state === "released") return false;
  if (necesita(it) || torre === "bases" || torre === "copias") return true;
  return torre === "puertos" && it.state === "live";
}

const luzDe = (it: FootprintItem): Luz => (necesita(it) ? "suelta" : it.kind === "server" ? "viva" : "casa");
/** The oldest first: what has waited longest is the likeliest to be left over. An unknown date goes last. */
const porEdad = (a: Ventana, b: Ventana) => (a.item.first_seen_at ?? "9").localeCompare(b.item.first_seen_at ?? "9") || a.item.locator.localeCompare(b.item.locator);
const porNombre = (a: Ventana, b: Ventana) => a.item.locator.localeCompare(b.item.locator, undefined, { numeric: true });

export function ciudadDe(items: readonly FootprintItem[]): Ciudad {
  const de: Record<TorreId, Ventana[]> = { puertos: [], bases: [], copias: [], otros: [] };
  for (const item of items) {
    const torre = TORRE[item.kind] ?? "otros";
    if (seVe(item, torre)) de[torre].push({ id: item.id, luz: luzDe(item), item });
  }
  const torres = ORDEN.map((id): Torre => {
    const sueltas = de[id].filter((v) => v.luz === "suelta").sort(porEdad);
    const casa = de[id].filter((v) => v.luz !== "suelta").sort(porNombre);
    const total = de[id].length;
    if (total <= CABEN[id]) return { id, total, apagadas: CABEN[id] - total, ventanas: [...casa, ...sueltas], mas: 0 };
    // Too many: the last window is «+N», and the ones drawn keep the share of what needs a look (at least one of it).
    const sitio = CABEN[id] - 1;
    const ocres = sueltas.length ? Math.min(sueltas.length, Math.max(1, sitio - casa.length, Math.round((sitio * sueltas.length) / total))) : 0;
    return { id, total, apagadas: 0, ventanas: [...casa.slice(0, sitio - ocres), ...sueltas.slice(0, ocres)], mas: total - sitio };
  }).filter((t) => t.id !== "otros" || t.total > 0);
  // Every one that needs a look, drawn or not: the card goes through all of them.
  return { torres, sueltas: ORDEN.flatMap((id) => de[id].filter((v) => v.luz === "suelta").sort(porEdad)) };
}

/** The one `n` places away, going round. */
export const vecina = (sueltas: readonly Ventana[], id: string, n: 1 | -1): string | null =>
  sueltas.length ? sueltas[(sueltas.findIndex((v) => v.id === id) + n + sueltas.length) % sueltas.length]!.id : null;
