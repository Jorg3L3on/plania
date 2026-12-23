// PLA-I123-2 (canvas «Inicio», approved 2026-12-22): what Inicio says, apart from the markup. The left list has one row
// per project: its state in a few words and its seven stages, read from the same lane the strip inside a project draws
// (lib/corriente-stream.ts), so a bar means the same in both. The centre card has one line on the state of things and
// two rows, Te toca and Brief. PLA-I124-1: the card's headline is the state and its rows name what waits (centroDe).
// Pure: test/inicio-lista.test.ts calls it with fixtures.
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
  /** PLA-I124-1: decisions that wait on the owner here, and whether an agent works here now. */
  espera: number;
  trabaja: boolean;
  /** No stage holds anything: the row draws no bars. */
  sinBarras: boolean;
  /** The stage that matters most, in words, for a row being pointed at: «Diseño: te espera · +3». Null with no bars. */
  destacada: string | null;
};

// What a pointed row reads first: what waits on him, then where an agent works, then work on the way.
const PESO: Record<Barra, number> = { toca: 3, agente: 2, hay: 1, nada: 0 };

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
    const llenas = barras.flatMap((b) => (b.barra === "nada" ? [] : [{ col: b.col, barra: b.barra }]));
    const lectura = llenas.map(({ col, barra }) => `${columnName(col, language)}: ${w.bar[barra]}`).join("; ");
    // The first of the heaviest: the lane's own order breaks a tie.
    const top = llenas.reduce<(typeof llenas)[number] | null>((a, b) => (a && PESO[a.barra] >= PESO[b.barra] ? a : b), null);
    const destacada = top ? `${columnName(top.col, language)}: ${w.bar[top.barra]}${llenas.length > 1 ? ` · +${llenas.length - 1}` : ""}` : null;
    return {
      slug: l.slug,
      title: l.title,
      paused: l.paused,
      toca: l.you.length > 0 || !!row?.items.some((i) => i.goal),
      estado: estadoDe(l, row, language),
      barras,
      lectura: lectura || w.noBars,
      espera: l.you.length,
      trabaja: l.agents.length > 0,
      sinBarras: !llenas.length,
      destacada,
    };
  });
  // PLA-I124-1: inside each group, what waits on him comes first; the rest keep the lanes' order.
  const grupo = (paused: boolean) => {
    const g = filas.filter((f) => f.paused === paused);
    return [...g.filter((f) => f.toca), ...g.filter((f) => !f.toca)];
  };
  return { activos: grupo(false), pausa: grupo(true) };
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

/** Who works now, in one sentence: one agent with its project, «Dos agentes trabajando.», «Nadie trabaja ahora.» */
function quienTrabaja(i: { lanes: Lane[]; companyPaused: boolean }, language: Language = getLanguage()): string {
  const s = words(STREAM_WORDS, language);
  const trabajan = i.lanes.flatMap((l) => l.agents.map((a) => ({ seat: a.seat, title: l.title })));
  const uno = trabajan[0];
  return i.companyPaused
    ? s.companyStopped
    : !uno
      ? s.nobodyWorks
      : trabajan.length === 1
        ? words(HOME_PAGE, language).worksIn(uno.seat, uno.title)
        : s.agentsWorking(s.num[trabajan.length] ?? String(trabajan.length), trabajan.length);
}

/** A row of Inicio's card: a project that waits on him or where an agent works, Te toca as a whole, or today's brief. */
export type FilaCentro =
  | { tipo: "espera" | "trabaja"; slug: string; title: string; frase: string; /** A decision waits here: the row opens Te toca, where it is taken. */ decide: boolean }
  | { tipo: "te-toca" | "brief"; frase: string };

/**
 * PLA-I124-1 (canvas «Inicio, mejor»): Inicio's card. The headline is the state of things, said only when it is known
 * and true: what waits in Te toca, else that nothing waits, else what waits in the brief; null leaves the greeting as
 * the headline. Under it, who works. The rows name what waits: each project with a decision or a goal to set, Te toca
 * itself when what waits belongs to no listed project, and the brief when it has lines waiting. With nothing waiting,
 * the rows are the projects where an agent works.
 */
export function centroDe(
  i: { lanes: Lane[]; filas: FilaProyecto[]; companyPaused: boolean; teToca: number | null; brief: number | null; briefLineas: boolean },
  language: Language = getLanguage(),
): { titular: string | null; quien: string; filas: FilaCentro[] } {
  const libre = i.teToca === 0 && i.brief === 0 && !i.filas.some((f) => f.toca);
  const titular = i.teToca ? fraseTeToca(i.teToca, language) : libre ? fraseTeToca(0, language) : i.teToca === 0 && i.brief ? fraseBrief(i.brief, i.briefLineas, language) : null;
  const filas: FilaCentro[] = i.filas.filter((f) => f.toca).map((f) => ({ tipo: "espera", slug: f.slug, title: f.title, frase: f.estado, decide: f.espera > 0 }));
  if (i.teToca && !i.filas.some((f) => f.espera > 0)) filas.unshift({ tipo: "te-toca", frase: fraseTeToca(i.teToca, language) });
  if (i.brief) filas.push({ tipo: "brief", frase: fraseBrief(i.brief, i.briefLineas, language) });
  if (!filas.length) for (const f of i.filas) if (f.trabaja && !f.paused) filas.push({ tipo: "trabaja", slug: f.slug, title: f.title, frase: f.estado, decide: false });
  return { titular, quien: quienTrabaja(i, language), filas };
}
