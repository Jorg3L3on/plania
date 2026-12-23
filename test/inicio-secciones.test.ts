// How the home page (Proyectos) opens by the first-delivery guide's stage (ui/src/lib/inicio-secciones.ts), and La
// máquina's strip beside its headline (components/home/la-maquina.tsx), rendered to HTML. No database.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { maquinaEnUso, modoDe } from "../ui/src/lib/inicio-secciones.js";
import type { GuiaRead } from "../ui/src/lib/primera-entrega.js";
import type { Machine } from "../ui/src/lib/types.js";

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

test("machine: in use once it runs, stores or found anything", () => {
  const m = (over: Partial<Machine["totals"]> = {}, findings = 0): Machine =>
    ({ machine: "mac", totals: { servers: 0, databases: 0, worktree_kb: 0, orphan: 0, stale: 0, ...over }, findings: Array.from({ length: findings }, () => ({ code: "x", key: null, detail: "", fix_hint: "" })), items: [] }) as Machine;
  assert.equal(maquinaEnUso(undefined, 0), false);
  assert.equal(maquinaEnUso(m(), 0), false);
  assert.equal(maquinaEnUso(m(), 1), true, "a live port");
  assert.equal(maquinaEnUso(m({ databases: 1 }), 0), true);
  assert.equal(maquinaEnUso(m({ worktree_kb: 10 }), 0), true);
  assert.equal(maquinaEnUso(m({}, 1), 0), true);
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

test("La máquina's strip: ports, databases, Orden, and one link to the machine's page that carries the count of warnings", () => {
  const item = (over: J) => ({ kind: "server", state: "live", project: null, repo: null, locator: "", details: {}, first_seen_at: null, last_seen_at: "2026-12-23T15:00:00Z", ...over });
  const maquina = (over: J = {}) => ({ machine: "mac", totals: { servers: 0, databases: 12, worktree_kb: 0, orphan: 9, stale: 0 }, findings: [], items: [item({ kind: "database", state: "live" })], ...over });
  const nowMs = Date.parse("2026-12-23T15:00:20Z");
  const draw = (props: J) => renderToStaticMarkup(React.createElement(MemoryRouter, null, React.createElement(ui.MaquinaFranja, { nowMs, ...props })));
  const texto = (out: string) => out.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const out = draw({ machine: maquina() });
  assert.equal(texto(out), "La máquina Ver la máquina, 9 avisos vista hace un momento Puertos vivos Ningún puerto vivo Bases 12 bases de datos 0 MB en worktrees Orden 9 sin dueño");
  assert.deepEqual(out.match(/href="[^"]*"/g), ['href="/machine"'], "one link, to the machine's page");
  assert.doesNotMatch(out, /<button|tabindex/i);
  // Two ports by name, then how many more: the strip stays short over the projects.
  const cuatro = [3069, 3074, 5173, 8080].map((port) => item({ project: "zigzag", details: { port }, first_seen_at: "2026-12-23T13:00:00Z" }));
  const puertos = draw({ machine: maquina({ items: cuatro }) });
  assert.match(texto(puertos), /Puertos vivos :3069 zigzag 2 h :3074 zigzag 2 h y 2 más Bases/);
  assert.match(puertos, /title=":5173 zigzag · :8080 zigzag"/);
  // Nothing found and nothing stored: no row of zeros and no Orden.
  const vacia = texto(draw({ machine: maquina({ totals: { servers: 0, databases: 0, worktree_kb: 0, orphan: 0, stale: 0 }, items: [] }) }));
  assert.equal(vacia, "La máquina Ver la máquina Puertos vivos Ningún puerto vivo");
  // Before it is read it claims nothing; when it cannot be read it says so, and its page is still one press away.
  assert.equal(texto(draw({ machine: undefined })), "La máquina");
  assert.equal(texto(draw({ machine: undefined, failed: true })), "La máquina Ver la máquina No se pudo leer la máquina.");
});
