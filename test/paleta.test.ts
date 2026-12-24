// The Pedir palette (ui/src/lib/paleta.ts, ui/src/components/paleta/paleta.tsx; ADR 0008): ⌘K / Ctrl+K from every
// screen, the project it starts on, its rows, and what the component keeps when a send fails. Pure, no database.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { agrupar, arroba, atajo, esMac, filasDe, hayBorrador, mover, PALETA_WORDS, plano, proyectoDeRuta, proyectoInicial } from "../ui/src/lib/paleta.js";

const cerrada = { abierta: false, otroDialogo: false };
(globalThis as { React?: unknown }).React = React;
const comp = (await import(new URL("../ui/src/components/paleta/paleta.tsx", import.meta.url).href)) as Record<string, any>;
const { TooltipProvider } = (await import(new URL("../ui/src/components/ui/tooltip.tsx", import.meta.url).href)) as Record<string, any>;

test("the key: ⌘K on a Mac, Ctrl+K elsewhere, from any field; it toggles, and never opens over another dialog", () => {
  assert.equal(esMac("MacIntel"), true);
  assert.equal(esMac("iPad"), true);
  assert.equal(esMac("Win32"), false);
  assert.equal(esMac("Linux x86_64"), false);

  assert.equal(atajo({ key: "k", meta: true }, true, cerrada), "abrir");
  assert.equal(atajo({ key: "K", meta: true }, true, cerrada), "abrir", "caps lock on");
  assert.equal(atajo({ key: "k", ctrl: true }, false, cerrada), "abrir");
  assert.equal(atajo({ key: "k", ctrl: true }, true, cerrada), null, "Ctrl+K on a Mac is the system's");
  assert.equal(atajo({ key: "k", meta: true }, false, cerrada), null);
  assert.equal(atajo({ key: "k" }, true, cerrada), null, "a plain k is typing");
  assert.equal(atajo({ key: "k", meta: true, shift: true }, true, cerrada), null);
  assert.equal(atajo({ key: "k", meta: true, alt: true }, true, cerrada), null);
  assert.equal(atajo({ key: "j", meta: true }, true, cerrada), null);

  assert.equal(atajo({ key: "k", meta: true }, true, { abierta: true, otroDialogo: false }), "cerrar", "the same key closes it");
  assert.equal(atajo({ key: "k", meta: true }, true, { abierta: false, otroDialogo: true }), null, "the wizard is open: nothing");
});

test("the project it starts on: the screen's, else the last asked, else the first", () => {
  assert.equal(proyectoDeRuta("/p/zeep", ""), "zeep");
  assert.equal(proyectoDeRuta("/p/zeep/tareas", "?task=Z-1"), "zeep");
  assert.equal(proyectoDeRuta("/p/caf%C3%A9", ""), "café");
  assert.equal(proyectoDeRuta("/", "?piso=micasa&nivel=maquinas"), "micasa", "La corriente's floor");
  assert.equal(proyectoDeRuta("/", "?proyecto=filmia&tab=todo"), "filmia", "a project's own screens");
  assert.equal(proyectoDeRuta("/", "?v=pedir&p=filmia"), "filmia", "the Pedir page's project");
  assert.equal(proyectoDeRuta("/", ""), null);
  assert.equal(proyectoDeRuta("/te-toca", "?piso=x"), null);
  assert.equal(proyectoDeRuta("/inbox", ""), null);

  const slugs = ["a", "b", "c"];
  assert.equal(proyectoInicial(slugs, "b", "c"), "b");
  assert.equal(proyectoInicial(slugs, null, "c"), "c");
  assert.equal(proyectoInicial(slugs, "gone", "also-gone"), "a", "a project that left the list is skipped");
  assert.equal(proyectoInicial([], null, null), null);
});

const proyectos = [
  { slug: "zeep", title: "Zeep" },
  { slug: "micasa", title: "Mi Casa" },
];
const pantallas = [
  { to: "/", label: "Proyectos" },
  { to: "/machine", label: "Máquina" },
  { to: "/inbox", label: "Bandeja" },
];

test("the rows: Pedir first, then the projects and screens by name; a long request lists nothing else", () => {
  const vacio = filasDe("", proyectos, pantallas, "zeep");
  assert.deepEqual(vacio[0], { kind: "pedir", slug: "zeep", listo: false }, "Pedir waits for words");
  assert.equal(vacio.length, 1 + 2 + 3, "with nothing typed every project and every page shows");

  const maq = filasDe("maquina", proyectos, pantallas, "zeep");
  assert.deepEqual(maq.map((f) => f.kind), ["pedir", "pantalla"], "accents do not matter");
  assert.equal(maq[0]!.kind === "pedir" && maq[0]!.listo, true);

  const casa = filasDe("casa", proyectos, pantallas, "zeep");
  assert.deepEqual(casa[1], { kind: "proyecto", slug: "micasa", title: "Mi Casa", to: "/p/micasa" });

  const largo = filasDe("Agrega una agenda en línea para que la novia elija sucursal y hora", proyectos, pantallas, "zeep");
  assert.deepEqual(largo.map((f) => f.kind), ["pedir"]);

  assert.deepEqual(filasDe("x", proyectos, pantallas, null).map((f) => f.kind), [], "no project: nothing to ask");
});

test("the rows after @: only projects, to pick where the words go", () => {
  assert.equal(arroba("@"), "");
  assert.equal(arroba("@Casa"), "casa");
  assert.equal(arroba("hola @casa"), null, "an @ inside a request is just text");
  assert.equal(arroba("@mi casa"), null);
  assert.deepEqual(filasDe("@", proyectos, pantallas, "zeep").map((f) => f.kind), ["destino", "destino"]);
  assert.deepEqual(filasDe("@casa", proyectos, pantallas, "zeep"), [{ kind: "destino", slug: "micasa", title: "Mi Casa" }]);
  assert.deepEqual(filasDe("@nada", proyectos, pantallas, "zeep"), []);
  assert.equal(plano("  Máquina "), "maquina");
});

test("the arrows go round the rows", () => {
  assert.equal(mover(0, 3, "ArrowDown"), 1);
  assert.equal(mover(2, 3, "ArrowDown"), 0);
  assert.equal(mover(0, 3, "ArrowUp"), 2);
  assert.equal(mover(0, 3, "Enter"), null);
  assert.equal(mover(0, 0, "ArrowDown"), null);
});

test("the component: the shell's one palette; a failed send keeps the words; no motion on a computer", () => {
  const src = readFileSync(new URL("../ui/src/components/paleta/paleta.tsx", import.meta.url), "utf8");
  const shell = readFileSync(new URL("../ui/src/components/app-shell.tsx", import.meta.url), "utf8");
  assert.match(shell, /useAtajoPaleta\(paleta, setPaleta, hayPaleta\)/);
  assert.match(shell, /<PedirFlotante onAbrir=\{abrirPaleta\} proyectos=\{proyectos\} borrador=\{borrador\} \/>/);
  // It never opens over another dialog: the key reads every dialog but its own.
  assert.match(src, /\[role="dialog"\]:not\(\[data-paleta\]\)/);
  // The send clears the words only once it went; the failure path keeps them and says so.
  const enviar = src.slice(src.indexOf("async function enviar"), src.indexOf("function activar"));
  assert.ok(enviar.indexOf('setTexto("")') > enviar.indexOf("await api.askProject"));
  assert.match(enviar.slice(enviar.indexOf("catch")), /setFallo\(w\.fallo\)/);
  const falla = enviar.slice(enviar.lastIndexOf("} catch {"));
  assert.doesNotMatch(falla, /setTexto|setFotos/);
  // On a computer the overlay and the panel have no animation; only the phone's sheet moves.
  assert.match(src, /data-open:animate-none data-closed:animate-none/);
  assert.doesNotMatch(src.replace(/max-sm:[^\s"]+/g, ""), /data-open:animate-in|slide-in-from/);
  // Both languages carry the same words (the I2-10 guard checks the shape; this checks the key hints exist).
  assert.deepEqual(Object.keys(PALETA_WORDS.es.teclas), Object.keys(PALETA_WORDS.en.teclas));
});

test("the rows come in sections: Pedir untitled, then Proyectos, then Páginas; five projects at most, every page", () => {
  const muchos = Array.from({ length: 8 }, (_, k) => ({ slug: `p${k}`, title: `Proyecto ${k}` }));
  const filas = filasDe("", muchos, pantallas, "p0");
  const grupos = agrupar(filas);
  assert.deepEqual(grupos.map((g) => [g.seccion, g.filas.length]), [[null, 1], ["proyectos", 5], ["paginas", 3]], "the pages are never pushed out");
  // Each row keeps its place in the whole list, so the arrows and aria-activedescendant run across sections.
  assert.deepEqual(grupos.flatMap((g) => g.filas.map((f) => f.n)), filas.map((_, n) => n));
  assert.deepEqual(agrupar(filasDe("@", proyectos, pantallas, "zeep")).map((g) => g.seccion), ["proyectos"]);
  assert.deepEqual([PALETA_WORDS.es.proyectos, PALETA_WORDS.es.paginas], ["Proyectos", "Páginas"]);
  // No «Ir a» on any row: the section title says what the rows are.
  const src = readFileSync(new URL("../ui/src/components/paleta/paleta.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /w\.ir\b/);
  assert.equal("ir" in PALETA_WORDS.es, false);
});

// ---- PLA-I123-1: the floating button, and what the Pedir bar at the foot of Proyectos did, now here
const leer = (f: string) => readFileSync(new URL(`../ui/src/${f}`, import.meta.url), "utf8");

test("the floating button: an icon named Pedir whose name opens beside it, no key drawn; «Lo pedido» beside it for the screen's project", () => {
  const h = React.createElement;
  const out = renderToStaticMarkup(h(MemoryRouter, { initialEntries: ["/?proyecto=micasa"] }, h(TooltipProvider, null, h(comp.PedirFlotante, { onAbrir: () => {}, proyectos }))));
  // PLA-I124-1: the names are in the markup, closed until the button is pointed at or focused, and never read twice.
  assert.match(out, /<button type="button" class="bi-flota-b bi-abre" aria-label="Pedir"[^>]*><svg[^]*<\/svg><span class="bi-abre-t" aria-hidden="true">Pedir<\/span><\/button>/);
  assert.equal(out.replace(/<[^>]+>/g, "").trim(), "Lo pedidoPedir", "the two names and no shortcut");
  assert.match(out, /href="\/\?v=pedir&amp;p=micasa"[^>]*aria-label="Lo pedido"|aria-label="Lo pedido"[^>]*href="\/\?v=pedir&amp;p=micasa"/);
  const css = leer("barra-inicio.css");
  assert.match(css, /\.bi-flota-b \{[^}]*min-width: 56px; height: 56px;/);
  assert.match(css, /\.bi-flota-past \{[^}]*min-width: 44px; height: 44px;/);
  assert.match(css, /\.bi-flota \.bi-abre-t \{ display: none; \}/, "a phone keeps the round button");
  assert.match(css, /\.bi-flota \{ right: [^}]*bottom: calc\(var\(--bi-nav, 76px\) \+ 12px/, "over the phone's tab bar");
  // PLA-I123: the pages end clear of it, by one rule of the shell.
  assert.match(css, /\.bi-shell:has\(\.bi-flota\) \{ --bi-libre: 96px; \}/);
  assert.match(css, /\.bi-shell:has\(\.bi-flota\) main :is\(\.tds-page, \.pan-col, [^{]*\{ padding-bottom: var\(--bi-libre\); \}/);
  assert.match(css, /main \.cor-bf-foot \{ padding-right: 150px; \}/, "Brief's footer ends to its left");
});

test("PLA-I123: a draft left in the palette marks the floating button, and its name says so", () => {
  assert.equal(hayBorrador("", 0), false);
  assert.equal(hayBorrador("  \n", 0), false);
  assert.equal(hayBorrador("Cambia el botón", 0), true);
  assert.equal(hayBorrador("", 1), true, "a picture alone");
  assert.equal(hayBorrador("@casa", 0), false, "picking a project is not a draft");
  const h = React.createElement;
  const boton = (borrador: boolean) => renderToStaticMarkup(h(MemoryRouter, null, h(TooltipProvider, null, h(comp.PedirFlotante, { onAbrir: () => {}, proyectos, borrador }))));
  assert.match(boton(true), /aria-label="Pedir: tienes un borrador"/);
  assert.match(boton(true), /<span class="bi-flota-dot" aria-hidden="true"/);
  assert.doesNotMatch(boton(false), /bi-flota-dot|borrador/);
  assert.match(leer("components/app-shell.tsx"), /<Paleta [^>]*onBorrador=\{setBorrador\}/);
  // Words that found a page or a project were a search: going there leaves no draft behind.
  assert.match(leer("components/paleta/paleta.tsx"), /setTexto\(""\);\s*onAbierta\(false\);\s*navigate\(f\.to\);/);
});

test("PLA-I123: another place opens it, in a mode when it names one; the words stay and the old mode comes back", () => {
  const g = globalThis as { window?: unknown };
  const had = g.window;
  const target = new EventTarget();
  const seen: unknown[] = [];
  target.addEventListener("plania:paleta-abrir", (e) => seen.push((e as CustomEvent).detail));
  g.window = target;
  try {
    comp.abrirPaleta();
    comp.abrirPaleta("pregunta");
  } finally {
    if (had === undefined) delete g.window;
    else g.window = had;
  }
  assert.deepEqual(seen, [null, "pregunta"]);
  assert.match(leer("components/pantalla/te-toca-abajo.tsx"), /onClick=\{\(\) => abrirPaleta\("pregunta"\)\}/);
  assert.match(leer("components/corriente/todo.tsx"), /onClick=\{\(\) => abrirPaleta\(\)\}/);
  const src = leer("components/paleta/paleta.tsx");
  const abre = src.slice(src.indexOf("const modoAntes"), src.indexOf("const borrador"));
  assert.match(abre, /modoAntes\.current = modo;\s*setModo\(pedido\);/);
  assert.doesNotMatch(abre, /setTexto|setFotos/, "a waiting draft keeps its words");
});

test("one Pedir: the bar at the foot and the project's own button are gone; the palette does what they did", () => {
  assert.throws(() => leer("components/corriente/pedir-bar.tsx"));
  assert.doesNotMatch(leer("components/corriente/pedir-flota.tsx"), /className=\{?[`"]cor-flota[ `"$]/);
  const src = leer("components/paleta/paleta.tsx");
  // A paused project is marked and resumed before a request, never for a question.
  assert.match(src, /if \(resumesOnSend\(enPausa\(slug\), modo\)\) \{\s*try \{\s*await api\.setProjectPaused\(slug, false\)/);
  assert.match(src, /pw\.option\(/);
  assert.match(src, /resumeAndAsk/);
  // Pictures: chosen, pasted or dropped, sent once the request has its key; a picture that fails never resends the words.
  assert.match(src, /uploadPedidoImages\(slug, r\.key, fotos\)/);
  assert.match(src, /pastedFiles\(e\.clipboardData\)/);
  assert.match(src, /e\.dataTransfer\?\.files/);
  // A question's toast opens it, and «Lo pedido» is a press away.
  assert.match(src, /label: p\.seeAnswer/);
  assert.match(src, /data-control="paleta-lo-pedido"/);
  // `/` opens it as ⌘K does.
  assert.match(src, /slashFocuses\(/);
});

test("the bar: one capsule whose names open beside their icons, the live dot and «Más» inside it, still under the pointer (PLA-I124-1)", () => {
  const css = leer("barra-inicio.css");
  assert.match(css, /\.bi-place \{[^}]*min-width: 44px; height: 44px;/);
  assert.match(css, /\.bi-abre-t \{ display: grid; grid-template-columns: minmax\(0, 0fr\); margin-left: 0; opacity: 0; overflow: hidden;/, "a name is closed at rest");
  assert.match(css, /\.bi-abre-t \{[^}]*transition: grid-template-columns var\(--bi-abre-dur\)/, "it opens to its own width, in one time set in one place");
  assert.match(css, /\.bi-abre:focus-visible \.bi-abre-t, \.bi-abre\[aria-current="page"\] \.bi-abre-t \{ grid-template-columns: minmax\(0, 1fr\);/, "the place he is in keeps its name open");
  assert.match(css, /@media \(hover: hover\) \{ \.bi-abre:hover \.bi-abre-t \{ grid-template-columns: minmax\(0, 1fr\);/, "a finger's tap does not leave a name open");
  assert.match(css, /@media \(hover: none\) \{ \.bi-nav \.bi-abre-t \{ grid-template-columns: minmax\(0, 1fr\);/, "with no hover the places keep their names in sight");
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.bi-place,/);
  const shell = leer("components/app-shell.tsx");
  assert.match(shell, /className="bi-live" role="status" data-live-state=[^]*?<span className="sr-only">\{label\}<\/span>/, "a light: its word is only read aloud");
  assert.match(shell, /className="bi-mas" aria-label=\{w\.more\} data-control="mas">\s*<MenuIco/);
  assert.doesNotMatch(css, /\.bi-(live|mas)[^{,]*:hover/, "neither the light nor the menu's button changes under the pointer");
  assert.match(shell, /<div className="bi-capsula">\s*<ScreenHeaderNav[^]*?<LiveIndicator \/>\s*<MoreMenu/);
  assert.doesNotMatch(shell, /Tooltip/, "nothing in the bar is a tooltip");
  assert.doesNotMatch(shell, /PaletaBoton/);
});
