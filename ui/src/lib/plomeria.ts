// PLA-I126: Plomería's model, apart from the markup: what the server says of each project now (src/api/plomeria-now.ts)
// and the sentences the page makes of it. Pure: no "@/" imports, the server and the node tests import this file.
import { getLanguage, words, type Language } from "./i18n.js";
import { PLOMERIA } from "./plomeria-words.js";

export const LIMPIAR_PATH = "/machine/limpiar";
export const INVENTARIO_PATH = "/machine/inventario";

export type PlomeriaPaso = { key: string; title: string; kind: string };
/** One project now. working: a seat of Plania's (role) or a session of somebody else's (role null, «Claude Code»). */
export type PlomeriaProyecto = {
  slug: string;
  working: { who: string; role: string | null; steps: PlomeriaPaso[] }[];
  queued: number;
  /** Steps written down that nobody has started. */
  saved: number;
  spent: { role: string; used: number }[];
};
/** A start that failed and still needs something, its repeats counted as one. reason: src/runner/start-failures.ts. */
export type PlomeriaAviso = { project: string; title: string; agent: string; step: { key: string; title: string } | null; reason: string; times: number; held_by: string | null };
export type PlomeriaNow = { projects: PlomeriaProyecto[]; notices: PlomeriaAviso[] };

/** What waits on the owner in one project: Te toca's own cards, so both say the same number. */
export type Espera = { n: number; questions: boolean };
export function esperaDe(cards: readonly { project: string; kind: string }[], slug: string): Espera {
  const mine = cards.filter((c) => c.project === slug);
  return { n: mine.length, questions: mine.length > 0 && mine.every((c) => c.kind === "pregunta") };
}

export type Tono = "violet" | "green" | "amber" | "grey";
export type Fila = { tone: Tono; line: string; sub: string | null };
type FilaInput = { now: PlomeriaProyecto | undefined; wait: Espera; paused: boolean; stopped: boolean; braked: boolean };

/** What happens in a project, in one line and a smaller one. */
export function filaDe(i: FilaInput, language: Language = getLanguage()): Fila {
  const w = words(PLOMERIA, language);
  const waits = i.wait.n ? w.waitsYou(i.wait.n, i.wait.questions) : null;
  const saved = i.now?.saved ?? 0;
  const working = i.now?.working ?? [];
  const queued = i.now?.queued ?? 0;
  const join = (...xs: (string | null)[]) => xs.filter(Boolean).join(" · ") || null;
  const doing = (list: typeof working) => {
    if (list.length > 1) return w.workTogether(list.map((x) => x.who));
    const one = list[0]!;
    return w.worksOn(one.who, one.steps.length, one.steps.length > 0 && one.steps.every((s) => s.kind === "idea"));
  };
  if (i.stopped) {
    // «Parar todo» closes Plania's own runs; a session of his own goes on.
    const own = working.filter((x) => x.role === null);
    return own.length ? { tone: "violet", line: w.worksWhileStopped(own[0]!.who, own[0]!.steps.length), sub: waits } : { tone: "grey", line: w.stoppedWithAll, sub: waits };
  }
  if (i.paused) return { tone: i.wait.n ? "amber" : "grey", line: join(waits, saved ? w.savedSteps(saved) : null) ?? w.noSteps, sub: null };
  if (working.length) return { tone: "violet", line: doing(working), sub: join(waits, queued ? w.waitTurn(queued) : null) };
  if (queued) return { tone: i.braked ? "amber" : "violet", line: i.braked ? w.waitPlan(queued) : w.waitTurn(queued), sub: waits };
  if (waits) return { tone: "amber", line: waits, sub: saved ? w.savedSteps(saved) : null };
  return saved ? { tone: "green", line: w.nothingRunning, sub: w.savedSteps(saved) } : { tone: "green", line: w.upToDate, sub: null };
}

/** Shares of a whole, as whole percents. */
export const parte = (n: number, total: number): number => (total > 0 ? Math.round((n / total) * 100) : 0);

type Item = { kind: string; state: string; project: string | null; details: Record<string, unknown> };
/** What Plania's projects keep on this machine: the size, and how many of each. One program is one server. */
export function macDe(items: readonly Item[]): { kb: number; copies: number; bases: number; servers: number } {
  const live = items.filter((i) => i.state !== "gone" && i.state !== "ghost");
  const of = (kind: string) => live.filter((i) => i.kind === kind);
  const kb = of("worktree").reduce((n, i) => n + (Number(i.details.size_kb) || 0), 0) + of("database").reduce((n, i) => n + (Number(i.details.size_bytes) || 0) / 1024, 0);
  return { kb: Math.round(kb), copies: of("worktree").length, bases: of("database").length, servers: onePerProgram(of("server")).length };
}

/** A program that opens several ports is listed once per port; one row of it stays. A row with no pid is its own. */
export function onePerProgram<T extends { kind: string; details: Record<string, unknown> }>(items: readonly T[]): T[] {
  const seen = new Set<number>();
  return items.filter((i) => {
    const pid = i.kind === "server" ? Number(i.details.pid) : 0;
    if (!pid) return true;
    if (seen.has(pid)) return false;
    seen.add(pid);
    return true;
  });
}

type Corrida = { id: string; agent: string; role: string; project: string; status: string; summary: string; resolved?: boolean };
/** The log with the same outcome of the same seat, one after another, told once with how many times. */
export function corridas<T extends Corrida>(log: readonly T[]): { run: T; times: number }[] {
  const out: { run: T; times: number }[] = [];
  for (const run of log) {
    const last = out.at(-1);
    if (last && last.run.role === run.role && last.run.project === run.project && last.run.status === run.status && last.run.summary === run.summary && !!last.run.resolved === !!run.resolved) last.times += 1;
    else out.push({ run, times: 1 });
  }
  return out;
}
