// PLA-I94-4 (PLA-IDEA44, canvas pass 2): the initiative ficha's stop pages, as data. Each page (Buzón, Entendido,
// Investigación, Diseño, Plan, Lista, Construcción, Publicado) reads the idea's docs and the initiative's data through
// one function here: what it shows, which tags and notes apply, and how dense it is drawn so that no page scrolls at
// 1440×800 or 1280×720. Pure, tested without a browser (test/i94-paradas.test.ts).
import type { IdeaBuiltStep, IdeaDecision, IdeaDetail, IdeaStop, PedidoStop } from "./api.js";
import { TRAMOS, cronoView, duracion, type CronoBar } from "./cronometro.js";
import { seatName } from "./corriente.js";
import { stepIcon, type RielIcon } from "./ficha-riel.js";
import { FICHA_RIEL_WORDS } from "./ficha-riel-words.js";
import { words } from "./i18n.js";
import { FICHA_PARADAS_WORDS } from "./ficha-paradas-words.js";

const w = () => words(FICHA_PARADAS_WORDS);
type Fmt = (iso: string) => string;
const ORDER: PedidoStop[] = ["buzon", "entendido", "investigacion", "diseno", "plan", "lista"];

// Inline code (a backtick pair), written without a literal backtick so the words scanner reads this file right.
const CODE = new RegExp("\\x60([^\\x60]*)\\x60", "g");
/** Markdown written by an agent, as one plain line for a card that clamps it (bold, code, links and headings go). */
export function plain(md: string | null | undefined): string {
  return (md ?? "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(CODE, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*[-*]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}
/** A label inside a sentence: its first letter small, unless it reads as an acronym or a size («PR», «M»). */
const lower = (s: string) => (/^\p{Lu}(\p{Lu}|[^\p{L}]|$)/u.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? plain(v) : null);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter((x): x is string => !!x) : []);
export const stopOf = (d: Pick<IdeaDetail, "stops">, id: PedidoStop): IdeaStop | null => d.stops.find((s) => s.stop === id) ?? null;
const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN);
/** A span worth saying: a minute or more (records written together are noise, as on the rail). */
const span = (a: string | null | undefined, b: string | null | undefined): string | null => {
  const x = ms(b) - ms(a);
  return Number.isFinite(x) && x >= 60_000 ? duracion(x) : null;
};
const who = (by: string) => (by === "product-owner" ? w().thePO : seatName(by));
const joinAnd = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} ${w().and} ${xs.at(-1)}`);

// ---- the eyebrow

/** The line over a stop's title: the stop, who delivered it, when, and how long it took since the stop before. */
export function stopEye(d: Pick<IdeaDetail, "stops">, id: PedidoStop, fmt: Fmt, extra?: string | null): string {
  const t = w();
  const s = stopOf(d, id);
  const name = words(FICHA_RIEL_WORDS).stops[id];
  if (!s) return name;
  const by = s.by ? (s.by === "owner" ? (id === "buzon" ? t.youAsked : t.delivered(t.you.toLowerCase())) : t.delivered(who(s.by))) : null;
  const i = ORDER.indexOf(id);
  const prev = [...d.stops].filter((x) => ORDER.indexOf(x.stop) < i && x.at).sort((a, b) => ms(b.at) - ms(a.at))[0];
  return [name, by, s.at ? fmt(s.at) : null, prev ? span(prev.at, s.at) : null, extra].filter(Boolean).join(" · ");
}

// ---- Buzón

export type BuzonView = { quote: string; owner: boolean; ini: string; chips: { text: string; tone: "calm" | "done" }[]; understood: string | null; after: string | null };
export function buzonView(d: Pick<IdeaDetail, "text" | "title" | "pedido" | "who" | "pictures" | "images" | "stops" | "understood" | "understood_text" | "ficha_po" | "ficha" | "built">, construyelo: string | null): BuzonView {
  const t = w();
  const b = stopOf(d, "buzon");
  const e = stopOf(d, "entendido");
  const owner = d.pedido;
  const n = d.pictures?.length || d.images || 0;
  const chips: BuzonView["chips"] = [{ text: owner ? t.fromPedir : t.proposedBy(seatName(d.who)), tone: "calm" }, { text: n ? t.images(n) : t.noImages, tone: "calm" }];
  const read = e?.delivered ? span(b?.at, e.at) : null;
  if (read) chips.push({ text: t.readIn(read), tone: "done" });
  const understood = str((d.understood_text ?? d.understood)?.replace(/^\s*entend[ií]\s*[:：-]\s*/i, "")) ?? str((d.ficha_po ?? d.ficha)?.problema);
  // What happened next: the stops it went through, how long that took, his yes and what it is now.
  const passed = d.stops.filter((s) => s.delivered && s.stop !== "buzon" && s.stop !== "lista").map((s) => words(FICHA_RIEL_WORDS).stops[s.stop]);
  const last = [...d.stops].filter((s) => s.delivered && s.stop !== "buzon" && s.at).sort((a, c) => ms(c.at) - ms(a.at))[0];
  const parts = [passed.length ? t.passed(span(b?.at, last?.at), joinAnd(passed)) : null, construyelo ? t.saidYes(construyelo) : null, d.built ? t.became(d.built.key, d.built.total) : null].filter(Boolean);
  const seat = seatName(d.who);
  return { quote: plain(d.text || d.title), owner, ini: owner ? t.you : seat === "PO" ? "PO" : seat.slice(0, 1).toUpperCase(), chips, understood, after: parts.length ? parts.join(" ") : null };
}

// ---- Entendido

export type Cell = { key: "problem" | "who" | "why"; label: string; text: string };
/** Problema, Para quién, Por qué ahora: from the idea stage's data, else the PO's ficha (only the problem is there). */
export function entendidoCells(d: Pick<IdeaDetail, "stops" | "ficha_po" | "ficha">): Cell[] {
  const t = w().cells;
  const data = stopOf(d, "entendido")?.data ?? null;
  const po = d.ficha_po ?? d.ficha;
  const cells: Cell[] = [
    { key: "problem", label: t.problem, text: str(data?.problem) ?? str(po?.problema) ?? "" },
    { key: "who", label: t.who, text: str(data?.who) ?? "" },
    { key: "why", label: t.why, text: str(data?.why_now) ?? "" },
  ];
  return cells.filter((c) => c.text);
}
/** The PO's decisions: none to show, read only (built, promoted or closed: as the old ficha), or changeable. */
export type DecisionsMode = "none" | "read" | "edit";
export function decisionsMode(d: Pick<IdeaDetail, "decisions" | "status" | "promoted_to" | "kind" | "built">): DecisionsMode {
  if (!d.decisions?.length) return "none";
  return d.status === "Open" && !d.promoted_to && d.kind !== "initiative" && !d.built ? "edit" : "read";
}
/** Three or fewer decisions sit one per row, question and options side by side; more go two by two, stacked. */
export const decisionsLayout = (n: number): "rows" | "grid" => (n > 3 ? "grid" : "rows");

// ---- Investigación

/** The option Research recommends, only when it is named (its data, or «opción N» in its words). */
export function recommendedOption(d: Pick<IdeaDetail, "research">): number | null {
  const r = d.research;
  if (r.recommended && r.options.some((o) => o.n === r.recommended)) return r.recommended;
  const n = Number(/opci[oó]n\s*(\d+)/i.exec(r.recommendation ?? "")?.[1] ?? NaN);
  return r.options.some((o) => o.n === n) ? n : null;
}
/** The option the work followed, when it is known: the one he picked on Investigación, the recommended one he said
 *  yes to, or the one Diseño's chosen approach names. Unknown is null: no «Se hizo» tag then. */
export function followedOption(d: Pick<IdeaDetail, "research" | "stops">): number | null {
  const has = (n: number | null | undefined): n is number => !!n && d.research.options.some((o) => o.n === n);
  const a = stopOf(d, "investigacion")?.answer;
  if (a?.verdict === "opcion" && has(a.option)) return a.option;
  if (a?.verdict === "ok") return recommendedOption(d);
  const approach = str(stopOf(d, "diseno")?.data?.approach);
  const n = Number(/opci[oó]n\s*(\d+)/i.exec(approach ?? "")?.[1] ?? NaN);
  return has(n) ? n : null;
}
export type OptionTag = { tone: "you" | "live"; label: string };
export type OptionView = { n: number; title: string; text: string; tags: OptionTag[]; tone: "you" | "live" | null };
export type ResearchView = { title: string; options: OptionView[]; learned: string[]; learnedMore: number; unknown: string[]; unknownMore: number; empty: boolean };
export function researchView(d: Pick<IdeaDetail, "research" | "stops">, compact: boolean): ResearchView {
  const t = w();
  const rec = recommendedOption(d);
  const done = followedOption(d);
  const options = d.research.options.map((o) => {
    const tags: OptionTag[] = [];
    if (o.n === done) tags.push({ tone: "you", label: t.tagDone });
    if (o.n === rec) tags.push({ tone: "live", label: t.tagRecommended });
    return { n: o.n, title: plain(o.title), text: plain(o.text), tags, tone: tags[0]?.tone ?? null };
  });
  const learnedAll = strs(d.research.learned ?? []);
  const unknownAll = strs(d.research.unknown);
  // What fits beside the options: five lessons and three unknowns (four and three at 1280×720); the rest in the doc.
  const lc = compact ? 4 : 5;
  const uc = 3;
  const recTitle = options.find((o) => o.n === rec)?.title ?? null;
  return {
    title: options.length ? t.researchTitle(options.length, recTitle ? lower(recTitle) : null) : t.researchNoOptions,
    options,
    learned: learnedAll.slice(0, lc),
    learnedMore: Math.max(0, learnedAll.length - lc),
    unknown: unknownAll.slice(0, uc),
    unknownMore: Math.max(0, unknownAll.length - uc),
    empty: !options.length && !learnedAll.length && !unknownAll.length,
  };
}

// ---- Diseño

/** The approach Artist chose, one paragraph: its data, else the doc's first paragraph that is not a heading. */
export function approachOf(d: Pick<IdeaDetail, "stops">): string | null {
  const s = stopOf(d, "diseno");
  const data = str(s?.data?.approach);
  if (data) return data;
  const para = (s?.doc?.markdown ?? "").split(/\n\s*\n/).map((p) => p.trim()).find((p) => p && !/^#/.test(p) && !/^[-*|]/.test(p));
  return para ? plain(para) : null;
}
export type FramesLayout = { cols: number; shown: number; more: number; hint: boolean; rows: number };
/** Two rows of frames at most (six across, five at 1280×720). A tile asks to tap when there is room; more frames
 *  than fit end in a «+N más» tile that opens the lightbox on the first one left out. */
export function framesLayout(n: number, compact: boolean): FramesLayout {
  const cols = compact ? 5 : 6;
  const cap = cols * 2;
  if (n <= 0) return { cols, shown: 0, more: 0, hint: false, rows: 0 };
  if (n < cap) return { cols, shown: n, more: 0, hint: true, rows: Math.ceil((n + 1) / cols) };
  if (n === cap) return { cols, shown: n, more: 0, hint: false, rows: 2 };
  return { cols, shown: cap - 1, more: n - (cap - 1), hint: false, rows: 2 };
}
export type Changed = { kind: "answer"; text: string | null } | { kind: "decision"; question: string; option: string };
const CHANGES = ["cambios", "corregir", "opcion"];
/** «Cambió en el camino»: the plan carries something the frames do not show. That is so when, after Diseño was
 *  delivered and before the plan was, he asked Diseño for changes (or picked another option), or decided one of the
 *  PO's questions: the plan was written with it, the frames before it. Nothing changed (or no plan yet): null. */
export function changedOnTheWay(d: Pick<IdeaDetail, "stops" | "decisions">): Changed | null {
  const dis = stopOf(d, "diseno");
  const plan = stopOf(d, "plan");
  if (!dis?.delivered || !dis.at || !plan?.delivered || !plan.at) return null;
  const from = ms(dis.at);
  const to = ms(plan.at);
  const a = dis.answer;
  if (a && CHANGES.includes(a.verdict) && ms(a.at) >= from && ms(a.at) <= to) return { kind: "answer", text: str(a.text) };
  const q = [...(d.decisions ?? [])]
    .filter((x) => x.state === "decided" && x.at && ms(x.at) > from && ms(x.at) <= to)
    .sort((x, y) => ms(y.at) - ms(x.at))[0];
  return q ? { kind: "decision", question: plain(q.question), option: plain(q.options[q.chosen - 1] ?? "") } : null;
}
export function changedLine(c: Changed): string {
  const t = w();
  if (c.kind === "decision") return t.changedDecision(c.question, c.option);
  return c.text ? t.changedAnswer(c.text) : t.changedAnswerBare;
}

// ---- Plan

/** A step's chip, the rail's state word without its PR. */
export function chipOf(s: Pick<IdeaBuiltStep, "etapa" | "status">): { tone: RielIcon; text: string } {
  const x = w().step;
  const icon = stepIcon(s);
  switch (s.etapa) {
    case "te_toca":
      return { tone: "you", text: x.you };
    case "publicado":
      return { tone: "ok", text: x.published };
    case "en_qa":
    case "en_revision":
      return { tone: "live", text: x.qa };
    case "devuelto":
      return { tone: "live", text: x.back };
    case "bloqueado":
    case "pospuesto":
    case "en_espera":
    case "sin_dueno":
      return { tone: "todo", text: x.stopped };
    default:
      return { tone: icon, text: icon === "ok" ? x.ok : icon === "live" ? x.live : icon === "you" ? x.you : x.todo };
  }
}
// Where a project keeps its database migrations: drizzle/migrations, prisma/migrations, db/migrate, supabase/migrations…
const MIGRATION = /(^|\/)(migrations?|migrate)\//i;
export type Migration = { kind: "yes"; steps: number[] } | { kind: "no" } | { kind: "unknown" };
/** Whether the plan migrates: a step's files under a migrations folder. A plan that lists no files cannot say. */
export function migrationOf(d: Pick<IdeaDetail, "plan">): Migration {
  const steps = d.plan?.steps ?? [];
  if (!steps.some((s) => s.files?.length)) return { kind: "unknown" };
  const at = steps.flatMap((s, i) => ((s.files ?? []).some((f) => MIGRATION.test(f)) ? [i + 1] : []));
  return at.length ? { kind: "yes", steps: at } : { kind: "no" };
}
export type PlanLayout = { cols: number; clamp: 0 | 1 | 2 };
/** One column with «Listo cuando» on two lines up to four steps, one line up to six; two columns up to twelve; then
 *  three (four past 24) with the title only (the whole step in its tooltip). */
export function planLayout(n: number): PlanLayout {
  if (n <= 4) return { cols: 1, clamp: 2 };
  if (n <= 6) return { cols: 1, clamp: 1 };
  if (n <= 12) return { cols: 2, clamp: 1 };
  return { cols: n <= 24 ? 3 : 4, clamp: 0 };
}
export type PlanView = {
  title: string;
  steps: { n: number; title: string; done: string | null; chip: { tone: RielIcon; text: string } | null }[];
  layout: PlanLayout;
  risks: string[];
  risksMore: number;
  size: string;
  migration: string;
  migrates: boolean;
};
export function planView(d: Pick<IdeaDetail, "plan" | "plan_steps" | "ficha" | "built">, compact: boolean): PlanView {
  const t = w();
  const built = d.built?.steps ?? [];
  const raw = d.plan?.steps.length ? d.plan.steps.map((s) => ({ title: plain(s.title), done: str(s.done_when) })) : d.plan_steps.map((x) => ({ title: plain(x), done: null }));
  const steps = raw.map((s, i) => ({ n: i + 1, ...s, chip: built[i] ? chipOf(built[i]!) : null }));
  const size = str(d.plan?.size ?? d.ficha?.tamano)?.replace(/[.\s]+$/, "") ?? null;
  const allRisks = d.plan?.risks?.length ? strs(d.plan.risks) : strs((d.ficha?.riesgos ?? "").split(/\n+/));
  const rc = compact ? 4 : 6;
  const m = migrationOf(d);
  return {
    title: steps.length ? t.planTitle(steps.length, size ? lower(size) : null) : t.planNoSteps,
    steps,
    layout: planLayout(steps.length),
    risks: allRisks.slice(0, rc),
    risksMore: Math.max(0, allRisks.length - rc),
    size: t.sizeSteps(size, steps.length),
    migration: m.kind === "yes" ? t.migrates(m.steps) : m.kind === "no" ? t.noMigration : t.migrationUnknown,
    migrates: m.kind === "yes",
  };
}

// ---- Lista

export type ListaView = { title: string; yes: string; line: string | null; stats: { label: string; value: string }[] };
/** His yes: when he said «Constrúyelo», what it became, and three numbers (steps, the time to his yes, his decisions). */
export function listaView(d: Pick<IdeaDetail, "built" | "decisions" | "plan_steps">, r: { construyelo: string | null; caminoTime: string | null }): ListaView {
  const t = w();
  const n = d.built?.total ?? d.plan_steps.length;
  const decided = d.decisions?.length ?? 0;
  const stats = [
    { label: t.statSteps, value: n ? String(n) : "" },
    { label: t.statTime, value: r.caminoTime ?? "" },
    { label: t.statDecisions, value: decided ? String(decided) : "" },
  ].filter((s) => s.value);
  return { title: t.listaTitle, yes: r.construyelo ? t.yesAt(r.construyelo) : t.yesNoTime, line: d.built ? t.onBoard(d.built.key, n) : null, stats };
}

// ---- Construcción

export type ObraLayout = { cols: number; density: "full" | "mid" | "dense" };
/** Two rows of whole cards (up to eight steps), three of cards without «Listo cuando» (up to twelve), then one line
 *  per step (five across at 1440). */
export function obraLayout(n: number, compact: boolean): ObraLayout {
  if (n <= 8) return { cols: 4, density: "full" };
  if (n <= 12) return { cols: 4, density: "mid" };
  return { cols: compact ? 4 : 5, density: "dense" };
}
export type ObraCard = { n: number; key: string; title: string; icon: RielIcon; chip: { tone: RielIcon; text: string }; done: string | null; bars: CronoBar[]; time: string; pr: string };
export type ObraView = { eye: string; title: string; chip: { tone: RielIcon; text: string } | null; cards: ObraCard[]; total: CronoBar[]; legend: string; layout: ObraLayout };
export function obraView(d: Pick<IdeaDetail, "built" | "plan">, compact: boolean): ObraView {
  const t = w();
  const b = d.built;
  const steps = b?.steps ?? [];
  const c = cronoView(b?.tiempo);
  const plan = d.plan?.steps ?? [];
  const cards: ObraCard[] = steps.map((s, i) => {
    const cs = c?.steps.find((x) => x.key === s.key);
    return {
      n: i + 1,
      key: s.key,
      title: plain(s.title),
      icon: stepIcon(s),
      chip: chipOf(s),
      done: str(plan[i]?.done_when),
      bars: cs?.bars ?? [],
      time: cs && cs.bars.length ? cs.text : t.noTime,
      pr: s.pr ? t.pr(s.pr.number, s.pr.state) : t.noPr,
    };
  });
  const you = cards.find((x) => x.icon === "you");
  const live = cards.find((x) => x.icon === "live");
  const ok = cards.filter((x) => x.icon === "ok").length;
  const title = you ? t.obraYou(you.n) : live ? t.obraLive(live.n) : cards.length && ok === cards.length ? t.obraAll : ok ? t.obraWaits(ok, cards.length) : t.obraStart;
  const totals = b?.tiempo?.totals;
  const legend = totals ? TRAMOS.filter((x) => (totals[x] ?? 0) > 0).map((x) => `${t.tramo[x]} ${duracion(totals[x])}`).join(" · ") : "";
  const name = words(FICHA_RIEL_WORDS).construccion;
  return {
    eye: [name, t.obraEye(b?.done ?? ok, b?.total ?? cards.length), c?.headline ?? null].filter(Boolean).join(" · "),
    title,
    chip: you ? { tone: "you", text: t.step.you } : null,
    cards,
    total: c?.total ?? [],
    legend,
    layout: obraLayout(cards.length, compact),
  };
}

// ---- Publicado

export type PubRow = { n: number; key: string; title: string; icon: RielIcon; text: string };
export type PubView = { state: "done" | "failed" | "building" | "checking" | "waiting"; title: string; line: string; icon: RielIcon; rows: PubRow[]; count: string; due: { text: string; late: boolean } | null; cols: number };
const PUBLISHED = ["Released"];
/** Columns for a list of rows: as many as it takes to keep each column under perCol rows (three at most). */
export const listCols = (n: number, perCol: number) => Math.min(3, Math.max(1, Math.ceil(n / perCol)));
/** What is left to publish: every step with its state toward production, the deploy and when it went out; the due
 *  date when the initiative has one (late once past and not published). today is the server's day, YYYY-MM-DD. */
export function pubView(d: Pick<IdeaDetail, "built">, fmt: Fmt, fmtDay: (ymd: string) => string, today: string, compact: boolean): PubView {
  const t = w();
  const b = d.built;
  const steps = b?.steps ?? [];
  const dep = b?.deploy?.state ?? null;
  const rows: PubRow[] = steps.map((s, i) => {
    const base = { n: i + 1, key: s.key, title: plain(s.title) };
    if (b?.published_at || s.etapa === "publicado" || PUBLISHED.includes(s.status)) return { ...base, icon: "ok", text: t.row.published };
    if (stepIcon(s) === "ok") {
      if (dep === "error") return { ...base, icon: "you", text: t.row.failed };
      if (dep === "building" || dep === "checking") return { ...base, icon: "live", text: t.row.deploying };
      return { ...base, icon: "todo", text: t.row.waitDeploy };
    }
    const c = chipOf(s);
    return { ...base, icon: c.tone, text: c.text };
  });
  const left = rows.filter((r) => r.text !== t.row.published).length;
  const state: PubView["state"] = b?.published_at ? "done" : dep === "error" ? "failed" : dep === "building" ? "building" : dep === "checking" ? "checking" : "waiting";
  const title = state === "done" ? t.pubTitleDone : state === "failed" ? t.pubTitleFailed : state === "building" ? t.pubTitleBuilding : left ? t.pubTitleLeft(left) : t.pubTitleBuilding;
  const line = state === "done" ? `${t.pubAt(fmt(b!.published_at!))}. ${t.pubDoneLine(rows.length)}` : state === "failed" ? t.pubFailedLine : state === "building" ? t.pubBuildingLine : state === "checking" ? t.pubCheckingLine : t.pubWaitLine;
  const icon: RielIcon = state === "done" ? "ok" : state === "failed" ? "you" : state === "waiting" ? "todo" : "live";
  const dueOn = b?.due_on ?? null;
  const late = !!dueOn && state !== "done" && dueOn < today;
  return {
    state,
    title,
    line,
    icon,
    rows,
    count: t.publishedN(rows.length - left, rows.length),
    due: dueOn ? { text: late ? t.overdue(fmtDay(dueOn)) : t.due(fmtDay(dueOn)), late } : null,
    cols: listCols(rows.length, compact ? 8 : 10),
  };
}

/** A decision's options, each with whether it is the one in force and the recommended one (for the segmented control). */
export const optionsOf = (q: IdeaDecision, marked: number) => q.options.map((o, i) => ({ n: i + 1, label: plain(o), on: marked === i + 1, rec: q.recommended === i + 1 }));
