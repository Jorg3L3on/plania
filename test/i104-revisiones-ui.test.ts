// PLA-I104: Equipo › Revisiones on the screen, rendered with react-dom/server and the pure address model. The clicks
// and measures at 1440x800 and 390 wide run in the real-browser pass and are recorded as Plania results.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as { React?: unknown }).React = React;
const load = async (p: string) => (await import(new URL(`../ui/src/${p}`, import.meta.url).href)) as Record<string, any>;
const lib = await load("lib/corriente.ts");
const rev = await load("components/corriente/revisiones.tsx");
const eq = await load("components/corriente/equipo.tsx");
const { REVISIONES_WORDS } = await load("lib/revisiones-words.ts");
const h = React.createElement;
const html = (el: React.ReactElement) => renderToStaticMarkup(h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, { initialEntries: ["/ceo"] }, el)));
const links = { check: (id: string) => `/ceo?p=tienda&ver=revisiones:${id}`, home: "/ceo?p=tienda&ver=revisiones", lessons: "/ceo?p=tienda&t=equipo" };
const css = readFileSync(new URL("../ui/src/revisiones.css", import.meta.url), "utf8");
const index = readFileSync(new URL("../ui/src/index.css", import.meta.url), "utf8");

export const sampleCheck = (over: Record<string, unknown> = {}) => ({
  id: "11111111-1111-4111-8111-111111111111",
  name: "Fechas con zona horaria",
  what: "Que toda fecha que se guarda lleve su zona horaria",
  runs_on: "plania_step",
  command: "node scripts/fechas.mjs",
  test_file: null,
  message: "Guarda la fecha con su zona horaria.",
  state: "active",
  timeout_s: 300,
  lesson: null,
  seat: "taller",
  task_key: null,
  off_reason: null,
  fix: null,
  postponed: false,
  counts: { caught: 0, passed: 0, not_useful: 0, caught_month: 0 },
  last: [],
  created_at: "2026-12-11T10:00:00.000Z",
  approved_at: "2026-12-11T10:00:00.000Z",
  ...over,
});

test("I104-1: Revisiones has its address inside Equipo, with a check open or none", () => {
  assert.deepEqual(lib.verOf("revisiones"), { kind: "revisiones", check: null });
  assert.deepEqual(lib.verOf("revisiones:abc"), { kind: "revisiones", check: "abc" });
  assert.equal(lib.verParam({ kind: "revisiones", check: null }), "revisiones");
  assert.equal(lib.verParam({ kind: "revisiones", check: "abc" }), "revisiones:abc");
  assert.equal(lib.tabOfVer({ kind: "revisiones", check: null }), "equipo");
  assert.ok(lib.isBuilt({ slug: "tienda", ver: { kind: "revisiones", check: null } }));
});

test("I104-1: Equipo's places put Revisiones after Equipos and before Motores", () => {
  const out = html(h(eq.EquipoNav, { links: { equipo: "/e", motor: "/m", store: "/s", teams: "/t", checks: "/r" }, at: "checks" }));
  const order = [...out.matchAll(/data-control="lugar-([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(order, ["organigrama", "habilidades", "equipos", "revisiones", "motores"]);
  assert.match(out, /aria-current="page"[^>]*data-control="lugar-revisiones"[^>]*>Revisiones</);
});

test("I104-1 #3: the empty, loading and error states say it in plain Spanish", () => {
  const w = REVISIONES_WORDS.es;
  const empty = html(h(rev.RevisionesBody, { checks: [], open: null, links }));
  assert.match(empty, /data-rev-state="empty"/);
  assert.ok(empty.includes(w.emptyTitle) && empty.includes("Todavía no hay revisiones."));
  assert.match(empty, /lección que se repite/);
  assert.match(empty, /data-control="ver-lecciones" href="\/ceo\?p=tienda&amp;t=equipo"/);
  const loading = html(h(rev.RevisionesLoading));
  assert.match(loading, /aria-busy="true"/);
  assert.match(loading, /role="status">Leyendo las revisiones…</);
  const err = html(h(rev.RevisionesError, { onRetry: () => {} }));
  assert.match(err, /role="alert"/);
  assert.ok(err.includes("No se pudieron leer las revisiones.") && err.includes("Reintentar"));
  // No ticket keys, branch names or the word sandbox in what the owner reads.
  for (const s of [empty, loading, err]) assert.doesNotMatch(s.replace(/<[^>]+>/g, " "), /PLA-|sandbox|jl\//i);
  // The page itself starts loading.
  const page = html(h(rev.RevisionesPage, { p: { slug: "tienda", title: "Tienda", team: [] }, open: null, nav: null, links }));
  assert.match(page, /Revisiones de Tienda/);
  assert.match(page, /data-rev-state="loading"/);
});

test("I104-1: a project with checks lists them with state and place", () => {
  const out = html(h(rev.RevisionesBody, { checks: [sampleCheck(), sampleCheck({ id: "22222222-2222-4222-8222-222222222222", name: "Foto del carrito", runs_on: "photo", state: "off" })], open: "22222222-2222-4222-8222-222222222222", links }));
  assert.match(out, /Fechas con zona horaria/);
  assert.match(out, /Activa · Plania, en cada paso/);
  assert.match(out, /Apagada · Foto de la pantalla/);
  assert.match(out, /class="rev-chk sel"/);
});

test("I104-1: the CSS is reached from index.css and draws no left accent stripe", () => {
  assert.match(index, /@import "\.\/revisiones\.css";/);
  assert.doesNotMatch(css, /border-left\s*:/);
});

// ---- PLA-I104-2: a lesson's history tells the owner's corrections and QA's send-backs apart
const { historyLine, pastLine, suggestedLine } = await import("../ui/src/lib/oficio-lessons.js");

test("I104-2 #3: the lesson history shows owner and QA corrections apart, in plain Spanish", () => {
  const qa = { id: "1", task_key: "TND-07", task_title: "Envío gratis", words: "El resumen muestra 99.9.", source: "qa" as const, at: "2026-12-03T10:00:00Z" };
  const own = { ...qa, id: "2", task_title: "Cupones", source: "owner" as const };
  assert.equal(pastLine(qa, "3 dic", "es"), "3 dic · Envío gratis · QA lo devolvió");
  assert.equal(pastLine(own, "26 nov", "es"), "26 nov · Cupones · pediste cambios");
  assert.equal(pastLine({ ...own, task_title: null }, "26 nov", "es"), "26 nov · pediste cambios");
  assert.equal(suggestedLine(qa, "es"), "QA devolvió «Envío gratis». ¿Es lo mismo que dice esta lección?");
  assert.equal(suggestedLine({ ...qa, task_title: null }, "es"), "QA lo devolvió. ¿Es lo mismo que dice esta lección?");
  assert.equal(historyLine({ at: "", kind: "lesson_repeat_qa", what: "Precios con dos decimales.", by: "plania" }, "es"), "QA devolvió algo que ya decía «Precios con dos decimales».");
  // No ticket key reaches the owner in the new lines.
  for (const line of [pastLine(qa, "3 dic", "es"), suggestedLine(qa, "es")]) assert.doesNotMatch(line, /TND-07/);
});

// ---- PLA-I104-3: «Volverla revisión» and the proposal card (frame A2)
const revLib = await load("lib/revisiones.ts");

test("I104-3 #1: only a flagged lesson with no check offers «Volverla revisión»", () => {
  const offer = revLib.lessonCheckOffer;
  assert.deepEqual(offer({ repeats: { flagged: false } }), { kind: "none" });
  assert.deepEqual(offer({ repeats: { flagged: true } }), { kind: "ask" });
  assert.deepEqual(offer({ repeats: { flagged: true }, check_asked: true }), { kind: "asked" });
  assert.deepEqual(offer({ repeats: { flagged: true }, check: { id: "c1", state: "proposed", name: "Precios" } }), { kind: "proposal", id: "c1" });
  assert.deepEqual(offer({ repeats: { flagged: true }, check: { id: "c1", state: "active", name: "Precios" } }), { kind: "check", id: "c1", name: "Precios" });
  const w = REVISIONES_WORDS.es;
  assert.equal(w.toCheck, "Volverla revisión");
  assert.equal(revLib.askError("AGENT_NOT_FOUND", "es"), "Este proyecto no tiene PO que la escriba. Súmalo en Equipo.");
  assert.match(revLib.checkError("REVIEW_CHECK_INVALID", "command", "es"), /una sola línea/);
  assert.equal(revLib.checkError("OTRO", "", "es"), "No se pudo (OTRO).");
});

test("I104-3 #4: the proposal card says what it checks, where it runs, the message, what approving does and why, with its four decisions", () => {
  const c = sampleCheck({ state: "proposed", runs_on: "product_test", command: null, name: "Ningún precio sin dos decimales", what: "Que todo precio pase por el mismo formato.", message: "Hay un precio sin formato.\nUsa formatoPrecio(valor).", why: "Corregiste lo mismo dos veces y QA una más.", lesson: { id: "l1", text: "Los precios llevan dos decimales.", state: "active" }, seat_role: "taller", approved_at: null });
  const out = html(h(rev.RevisionesBody, { checks: [c], open: c.id, links, project: "Tienda", slug: "tienda" }));
  for (const text of ["Propuesta de revisión · de tu PO", "Ningún precio sin dos decimales", "Qué revisa", "Dónde corre", "Prueba en el producto", "la que recomienda tu PO", "Plania, en cada paso", "Lo que le dice a Taller cuando lo atrapa", "Si la apruebas", "Taller recibe un paso para escribirla", "Por qué la propone", "Corregiste lo mismo dos veces y QA una más.", "Nunca te frena a ti"]) assert.ok(out.includes(text), text);
  const controls = [...out.matchAll(/data-control="([a-z-_]+)"/g)].map((m) => m[1]);
  for (const cta of ["aprobar-revision", "editar-revision", "todavia-no", "siga-leccion", "donde-product_test", "donde-plania_step", "cerrar-revision"]) assert.ok(controls.includes(cta), cta);
  assert.match(out, /data-control="donde-product_test"[^>]*|aria-pressed="true"[^>]*data-control="donde-product_test"/);
  // Plain Spanish: no keys, branches or English labels reach the owner.
  assert.doesNotMatch(out.replace(/data-[a-z-]+="[^"]*"/g, ""), /product_test|plania_step|TND-\d|branch/);
  // A check that is on shows its own short card, not the proposal's decisions.
  const on = html(h(rev.RevisionesBody, { checks: [sampleCheck({ seat_role: "taller" })], open: sampleCheck().id, links, project: "Tienda", slug: "tienda" }));
  assert.doesNotMatch(on, /aprobar-revision/);
  assert.match(on, /data-check-card=/);
  // The new CSS draws no left accent stripe.
  assert.doesNotMatch(index.slice(index.indexOf("PLA-I104-3")), /border-left\s*:/);
});
