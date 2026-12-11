// PLA-I102-2 (PLA-IDEA46): «No cuadra» and «Supuestos» as data (ui/src/lib/ficha-cuadra.ts) and the two tabs rendered
// with react-dom/server. No database. Clicks and measures run in the real-browser pass.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

(globalThis as { React?: unknown }).React = React;
type Json = Record<string, any>;
const load = async (p: string) => (await import(new URL(`../ui/src/${p}`, import.meta.url).href)) as Record<string, any>;
const cuadra = await load("lib/ficha-cuadra.ts");
const tabs = await load("components/corriente/ficha-mesa-cuadra.tsx");
const mesa = await load("lib/ficha-mesa.ts");
const h = React.createElement;

const ans = (stop: string, by: string, answer: string) => ({ stop, by, answer, at: "2026-12-10T08:00:00.000Z" });
// The real failure: the Idea assumed 10 s on by default, Research and Design chose off, the Plan went back to 10 s.
const TIMER = (over: Json = {}) => ({
  id: "d1",
  n: 1,
  question: "¿El reloj viene encendido?",
  by: "product-owner",
  importance: "high",
  evidence: "low",
  answers: [ans("entendido", "product-owner", "10 s por defecto"), ans("investigacion", "research", "Sin límite"), ans("diseno", "artist", "sin límite."), ans("plan", "product-owner", "10 s por defecto")],
  owner: null,
  ...over,
});
const AGREE = { id: "d2", n: 2, question: "¿Solo en el juego en grupo?", by: "product-owner", importance: "low", evidence: "high", answers: [ans("entendido", "product-owner", "Sí"), ans("investigacion", "research", "sí"), ans("plan", "product-owner", "SÍ!")], owner: null };

test("I102-2: the 10 s case disagrees; case, accents, spaces and punctuation do not count", () => {
  const off = cuadra.disagreements({ assumptions: [TIMER(), AGREE] });
  assert.equal(off.length, 1, "«Sí», «sí» and «SÍ!» agree");
  assert.equal(off[0].id, "d1");
  assert.deepEqual(off[0].choices, ["10 s por defecto", "Sin límite"], "one choice per distinct answer, as first written");
  assert.deepEqual(off[0].answers.map((a: Json) => a.stop), ["entendido", "investigacion", "diseno", "plan"]);
  assert.equal(cuadra.norm("  Sin  LÍMITE. "), "sin limite");
  assert.equal(cuadra.cuadraLine({ assumptions: [TIMER(), AGREE] }), "Una cosa no cuadra todavía: «¿El reloj viene encendido?». Puedes construirla igual: Taller seguirá el plan.");
  assert.match(cuadra.cuadraLine({ assumptions: [TIMER(), { ...TIMER(), id: "q1" }] }), /^2 cosas no cuadran/);
  assert.equal(cuadra.cuadraLine({ assumptions: [AGREE] }), null);
  assert.equal(cuadra.cuadraLine({}), null);
});

test("I102-2: each stop's latest answer counts; once the docs agree it clears, his pick alone does not", () => {
  // A stop that answered twice: only its latest answer counts.
  const twice = TIMER({ answers: [...TIMER().answers, ans("investigacion", "research", "10 s por defecto"), ans("diseno", "artist", "10 s por defecto")] });
  assert.deepEqual(cuadra.latestPerStop(twice).map((a: Json) => a.answer), ["10 s por defecto", "10 s por defecto", "10 s por defecto", "10 s por defecto"]);
  assert.deepEqual(cuadra.disagreements({ assumptions: [twice] }), [], "fixed: not listed, so the badge clears");
  const picked = TIMER({ owner: { answer: "Sin límite", at: "2026-12-10T09:00:00.000Z" } });
  const off = cuadra.disagreements({ assumptions: [picked] });
  assert.equal(off.length, 1, "his pick is not a fix: the PO still has to fix the docs");
  assert.deepEqual(off[0].owner, { answer: "Sin límite", at: "2026-12-10T09:00:00.000Z" });
  assert.equal(cuadra.currentAnswer(picked), "Sin límite");
  assert.equal(cuadra.currentAnswer(TIMER()), "10 s por defecto", "else the latest stop's");
  assert.equal(cuadra.supuestosCount({ assumptions: [TIMER(), AGREE] }), 2);
  assert.equal(cuadra.supuestosCount({ assumptions: [] }), null);
});

test("I102-2: the map puts evidence across and importance up; unknown sits in the middle", () => {
  const unknown = { ...AGREE, id: "q9", n: null, question: "¿Cinco segundos alcanzan para pensar una respuesta?", importance: null, evidence: null };
  const pts = cuadra.mapOf({ assumptions: [TIMER(), AGREE, unknown] });
  const [hot, calm, mid] = pts;
  assert.deepEqual([hot.x, hot.y, hot.hot, hot.left], [0.75, 0.25, true, true], "matters a lot, no evidence: top right, «Revisa primero»");
  assert.deepEqual([calm.x, calm.y, calm.hot, calm.left], [0.25, 0.75, false, false], "evidence and matters little: bottom left");
  assert.deepEqual([mid.x, mid.y], [0.5, 0.5]);
  assert.equal(mid.label, "Cinco segundos alcanzan…");
  assert.equal(cuadra.shortLabel("¿El reloj viene encendido?"), "El reloj viene encendido");
  // Two in one spot are spread apart, inside the map.
  const two = cuadra.mapOf({ assumptions: [TIMER(), TIMER({ id: "d3", n: 3 })] });
  assert.notEqual(two[0].y, two[1].y);
  for (const p of two) assert.ok(p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1);
});

const props = (d: Json, acts: Json = {}) => ({ d: { key: "APP-IDEA7", status: "Open", promoted_to: null, decisions: [], ...d }, p: { slug: "app" }, acts: { busy: null, ...acts } });

test("I102-2: «No cuadra» shows each stop's answer and one «Quedarme con esta» per answer; after his pick, the line", () => {
  const calls: Json[] = [];
  const html = renderToStaticMarkup(h(tabs.NoCuadra, { props: props({ assumptions: [TIMER(), AGREE] }, { cuadra: (...a: unknown[]) => calls.push(a) }) }));
  assert.match(html, /¿El reloj viene encendido\?/);
  assert.doesNotMatch(html, /Solo en el juego en grupo/, "an assumption that adds up is not listed");
  for (const s of ["Entendido", "Investigación", "Diseño", "Plan"]) assert.match(html, new RegExp(`>${s}<`));
  assert.equal((html.match(/data-control="cuadra-quedarme"/g) ?? []).length, 2);
  assert.match(html, /aria-label="Quedarme con esta: Sin límite"/);
  const picked = renderToStaticMarkup(h(tabs.NoCuadra, { props: props({ assumptions: [TIMER({ owner: { answer: "Sin límite", at: "x" } })] }) }));
  assert.match(picked, /Elegiste «Sin límite»; el PO está corrigiendo los docs\./);
  assert.doesNotMatch(picked, /cuadra-quedarme/);
  assert.match(renderToStaticMarkup(h(tabs.NoCuadra, { props: props({ assumptions: [AGREE] }) })), /Todo cuadra/);
  // A built idea cannot be settled from here.
  assert.doesNotMatch(renderToStaticMarkup(h(tabs.NoCuadra, { props: props({ assumptions: [TIMER()], promoted_to: "APP-I9" }) })), /cuadra-quedarme/);
});

test("I102-2: «Supuestos» draws a point per assumption, opens the top-right one, «Cambiar» for a decision, «Pídele pruebas» asks Research", () => {
  const d = { assumptions: [AGREE, TIMER()], decisions: [{ n: 1, question: "¿El reloj viene encendido?", options: ["10 s por defecto", "Sin límite"], recommended: 0, why: "x", state: "assumed", chosen: 0, at: null }] };
  const html = renderToStaticMarkup(h(tabs.Supuestos, { props: props(d) }));
  assert.equal((html.match(/data-control="supuesto-punto"/g) ?? []).length, 2);
  assert.match(html, /Revisa primero/);
  assert.match(html, /hay pruebas/);
  assert.match(html, /Lo supuso el PO\. Importa mucho y no tiene pruebas\./, "the hot point opens first");
  assert.match(html, /Hoy dice: «10 s por defecto»/);
  assert.match(html, /supuesto-cambiar/);
  assert.match(html, /supuesto-pruebas/);
  assert.match(html, /<button[^>]*aria-pressed="true"[^>]*title="¿El reloj viene encendido\?"/);
  // An assumption of a later stage that is no decision has no «Cambiar».
  const own = renderToStaticMarkup(h(tabs.Supuestos, { props: props({ assumptions: [{ ...AGREE, id: "q1", n: null, by: "research" }] }) }));
  assert.doesNotMatch(own, /supuesto-cambiar/);
  assert.match(own, /Lo supuso Research\./);
  assert.match(renderToStaticMarkup(h(tabs.Supuestos, { props: props({ assumptions: [] }) })), /no da nada por hecho/);
  // «Pídele pruebas» is one function: a question to Research about the idea (PLA-I102-4, «Investigar»).
  const asked: Json[] = [];
  tabs.pidelePruebas({ investigar: (...a: unknown[]) => asked.push(a) }, "app", "APP-IDEA7", TIMER());
  assert.deepEqual(asked, [["app", "APP-IDEA7", "Busca pruebas de este supuesto: «¿El reloj viene encendido?». Hoy la idea dice «10 s por defecto». Dime si se sostiene."]]);
});

test("I102-2: the desk's No cuadra tab counts the disagreements and leaves once the docs agree", () => {
  const tabsOf = (assumptions: Json[]) => mesa.toolsOf({ assumptions }, 0).map((t: Json) => [t.id, t.count, !!t.badge]);
  assert.deepEqual(tabsOf([TIMER(), TIMER({ id: "q2" }), AGREE]), [["supuestos", 3, false], ["investigar", null, false], ["opciones", null, false], ["nocuadra", 2, true]]);
  assert.deepEqual(tabsOf([AGREE]).map((x: Json[]) => x[0]), ["supuestos", "investigar", "opciones"]);
});
