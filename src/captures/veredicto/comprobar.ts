// PLA-I125-3: the verdict, from what was asked and what the pages said (src/captures/veredicto/pagina.ts). Pure.
//   judge(asked, readings, extra)    each asked thing: there, half done, missing or not known, with what is wrong and its
//                                    proof. «There» needs a place on a page: what was never located is unsure, never right
//   confirm(proposal, ...)           a reviewer's proposal checked against the same pages: a finding, or nothing
// A finding needs something of what was asked: the rest of the page is not under test. Whatever is not certain from the
// page alone (two lists that do the same, a label of one word) is left for the reviewer to propose, and the page confirms.
import { defineWords, say } from "../../words.js";
import type { Box, Fact, Section } from "./pagina.js";
import { asShown, flat, LONG } from "./texto.js";
import type { Asked, Finding, FindingKind, Item, Proposal, Reading, Shot, Unopened } from "./tipos.js";

export const VERDICT_WORDS = defineWords({
  es: {
    top: "la parte de arriba",
    part: (name: string) => `«${name}»`,
    only: { phone: "En el teléfono, ", desktop: "En la computadora, " } as Record<string, string>,
    missing: (name: string) => `no se ve «${name}» en la página.`,
    unopened: (name: string) => `la página donde debe estar «${name}» no abre.`,
    promise: (text: string, name: string) => `en «${name}» falta «${text}».`,
    repeated: (other: string, name: string, text: string) => `${other} repite lo que ya dice «${name}»: «${text}».`,
    scales: (label: string, a: string, inA: string, b: string, inB: string) => `«${label}» sale en dos escalas: ${a} en ${inA} y ${b} en ${inB}.`,
    disagree: (label: string, a: string, inA: string, b: string, inB: string) => `«${label}» no coincide: ${a} en ${inA} y ${b} en ${inB}.`,
    leftover: (other: string, name: string, below: boolean, same: string[], n: number) => `${other}, ${below ? "debajo" : "arriba"} de «${name}», enseña ${n === 1 ? "algo que" : `${n} cosas que`} ya ${n === 1 ? "está" : "están"} ahí: ${same.map((x) => `«${x}»`).join(", ")}${n > same.length ? "…" : "."}`,
    covered: (name: string, by: "top" | "bottom", when: "open" | "end") => `${by === "bottom" ? "la barra de abajo" : "la barra de arriba"} tapa ${when === "open" ? `«${name}» al abrir la página` : `el final de «${name}», aunque bajes hasta el fondo`}.`,
    overlap: (name: string, text: string, other: string | null) => `${other ?? "otra parte"} se encima en «${name}» y tapa ${flat(text) === flat(name) ? "su título" : `«${text}»`}.`,
  },
  en: {
    top: "the top of the page",
    part: (name: string) => `«${name}»`,
    only: { phone: "On the phone, ", desktop: "On the computer, " } as Record<string, string>,
    missing: (name: string) => `«${name}» is not on the page.`,
    unopened: (name: string) => `the page where «${name}» should be does not open.`,
    promise: (text: string, name: string) => `«${text}» is missing in «${name}».`,
    repeated: (other: string, name: string, text: string) => `${other} repeats what «${name}» already says: «${text}».`,
    scales: (label: string, a: string, inA: string, b: string, inB: string) => `«${label}» shows on two scales: ${a} in ${inA} and ${b} in ${inB}.`,
    disagree: (label: string, a: string, inA: string, b: string, inB: string) => `«${label}» does not agree: ${a} in ${inA} and ${b} in ${inB}.`,
    leftover: (other: string, name: string, below: boolean, same: string[], n: number) => `${other}, ${below ? "below" : "above"} «${name}», shows ${n === 1 ? "1 thing that is" : `${n} things that are`} already there: ${same.map((x) => `«${x}»`).join(", ")}${n > same.length ? "…" : "."}`,
    covered: (name: string, by: "top" | "bottom", when: "open" | "end") => `the bar at the ${by === "bottom" ? "foot" : "top"} covers ${when === "open" ? `«${name}» as the page opens` : `the end of «${name}», even scrolled all the way`}.`,
    overlap: (name: string, text: string, other: string | null) => `${other ?? "another part"} is on top of «${name}» and covers ${flat(text) === flat(name) ? "its title" : `«${text}»`}.`,
  },
});

const upper = (s: string) => s.replace(/^\p{Ll}/u, (c) => c.toUpperCase());
const cut = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const isLong = (t: string) => t.length >= LONG.chars && t.split(/\s+/).length >= LONG.words;
const apart = (a: Section, b: Section) => a.n !== b.n && !a.within.includes(b.n) && !b.within.includes(a.n);
/** «Los tuyos (3)» is still «Los tuyos». */
const named = (s: Section, name: string) => s.names.some((n) => flat(n) === flat(name) || flat(n.replace(/[\s(·:]*\d+\)?$/, "")) === flat(name));

type Found = { box: Box; section: Section | null };
/** Where an asked thing is on one page: the part with its name, the one its sample points at, or its words. */
export function find(a: Asked, r: Reading): Found | null {
  const byName = r.page.sections.filter((s) => named(s, a.name)).sort((x, y) => y.within.length - x.within.length)[0];
  if (byName) return { box: byName.box, section: byName };
  const own = a.selector && r.step === a.step ? r.page.marks[a.selector] : undefined;
  const mark = own ?? r.page.marks[a.name];
  if (!mark) return null;
  return { box: mark.box, section: mark.section === null ? null : (r.page.sections[mark.section] ?? null) };
}

const nameOf = (s: Section | null | undefined): string => {
  const w = say(VERDICT_WORDS);
  return !s || s.top || !s.names[0] ? w.top : w.part(s.names[0]);
};
/** What a part and the ones inside it hold: a value in a box of its own is still the part's. */
const inside = (r: Reading, s: Section) => r.page.sections.filter((x) => x.n === s.n || x.within.includes(s.n));
const textsOf = (r: Reading, s: Section) => inside(r, s).flatMap((x) => x.texts);

const num = (v: string) => Number(v.replace(/[^\d.,]/g, "").replace(/,(?=\d{3}\b)/g, "").replace(",", "."));
/** Two values of one label: the same, the same on another scale (4.0 of 5 and 8/10), or different. null: not comparable. */
export function compare(a: Fact, b: Fact): "same" | "scales" | "differ" | null {
  if (flat(a.value) === flat(b.value)) return "same";
  if (a.kind === b.kind && a.kind !== "score") return num(a.value) === num(b.value) ? "same" : "differ";
  const of = (f: Fact) => (f.kind === "score" ? f.value.split("/").map(num) : f.kind === "number" ? [num(f.value)] : null) as [number, number?] | null;
  const [x, y] = [of(a), of(b)];
  if (!x || !y) return null;
  if (x[1] && y[1]) return x[1] === y[1] ? (x[0] === y[0] ? "same" : "differ") : x[0] / x[1] === y[0] / y[1] ? "scales" : "differ";
  const [score, plain] = x[1] ? [x as [number, number], y[0]] : [y as [number, number], x[0]];
  if (plain === score[0]) return "same";
  // A bare number is out of five, ten or a hundred when that gives the very same rating.
  return [5, 10, 100].some((top) => top !== score[1] && plain <= top && plain / top === score[0] / score[1]) ? "scales" : "differ";
}

/** What two lists both show: the same name, or the same place when each of a list's items goes to one of its own. At least
 *  two things and half of the shorter list, or it is a coincidence and not the same list twice. */
export function sharedItems(a: Section, b: Section): string[] {
  // A round read before the items were kept has none.
  const [x, y] = [a.items ?? [], b.items ?? []];
  const own = (l: Section["items"], href: string) => l.filter((i) => i.href === href).length === 1;
  const both = x.filter((i) => y.some((j) => (!!flat(i.name) && flat(i.name) === flat(j.name)) || (i.href === j.href && own(x, i.href) && own(y, j.href))));
  const names = [...new Set(both.map((i) => i.name || i.href))];
  return names.length >= 2 && names.length * 2 >= Math.min(x.length, y.length) ? names : [];
}

type Raw = Omit<Finding, "sentence" | "viewports"> & { say: string; viewport: string };
const raw = (a: Asked, r: Reading, kind: FindingKind, id: string, sentence: string, part: Box | null, by: Finding["by"] = "page"): Raw => ({ kind, asked: a.key, id: `${kind}|${a.key}|${id}`, say: sentence, viewport: r.viewport, still: r.still, part, by });

function repeated(a: Asked, r: Reading, s: Section, o: Section, text: string, by: Finding["by"] = "page"): Raw {
  return raw(a, r, "repeated", flat(nameOf(o)), say(VERDICT_WORDS).repeated(nameOf(o), a.name, cut(text)), o.box, by);
}
function disagree(a: Asked, r: Reading, mine: { f: Fact; s: Section }, other: { f: Fact; s: Section }, by: Finding["by"] = "page"): Raw | null {
  const how = compare(mine.f, other.f);
  if (how !== "scales" && how !== "differ") return null;
  const w = say(VERDICT_WORDS);
  return raw(a, r, "disagree", flat(mine.f.label), w[how === "scales" ? "scales" : "disagree"](mine.f.label, other.f.value, nameOf(other.s), mine.f.value, w.part(a.name)), mine.s.box, by);
}
const factsOf = (r: Reading, s: Section) => inside(r, s).flatMap((x) => x.facts.map((f) => ({ f, s: x })));

/** The mechanical checks of one asked thing on one page. */
function wrongWith(a: Asked, r: Reading, at: Found): Raw[] {
  const w = say(VERDICT_WORDS);
  const s = at.section;
  // The top of the page, or a box that only happens to hold it, is not this thing's own part.
  if (!s || (s.top && !named(s, a.name))) return [];
  const out: Raw[] = [];
  const others = r.page.sections.filter((o) => apart(o, s));
  const mine = [...new Set(textsOf(r, s))].filter(isLong);
  for (const t of mine) {
    const same = others.filter((o) => o.texts.some((x) => flat(x) === flat(t)));
    // Said in many places it is the app's own wording, not one part repeating another.
    if (same.length === 1) out.push(repeated(a, r, s, same[0]!, t));
  }
  for (const m of factsOf(r, s)) {
    // One word (Total, Precio) may name two different things; two or more are asked to agree.
    if (m.f.label.split(" ").length < 2) continue;
    for (const o of others) for (const f of o.facts) if (flat(f.label) === flat(m.f.label)) { const d = disagree(a, r, m, { f, s: o }); if (d) out.push(d); }
  }
  if (s.covered) out.push(raw(a, r, "covered", s.covered.when, w.covered(a.name, s.covered.by, s.covered.when), s.box));
  if (s.under) out.push(raw(a, r, "overlap", flat(s.under.text), w.overlap(a.name, cut(s.under.text), s.under.by === null ? null : nameOf(r.page.sections[s.under.by])), s.box));
  return out;
}

/** The same finding on several sizes is one, and says the size only when it is not on all of them. */
function merge(raws: Raw[], sizes: string[]): Finding[] {
  const w = say(VERDICT_WORDS);
  const by = new Map<string, Raw[]>();
  for (const f of raws) by.set(f.id, [...(by.get(f.id) ?? []), f]);
  return [...by.values()].map((list) => {
    const first = list.find((f) => f.still) ?? list[0]!;
    const viewports = sizes.filter((v) => list.some((f) => f.viewport === v));
    const lead = viewports.length === 1 && sizes.length > 1 ? (w.only[viewports[0]!] ?? "") : "";
    // A sentence that opens with a name between «» needs no capital.
    const sentence = lead ? lead + first.say : upper(first.say);
    return { kind: first.kind, asked: first.asked, id: first.id, sentence, viewports, still: first.still, part: first.part, by: list.some((f) => f.by === "page") ? "page" : "reviewer" };
  });
}

const ORDER: FindingKind[] = ["missing", "unopened", "disagree", "repeated", "leftover", "covered", "overlap"];

/** One photo per size: the proof itself on its own size, and on the others the thing where that size shows it, on the
 *  proof's page first; where it does not show, its step's page whole. */
function shotsOf(a: Asked, proof: Shot | null, places: { r: Reading; at: Found }[], pages: Reading[], sizes: string[]): Shot[] {
  const of = proof && pages.find((r) => r.still === proof.still);
  const near = (r: Reading) => !!of && r.path === of.path && r.view === of.view;
  return sizes.flatMap((v): Shot[] => {
    if (of && of.viewport === v) return [proof];
    const here = places.filter((x) => x.r.still && x.r.viewport === v);
    const place = here.find((x) => near(x.r)) ?? here[0];
    if (place) return [{ still: place.r.still!, part: place.at.box }];
    const own = pages.filter((r) => r.still && r.viewport === v && r.step === a.step);
    const page = own.find(near) ?? own[0];
    return page ? [{ still: page.still!, part: null }] : [];
  });
}

/** Each asked thing against every page that was read. extra: what the reviewer proposed and the page confirmed. */
export function judge(asked: Asked[], readings: Reading[], extra: Finding[] = [], unopened: Unopened[] = []): Item[] {
  const w = say(VERDICT_WORDS);
  const broke = unopened.filter((u) => u.owner === "change");
  const sizes = [...new Set([...readings, ...broke].map((r) => r.viewport))];
  const items = asked.map((a): Item => {
    const base = { key: a.key, step: a.step, name: a.name, words: a.words, checks: a.checks };
    // Its own step's pages first: they were opened to show it.
    const pages = [...readings].sort((x, y) => Number(y.step === a.step) - Number(x.step === a.step));
    const places = pages.flatMap((r) => { const at = find(a, r); return at ? [{ r, at }] : []; });
    const own = pages.find((r) => r.step === a.step && r.still) ?? pages.find((r) => r.still);
    // Its own pages did not open: another step's page not showing it says nothing.
    const shut = broke.filter((u) => u.step === a.step);
    // A view of its step that nobody saw on any size, for a reason that does not name the change: what is not on the others may
    // be on that one, so nothing is said to be missing.
    const blind = unopened.some((u) => u.step === a.step && u.owner !== "change" && !readings.some((r) => r.step === u.step && r.view === u.view));
    if (!places.length && shut.length && !readings.some((r) => r.step === a.step)) {
      const f: Finding = { kind: "unopened", asked: a.key, id: `unopened|${a.key}|`, sentence: upper(w.unopened(a.name)), viewports: sizes, still: null, part: null, by: "page" };
      return { ...base, state: "missing", sentence: f.sentence, findings: [f], proof: null };
    }
    const read = readings.some((r) => r.step === a.step);
    if (!places.length && blind) return { ...base, state: "unsure", sentence: null, findings: [], unsure: { reason: "not_opened", owner: "you" }, proof: own?.step === a.step ? { still: own.still!, part: null } : null };
    // Nobody opened a page of its own step: that the others do not show it says nothing about it.
    if (!places.length && !read) return { ...base, state: "unsure", sentence: null, findings: [], unsure: { reason: "no_page", owner: "you" }, proof: null };
    if (!places.length && (a.visible || a.selector)) {
      const f: Finding = { kind: "missing", asked: a.key, id: `missing|${a.key}|`, sentence: upper(w.missing(a.name)), viewports: sizes, still: own?.still ?? null, part: null, by: "page" };
      const proof = own?.still ? { still: own.still, part: null } : null;
      return { ...base, state: "missing", sentence: f.sentence, findings: [f], proof, shots: shotsOf(a, proof, [], pages, sizes) };
    }
    const raws = places.flatMap(({ r, at }) => wrongWith(a, r, at));
    // On one size and not on the other, on the very same page.
    for (const { r } of places) for (const o of pages) if (o.path === r.path && o.view === r.view && o.step === r.step && o.viewport !== r.viewport && !find(a, o)) raws.push(raw(a, o, "missing", "size", w.missing(a.name), null));
    if (shut.length && places.length) for (const u of shut) if (!readings.some((r) => r.step === u.step && r.view === u.view && r.viewport === u.viewport)) raws.push({ kind: "unopened", asked: a.key, id: `unopened|${a.key}|`, say: w.unopened(a.name), viewport: u.viewport, still: null, part: null, by: "page" });
    const texts = pages.filter((r) => r.step === a.step || places.some((x) => x.r === r)).map((r) => ` ${flat(r.page.text)} `);
    // PLA-I125-7: of a thing nobody located nothing is half done: the promise may be kept in words the page writes its way.
    if (places.length && !blind) for (const t of a.promises) if (!texts.some((x) => x.includes(` ${flat(t)} `))) raws.push(...sizes.map((v) => ({ ...raw(a, own ?? pages[0]!, "missing", flat(t), w.promise(t, a.name), places[0]?.at.box ?? null), viewport: v })));
    const findings = [...merge(raws, sizes), ...extra.filter((f) => f.asked === a.key)].filter((f, i, all) => all.findIndex((x) => x.id === f.id) === i).sort((x, y) => ORDER.indexOf(x.kind) - ORDER.indexOf(y.kind));
    const best = places.find((x) => x.r.still && x.r.viewport === "desktop") ?? places.find((x) => x.r.still);
    const shown = findings.find((f) => f.still);
    const proof = shown ? { still: shown.still!, part: shown.part } : best ? { still: best.r.still!, part: best.at.box } : own?.still ? { still: own.still, part: null } : null;
    return {
      ...base,
      state: findings.length ? "half" : places.length ? "there" : "unsure",
      sentence: findings[0]?.sentence ?? null,
      ...(findings.length || places.length ? {} : { unsure: { reason: "not_named", owner: "you" } as const }),
      findings,
      proof,
      shots: shotsOf(a, proof, places, pages, sizes),
    };
  });
  // Two asked things that say the same, or disagree, are told once: on the later one, the one that came to repeat.
  const seen = new Set<string>();
  for (const it of [...items].reverse()) {
    it.findings = it.findings.filter((f) => {
      const other = f.kind === "repeated" ? items.find((o) => o.key !== it.key && f.id.endsWith(`|${flat(o.name)}`)) : undefined;
      if (!other) return true;
      const pair = [it.key, other.key].sort().join("|");
      return seen.has(pair) ? false : !!seen.add(pair);
    });
    if (it.state !== "half") continue;
    it.sentence = it.findings[0]?.sentence ?? null;
    if (!it.findings.length) it.state = "there";
  }
  return items;
}

export type Refusal = "not_on_page" | "part_not_found" | "says_too_little" | "not_whole_line" | "asked_for" | "agrees" | "already_found";
/** Checks one proposal against the pages: the finding, in Plania's words, or why the page does not bear it out. */
export function confirm(p: Proposal, asked: Asked[], readings: Reading[], have: Finding[]): { finding: Finding } | { why: Refusal } {
  const a = asked.find((x) => x.key === p.asked)!;
  const w = say(VERDICT_WORDS);
  const sizes = [...new Set(readings.map((r) => r.viewport))];
  const raws: Raw[] = [];
  let why: Refusal = "part_not_found";
  for (const r of readings) {
    if (p.viewport && r.viewport !== p.viewport) continue;
    const at = find(a, r);
    const s = at?.section;
    if (!s) continue;
    const others = r.page.sections.filter((o) => apart(o, s) && (!p.other || named(o, p.other)));
    if (why === "part_not_found") why = "not_on_page";
    if (p.kind === "covered" && s.covered) raws.push(raw(a, r, "covered", s.covered.when, w.covered(a.name, s.covered.by, s.covered.when), s.box, "reviewer"));
    if (p.kind === "overlap" && s.under) raws.push(raw(a, r, "overlap", flat(s.under.text), w.overlap(a.name, cut(s.under.text), s.under.by === null ? null : nameOf(r.page.sections[s.under.by])), s.box, "reviewer"));
    if (p.kind === "repeated") {
      // The page's own rule (wrongWith): long enough to be one thing said twice, a whole line, and in one other part only.
      // What the page cannot tell alone is that line inside a longer one, so it has to be whole in one of the two. What is
      // shown is what the page says there, never what was sent.
      if (!p.text || !isLong(p.text)) { why = "says_too_little"; continue; }
      const mine = asShown(textsOf(r, s), p.text);
      const whole = (o: Section) => textsOf(r, o).some((t) => flat(t) === flat(p.text!));
      const also = r.page.sections.filter((o) => apart(o, s) && asShown(o.texts, p.text!));
      if (mine && also.length === 1 && !whole(s) && !whole(also[0]!)) why = have.some((f) => f.id === repeated(a, r, s, also[0]!, mine).id) ? "already_found" : "not_whole_line";
      else if (mine && also.length === 1 && others.includes(also[0]!)) raws.push(repeated(a, r, s, also[0]!, mine, "reviewer"));
      else if (mine && also.length > 1) why = "says_too_little";
    }
    if (p.kind === "disagree") {
      if (!p.label) { why = "says_too_little"; continue; }
      const same = (x: { f: Fact }) => flat(x.f.label) === flat(p.label!);
      for (const m of factsOf(r, s).filter(same)) for (const o of others.flatMap((x) => factsOf(r, x)).filter(same)) { const d = disagree(a, r, m, o, "reviewer"); if (d) raws.push(d); else why = "agrees"; }
    }
    if (p.kind === "leftover") {
      if (!p.other) { why = "says_too_little"; continue; }
      for (const o of others) {
        // What the plan names is meant to be there.
        if (asked.some((x) => named(o, x.name) || [x.words, ...x.promises].some((t) => o.names.some((n) => ` ${flat(t)} `.includes(` ${flat(n)} `))))) { why = "asked_for"; continue; }
        const same = sharedItems(s, o);
        if (same.length) raws.push(raw(a, r, "leftover", flat(nameOf(o)), w.leftover(nameOf(o), a.name, o.box.y > s.box.y, same.slice(0, 3).map((x) => cut(x, 40)), same.length), o.box, "reviewer"));
      }
    }
  }
  const [finding] = merge(raws, sizes);
  if (!finding) return { why };
  return have.some((f) => f.id === finding.id) ? { why: "already_found" } : { finding };
}
