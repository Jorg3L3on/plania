// PLA-I94-4 (PLA-IDEA44): the initiative ficha's stop pages. Their data as pure functions (lib/ficha-paradas.ts): what
// each page shows from the idea's docs and the initiative; the «Se hizo» and «Recomendó» tags, «Cambió en el camino»
// and the decision controls only when they apply; the density that keeps a page from scrolling. Then each page
// rendered with react-dom/server. Fitting at 1440×800 and 1280×720 is measured in a real browser
// (.demo/pw/i94-4-paradas.mts).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";

(globalThis as { React?: unknown }).React = React;
type Json = Record<string, any>;
const load = async (p: string) => (await import(new URL(`../ui/src/${p}`, import.meta.url).href)) as Record<string, any>;
const L = await load("lib/ficha-paradas.ts");
const riel = await load("lib/ficha-riel.ts");
const pages = await load("components/corriente/ficha-paradas.tsx");
const h = React.createElement;

const STOPS = ["buzon", "entendido", "investigacion", "diseno", "plan", "lista"];
const T0 = Date.parse("2026-12-07T08:24:00Z");
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();
const MIN = [0, 3, 5, 8, 12, 23];
const BY = ["owner", "product-owner", "research", "artist", "product-owner", "product-owner"];
const stop = (s: string, i: number, over: Json = {}) => ({ stop: s, state: "done", by: BY[i], at: at(MIN[i]!), delivered: s !== "lista", doc: i > 0 && i < 5 ? { id: `doc-${s}`, title: ["Idea", "Research", "Design", "Plan"][i - 1], version: i === 4 ? 4 : 1, markdown: "" } : null, seen: true, answer: null, data: null, ...over });
const st = (n: number, etapa: string | null, status = "In progress", pr: number | null = null) => ({ key: `APP-I9-${n}`, title: `Paso número ${n}`, status, phase: n, etapa, pr: pr ? { number: pr, state: etapa === "te_toca" ? "open" : "merged", url: "u" } : null });
const tiempo = (keys: string[]) => ({
  start: at(28),
  end: null,
  ms: 108 * 60_000,
  before_ms: 23 * 60_000,
  open: true,
  totals: { construye: 64 * 60_000, rehace: 8 * 60_000, fotos: 0, verifica: 22 * 60_000, dueno: 10 * 60_000, detenido: 4 * 60_000 },
  steps: keys.map((k, i) => ({ key: k, title: "", start: i < 2 ? at(28 + i * 50) : null, end: null, ms: i < 2 ? 50 * 60_000 : 0, totals: i < 2 ? { construye: 40 * 60_000, rehace: 0, fotos: 0, verifica: 8 * 60_000, dueno: 2 * 60_000, detenido: 0 } : { construye: 0, rehace: 0, fotos: 0, verifica: 0, dueno: 0, detenido: 0 } })),
});
const detail = (steps: Json[] = [st(1, "hecho", "Done", 301), st(2, "te_toca", "In review", 306), st(3, "despues", "Backlog"), st(4, "despues", "Backlog")], over: Json = {}): Json => ({
  key: "APP-IDEA33",
  kind: "initiative",
  title: "Quiniela de premios",
  summary: "Quiniela de premios",
  text: "Crear la quiniela para los premios, las nominaciones ya son públicas",
  short: "Quiniela",
  stop: "lista",
  state: "quieta",
  who: "product-owner",
  status: "Open",
  stage: "ready",
  promoted_to: "APP-I9",
  pedido: true,
  images: 0,
  pictures: [],
  understood: null,
  understood_text: "Entendí: quieres abrir la quiniela de premios para que cada grupo vote antes de la ceremonia.",
  ficha: { problema: "Solo existe una ceremonia.", tamano: "M.", solucion: null, riesgos: "Que un nominado esté mal escrito.", fuera: null },
  ficha_po: { problema: "Solo existe una ceremonia.", tamano: null, solucion: null, riesgos: null, fuera: null },
  research: { recommendation: "La **opción 2**.", options: [1, 2, 3, 4].map((n) => ({ n, title: `Opción de prueba ${n}`, text: `Texto ${n}` })), unknown: ["Si la hora de cierre está fijada"], recommended: 2, learned: ["Nominaciones oficiales", "28 categorías"] },
  plan_steps: steps.map((s) => s.title),
  plan: { steps: steps.map((s, i) => ({ title: s.title, done_when: `Listo ${i + 1}`, try_it: "x", work_type: "ui", files: ["src/a.ts"] })), risks: ["Que un nominado esté mal escrito"], size: "M" },
  decisions: [],
  frames: [],
  stops: STOPS.map((s, i) => stop(s, i)),
  trail: [
    { at: at(0), who: "owner", kind: "pedido", text: "x" },
    { at: at(23), who: "owner", kind: "construir", text: "Constrúyelo" },
  ],
  gist: {},
  built: { key: "APP-I9", title: "Quiniela", status: "Active", version: 1, done: 1, total: steps.length, can_close: false, steps, prs: [], published_at: null, evidence: [], tiempo: tiempo(steps.map((s) => s.key)), deploy: null, due_on: null },
  ...over,
});
const fmt = (iso: string) => new Date(iso).toISOString().slice(11, 16);
const withStop = (d: Json, id: string, over: Json) => ({ ...d, stops: d.stops.map((s: Json) => (s.stop === id ? { ...s, ...over } : s)) });

const render = (d: Json, page: string, compact = false, extra: Json = {}) => {
  const r = riel.rielOf(d, fmt);
  const props = {
    p: { slug: "app" },
    d,
    riel: r,
    page,
    go: () => undefined,
    hint: {},
    acts: { busy: null, decision: () => undefined },
    decisions: [],
    links: { doc: (id: string) => `/doc/${id}`, paso: (k: string) => `/paso/${k}`, entrega: () => "", pedir: "" },
    now: T0 + 3 * 3600_000,
    timeZone: "UTC",
    compact,
    fmt,
    head: (title: string, x: Json = {}) => h("div", { className: "head", "data-eye": x.eye ?? "", "data-chip": x.chip?.text ?? "" }, title, x.doc ?? null),
    legacy: { delivery: null, ahora: null, trail: null },
    ...extra,
  };
  return renderToStaticMarkup(h(MemoryRouter, null, h(pages.ParadaPage, props)));
};

// ---- (1) each page shows its content from the idea's docs and the initiative's data

test("I94-4: the eyebrow says the stop, who delivered it, when and how long since the stop before", () => {
  const d = detail();
  assert.equal(L.stopEye(d, "entendido", fmt), "Entendido · el PO entregó · 08:27 · 3 min");
  assert.equal(L.stopEye(d, "investigacion", fmt), "Investigación · Research entregó · 08:29 · 2 min");
  assert.equal(L.stopEye(d, "buzon", fmt), "Buzón · tú lo pediste · 08:24");
  assert.equal(L.stopEye(d, "plan", fmt, "versión 4"), "Plan · el PO entregó · 08:36 · 4 min · versión 4");
  // Records written together (a seeded idea) give no «0 s».
  const same = { ...d, stops: d.stops.map((s: Json) => ({ ...s, at: at(0) })) };
  assert.equal(L.stopEye(same, "diseno", fmt), "Diseño · Artist entregó · 08:24");
});

test("I94-4: Buzón shows his words, who asked, the images, what the PO understood and what happened next", () => {
  const d = detail();
  const v = L.buzonView(d, "08:47");
  assert.equal(v.quote, d.text);
  assert.deepEqual(v.chips.map((c: Json) => c.text), ["Desde Pedir", "Sin imágenes", "El PO lo leyó en 3 min"]);
  assert.equal(v.understood, "quieres abrir la quiniela de premios para que cada grupo vote antes de la ceremonia.");
  assert.equal(v.after, "En 12 min pasó por Entendido, Investigación, Diseño y Plan. A las 08:47 dijiste «Constrúyelo». Hoy es APP-I9, con 4 pasos.");
  // An agent's idea with two pictures.
  const agent = L.buzonView({ ...d, pedido: false, who: "research", pictures: [{ id: "1" }, { id: "2" }] }, null);
  assert.deepEqual(agent.chips.slice(0, 2).map((c: Json) => c.text), ["Lo propuso Research", "2 imágenes"]);
  assert.equal(agent.ini, "R");
  const html = render(d, "buzon");
  assert.match(html, /data-parada="buzon"/);
  assert.match(html, /«Crear la quiniela para los premios/);
  assert.match(html, /Lo que el PO entendió[\s\S]*Lo que pasó después/);
});

test("I94-4: Entendido shows Problema, Para quién, Por qué ahora from the idea's data, else the PO's problem", () => {
  const d = withStop(detail(), "entendido", { data: { problem: "Solo hay **una** ceremonia", who: "Quienes ya juegan", why_now: "Las nominaciones son públicas" } });
  assert.deepEqual(L.entendidoCells(d).map((c: Json) => [c.label, c.text]), [["Problema", "Solo hay una ceremonia"], ["Para quién", "Quienes ya juegan"], ["Por qué ahora", "Las nominaciones son públicas"]]);
  assert.deepEqual(L.entendidoCells(detail()).map((c: Json) => c.key), ["problem"]);
  const html = render(d, "entendido");
  assert.match(html, /data-cell="problem"[\s\S]*data-cell="who"[\s\S]*data-cell="why"/);
  assert.match(html, /data-eye="Entendido · el PO entregó · 08:27 · 3 min"/);
  assert.match(html, /href="\/doc\/doc-entendido"[^>]*>Doc «Idea» ›/);
});

test("I94-4: Investigación shows what it learned, what is unknown and the options; the title names the recommendation", () => {
  const v = L.researchView(detail(), false);
  assert.equal(v.title, "4 opciones; recomendó opción de prueba 2");
  assert.deepEqual(v.learned, ["Nominaciones oficiales", "28 categorías"]);
  assert.deepEqual(v.unknown, ["Si la hora de cierre está fijada"]);
  // More than fits goes to the doc: five lessons at 1440, four at 1280; three unknowns.
  const many = { ...detail(), research: { ...detail().research, learned: ["a", "b", "c", "d", "e", "f", "g"], unknown: ["1", "2", "3", "4"] } };
  assert.deepEqual([L.researchView(many, false).learnedMore, L.researchView(many, true).learnedMore, L.researchView(many, true).unknownMore], [2, 3, 1]);
  const html = render(detail(), "investigacion");
  assert.match(html, /Lo que aprendió[\s\S]*Lo que todavía no se sabe[\s\S]*data-option="1"/);
  // Nothing at all: one line, no empty boxes.
  const none = render({ ...detail(), research: { recommendation: null, options: [], unknown: [], learned: [] } }, "investigacion");
  assert.match(none, /data-parada-vacia[^>]*>Research no dejó opciones/);
  assert.ok(!/fp-card/.test(none));
});

test("I94-4: Diseño shows the chosen approach and the frames, which open large", () => {
  const frames = Array.from({ length: 3 }, (_, i) => ({ id: `f${i}`, frame: String(i + 1), name: `Marco ${i + 1}`, group: null, hace: "Muestra", porque: null, url: `/f/${i}`, width: 480, height: 300 }));
  const d = withStop({ ...detail(), frames }, "diseno", { data: { approach: "Una sola quiniela con selector", scope: [], out_of_scope: [] } });
  assert.equal(L.approachOf(d), "Una sola quiniela con selector");
  // A design written by hand: its first paragraph that is not a heading.
  assert.equal(L.approachOf(withStop(detail(), "diseno", { doc: { id: "x", title: "Design", version: 1, markdown: "## Enfoque\n\nElegida **A**: una sola boleta.\n\n- uno" } })), "Elegida A: una sola boleta.");
  const html = render(d, "diseno");
  assert.match(html, /Elegida: Una sola quiniela con selector/);
  assert.equal((html.match(/data-control="ficha-marco"/g) ?? []).length, 3);
  assert.match(html, /src="\/f\/0"/);
  assert.match(html, /Toca un marco para verlo grande/);
  assert.match(html, /3 marcos de Artist/);
});

test("I94-4: the frames take two rows at most; more end in a «+N más» tile", () => {
  assert.deepEqual(L.framesLayout(4, false), { cols: 6, shown: 4, more: 0, hint: true, rows: 1 });
  assert.deepEqual(L.framesLayout(11, false), { cols: 6, shown: 11, more: 0, hint: true, rows: 2 });
  assert.deepEqual(L.framesLayout(12, false), { cols: 6, shown: 12, more: 0, hint: false, rows: 2 });
  assert.deepEqual(L.framesLayout(14, false), { cols: 6, shown: 11, more: 3, hint: false, rows: 2 });
  assert.deepEqual(L.framesLayout(14, true), { cols: 5, shown: 9, more: 5, hint: false, rows: 2 });
  assert.deepEqual(L.framesLayout(0, true).shown, 0);
});

test("I94-4: Plan shows the steps with «Listo cuando», their state, the risks, the size and whether it migrates", () => {
  const d = detail();
  const v = L.planView(d, false);
  assert.equal(v.title, "4 pasos, tamaño M");
  assert.deepEqual(v.steps.map((s: Json) => [s.n, s.done, s.chip?.text]), [[1, "Listo 1", "Aceptado"], [2, "Listo 2", "Te espera"], [3, "Listo 3", "Por hacer"], [4, "Listo 4", "Por hacer"]]);
  assert.deepEqual(v.risks, ["Que un nominado esté mal escrito"]);
  assert.equal(v.size, "M · 4 pasos");
  assert.equal(v.migration, "No prevista");
  const html = render(d, "plan");
  assert.match(html, /data-eye="Plan · el PO entregó · 08:36 · 4 min · versión 4"/);
  assert.match(html, /Listo cuando:<\/span> Listo 2/);
  assert.match(html, /Riesgos[\s\S]*Tamaño[\s\S]*M · 4 pasos[\s\S]*Migración[\s\S]*No prevista/);
  // A plan written by hand: the titles only, the ficha's risks and size.
  const hand = L.planView({ ...d, plan: null }, false);
  assert.deepEqual([hand.steps[0].done, hand.risks, hand.size, hand.migration], [null, ["Que un nominado esté mal escrito."], "M · 4 pasos", "No se sabe"]);
});

test("I94-4: a plan migrates when a step's files are under a migrations folder, in any stack", () => {
  const plan = (files: string[][]) => ({ plan: { steps: files.map((f) => ({ title: "x", done_when: "", try_it: "", work_type: "", files: f })), risks: [], size: null } });
  assert.deepEqual(L.migrationOf(plan([["src/a.ts"], ["drizzle/migrations/0099_x.sql"]])), { kind: "yes", steps: [2] });
  assert.deepEqual(L.migrationOf(plan([["prisma/migrations/2026/migration.sql"], ["db/migrate/1_x.rb"]])), { kind: "yes", steps: [1, 2] });
  assert.deepEqual(L.migrationOf(plan([["src/migrations.ts"], ["ui/x.tsx"]])), { kind: "no" });
  assert.deepEqual(L.migrationOf(plan([[], []])), { kind: "unknown" });
  assert.deepEqual(L.migrationOf({ plan: null }), { kind: "unknown" });
});

test("I94-4: Lista shows his yes with its time and three numbers", () => {
  const d = { ...detail(), decisions: [{ n: 1 }, { n: 2 }] };
  const r = riel.rielOf(d, fmt);
  const v = L.listaView(d, r);
  assert.equal(v.yes, "Dijiste «Constrúyelo» 08:47");
  assert.equal(v.line, "Subió al tablero como APP-I9 con 4 pasos.");
  assert.deepEqual(v.stats.map((s: Json) => [s.label, s.value]), [["Pasos", "4"], ["De la idea a tu sí", "23 min"], ["Tus decisiones", "2"]]);
  // No «Constrúyelo» on record and no decisions: his yes without a time and only the numbers it has.
  const bare = L.listaView({ ...d, decisions: [] }, { construyelo: null, caminoTime: null });
  assert.deepEqual([v.title, bare.title, bare.yes], ["Lista para construir", "Lista para construir", "Le diste el sí para construirla"]);
  assert.deepEqual(bare.stats.map((s: Json) => s.label), ["Pasos"]);
  assert.match(render(d, "lista"), /Dijiste «Constrúyelo» 08:47[\s\S]*De la idea a tu sí/);
});

test("I94-4: Construcción: a card per step with its icon, «Listo cuando», where its time went and its PR", () => {
  const d = detail();
  const v = L.obraView(d, false);
  assert.equal(v.title, "El paso 2 te espera");
  assert.equal(v.chip.text, "Te espera");
  assert.equal(v.eye, "Construcción · 1 de 4 · 1 h 48 hasta ahora");
  assert.deepEqual(v.cards.map((c: Json) => [c.icon, c.chip.text, c.done, c.time, c.pr]), [
    ["ok", "Aceptado", "Listo 1", "50 min", "PR #301 · fusionado"],
    ["you", "Te espera", "Listo 2", "50 min", "PR #306 · abierto"],
    ["todo", "Por hacer", "Listo 3", "aún no empieza", "Sin PR todavía"],
    ["todo", "Por hacer", "Listo 4", "aún no empieza", "Sin PR todavía"],
  ]);
  assert.deepEqual(v.cards[0].bars.map((b: Json) => b.tramo), ["construye", "verifica", "dueno"]);
  assert.equal(v.legend, "Taller 1 h 04 · rehecho 8 min · Plania 22 min · tú 10 min · nadie 4 min");
  const html = render(d, "construccion");
  assert.match(html, /data-step="APP-I9-2" data-icon="you"[\s\S]*?<i class="fi-core">/);
  assert.match(html, /Dónde se fue el tiempo/);
  // Building: Taller's step leads; nothing started: «Aún no empieza».
  assert.equal(L.obraView(detail([st(1, "hecho", "Done"), st(2, "construyendo")]), false).title, "Taller construye el paso 2");
  assert.equal(L.obraView(detail([st(1, "despues", "Backlog")], { built: { ...detail().built, steps: [st(1, "despues", "Backlog")], tiempo: undefined } }), false).title, "Aún no empieza");
});

test("I94-4: Construcción gets denser with more steps so the page never scrolls", () => {
  assert.deepEqual(L.obraLayout(4, false), { cols: 4, density: "full" });
  assert.deepEqual(L.obraLayout(8, true), { cols: 4, density: "full" });
  assert.deepEqual(L.obraLayout(9, false), { cols: 4, density: "mid" });
  assert.deepEqual(L.obraLayout(20, false), { cols: 5, density: "dense" });
  assert.deepEqual(L.obraLayout(20, true), { cols: 4, density: "dense" });
  assert.deepEqual([L.planLayout(4), L.planLayout(6), L.planLayout(9), L.planLayout(20), L.planLayout(30)], [{ cols: 1, clamp: 2 }, { cols: 1, clamp: 1 }, { cols: 2, clamp: 1 }, { cols: 3, clamp: 0 }, { cols: 4, clamp: 0 }]);
});

test("I94-4: Publicado shows what is left to publish, the deploy, when it went out and the due date", () => {
  const fmtDay = (ymd: string) => ymd.slice(5);
  const steps = [st(1, "publicado", "Released", 30), st(2, "integrado", "Merged", 31), st(3, "te_toca", "In review", 32), st(4, "despues", "Backlog")];
  const d = detail(steps, { built: { ...detail().built, steps, due_on: "2026-12-05" } });
  const v = L.pubView(d, fmt, fmtDay, "2026-12-07", false);
  assert.equal(v.title, "Falta publicar 3 pasos");
  assert.deepEqual(v.rows.map((r: Json) => [r.icon, r.text]), [["ok", "Publicado"], ["todo", "Aceptado; sale en la próxima publicación"], ["you", "Te espera"], ["todo", "Por hacer"]]);
  assert.deepEqual(v.due, { text: "Venció el 12-05", late: true });
  assert.equal(v.count, "1 de 4 publicados");
  // The deploy failed: accepted steps wait on it, amber.
  const failed = L.pubView({ built: { ...d.built, deploy: { state: "error" } } }, fmt, fmtDay, "2026-12-01", false);
  assert.deepEqual([failed.state, failed.title, failed.rows[1].icon, failed.rows[1].text, failed.due.late], ["failed", "La publicación falló", "you", "Aceptado; la publicación falló", false]);
  // Published: every row is, and a due date already past does not read late.
  const pub = L.pubView({ built: { ...d.built, published_at: at(300) } }, fmt, fmtDay, "2026-12-07", false);
  assert.deepEqual([pub.state, pub.title, pub.rows.every((r: Json) => r.icon === "ok"), pub.due.late], ["done", "Publicada", true, false]);
  assert.match(pub.line, /^Publicada 13:24\. Sus 4 pasos están en producción\.$/);
  // No due date: none shown; twenty steps: two columns at 1440, three at 1280.
  assert.equal(L.pubView(detail(), fmt, fmtDay, "2026-12-07", false).due, null);
  assert.deepEqual([L.listCols(20, 10), L.listCols(20, 8), L.listCols(9, 10)], [2, 3, 1]);
  const html = render(d, "publicado");
  assert.match(html, /data-publicado="waiting"/);
  assert.match(html, /data-control="ficha-publicado-paso" data-icon="ok"/);
});

test("I94-4: an initiative that never was an idea has Construcción and Publicado; a stop not delivered says so in one line", () => {
  const sola = detail(undefined, { stops: STOPS.map((s) => ({ stop: s, state: "todo", by: null, at: null, delivered: false, doc: null, seen: false, answer: null })), trail: [] });
  assert.match(render(sola, "construccion"), /data-parada="construccion"/);
  const empty = render(sola, "entendido");
  assert.match(empty, /data-parada-vacia[^>]*>Esta parada todavía no tiene entrega\./);
  assert.ok(!/fp-card/.test(empty));
});

// ---- (2) option tags, «Cambió en el camino» and the decision controls only when they apply

test("I94-4: «Recomendó» only on a named recommendation, «Se hizo» only on the option the work is known to follow", () => {
  const tags = (d: Json) => L.researchView(d, false).options.map((o: Json) => o.tags.map((t: Json) => t.label).join("+"));
  // Recommended by data; nothing says what was followed.
  assert.deepEqual(tags(detail()), ["", "Recomendó", "", ""]);
  // A recommendation in words only, and one that names no option.
  const words = (rec: string | null) => ({ ...detail(), research: { ...detail().research, recommended: null, recommendation: rec } });
  assert.deepEqual(tags(words("Recomiendo la opción 3, por tiempo")), ["", "", "Recomendó", ""]);
  assert.deepEqual(tags(words("Cualquiera sirve")), ["", "", "", ""]);
  // He picked option 1 on Investigación; he said yes to the recommendation; Diseño names option 4.
  assert.deepEqual(tags(withStop(detail(), "investigacion", { answer: { verdict: "opcion", option: 1, text: null, notes: [], at: at(6) } })), ["Se hizo", "Recomendó", "", ""]);
  assert.deepEqual(tags(withStop(detail(), "investigacion", { answer: { verdict: "ok", option: null, text: null, notes: [], at: at(6) } })), ["", "Se hizo+Recomendó", "", ""]);
  assert.deepEqual(tags(withStop(detail(), "diseno", { data: { approach: "Seguimos la opción 4: no hacerlo ahora" } })), ["", "Recomendó", "", "Se hizo"]);
  // An option number that does not exist tags nothing.
  assert.deepEqual(tags(withStop(detail(), "diseno", { data: { approach: "La opción 9" } })), ["", "Recomendó", "", ""]);
  const html = render(withStop(detail(), "investigacion", { answer: { verdict: "opcion", option: 1, text: null, notes: [], at: at(6) } }), "investigacion");
  assert.match(html, /class="fp-card fp-opt you" data-option="1" data-tags="Se hizo"/);
  assert.match(html, /class="fp-card fp-opt live" data-option="2" data-tags="Recomendó"/);
  assert.match(html, /class="fp-card fp-opt" data-option="3">/);
});

test("I94-4: «Cambió en el camino» only when the plan was written after a change the frames predate", () => {
  const d = detail();
  assert.equal(L.changedOnTheWay(d), null, "nothing changed");
  // He asked Diseño for changes before the plan: the plan carries them.
  const asked = withStop(d, "diseno", { answer: { verdict: "cambios", text: "que reactivar pida confirmación", option: null, notes: [], at: at(10) } });
  assert.deepEqual(L.changedOnTheWay(asked), { kind: "answer", text: "que reactivar pida confirmación" });
  assert.match(L.changedLine(L.changedOnTheWay(asked)), /^después de este diseño pediste cambios \(«que reactivar pida confirmación»\)\. El plan los incluye; los marcos no\.$/);
  // An «ok» on Diseño changes nothing; a change after the plan is not in it.
  assert.equal(L.changedOnTheWay(withStop(d, "diseno", { answer: { verdict: "ok", text: null, option: null, notes: [], at: at(10) } })), null);
  assert.equal(L.changedOnTheWay(withStop(d, "diseno", { answer: { verdict: "cambios", text: "x", option: null, notes: [], at: at(13) } })), null);
  // A decision he took between the design and the plan; one taken before the design is already in the frames.
  const q = (when: number, state = "decided") => ({ n: 1, question: "¿Qué categorías entran?", options: ["Solo las que encajan", "Todas con nominados"], recommended: 1, why: "", state, chosen: 2, at: at(when) });
  assert.deepEqual(L.changedOnTheWay({ ...d, decisions: [q(10)] }), { kind: "decision", question: "¿Qué categorías entran?", option: "Todas con nominados" });
  assert.equal(L.changedOnTheWay({ ...d, decisions: [q(4)] }), null);
  assert.equal(L.changedOnTheWay({ ...d, decisions: [q(10, "assumed")] }), null);
  // No plan yet: nothing to compare.
  assert.equal(L.changedOnTheWay(withStop({ ...d, decisions: [q(10)] }, "plan", { delivered: false, at: null })), null);
  // On the page: the note shows with a change, not without.
  assert.match(render(asked, "diseno"), /data-cambio="answer"[\s\S]*Cambió en el camino:/);
  assert.ok(!/data-cambio/.test(render(d, "diseno")));
});

test("I94-4: the decisions show only when there are some, read only once it is built, changeable on an open idea", () => {
  const dec = [
    { n: 1, question: "¿Una o dos quinielas?", options: ["Una sola", "Dos"], recommended: 1, why: "Más simple", state: "assumed", chosen: 1, at: null },
    { n: 2, question: "¿Cuándo se publica?", options: ["Al revisarla", "En una fecha fija"], recommended: 1, why: "", state: "decided", chosen: 2, at: at(4) },
  ];
  assert.equal(L.decisionsMode(detail()), "none");
  assert.equal(L.decisionsMode({ ...detail(), decisions: dec }), "read");
  assert.equal(L.decisionsMode({ ...detail(), decisions: dec, promoted_to: null, kind: "idea", built: null }), "edit");
  assert.equal(L.decisionsMode({ ...detail(), decisions: dec, promoted_to: null, kind: "idea", built: null, status: "Done" }), "read");
  assert.deepEqual([L.decisionsLayout(3), L.decisionsLayout(4)], ["rows", "grid"]);
  // Built: the chosen option is marked, every control disabled, no send form.
  const read = render({ ...detail(), decisions: dec }, "entendido");
  assert.match(read, /Tus 2 decisiones[\s\S]*aquí solo se leen/);
  assert.match(read, /role="radio" aria-checked="true" class="fp-seg-b on" disabled=""[^>]*data-option="1">Una sola/);
  assert.match(read, /aria-checked="true" class="fp-seg-b on" disabled=""[^>]*data-option="2">En una fecha fija/);
  assert.ok(!/idea-decision-cambiar/.test(read));
  // No decisions: no section at all.
  assert.ok(!/data-decisiones/.test(render(detail(), "entendido")));
  // An open idea (as the old ficha allows): the controls are live.
  const open = render({ ...detail(), decisions: dec, promoted_to: null, kind: "idea", built: { ...detail().built } }, "entendido");
  assert.match(open, /data-modo="read"/, "a built initiative stays read only even if its idea row is still open");
});

test("I94-4: an open idea's decision sends back with his note through the same act as the old ficha", () => {
  // The control is the same flow as Decisiones (decisiones.tsx): decisionWords says what a change does.
  const sent: Json[] = [];
  const dec = [{ n: 1, question: "¿Una o dos?", options: ["Una", "Dos"], recommended: 1, why: "", state: "assumed", chosen: 1, at: null }];
  const d = { ...detail(), decisions: dec, promoted_to: null, kind: "idea", built: null };
  assert.equal(L.decisionsMode(d), "edit");
  const html = render(d, "entendido", false, { acts: { busy: null, decision: (...a: unknown[]) => sent.push(a as Json) } });
  assert.match(html, /data-modo="edit"/);
  assert.match(html, /Tocar otra opción la regresa al PO con tu nota/);
  assert.match(html, /role="radio" aria-checked="true" class="fp-seg-b on"[^>]*data-option="1">Una/);
  assert.match(html, /role="radio" aria-checked="false" class="fp-seg-b"[^>]*data-option="2">Dos/);
});

// ---- text and style rules

test("I94-4: plain() turns an agent's markdown into one line for a clamped card", () => {
  assert.equal(L.plain("## Título\n\nUn **paso** con `código` y [enlace](http://x).\n- uno"), "Título Un paso con código y enlace. uno");
  assert.equal(L.plain(null), "");
});

test("I94-4: the stop pages' styles are class-only and start with .fp- or .fi", () => {
  const css = readFileSync(new URL("../ui/src/ficha-paradas.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const selectors = [...css.matchAll(/(^|\})\s*([^{}@]+)\{/g)].map((m) => m[2]!.trim()).filter((s) => s && !/^(from|to|\d)/.test(s));
  assert.ok(selectors.length > 50);
  for (const sel of selectors.flatMap((s) => s.split(",").map((x) => x.trim()))) assert.match(sel, /^\.(fp-|fi\b|fi-)/, sel);
  assert.ok(!/(^|[\s,>])(span|b|i|li|img|button)\s*[{,]/m.test(css), "no bare element rule");
});
