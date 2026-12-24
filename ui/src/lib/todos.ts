// PLA-I120-1: what Todos (/) draws, from the reads the page already has. Pure: test/i120-todos.test.ts calls it with
// fixtures. One row per project; in it one item per thing (cosasOf, the rule the project's own list uses), each on the
// column where it stands now, with the path it took to get there:
//   you    it waits on the owner; it carries its one action
//   agent  someone works on it now
//   late   its date passed and nobody works on it
//   ready  it can start
//   wait   anything else on the way (in review, held by another step, an idea nobody works)
// What waits on the owner is counted once here, and the header, the headline and Te toca all read that count.
import type { Decision, OrgMember, OrgProject } from "./api";
import type { StreamLanded, StreamSummary } from "./types";
import { agoSpan } from "./compania";
import { COLUMNS, ETAPA_COL, PARADA_COL, STAGE_COL, STREAM_WORDS, laneOf, type Column, type Lane, type LaneAgent } from "./corriente-stream";
import { cosasOf, starterOf, type Cosa, type Palanca, type Tramo } from "./cosas";
import { getLanguage, words, type Language } from "./i18n.js";
import { ideaName } from "./nombre";
import { sinMeta } from "./sin-meta";
import { TODOS_WORDS } from "./todos-words";
import { pending } from "./v2";

/** In the order he reads them: what waits on him first. */
const KINDS = ["you", "agent", "late", "ready", "wait"] as const;
export type TodoKind = (typeof KINDS)[number];
export type TodoItem = {
  id: string;
  title: string;
  /** What it waits for, whole (the hover). */
  hint: string | null;
  sub: string;
  col: Column;
  kind: TodoKind;
  /** The columns before this one it went through, and the ones it did not. */
  done: Column[];
  skipped: Column[];
  /** The stage after this one, when its road is known; null at the end and for what follows none (a missing goal). */
  next: Column | null;
  /** The idea it was born from, when it has one: where its idea stages open. */
  idea: string | null;
  /** The thing behind it; null for an agent with no thing and for a missing goal. */
  cosa: Cosa | null;
  /** The decisions of his inside it, oldest first. */
  decisions: Decision[];
  /** The teammate working on something that is no thing of the list. */
  agent: string | null;
  /** The project has no goal: the action sets it. */
  goal: boolean;
  /** Starting it now: the teammate that takes it, or (none can) putting it first. */
  start: { key: string; agent: string | null } | null;
  since: string | null;
};
export type TodoRow = {
  slug: string;
  title: string;
  paused: boolean;
  items: TodoItem[];
  /** The items the row shows, and how many a busy day leaves out. */
  shown: TodoItem[];
  hidden: number;
  landed: StreamLanded[];
  open: number;
  /** Why nobody works here, when the server says why. */
  idle: Lane["idle"];
};
export type Todos = {
  active: TodoRow[];
  paused: TodoRow[];
  /** What waits on the owner in all: every pending decision, and every thing with none behind it. */
  waiting: number;
  /** Of those, the things with no decision (Te toca lists them beside the decisions); missing goals apart. */
  things: { slug: string; item: TodoItem }[];
  headline: { now: string; you: string | null; why: string | null };
};

const DAY_MS = 86_400_000;
/** The day (YYYY-MM-DD) of an instant in the owner's zone. */
export const dayIn = (at: string | number, timeZone?: string): string => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(new Date(at));
/** Whole days a date is behind today; 0 or less when it is not overdue. */
export const daysLate = (dueOn: string, now: number, timeZone?: string): number => Math.round((Date.parse(dayIn(now, timeZone)) - Date.parse(dueOn.slice(0, 10))) / DAY_MS);

/** The levers that only start something: with the company stopped they do nothing until he resumes it. */
const startsOnly = (a: Palanca | null): boolean => !!a && (a.kind === "construir" || a.kind === "empezar" || a.kind === "despertar" || a.kind === "reenviar" || (a.kind === "jugada" && (a.action.kind === "start" || a.action.kind === "plan")));

/** The step a thing stands on: the one its group is about. */
function focusOf(c: Cosa): Tramo | null {
  const t = c.hilo.tramos;
  const key = c.palanca && "key" in c.palanca ? c.palanca.key : null;
  const tono = c.grupo === "toca" ? "toca" : c.grupo === "mueve" ? "vivo" : c.grupo;
  return t.find((x) => x.tono === tono) ?? t.find((x) => x.key === key) ?? t.find((x) => x.tono !== "hecho") ?? null;
}

const before = (from: Column, to: Column): Column[] => COLUMNS.slice(COLUMNS.indexOf(from), Math.max(COLUMNS.indexOf(from), COLUMNS.indexOf(to)));

/** The stages a thing left behind: all of them from its idea, else from Lista (work ordered straight to the board). */
export function pathOf(col: Column, idea: boolean, skip: readonly string[]): Pick<TodoItem, "done" | "skipped" | "next"> {
  const out = new Set(skip.map((s) => STAGE_COL[s]));
  const cols = before(idea ? "idea" : "lista", col);
  return { done: cols.filter((c) => !out.has(c)), skipped: cols.filter((c) => out.has(c)), next: COLUMNS.slice(COLUMNS.indexOf(col) + 1).find((c) => !out.has(c)) ?? null };
}

/** A thing on no road of its own: a teammate's work that is no thing of the list, a missing goal. */
const NO_PATH: Pick<TodoItem, "done" | "skipped" | "next"> = { done: [], skipped: [], next: null };

/** How many things a row shows before «Ver N más»: more when there are few active projects. */
const ROOMY = 3;
const SHOWN_ROOMY = 5;
const SHOWN_BUSY = 3;

/** The things a row shows, in order; what waits on him or is being worked on is never the part left out, and one alone
 *  takes the place of its own «Ver 1 más». */
export function cutItems(items: TodoItem[], max: number): { shown: TodoItem[]; hidden: number } {
  const must = items.reduce((n, x, i) => (x.kind === "you" || x.kind === "agent" ? i + 1 : n), 0);
  const n = Math.max(max, must);
  const shown = items.slice(0, items.length === n + 1 ? n + 1 : n);
  return { shown, hidden: items.length - shown.length };
}

/** What waits on him inside one thing: its decisions, or the thing itself when it has none (the headline's own count). */
const weightOf = (i: TodoItem): number => (i.kind === "you" ? Math.max(1, i.decisions.length) : 1);

/** The kinds to choose from over the table, with how many of each. With one kind there is nothing to choose. */
export function kindsOf(rows: TodoRow[]): { kind: TodoKind; n: number }[] {
  const items = rows.flatMap((r) => r.items);
  const out = KINDS.map((kind) => ({ kind, n: items.reduce((n, i) => (i.kind === kind ? n + weightOf(i) : n), 0) })).filter((x) => x.n > 0);
  return out.length > 1 ? out : [];
}

/** Only the things of one kind, all of them, and only the projects that have one. */
export const onlyKind = (rows: TodoRow[], kind: TodoKind | null): TodoRow[] =>
  kind ? rows.map((r) => ({ ...r, shown: r.items.filter((i) => i.kind === kind), hidden: 0 })).filter((r) => r.shown.length > 0) : rows;

type Ctx = { p: OrgProject; summary: StreamSummary | undefined; decisions: Decision[]; companyPaused: boolean; now: number; timeZone?: string; noGoal: boolean; language: Language };

/** One project's things, what waits on him first. */
export function itemsOf({ p, summary, decisions, companyPaused, now, timeZone, noGoal, language }: Ctx): TodoItem[] {
  const w = words(TODOS_WORDS, language);
  const lane = laneOf(p, summary, decisions, companyPaused, language);
  const stopped = companyPaused || p.paused;
  const mine = decisions.filter((d) => d.project === p.slug && pending(d));
  const paths = new Map((summary?.paths ?? []).map((x) => [x.key, x]));
  const due = new Map((summary?.due ?? []).map((x) => [x.key, x.due_on]));
  const openIdeas = (summary?.tasks ?? []).filter((t) => t.kind === "idea" && t.status === "Open" && !t.promoted_to);
  const ideaKeys = new Set(openIdeas.map((t) => t.key));
  const span = (iso: string | null | undefined) => (iso ? agoSpan(iso, now, language) : null);
  const read = cosasOf({ p, decisions, ficha: null, companyPaused }, language);
  const agentsLeft = [...lane.agents];
  const takeAgent = (keys: (string | null)[]): LaneAgent | null => {
    const i = agentsLeft.findIndex((a) => a.key && keys.includes(a.key));
    return i < 0 ? null : agentsLeft.splice(i, 1)[0]!;
  };
  const agentSince = (a: LaneAgent) => p.team.find((m: OrgMember) => m.agent === a.agent)?.now?.since ?? null;
  const agentSub = (a: LaneAgent) => [a.seat, a.activity ? a.activity[0]!.toLowerCase() + a.activity.slice(1) : null, span(agentSince(a))].filter(Boolean).join(" · ");
  const out: TodoItem[] = [];

  for (const c of read.grupos.flatMap((g) => g.cosas)) {
    const own = mine.filter((d) => c.decisions.includes(d.id));
    const isIdea = c.tipo === "pedido" || c.tipo === "idea";
    const isWork = c.tipo === "iniciativa" || c.tipo === "suelto";
    const step = focusOf(c);
    const col: Column | null = isIdea
      ? PARADA_COL[c.hilo.at]
      : c.tipo === "publicar"
        ? "revision"
        : c.tipo === "jugada"
          ? "lista"
          : isWork
            ? step
              ? ETAPA_COL[step.etapa] ?? (c.grupo === "toca" ? "construccion" : null)
              : c.hilo.tramos.length
                ? "revision"
                : "lista"
            : (lane.you.find((y) => y.decision && c.decisions.includes(y.decision.id))?.col ?? "construccion");
    // Postponed work is on nobody's way.
    if (!col) continue;
    const path = paths.get(c.key) ?? (c.idea_key ? { key: c.key, idea: c.idea_key, skip: [] } : null);
    const fromIdea = isIdea || !!path || ideaKeys.has(c.key);
    const stages = isIdea || isWork || fromIdea ? pathOf(col, fromIdea, path?.skip ?? []) : NO_PATH;
    const base = { id: `${p.slug}:${c.key}`, title: c.title, hint: c.espera || null, col, ...stages, idea: path?.idea ?? (fromIdea ? c.key : null), cosa: c, decisions: own, agent: null, goal: false, start: null, since: c.since };
    const count = c.tipo === "iniciativa" && c.hilo.tramos.length > 1 ? w.ofSteps(c.hilo.tramos.filter((t) => t.tono === "hecho").length, c.hilo.tramos.length) : null;
    const say = (s: string) => [count, s].filter(Boolean).join(" · ");

    if (c.grupo === "toca") {
      // With the company stopped, a lever that only starts something waits for «Reanudar», not for him.
      if (companyPaused && !own.length && startsOnly(c.palanca)) {
        out.push({ ...base, kind: "wait", sub: col === "lista" ? w.readyStopped : w.movesOnResume });
        continue;
      }
      const ago = span(c.since);
      out.push({ ...base, kind: "you", sub: own.length > 1 ? w.waitsHere(own.length, ago) : ago ? w.ago(ago) : w.waits });
      continue;
    }
    const worker = c.grupo === "mueve" ? takeAgent([c.key, ...c.hilo.tramos.map((t) => t.key)]) : null;
    if (c.grupo === "mueve") {
      out.push({ ...base, kind: "agent", sub: worker ? agentSub(worker) : say(w.working), since: worker ? agentSince(worker) : c.since });
      continue;
    }
    const late = [c.key, step?.key].map((k) => (k ? due.get(k) : undefined)).find(Boolean);
    const days = late ? daysLate(late, now, timeZone) : 0;
    const ready = step?.etapa === "lista" && c.grupo === "fila";
    const agent = ready ? starterOf(step.key, p) : null;
    // Nobody can take it now: the play puts it first, unless it already is.
    const start = ready && !stopped && (agent || p.next_first !== step.key) ? { key: step.key, agent } : null;
    const state = ready ? (companyPaused ? w.readyStopped : w.ready) : isIdea ? (c.falla ? w.runFailed : c.grupo === "fila" ? w.inInbox : c.hilo.at === "lista" ? w.poTurns : w.nobody) : (step?.word ?? c.espera);
    out.push({ ...base, kind: days > 0 ? "late" : ready ? "ready" : "wait", sub: days > 0 ? w.overdue(days) : say(state), start });
  }

  // The team's own ideas: cosasOf knows them only from the project's page, the stream read has them all.
  const seen = new Set([...out.map((i) => i.cosa!.key), ...read.guardadasList.map((g) => g.key)]);
  for (const t of openIdeas) {
    if (seen.has(t.key)) continue;
    const col = STAGE_COL[t.stage ?? "idea"] ?? "idea";
    const worker = takeAgent([t.key]);
    out.push({
      id: `${p.slug}:${t.key}`,
      title: ideaName(t.title) || t.title,
      hint: t.title,
      sub: worker ? agentSub(worker) : col === "lista" ? w.poTurns : w.nobody,
      col,
      kind: worker ? "agent" : "wait",
      ...pathOf(col, true, paths.get(t.key)?.skip ?? []),
      idea: t.key,
      cosa: null,
      decisions: [],
      agent: null,
      goal: false,
      start: null,
      since: worker ? agentSince(worker) : null,
    });
  }

  // Everyone who works shows, also on something that is no thing here or on one that waits on him for another step.
  for (const a of agentsLeft)
    out.push({ id: `${p.slug}:@${a.agent}`, title: a.doing || w.works(a.seat), hint: null, sub: agentSub(a), col: a.col, kind: "agent", ...NO_PATH, idea: null, cosa: null, decisions: [], agent: a.agent, goal: false, start: null, since: agentSince(a) });

  // A project whose PO waits for a goal, when the server's own move does not already ask for it.
  if (noGoal && !companyPaused && !out.some((i) => i.cosa?.palanca?.kind === "jugada" && i.cosa.palanca.action.kind === "fijar"))
    out.push({ id: `${p.slug}:meta`, title: w.setGoal, hint: w.goalWhy, sub: w.goalWhy, col: "idea", kind: "you", ...NO_PATH, idea: null, cosa: null, decisions: [], agent: null, goal: true, start: null, since: null });

  return out.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
}

/** The whole page, and the one count of what waits on the owner. */
export function todosOf({ projects, summaries, decisions, companyPaused, now, timeZone }: { projects: OrgProject[]; summaries: StreamSummary[] | undefined; decisions: Decision[]; companyPaused: boolean; now: number; timeZone?: string }, language: Language = getLanguage()): Todos {
  const w = words(TODOS_WORDS, language);
  const sw = words(STREAM_WORDS, language);
  const bySlug = new Map((summaries ?? []).map((s) => [s.slug, s]));
  const goalless = new Set(sinMeta(projects).map((p) => p.slug));
  const today = dayIn(now, timeZone);
  // Rows stay put, by name, so the page does not jump while it moves.
  const rows = [...projects]
    .sort((a, b) => a.title.localeCompare(b.title, "es"))
    .map((p) => {
      const summary = bySlug.get(p.slug);
      return {
        slug: p.slug,
        title: p.title,
        paused: p.paused || p.light === "paused",
        items: itemsOf({ p, summary, decisions, companyPaused, now, timeZone, noGoal: goalless.has(p.slug), language }),
        landed: (summary?.landed ?? []).filter((t) => dayIn(t.at, timeZone) === today),
        open: p.work.open,
        idle: laneOf(p, summary, decisions, companyPaused, language).idle,
      };
    });
  const live = rows.filter((r) => !r.paused);
  const cut = (r: (typeof rows)[number]): TodoRow => ({ ...r, ...cutItems(r.items, live.length <= ROOMY ? SHOWN_ROOMY : SHOWN_BUSY) });

  const waitingD = decisions.filter(pending);
  const things = rows.flatMap((r) => r.items.filter((i) => i.kind === "you" && !i.decisions.length).map((item) => ({ slug: r.slug, item })));
  const waiting = waitingD.length + things.length;
  const working = companyPaused ? 0 : projects.reduce((n, p) => n + (p.paused || p.light === "paused" ? 0 : p.team.filter((m) => m.state === "running").length), 0);
  const word = (n: number, fem: boolean) => (n <= 10 ? (fem ? sw.numF : sw.num)[n]! : String(n));
  const deliveries = waitingD.filter((d) => d.kind === "deliverable" || d.kind === "pr").length;
  const you = !waiting ? null : deliveries === waiting ? sw.deliveriesWait(word(waiting, true), waiting) : sw.thingsWait(word(waiting, true), waiting);
  const headline = companyPaused
    ? { now: sw.companyStopped, you: null, why: w.stoppedWhy }
    : !working && !waiting
      ? { now: w.allGood, you: null, why: w.allGoodWhy }
      : { now: working ? sw.agentsWorking(word(working, false), working) : sw.nobodyWorks, you, why: null };
  // Te toca has its own card for a missing goal.
  const isGoal = (x: { slug: string; item: TodoItem }) => goalless.has(x.slug) && (x.item.goal || (x.item.cosa?.palanca?.kind === "jugada" && x.item.cosa.palanca.action.kind === "fijar"));
  return { active: live.map(cut), paused: rows.filter((r) => r.paused).map(cut), waiting, things: things.filter((x) => !isGoal(x)), headline };
}

/** What a thing's one button does. */
export type TodoAct =
  /** An existing call (acts.ts), or a move of the server's. */
  | { kind: "call"; word: string }
  /** Answered in its own row, which it opens. */
  | { kind: "answer"; word: string }
  /** It opens where it is reviewed. */
  | { kind: "open"; word: string }
  | { kind: "goal"; word: string };

/** The one action of something that waits on the owner. */
export function actOf(i: TodoItem, language: Language = getLanguage()): TodoAct {
  const a = words(TODOS_WORDS, language).act;
  if (i.goal) return { kind: "goal", word: a.meta };
  const l = i.cosa?.palanca ?? null;
  const d = i.decisions[0] ?? null;
  if (l?.kind === "jugada" && !d) {
    const m = l.action;
    return m.kind === "fijar" ? { kind: "goal", word: a.meta } : { kind: m.kind === "start" || m.kind === "plan" ? "call" : "open", word: m.label };
  }
  if (d) {
    if (d.kind === "release") return { kind: "open", word: l?.kind === "camino" ? l.label : a.publicar };
    // A delivery is looked at before it is accepted; several things open where they are listed.
    if (d.kind === "deliverable" || d.kind === "pr" || i.decisions.length > 1) return { kind: "open", word: a.revisar };
    // PLA-I125-4: a finished initiative is looked at whole, on its own page: its photos do not fit in this panel.
    if (d.resultado) return { kind: "open", word: a.revisar };
    return { kind: "answer", word: d.kind === "question" ? a.responder : a.revisar };
  }
  switch (l?.kind) {
    case "construir":
    case "empezar":
    case "despertar":
    case "reenviar":
    case "entregar":
      return { kind: "call", word: a[l.kind] };
    case "cerrar":
      return l.version == null ? { kind: "open", word: a.abrir } : { kind: "call", word: a.cerrar };
    case "responder":
      return l.question ? { kind: "answer", word: a.responder } : { kind: "open", word: a.responder };
    default:
      return { kind: "open", word: a.revisar };
  }
}
