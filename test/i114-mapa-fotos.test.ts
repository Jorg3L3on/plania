// PLA-I114: photos in the Mapa and asking with a photo. Pedir floats only on Panel and Todo (1), a screen's photo opens
// big (2), «Pedir un cambio aquí» opens Pedir with the screen's card (3), and the Mapa takes the missing photos (4).
// Server-rendered with fake data, and the pure parts without a browser.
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
const flota = await load("components/corriente/pedir-flota.tsx");
const h = React.createElement;
const html = (el: React.ReactElement) => renderToStaticMarkup(h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, { initialEntries: ["/ceo?proyecto=filmia"] }, el)));
const pageSrc = readFileSync(new URL("../ui/src/pages/corriente.tsx", import.meta.url), "utf8");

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

test("I114-1: the floating Pedir button shows on Panel and Todo only", () => {
  assert.equal(lib.pedirFlotaShows("panel"), true);
  assert.equal(lib.pedirFlotaShows("todo"), true);
  for (const tab of ["mapa", "equipo", "maquinas", "marca", "camino", "ajustes", "hecho", "motores"]) assert.equal(lib.pedirFlotaShows(tab), false, tab);
  assert.equal(lib.pedirFlotaShows(null), false);
  // The page passes the tab's answer; without the button the panel still waits hidden, so it can be opened on purpose.
  const at = pageSrc.indexOf("<PedirFlota");
  assert.match(pageSrc.slice(at, at + 200), /fab=\{pedirFlotaShows\(at\.tab\)\}/);
  const off = html(h(flota.PedirFlota, props({ fab: false })));
  assert.ok(!/class="cor-flota( quiet)?"/.test(off) && !off.includes("data-pedir-flota="), "no button");
  assert.match(off, /class="cor-portal cor-flota-back[^"]*" hidden=""/);
  assert.match(html(h(flota.PedirFlota, props())), /<button type="button" class="cor-flota"/);
});
