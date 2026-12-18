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

// ---- 2: a screen's photo, big
const { SAMPLE_MAP } = await import("../src/screen/map/sample.js");
const D = await import("../ui/src/lib/mapa-door.js");
const NOW = Date.parse("2026-01-03T03:04:05.000Z");
const shot = (n: number) => ({ url: `/api/projects/tienda/captures/${n}.png`, takenAt: "2026-01-01T03:04:05.000Z" });
const mapOf = (photos: Record<string, { url: string; takenAt: string }>): any => ({
  status: "ok",
  framework: null,
  commit: null,
  home: SAMPLE_MAP.home ?? null,
  error: null,
  readAt: "2026-01-02T03:04:05.000Z",
  parts: SAMPLE_MAP.parts!.map((p: any) => ({ ...p, nameBy: "reader", screens: SAMPLE_MAP.screens!.filter((s: any) => s.part === p.key).length })),
  screens: SAMPLE_MAP.screens!,
  links: SAMPLE_MAP.links!,
  pieces: SAMPLE_MAP.pieces!,
  photos,
});

test("I114-2: the big view steps through the part's photographed screens, in the part's order, wrapping", () => {
  const map = mapOf({ "/cuenta": shot(1), "/cuenta/pedidos": shot(2), "/cesta": shot(3) });
  const t = D.photoTour(map, "/cuenta/pedidos", NOW, "es");
  assert.deepEqual(
    t.list.map((x: any) => x.route),
    ["/cuenta", "/cuenta/pedidos"],
    "only the part's own screens with a photo",
  );
  assert.equal(t.at, 1);
  assert.equal(t.list[0].url, "/api/projects/tienda/captures/1.png");
  assert.equal(D.tourStep(1, 2, 1), 0, "past the end wraps to the first");
  assert.equal(D.tourStep(0, 2, -1), 1, "before the first wraps to the last");
  assert.equal(D.tourStep(0, 0, 1), 0);
  // A screen with no photo opens nothing of its own: the tour starts at the part's first photo.
  assert.equal(D.photoTour(mapOf({ "/cuenta": shot(1) }), "/cuenta/pedidos", NOW, "es").at, 0);
  assert.deepEqual(D.photoTour(mapOf({}), "/nope", NOW, "es"), { list: [], at: 0 });
});

test("I114-2: the big view's words, and the screen panel's photo is a button that opens it", () => {
  const es = D.mapaDoorWords("es");
  assert.equal(es.grandePos(2, 6), "Pantalla 2 de 6");
  assert.equal(es.grandeOf("Mis listas"), "Foto de Mis listas, en grande");
  assert.equal(D.mapaDoorWords("en").verGrande, "View large");
  const src = readFileSync(new URL("../ui/src/components/corriente/mapa.tsx", import.meta.url), "utf8");
  assert.match(src, /<button ref=\{photoBtn\} type="button" className="mp-photo" onClick=\{\(\) => setGrande\(true\)\}/);
  assert.match(src, /e\.key === "Escape"[\s\S]{0,80}onClose\(\)/);
  assert.match(src, /e\.key === "ArrowRight" \|\| e\.key === "ArrowLeft"/);
});
