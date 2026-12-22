// PLA-I112-1: Pedir's panel in a project, with the form for the open project (no picker, tabs Nuevo / Lo pedido).
// PLA-I123-1: it has no button of its own; the Mapa opens it, and the shell's floating button is the one Pedir.
// Server-rendered with fake data; opening, focus, pictures and sending are checked in a browser.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as { React?: unknown }).React = React;
const load = async (p: string) => (await import(new URL(`../ui/src/${p}`, import.meta.url).href)) as Record<string, any>;
const flota = await load("components/corriente/pedir-flota.tsx");
const pedir = await load("components/corriente/pedir.tsx");
const h = React.createElement;
const html = (el: React.ReactElement) => renderToStaticMarkup(h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, { initialEntries: ["/ceo?proyecto=filmia"] }, el)));
const pageSrc = readFileSync(new URL("../ui/src/pages/corriente.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../ui/src/corriente.css", import.meta.url), "utf8");

const project = (over: Record<string, unknown> = {}): any => ({ slug: "filmia", title: "Filmia", paused: false, light: "ok", ...over });
const props = (over: Record<string, unknown> = {}) => ({
  p: project(),
  onAsk: async () => ({ ok: true }),
  onPictures: () => {},
  onResume: async () => {},
  pedidosTo: (s: string) => `/ceo?proyecto=${s}`,
  dudaTo: (s: string, id: string) => `/ceo?proyecto=${s}&ver=duda:${id}`,
  ...over,
});

test("I112-1 #1: the project's tabs have no Pedir bar at the foot; the panel is mounted once per project", () => {
  assert.doesNotMatch(pageSrc, /bottom=\{\(cosas\) => \(\s*<PedirBar/, "no bar at the foot of Panel or Todo");
  const at = pageSrc.indexOf("<PedirFlota");
  assert.ok(at > pageSrc.indexOf('className="cor-pbody"'), "beside the project's body, for every tab");
  assert.match(pageSrc.slice(at, at + 200), /key=\{project\.slug\}/, "a new project starts a new draft");
});

test("I112-1 #2: closed, it draws no button; the form waits hidden, not as a dialog", () => {
  const out = html(h(flota.PedirFlota, props()));
  assert.ok(!/class="cor-flota( quiet)?"/.test(out), "no button of its own");
  assert.match(out, /<div class="cor-portal cor-flota-back" hidden=""/);
  assert.ok(!out.includes('role="dialog"'), "a closed panel is no dialog (other keys check for one)");
  assert.match(out, /data-pedir-panel="true"/);
  assert.ok(!out.includes('id="pedir-para"'), "no project picker");
  assert.ok(!out.includes(`class="cor-pedir-h"`), "no page heading");
});

test("I112-1 #3: the panel's form: tabs, the three modes first, pictures, what happens next and Pedir", () => {
  const out = renderToStaticMarkup(
    h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, null, h(pedir.Pedir, { projects: [project()], initial: "filmia", onAsk: async () => ({ ok: true }), onPictures: () => {}, pedidosTo: () => "/t", onResume: async () => {}, panel: true }))),
  );
  assert.match(out, /role="tab" id="pedir-tab-nuevo" aria-selected="true"/);
  assert.match(out, /role="tab" id="pedir-tab-pasado" aria-selected="false"/);
  assert.equal((out.match(/data-mode="/g) ?? []).length, 3);
  assert.match(out, /data-pedir-modeline="forma"/);
  assert.match(out, /data-pedir-area/);
  assert.match(out, /Elegir imágenes/);
  assert.match(out, /class="cor-pedir-next"/);
  assert.match(out, /data-pedir-send/);
  // The page itself keeps its picker and heading.
  const page = renderToStaticMarkup(
    h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, null, h(pedir.Pedir, { projects: [project()], initial: "filmia", onAsk: async () => ({ ok: true }), onPictures: () => {}, pedidosTo: () => "/t", onResume: async () => {} }))),
  );
  assert.match(page, /id="pedir-para"/);
  assert.ok(!page.includes("data-pedir-panel"));
});

test("I112-1 #4: Pedir stays at the panel's foot", () => {
  assert.match(css, /\.cor-flota-back\[hidden\] \{ display: none; \}/);
  assert.match(css, /\.cor-pedirpage\.panel \.cor-pedir-form > \.cor-acts \{ position: sticky; bottom: 0;/);
});
