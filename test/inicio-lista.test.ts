// PLA-I123-2, PLA-I124-1: Inicio's list and its centre card. What a bar means, what a row and the card say are pure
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

test("PLA-I124-1 the card says the state as its headline and names what waits; with nothing waiting, where an agent works", () => {
  const centro = (projects: J[], ds: J[], over: J = {}) => {
    const { lanes, filas } = all(projects, ds);
    return lib.centroDe({ lanes, filas: [...filas.activos, ...filas.pausa], companyPaused: false, teToca: ds.length, brief: 0, briefLineas: false, ...over }, "es");
  };
  const works = project("zigzag", { team: [taller("zigzag", "ZIG-1")] });
  // Two decisions in two projects, and the brief: a row each, in the list's order, then the brief.
  const dos = centro([project("filmia"), project("micasa"), works], [decision("a", "filmia", "question"), decision("b", "micasa", "deliverable")], { brief: 1 });
  assert.equal(dos.titular, "Dos cosas esperan tu decisión.");
  assert.equal(dos.quien, "Taller trabaja en Zigzag.");
  assert.deepEqual(dos.filas, [
    { tipo: "espera", slug: "filmia", title: "Filmia", frase: "Una pregunta te espera", decide: true },
    { tipo: "espera", slug: "micasa", title: "Micasa", frase: "Una entrega te espera", decide: true },
    { tipo: "brief", frase: "Una línea te espera." },
  ]);
  // Nothing waits: the project where an agent works, and no row for Te toca or the brief.
  const libre = centro([project("filmia"), works], []);
  assert.equal(libre.titular, "Nada te espera.");
  assert.deepEqual(libre.filas, [{ tipo: "trabaja", slug: "zigzag", title: "Zigzag", frase: "Taller trabaja", decide: false }]);
  assert.deepEqual(centro([project("filmia")], []).filas, []);
  // What waits belongs to no listed project: Te toca itself is the row.
  assert.deepEqual(centro([project("filmia")], [], { teToca: 2 }).filas, [{ tipo: "te-toca", frase: "Dos cosas esperan tu decisión." }]);
  // It never says that nothing waits when something does, and says nothing while the count is unknown.
  assert.equal(centro([project("filmia")], [], { brief: 3 }).titular, "Tres líneas te esperan.");
  assert.equal(centro([project("filmia")], [], { teToca: null }).titular, null);
  const meta = centro([project("filmia", { goal: null, team: [member("po", "product-owner")] })], []);
  assert.equal(meta.titular, null);
  // Who works: nobody, one agent with its project, several, or the company stopped.
  assert.equal(centro([project("filmia")], []).quien, "Nadie trabaja ahora.");
  assert.equal(centro([works, project("filmia", { team: [taller("filmia", "FIL-1")] })], []).quien, "Dos agentes trabajando.");
  const { lanes, filas } = all([project("filmia")], [], true);
  assert.equal(lib.centroDe({ lanes, filas: filas.activos, companyPaused: true, teToca: 1, brief: 0, briefLineas: false }, "es").quien, "La compañía está detenida.");
  assert.deepEqual(meta.filas, [{ tipo: "espera", slug: "filmia", title: "Filmia", frase: "Fijar la meta", decide: false }]);
});

test("PLA-I124-1 the card drawn: a decision's row opens Te toca, a working project opens itself; no numeral, no dimmed row", () => {
  const card = (p: J) => html(h(Centro, p));
  const lleno = card({ titular: "Dos cosas esperan tu decisión.", quien: "Nadie trabaja ahora.", filas: [{ tipo: "espera", slug: "filmia", title: "Filmia", frase: "Una pregunta te espera", decide: true }, { tipo: "brief", frase: "Una línea te espera." }] });
  assert.match(lleno, /<h1 data-titular="true">Dos cosas esperan tu decisión\.<\/h1>/);
  assert.match(lleno, /data-linea="true">Hola\. Nadie trabaja ahora\.</);
  assert.match(lleno, /class="in-via" data-via="espera" data-proyecto="filmia" href="\/te-toca"[^]*?Filmia[^]*?Una pregunta te espera/);
  assert.match(lleno, /class="in-via" data-via="brief" href="\/brief"[^]*?Brief[^]*?Una línea te espera\./);
  assert.doesNotMatch(lleno, /data-n=|in-via nada/);
  const trabaja = card({ titular: "Nada te espera.", quien: "Taller trabaja en Zigzag.", filas: [{ tipo: "trabaja", slug: "zigzag", title: "Zigzag", frase: "Taller trabaja", decide: false }] });
  assert.match(trabaja, /data-via="trabaja" data-proyecto="zigzag" href="\/ceo\?proyecto=zigzag"[^]*?class="in-via-vivo"/);
  // Unknown: the greeting is the headline and no row is drawn.
  const nada = card({ titular: null, quien: "Nadie trabaja ahora.", filas: [] });
  assert.match(nada, /<h1 data-titular="true">Hola\.<\/h1>/);
  assert.match(nada, /data-linea="true">Nadie trabaja ahora\.</);
  assert.doesNotMatch(nada, /in-vias|Nada te espera/);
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

test("the list: Activos and En pausa, bars only where something is on the way, Reanudar only on a paused row, the plus and the key", () => {
  const { filas } = all([project("filmia"), project("micasa", { paused: true })], [decision("d", "micasa", "deliverable")]);
  const out = html(h(ProyectosLista, { ...filas, onReanudar: () => {}, reanudando: null }));
  assert.match(out, />Activos<span>1<\/span>/);
  assert.match(out, />En pausa<span>1<\/span>/);
  // PLA-I124-1: a project with nothing on the way draws no bars.
  assert.equal(out.match(/data-etapa=/g)?.length, 7);
  assert.doesNotMatch(out.slice(out.indexOf('data-proyecto="filmia"'), out.indexOf('data-proyecto="micasa"')), /role="img"|in-proy-l/);
  assert.match(out, /class="in-proy toca pausa lee"[^>]*data-proyecto="micasa"[^]*?class="in-proy-l" aria-hidden="true">Revisión: te espera<[^]*?aria-label="Reanudar Micasa"[^]*?>Reanudar</);
  assert.equal(out.match(/data-reanudar=/g)?.length, 1);
  assert.match(out, /href="\/ceo\?hoja=nuevo"/);
  assert.match(out, /aria-label="Agregar proyecto"[^]*?class="bi-abre-t" aria-hidden="true">Agregar proyecto</);
  // The key is behind «?»: a button that says whether it is open, and the three meanings under it.
  assert.match(out, /<button type="button" class="in-qi in-ayuda" aria-label="Cómo leer las barras" aria-expanded="false" aria-controls="in-clave"/);
  assert.match(out, /id="in-clave" class="in-clave" aria-label="Cómo leer las barras"[^]*hay trabajo[^]*un agente trabaja[^]*te espera/);
  assert.doesNotMatch(out, / title="Reanudar"/, "no tooltip");
  // No bars anywhere: no key to open.
  const vacio = all([project("filmia")]).filas;
  assert.doesNotMatch(html(h(ProyectosLista, { ...vacio, onReanudar: () => {}, reanudando: null })), /in-ayuda|in-clave/);
  const css = read("barra-inicio.css");
  assert.match(css, /@media \(hover: none\) \{ \.in-reanudar \{[^}]*opacity: 1;/, "touch has no hover: Reanudar always shows");
  assert.match(css, /\.in-proy:focus-within \.in-reanudar/);
  assert.match(css, /\.in-clave\[data-abierta\], \.in-ayuda:focus-visible ~ \.in-clave \{[^}]*visibility: visible;/);
});

test("PLA-I124-1 the list's order and a pointed row's reading: what waits first; the heaviest stage, then how many more", () => {
  const p = project("filmia", { team: [taller("filmia", "FIL-1")], tablero: board(tk("FIL-1", "construyendo"), tk("FIL-2", "lista"), tk("FIL-3", "en_revision")) });
  const { filas } = all([project("alfa"), p, project("zeta", { tablero: board(tk("ZET-1", "lista")) })], [decision("d1", "filmia", "deliverable", "FIL-3")]);
  assert.deepEqual(filas.activos.map((f: J) => f.slug), ["filmia", "alfa", "zeta"]);
  const [filmia, alfa, zeta] = filas.activos;
  assert.deepEqual([filmia.destacada, filmia.espera, filmia.trabaja, filmia.sinBarras], ["Revisión: te espera · +2", 1, true, false]);
  assert.deepEqual([alfa.destacada, alfa.sinBarras, alfa.lectura], [null, true, "Nada en camino"]);
  assert.equal(zeta.destacada, "Lista: hay trabajo");
});
