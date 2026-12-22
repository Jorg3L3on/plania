// PLA-I123-2: Inicio's list and its centre card. What a bar means, what a row and the card say are pure
// (ui/src/lib/inicio-lista.ts); the pieces are rendered to HTML. Looks were checked in a browser at 1440 and 390.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";

(globalThis as { React?: unknown }).React = React;
type J = Record<string, any>;
const load = async (p: string) => (await import(new URL(`../ui/src/${p}`, import.meta.url).href)) as J;
const lib = await load("lib/inicio-lista.ts");
const { fraseTeToca } = lib;
const { lanesOf } = await load("lib/corriente-stream.ts");
const { todosOf } = await load("lib/todos.ts");
const { Centro } = await load("components/home/centro.tsx");
const { ProyectosLista } = await load("components/home/proyectos-lista.tsx");
const { TooltipProvider } = await load("components/ui/tooltip.tsx");
const read = (p: string) => readFileSync(new URL(`../ui/src/${p}`, import.meta.url), "utf8");
const h = React.createElement;
const html = (el: React.ReactElement) => renderToStaticMarkup(h(QueryClientProvider, { client: new QueryClient() }, h(TooltipProvider, null, h(MemoryRouter, null, el))));

const NOW = Date.parse("2026-12-22T21:00:00Z");
const tk = (key: string, e: string) => ({ key, title: `Paso ${key}`, status: "x", phase: 1, parent_key: null, etapa: { etapa: e, qa: null, holder: null, live: false, since: null, ci: null, reason: null } });
const member = (agent: string, role: string, over: J = {}) => ({ agent, role, template: role, state: "idle", now: null, last: null, produced: null, waiting: null, ...over });
const taller = (slug: string, ticket: string) => member(`taller-${slug}`, "taller", { state: "running", now: { ticket, title: "Pruebas", since: "2026-12-22T20:52:00Z" } });
const project = (slug: string, over: J = {}) => ({
  slug, title: slug[0]!.toUpperCase() + slug.slice(1), paused: false, light: "ok", goal: "Una meta", usage: { used: 0 }, team: [], thread: { id: "t", unread: 0, last: null },
  plan: null, this_week: { done: 0, docs: 0, prs: 0, last_at: null }, next: null, work: { open: 0, in_progress: 0 }, ...over,
});
const board = (...loose: J[]) => ({ initiatives: [], loose, loose_done: 0 });
const decision = (id: string, slug: string, kind: string, ref: string | null = null) => ({ id, project: slug, title: `Decisión ${id}`, kind, options: null, actions: ["aceptar"], state: null, at: "2026-12-22T19:27:00Z", ref, detail: null });
const all = (projects: J[], decisions: J[] = [], companyPaused = false) => {
  const lanes = lanesOf(projects, [], decisions, companyPaused);
  const t = todosOf({ projects, summaries: [], decisions, companyPaused, now: NOW, timeZone: "America/Mexico_City" });
  return { lanes, filas: lib.filasDe(lanes, [...t.active, ...t.paused]) };
};
const estado = (p: J, ds: J[] = []) => {
  const { activos, pausa } = all([p], ds).filas;
  return [...activos, ...pausa][0].estado;
};

test("a bar means what the strip inside a project means: his turn over an agent over work", () => {
  const p = project("filmia", { team: [taller("filmia", "FIL-1")], tablero: board(tk("FIL-1", "construyendo"), tk("FIL-2", "lista"), tk("FIL-3", "en_revision")) });
  const { filas } = all([p], [decision("d1", "filmia", "deliverable", "FIL-3")]);
  const f = filas.activos[0];
  assert.deepEqual(f.barras.map((b: J) => b.barra), ["nada", "nada", "nada", "nada", "hay", "agente", "toca"]);
  assert.equal(f.lectura, "Lista: hay trabajo; Construcción: un agente trabaja; Revisión: te espera");
  assert.deepEqual([f.toca, f.estado], [true, "Taller trabaja · 1 te espera"]);
  // The strip's own expression: if its order changes, this list must follow.
  assert.match(read("components/corriente/strip.tsx"), /l\.you\.some\(\(y\) => y\.col === c\) \? "yo" : l\.agents\.some\(\(a\) => a\.col === c\) \? "ag" : l\.cells\[c\]\.length \? "on" : ""/);
});

test("a row's state line", () => {
  assert.equal(estado(project("filmia")), "Sin trabajo");
  assert.equal(estado(project("filmia", { tablero: board(tk("FIL-1", "construyendo")) })), "1 en camino");
  assert.equal(estado(project("filmia", { team: [taller("filmia", "FIL-1")] })), "Taller trabaja");
  assert.equal(estado(project("filmia"), [decision("d", "filmia", "deliverable")]), "Una entrega te espera");
  assert.equal(estado(project("filmia"), [decision("d", "filmia", "question")]), "Una pregunta te espera");
  assert.equal(estado(project("filmia"), [decision("d", "filmia", "question"), decision("e", "filmia", "plan")]), "Dos cosas te esperan");
  assert.equal(estado(project("filmia", { goal: null, team: [member("po", "product-owner")] })), "Fijar la meta");
  assert.equal(estado(project("filmia", { paused: true })), "Sin pendientes");
  assert.equal(estado(project("filmia", { paused: true, work: { open: 5, in_progress: 0 } })), "5 abiertos");
});

test("the line on the state of things: who works, then what waits; it never says that nothing waits when something does", () => {
  const linea = (projects: J[], over: J = {}, ds: J[] = []) => lib.lineaEstado({ lanes: all(projects, ds).lanes, companyPaused: false, teToca: 0, brief: 0, ...over }, "es");
  const quiet = [project("filmia")];
  const works = [project("filmia", { team: [taller("filmia", "FIL-1")] })];
  assert.equal(linea(quiet), "Nadie trabaja ahora y nada te espera.");
  assert.equal(linea(quiet, { teToca: 1 }), "Nadie trabaja ahora. Una cosa espera tu decisión.");
  assert.equal(linea(works, { teToca: 3 }), "Taller trabaja en Filmia. Tres cosas esperan tu decisión.");
  assert.equal(linea(works), "Taller trabaja en Filmia. Nada te espera.");
  assert.equal(linea([...works, project("zigzag", { team: [taller("zigzag", "ZIG-1")] })]), "Dos agentes trabajando. Nada te espera.");
  assert.equal(linea(quiet, { companyPaused: true, teToca: 1 }), "La compañía está detenida. Una cosa espera tu decisión.");
  // Unknown counts, a brief that waits, or a project that waits: only who works.
  assert.equal(linea(quiet, { teToca: null }), "Nadie trabaja ahora.");
  assert.equal(linea(quiet, { brief: 2 }), "Nadie trabaja ahora.");
  assert.equal(linea(quiet, {}, [decision("d", "filmia", "question")]), "Nadie trabaja ahora.");
});

test("the card: the two rows with their counts; at zero a row is dimmed with no number; unknown says nothing", () => {
  const card = (teToca: number | null, brief: number | null, briefLineas = false) => html(h(Centro, { linea: "Nadie trabaja ahora.", teToca, brief, briefLineas }));
  const lleno = card(1, 6);
  assert.match(lleno, /<h1>Hola\.<\/h1>/);
  assert.match(lleno, /class="in-via"[^>]*data-via="te-toca" href="\/te-toca"[^]*?Una cosa espera tu decisión\.[^]*?data-n="1"/);
  assert.match(lleno, /class="in-via"[^>]*data-via="brief" href="\/brief"[^]*?Seis líneas te esperan\.[^]*?data-n="6"/);
  const vacio = card(0, 0);
  assert.equal(vacio.match(/class="in-via nada"/g)?.length, 2);
  assert.match(vacio, /Nada te espera\.[^]*Nada nuevo hoy\./);
  assert.doesNotMatch(vacio, /data-n=/);
  assert.match(card(0, 1), /Una línea te espera\.[^]*?data-n="1"/);
  const quieto = card(0, 0, true);
  assert.match(quieto, /data-via="brief"[^]*?Nada te espera en el de hoy\./, "a brief with lines and none waiting is not «Nada nuevo»");
  assert.doesNotMatch(quieto, /data-n=/);
  const nada = card(null, null);
  assert.doesNotMatch(nada, /in-via nada|data-n=|Nada te espera/);
});

test("PLA-I123: Te toca writes its count as Inicio does, in words up to ten", async () => {
  const { teTocaHead } = await import("../ui/src/lib/pantalla.js");
  for (const language of ["es", "en"] as const) for (const n of [1, 2, 10, 11]) assert.equal(teTocaHead(n, language), fraseTeToca(n, language));
  assert.equal(teTocaHead(2, "es"), "Dos cosas esperan tu decisión.");
  assert.equal(teTocaHead(11, "es"), "11 cosas esperan tu decisión.");
});

test("the counts are the top bar's own reads", () => {
  const page = read("pages/home.tsx");
  assert.match(page, /queryKey: SCREEN_QUERY, queryFn: screenApi\.read/);
  assert.match(page, /screen\.data \? screen\.data\.waiting : null/);
  assert.match(page, /useBriefToca\(\)/);
  assert.doesNotMatch(page, /headerClock|Ciudad|data-clock/, "no clock and no city on Inicio");
});

test("the list: Activos and En pausa, seven bars each, Reanudar only on a paused row, the plus and the key", () => {
  const { filas } = all([project("filmia"), project("micasa", { paused: true })], [decision("d", "micasa", "deliverable")]);
  const out = html(h(ProyectosLista, { ...filas, onReanudar: () => {}, reanudando: null }));
  assert.match(out, />Activos<span>1<\/span>/);
  assert.match(out, />En pausa<span>1<\/span>/);
  assert.equal(out.match(/data-etapa=/g)?.length, 14);
  assert.match(out, /class="in-proy"[^>]*data-proyecto="filmia"[^]*?role="img" aria-label="Nada en camino"/);
  assert.match(out, /class="in-proy toca pausa"[^>]*data-proyecto="micasa"[^]*?aria-label="Reanudar Micasa"/);
  assert.equal(out.match(/data-reanudar=/g)?.length, 1);
  assert.match(out, /href="\/ceo\?hoja=nuevo"/);
  assert.match(out, /aria-label="Agregar proyecto"/);
  assert.match(out, /aria-label="Cómo leer las barras"[^]*hay trabajo[^]*un agente trabaja[^]*te espera/);
  const css = read("barra-inicio.css");
  assert.match(css, /@media \(hover: none\) \{ \.in-reanudar \{ opacity: 1; \} \}/, "touch has no hover: Reanudar always shows");
  assert.match(css, /\.in-proy:focus-within \.in-reanudar/);
});
