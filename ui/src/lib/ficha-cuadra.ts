// PLA-I102-2 (PLA-IDEA46): «No cuadra» and «Supuestos» as data: where the stages answer one of the idea's assumptions
// differently, and the map of assumptions by importance and evidence. Pure.
// The real failure: the Idea doc assumed a 10 s timer on by default, Research and Design chose «off by default», and
// the Plan went back to 10 s on by default. Each stop's latest answer is compared; once they all say the same (the PO
// fixed the docs), the assumption is not listed and the badge clears.
import type { IdeaAssumption, IdeaDetail, PedidoStop } from "./api.js";
import { FICHA_CUADRA_WORDS } from "./ficha-cuadra-words.js";
import { words } from "./i18n.js";

/** An answer as compared: case, accents, spaces and punctuation do not count (the server's normQuestion). */
export const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export type StopAnswer = { stop: PedidoStop; by: string; answer: string };
export type Disagreement = {
  id: string;
  n: number | null;
  question: string;
  /** Each stop's latest answer, in the stops' order. */
  answers: StopAnswer[];
  /** The distinct answers, as first written: one «Quedarme con esta» each. */
  choices: string[];
  /** His pick, when he made one (the PO is fixing the docs). */
  owner: { answer: string; at: string } | null;
};

/** Each stop's latest answer, in the order the stops first answered. */
export function latestPerStop(a: Pick<IdeaAssumption, "answers">): StopAnswer[] {
  const out: StopAnswer[] = [];
  for (const x of a.answers) {
    const i = out.findIndex((y) => y.stop === x.stop);
    const row = { stop: x.stop, by: x.by, answer: x.answer };
    if (i >= 0) out[i] = row;
    else out.push(row);
  }
  return out;
}

/** The assumptions the stages answer differently. His pick is carried, not a fix: only agreeing docs clear it. */
export function disagreements(d: Pick<IdeaDetail, "assumptions">): Disagreement[] {
  const out: Disagreement[] = [];
  for (const a of d.assumptions ?? []) {
    const answers = latestPerStop(a);
    const choices: string[] = [];
    for (const x of answers) if (!choices.some((c) => norm(c) === norm(x.answer))) choices.push(x.answer);
    if (choices.length > 1) out.push({ id: a.id, n: a.n, question: a.question, answers, choices, owner: a.owner });
  }
  return out;
}

/** How many assumptions the map draws (null: no count on the tab). */
export function supuestosCount(d: Pick<IdeaDetail, "assumptions">): number | null {
  return d.assumptions?.length || null;
}

/** One sentence for the Lista «Te toca» bar when something does not add up; null when everything does. */
export function cuadraLine(d: Pick<IdeaDetail, "assumptions">): string | null {
  const off = disagreements(d);
  if (!off.length) return null;
  return words(FICHA_CUADRA_WORDS).line(off.length, off[0]!.question);
}

/** The answer the idea goes with today: his pick, else the latest stop's. */
export function currentAnswer(a: Pick<IdeaAssumption, "answers" | "owner">): string | null {
  return a.owner?.answer ?? a.answers[a.answers.length - 1]?.answer ?? null;
}

/** PLA-I106-4: the options «Cambiar» offers on a decision: its number (1-based, as the server counts and as `chosen`
 *  says) and whether it is the one in force today (that one cannot be picked again, and the screen says why). */
export function changeChoices(decision: { options: string[]; chosen: number }): { n: number; label: string; current: boolean }[] {
  return decision.options.map((label, i) => ({ n: i + 1, label, current: i + 1 === decision.chosen }));
}

/** A question short enough to label a point: no ¿?, cut at a word. */
export function shortLabel(q: string, max = 24): string {
  const t = q.replace(/[¿?¡!]/g, "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > max / 2 ? cut.slice(0, sp) : cut).replace(/[\s,;:.]+$/, "")}…`;
}

export type MapPoint = {
  id: string;
  /** 0..1 from the left (hay pruebas) to the right (sin pruebas). */
  x: number;
  /** 0..1 from the top (importa más) to the bottom. */
  y: number;
  label: string;
  /** Top right: matters a lot and nothing backs it. */
  hot: boolean;
  /** The label goes left of the point (right half), so it stays inside the map. */
  left: boolean;
  a: IdeaAssumption;
};

// Evidence: high is left, low is right. Importance: high is up, low is down. Unknown sits in the middle.
const AXIS: Record<"high" | "low" | "none", number> = { high: 0.25, none: 0.5, low: 0.75 };

/** The map's points. Points that share a spot are spread down their cell so none hides another. */
export function mapOf(d: Pick<IdeaDetail, "assumptions">): MapPoint[] {
  const all = d.assumptions ?? [];
  const cellOf = (a: IdeaAssumption) => `${a.evidence ?? "none"}|${a.importance ?? "none"}`;
  const sizes = new Map<string, number>();
  for (const a of all) sizes.set(cellOf(a), (sizes.get(cellOf(a)) ?? 0) + 1);
  const seen = new Map<string, number>();
  // A row (one importance) with points in more than one evidence column: the labels run toward each other, so each
  // column sits a little higher or lower and no label covers another point (found in the browser pass, PLA-I102-6).
  const cols = new Map<string, Set<string>>();
  for (const a of all) cols.set(a.importance ?? "none", (cols.get(a.importance ?? "none") ?? new Set()).add(a.evidence ?? "none"));
  const ROW_NUDGE: Record<"high" | "low" | "none", number> = { high: -0.09, none: 0, low: 0.09 };
  return all.map((a) => {
    const cell = cellOf(a);
    const i = seen.get(cell) ?? 0;
    seen.set(cell, i + 1);
    const n = sizes.get(cell)!;
    const step = Math.min(0.11, 0.4 / n);
    const nudge = (cols.get(a.importance ?? "none")?.size ?? 0) > 1 ? ROW_NUDGE[a.evidence ?? "none"] : 0;
    const y = Math.max(0.07, Math.min(0.93, AXIS[a.importance ?? "none"] + nudge + (i - (n - 1) / 2) * step));
    const x = Math.max(0.06, Math.min(0.94, AXIS[a.evidence ?? "none"] + (n > 1 ? (i % 2 ? 0.04 : -0.04) : 0)));
    return { id: a.id, x, y, label: shortLabel(a.question), hot: a.importance === "high" && a.evidence === "low", left: x > 0.55, a };
  });
}
