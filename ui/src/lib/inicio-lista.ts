// PLA-I123-2 (canvas «Inicio», approved 2026-12-22): what Inicio says, apart from the markup. The left list has one row
// per project: its state in a few words and its seven stages, read from the same lane the strip inside a project draws
// (lib/corriente-stream.ts), so a bar means the same in both. The centre card has one line on the state of things and
// two rows, Te toca and Brief. Pure: test/inicio-lista.test.ts calls it with fixtures.
import type { Decision } from "./api";
import { COLUMNS, STREAM_WORDS, columnName, type Column, type Lane } from "./corriente-stream";
import { HOME_LIST, HOME_PAGE } from "./home-words";
import { getLanguage, words, type Language } from "./i18n.js";
import { TETOCA_WORDS } from "./tetoca-words";
import type { TodoRow } from "./todos";
import { TODOS_WORDS } from "./todos-words";

/** A stage's bar: empty, work there, an agent works there, it waits on the owner. The strip's own order of precedence. */
export type Barra = "nada" | "hay" | "agente" | "toca";
export const barraDe = (l: Pick<Lane, "you" | "agents" | "cells">, c: Column): Barra =>
  l.you.some((y) => y.col === c) ? "toca" : l.agents.some((a) => a.col === c) ? "agente" : l.cells[c].length ? "hay" : "nada";

export type FilaProyecto = {
  slug: string;
  title: string;
  paused: boolean;
  /** Something here waits on the owner. */
  toca: boolean;
  estado: string;
  barras: { col: Column; barra: Barra }[];
  /** The bars in words: «Lista: hay trabajo; Revisión: te espera». */
  lectura: string;
};

// The stream's sentences end in a period; a row's state line does not.
const sinPunto = (s: string) => s.replace(/\.$/, "");
const DELIVERY: ReadonlySet<Decision["kind"]> = new Set(["deliverable", "pr"]);

function estadoDe(l: Lane, row: TodoRow | undefined, language: Language): string {
  const t = words(TODOS_WORDS, language);
  const s = words(STREAM_WORDS, language);
  const n = l.you.length;
  const num = (list: readonly string[], k: number) => list[k] ?? String(k);
  if (l.agents.length) {
    const quien = l.agents.length === 1 ? t.works(l.agents[0]!.seat) : sinPunto(s.agentsWorking(num(s.num, l.agents.length), l.agents.length));
    return n ? `${quien} · ${t.waitsN(n)}` : quien;
  }
  if (n) {
    const todas = (f: (k: Decision["kind"]) => boolean) => l.you.every((y) => y.decision && f(y.decision.kind));
    if (todas((k) => DELIVERY.has(k))) return sinPunto(s.deliveriesWait(num(s.numF, n), n));
    if (todas((k) => k === "question")) return words(HOME_LIST, language).questionsWait(num(s.numF, n), n);
    return sinPunto(s.thingsWait(num(s.numF, n), n));
  }
  // A project with no goal yet: Proyectos asks for it too.
  if (row?.items.some((i) => i.goal)) return t.setGoal;
  if (l.paused) return t.openCount(row?.open ?? 0);
  return row?.items.length ? t.onWay(row.items.length) : t.noWork;
}

/** The list, in the lanes' order (by name), split as Proyectos splits it. */
export function filasDe(lanes: Lane[], rows: TodoRow[], language: Language = getLanguage()): { activos: FilaProyecto[]; pausa: FilaProyecto[] } {
  const w = words(HOME_LIST, language);
  const bySlug = new Map(rows.map((r) => [r.slug, r]));
  const filas = lanes.map((l): FilaProyecto => {
    const row = bySlug.get(l.slug);
    const barras = COLUMNS.map((col) => ({ col, barra: barraDe(l, col) }));
    const lectura = barras.flatMap(({ col, barra }) => (barra === "nada" ? [] : [`${columnName(col, language)}: ${w.bar[barra]}`])).join("; ");
    return { slug: l.slug, title: l.title, paused: l.paused, toca: l.you.length > 0 || !!row?.items.some((i) => i.goal), estado: estadoDe(l, row, language), barras, lectura: lectura || w.noBars };
  });
  return { activos: filas.filter((f) => !f.paused), pausa: filas.filter((f) => f.paused) };
}

const numero = (n: number, language: Language) => words(TETOCA_WORDS, language).numbers[n] ?? String(n);

/** Te toca's sentence, in its own words: «Una cosa espera tu decisión.», «Nada te espera.» */
export function fraseTeToca(n: number, language: Language = getLanguage()): string {
  const w = words(TETOCA_WORDS, language);
  return n === 0 ? w.nothing : n === 1 ? w.oneThing : w.things(numero(n, language));
}

/** Brief's sentence, about the same lines its number counts: «Seis líneas te esperan.». With none, whether today's brief says anything. */
export function fraseBrief(n: number, hayLineas: boolean, language: Language = getLanguage()): string {
  const w = words(HOME_PAGE, language);
  return n === 0 ? (hayLineas ? w.briefQuiet : w.briefNone) : w.briefWaits(numero(n, language), n);
}

/**
 * The line under the greeting: who works now, then what waits on him. teToca and brief are the top bar's counts, null
 * while unknown: then the line says only who works. It says that nothing waits only when no count and no project says
 * otherwise.
 */
export function lineaEstado(i: { lanes: Lane[]; companyPaused: boolean; teToca: number | null; brief: number | null }, language: Language = getLanguage()): string {
  const s = words(STREAM_WORDS, language);
  const trabajan = i.lanes.flatMap((l) => l.agents.map((a) => ({ seat: a.seat, title: l.title })));
  const libre = i.teToca === 0 && i.brief === 0 && !i.lanes.some((l) => l.you.length > 0);
  if (!i.companyPaused && !trabajan.length && libre) return words(TODOS_WORDS, language).allGoodWhy;
  const uno = trabajan[0];
  const quien = i.companyPaused
    ? s.companyStopped
    : !uno
      ? s.nobodyWorks
      : trabajan.length === 1
        ? words(HOME_PAGE, language).worksIn(uno.seat, uno.title)
        : s.agentsWorking(s.num[trabajan.length] ?? String(trabajan.length), trabajan.length);
  return i.teToca || libre ? `${quien} ${fraseTeToca(i.teToca ?? 0, language)}` : quien;
}
