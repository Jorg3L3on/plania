// How the home page (Proyectos) opens by the first-delivery guide's stage (ui/src/lib/inicio-secciones.ts), and La
// máquina beside its headline (components/home/la-maquina.tsx), rendered to HTML. No database.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { modoDe } from "../ui/src/lib/inicio-secciones.js";
import type { GuiaRead } from "../ui/src/lib/primera-entrega.js";

(globalThis as { React?: unknown }).React = React;
type J = Record<string, any>;
const ui = (await import(new URL("../ui/src/components/home/la-maquina.tsx", import.meta.url).href)) as J;

const guia: GuiaRead = {
  visible: true,
  proyecto: null,
  maquina: "sin_revisar",
  company_paused: true,
  project_paused: true,
  iniciado: false,
  pedido: false,
  plan: "nada",
  entrega: "nada",
  fallo: null,
  est_pct_per_run: 3,
};
const proyecto = { slug: "zeep", title: "zeep" };
const corre = { company_paused: false, project_paused: false };

test("mode: no project is the welcome, a project before its first task is the start, then the usual page", () => {
  assert.equal(modoDe(guia, 0), "bienvenida");
  assert.equal(modoDe({ ...guia, maquina: "lista", proyecto }, 1), "arranque", "a project, paused");
  assert.equal(modoDe({ ...guia, maquina: "lista", proyecto, ...corre }, 1), "arranque", "started, the first task not sent");
  assert.equal(modoDe({ ...guia, maquina: "lista", proyecto, ...corre, pedido: true }, 1), "normal", "the first task went out");
  // A project the guide does not follow (no team) has nothing to start from the line: the usual page.
  assert.equal(modoDe(guia, 2), "normal");
  assert.equal(modoDe({ ...guia, visible: false }, 0), "normal");
  assert.equal(modoDe(undefined, 0), "normal", "a failed /api/guia never hides an established owner's page");
});

test("the guide takes the page's mode: the welcome leads with no project, a line until the first task; the wizard stays mounted", () => {
  const card = readFileSync(new URL("../ui/src/components/home/guia-primera-entrega.tsx", import.meta.url), "utf8");
  const page = readFileSync(new URL("../ui/src/pages/corriente.tsx", import.meta.url), "utf8");
  assert.match(page, /const modo = modoDe\(guia\.data, listed\.length\);/);
  assert.match(page, /guia=\{<GuiaPrimeraEntrega modo=\{modo\} \/>\}/);
  assert.match(page, /bienvenida=\{modo === "bienvenida"\}/);
  // With no project the page waits for the guide; with one it never does. Only the page of every project reads it.
  assert.match(page, /if \(!listed\.length && guia\.isPending\) return <CnLoading/);
  assert.match(page, /queryKey: \["guia"\][^\n]*enabled: enTodos/);
  assert.match(card, /\{modo === "bienvenida" \? \(\s*<motion\.section key="bienvenida"/);
  assert.match(card, /\) : modo === "arranque" && r\.proyecto \? \(\s*<motion\.div key="linea"/);
  // The welcome is the page's one h1 (board InicioPrimera), only with no project; the guide is a card under it, the
  // example makes a first project in one press.
  assert.match(card, /<h2 id="guia-titulo" className="in-guia-titulo">/);
  assert.equal(card.match(/<h1/g)?.length, 1);
  assert.match(card, /data-guia="bienvenida"[^>]*>\s*<h1>\{w\.guia\.bienvenida\}<\/h1>/);
  assert.match(card, /mutationFn: api\.guiaEjemplo/);
  // PLA-I123: no Pedir of its own: the floating button is the one.
  assert.doesNotMatch(card, /pedirSugerido|guia-pedir/);
  // The line is the owner's light: it waits on the owner.
  assert.match(card, /<div className="in-aviso ambar" role="status">/);
  // The dialog sits after the card's presence, so hiding the card never cuts the dialog's close short.
  assert.ok(card.indexOf("<GuiaWizard") > card.lastIndexOf("</AnimatePresence>"));
});

const item = (over: J) => ({ id: over.locator, kind: "database", state: "live", source: "observed", project: null, repo: null, locator: "", teardown: "", details: {}, first_seen_at: null, last_seen_at: "2026-12-23T15:00:00Z", ...over });
const base = (name: string, over: J = {}) => item({ locator: `db:${name}`, project: "zigzag", details: { name, size_bytes: 34 * 1024 * 1024 }, ...over });
const suelta = (name: string, over: J = {}) => base(name, { state: "orphan", project: null, teardown: `dropdb ${name}`, first_seen_at: "2026-11-29T15:00:00Z", ...over });
const maquina = (items: J[], findings: J[] = []) => {
  const n = (state: string) => items.filter((i) => i.state === state).length;
  return { machine: "mac", totals: { servers: 0, databases: 0, worktree_kb: 0, orphan: n("orphan"), stale: n("stale") }, findings, items };
};
const nowMs = Date.parse("2026-12-23T15:00:20Z");
const draw = (props: J) => renderToStaticMarkup(React.createElement(MemoryRouter, null, React.createElement(ui.MaquinaCallada, { nowMs, ...props })));
const texto = (out: string) => out.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const css = (name: string) => readFileSync(new URL(`../ui/src/${name}`, import.meta.url), "utf8");

test("La máquina is quiet (PLA-I124-1): its name and one way in with the count of warnings; the rest is folded, with no command", () => {
  const out = draw({ machine: maquina([base("zigzag"), suelta("vieja"), suelta("otra")]) });
  assert.match(out, /<h2 id="la-mac-titulo" class="in-kicker">La máquina<\/h2><a class="in-enlace"[^>]*>Ver la máquina, 2 avisos<\/a><div class="in-mas">/);
  assert.deepEqual(out.match(/href="[^"]*"/g), ['href="/machine"'], "one way to the machine");
  assert.doesNotMatch(out, /<button|dropdb|data-ventana/, "no towers, and no command on the home page");
  assert.match(out, /data-fila="orden" role="status"[^>]*data-aviso-maquina/);
  assert.match(texto(out), /Orden 2 sin dueño/);
});

test("La máquina's rows: the live ports by owner, the figures only when there are any", () => {
  const puerto = (port: number, over: J = {}) => item({ kind: "server", locator: `port:${port}`, project: "zigzag", details: { port }, first_seen_at: "2026-12-23T06:00:00Z", ...over });
  const m = maquina([puerto(3074), puerto(3069), puerto(5173, { state: "gone" }), puerto(3737, { project: null })]);
  const out = draw({ machine: m });
  assert.deepEqual([...out.matchAll(/<li><span>(:\d+)<\/span><span>([^<]+)<\/span><span>([^<]+)<\/span>/g)].map((x) => x.slice(1)), [[":3737", "sistema", "9 h"], [":3069", "zigzag", "9 h"], [":3074", "zigzag", "9 h"]]);
  assert.doesNotMatch(out, /data-fila="bases"|data-fila="orden"/, "a row of zeros says nothing");
  assert.match(texto(draw({ machine: { ...m, totals: { ...m.totals, databases: 12 } } })), /Bases 12 bases de datos/);
  assert.match(texto(draw({ machine: maquina([]) })), /^La máquina Ver la máquina Puertos vivos Ningún puerto vivo$/);
});

test("La máquina claims nothing before it is read, and says so when it cannot be", () => {
  assert.equal(texto(draw({ machine: undefined })), "La máquina Ver la máquina");
  assert.equal(texto(draw({ machine: undefined, failed: true })), "La máquina Ver la máquina No se pudo leer la máquina.");
});

test("La máquina's rows open over the page, so the table under the headline never moves", () => {
  assert.match(css("todos.css"), /@media \(min-width: 640px\) \{\s*\.tds-maq \.in-mas \{ position: absolute;[^}]*max-height: 0;/);
  assert.match(css("barra-inicio.css"), /\.in-abre:focus-within \.in-mas \{ max-height: /);
});

test("the wizard wears the app's floating sheet, in both themes", () => {
  assert.match(css("wizard.css"), /\[data-wizard\]\.dark \{[^}]*border-radius: 28px; background: linear-gradient\(180deg, #1f2c48, #131c32\)/);
});
