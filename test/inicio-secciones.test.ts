// How the home page (Proyectos) opens by the first-delivery guide's stage (ui/src/lib/inicio-secciones.ts), and La
// máquina's city beside its headline (components/home/la-maquina.tsx), rendered to HTML. No database.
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
const draw = (props: J) => renderToStaticMarkup(React.createElement(MemoryRouter, null, React.createElement(ui.MaquinaFranja, { nowMs, ...props })));
const texto = (out: string) => out.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const ventanas = (out: string) => out.match(/data-ventana=/g)?.length ?? 0;

test("La máquina's city: a window per thing, the counts under its towers, and one press to what has no owner", () => {
  const out = draw({ machine: maquina([base("zigzag"), base("tienda"), suelta("vieja"), suelta("otra")]) });
  assert.equal(texto(out), "La máquina vista hace un momento Ver la máquina 0 puertos 4 bases 2 sin dueño 0 copias");
  assert.deepEqual(out.match(/href="[^"]*"/g), ['href="/machine"'], "one link, to the machine's page");
  assert.equal(ventanas(out), 4);
  // A window says all of it to a screen reader: what it is and what to do about it.
  assert.match(out, /aria-label="vieja\. Base de datos, 34 MB\. Apareció hace 24 días y no es de ningún proyecto\."/);
  assert.match(out, /aria-label="zigzag\. Base de datos, 34 MB\. Es de zigzag: no hay nada que hacer\."/);
  // Tab stops once in the city: the arrows go from window to window.
  assert.equal(out.match(/tabindex="0"/g)?.length, 1);
  assert.equal(out.match(/tabindex="-1"/g)?.length, 3);
  assert.doesNotMatch(out, /role="dialog"/);
});

test("La máquina's other moments: live ports, in order, stale, findings, more than fit, nothing, reading, failed", () => {
  const puertos = draw({ machine: maquina([item({ kind: "server", locator: "port:3069", project: "zigzag", details: { port: 3069 } }), base("zigzag")]) });
  assert.match(texto(puertos), /1 puerto 1 base en orden 0 copias$/);
  assert.match(puertos, /class="tds-cuenta puertos viva"/);
  assert.match(texto(draw({ machine: maquina([suelta("a", { state: "stale" })]) })), /1 base 1 obsoleto 0 copias$/);
  assert.match(texto(draw({ machine: maquina([suelta("a", { state: "stale" }), suelta("b")]) })), /2 bases 2 por revisar 0 copias$/);
  // A finding no window stands for goes in the link's words, and then nothing says «en orden».
  const f = (code: string) => ({ code, key: null, detail: "La copia de anoche falló", fix_hint: "" });
  const hallazgo = draw({ machine: maquina([base("zigzag")], [f("BACKUP_FAILED")]) });
  assert.match(texto(hallazgo), /Ver la máquina, 1 hallazgo 0 puertos 1 base 0 copias$/);
  assert.match(hallazgo, /title="La copia de anoche falló"/);
  assert.match(texto(draw({ machine: maquina([suelta("a")], [f("FOOTPRINT_ORPHAN")]) })), /Ver la máquina 0 puertos/, "an orphan row is its window, not a finding too");
  const muchas = draw({ machine: maquina(Array.from({ length: 40 }, (_, i) => base(`b${i}`))) });
  assert.match(texto(muchas), /\+29 0 puertos 40 bases/);
  assert.equal(ventanas(muchas), 11);
  assert.equal(muchas.match(/href="\/machine"/g)?.length, 2, "«+29» goes to the machine's page");
  assert.equal(texto(draw({ machine: maquina([]) })), "La máquina Ver la máquina Nada corriendo todavía.");
  // Before it is read it claims nothing; when it cannot be read it says so, and its page is still one press away.
  assert.equal(texto(draw({ machine: undefined })), "La máquina Mirando la máquina…");
  assert.equal(texto(draw({ machine: undefined, failed: true })), "La máquina Ver la máquina No se pudo leer la máquina.");
});

test("a window's card says what it is, and shows the command only when it needs a look; Plania never runs it", async () => {
  const { queEs } = (await import(new URL("../ui/src/components/home/la-maquina-ficha.tsx", import.meta.url).href)) as J;
  const di = (over: J) => queEs(item(over), nowMs);
  assert.equal(di({ state: "system", locator: "db:postgres" }), "Base de datos. Es de la propia máquina: no hay nada que hacer.");
  assert.equal(di({ state: "orphan" }), "Base de datos. No es de ningún proyecto.");
  assert.match(di({ kind: "worktree", state: "stale", project: "zigzag", details: { stale_reason: "rama fusionada" } }), /^Copia de trabajo\. Ya no hace falta: .+\.$/);
  const src = readFileSync(new URL("../ui/src/components/home/la-maquina-ficha.tsx", import.meta.url), "utf8");
  assert.match(src, /if \(lugar\) pie = it\.teardown \? <Comando/);
  assert.doesNotMatch(src, /api\./, "the card changes nothing on the machine");
});
