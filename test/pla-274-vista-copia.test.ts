// PLA-274 (guided test, 2026-12-05): a delivery card read «Sin vista previa» right above its own ANTES / DESPUÉS
// photos, and «Pruébala en vivo» sat on «Entrando…» for minutes after the in-app browser refused its popup, with no
// plain link to the copy. Pure where it can be; one render of the big card with the photos read seeded. No database.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

type Json = Record<string, any>;
(globalThis as { React?: unknown }).React = React;
const load = async (p: string) => (await import(new URL(`../ui/src/${p}`, import.meta.url).href)) as Record<string, any>;
const v2 = await load("lib/v2.ts");
const probador = await load("lib/probador.ts");
const copia = await load("lib/copia-vivo.ts");
const entregaWords = await load("lib/entrega-words.ts");
const pend = await load("components/corriente/pendiente.tsx");

const still = { image_url: "/img/x.png", width: 1440, height: 900 };
const side = (s: Json | null) => ({ still: s, missing: false, error: null });
const vista = (antes: Json | null, despues: Json | null) => ({ key: "inicio", label: "Inicio", path: "/inicio", kind: "cambio", desktop: { antes: side(antes), despues: side(despues) }, phone: { antes: side(null), despues: side(null) } });
const read = (vistas: Json[], muestra: Json | null = { pages: [] }) => ({ key: "ABC-1", muestra, state: null, vistas, entrega: null });

test("the card shows photos when the first view has an antes or después still", () => {
  assert.equal(probador.hasShots(read([vista(still, still)])), true);
  assert.equal(probador.hasShots(read([vista(null, still)])), true, "a new screen: only después");
  assert.equal(probador.hasShots(read([vista(null, null)])), false, "frames without stills are not photos");
  assert.equal(probador.hasShots(read([vista(still, still)], null)), false, "no muestra: the card draws no photos");
  assert.equal(probador.hasShots(read([])), false);
  assert.equal(probador.hasShots(undefined), false);
});

test("«Sin vista previa» only when the card has neither a preview nor photos", () => {
  assert.deepEqual(v2.previewPart({ preview_url: "https://preview.test" }, true), { href: "https://preview.test" }, "a preview is still a link");
  assert.deepEqual(v2.previewPart({ preview_url: "https://preview.test" }, false), { href: "https://preview.test" });
  assert.equal(v2.previewPart({ preview_url: null }, true), null, "photos on the card: nothing said");
  assert.equal(v2.previewPart({ preview_url: null }, false), "none");
});

const actsFake = (() => {
  const noop = () => undefined;
  return { refresh: noop, decisions: { decide: noop, withActed: (d: Json[]) => d, busy: null, errors: {}, prefill: {}, setPrefill: noop }, busy: null, autoAccept: noop, autoInvisible: noop };
})();
const delivery = { id: "d-1", project: "tienda", title: "Galería de fotos", kind: "pr", options: null, actions: ["fusionar", "cambios"], state: null, at: "2026-12-05T10:00:00Z", ref: "ABC-1", detail: null, links: [], evidence: { verdict: "pass", kind: "test", cite: "pnpm test", pass: 617, fail: 0, at: "2026-12-05T10:00:00Z" }, files: 2, preview_url: null, hold: null };
const render = (data: Json | null, big = true) => {
  const client = new QueryClient();
  if (data) client.setQueryData(["probador", "tienda", "ABC-1"], data);
  const p = { slug: "tienda", title: "Tienda", paused: false };
  return renderToStaticMarkup(
    React.createElement(QueryClientProvider, { client }, React.createElement(MemoryRouter, null, React.createElement(pend.Pendiente, { d: delivery, p, acts: actsFake, links: { entrega: () => "/e", publicar: () => "/pub", project: () => "/p" }, big }))),
  );
};

test("the big delivery card with photos does not say «Sin vista previa»; without photos it still does", () => {
  const withPhotos = render(read([vista(still, still)]));
  assert.ok(withPhotos.includes("data-shots"), "the photos are on the card");
  assert.ok(withPhotos.includes("Pruebas: 617 pasan · 0 fallan (pnpm test) · 2 archivos cambiados"));
  assert.equal(withPhotos.includes("Sin vista previa"), false);
  assert.equal(withPhotos.includes("cambiados · <"), false, "no dangling separator");
  const noPhotos = render(read([vista(null, null)]));
  assert.ok(noPhotos.includes("Sin vista previa"));
  assert.ok(render(null, false).includes("Sin vista previa"), "the small card draws no photos");
});

test("the live-copy control: a link once the copy answers, «Entrando…» for at most ENTER_WAIT_MS, then the copy's own address", () => {
  const live = { phase: "live", url: "http://localhost:4123" };
  const t0 = 1_000_000;
  const c = (o: Json) => copia.copiaControl({ live, vivo: null, path: "/inicio", askedAt: null, now: t0, ...o });
  assert.deepEqual(c({}), { kind: "open" }, "on, not asked yet");
  assert.deepEqual(c({ askedAt: t0, now: t0 + 1000 }), { kind: "entering" });
  assert.deepEqual(c({ askedAt: t0, now: t0 + 3000, vivo: { url: "http://localhost:4350" } }), { kind: "link", href: "http://localhost:4350/inicio", signed: true }, "the signed-in copy answers: a link");
  assert.deepEqual(c({ vivo: { url: "http://localhost:4350/" } }), { kind: "link", href: "http://localhost:4350/inicio", signed: true }, "already answering when the card opens");
  assert.deepEqual(c({ askedAt: t0, now: t0 + copia.ENTER_WAIT_MS }), { kind: "link", href: "http://localhost:4123/inicio", signed: false }, "«Entrando…» ends: the copy's own address");
  assert.deepEqual(c({ askedAt: t0, now: t0 + 10, vivo: { url: null } }), { kind: "link", href: "http://localhost:4123/inicio", signed: false }, "a failed answer ends the wait at once");
  assert.deepEqual(copia.copiaControl({ live: { phase: "live", url: null }, vivo: null, path: null, askedAt: t0, now: t0 + copia.ENTER_WAIT_MS }), { kind: "open" }, "no address at all: it can be asked again");
  assert.deepEqual(c({ live: { phase: "starting", url: null } }), { kind: "off" });
  assert.deepEqual(c({ live: null }), { kind: "off" });
  assert.deepEqual(c({ path: null, vivo: { url: "http://localhost:4350" } }), { kind: "link", href: "http://localhost:4350", signed: true });
  assert.deepEqual(copia.copiaControl({ live: { phase: "stopped", url: null }, vivo: { url: "http://localhost:4350" }, path: null, askedAt: null, now: t0 } as never), { kind: "off" }, "review fix: a copy that is off links nowhere, even with its old address remembered");
  assert.ok(copia.ENTER_POLL_MS < copia.ENTER_WAIT_MS);
});

test("a refused popup is null, whether the browser returns null or throws; a tab that will not move says so", () => {
  assert.equal(copia.openBlank(undefined), null);
  assert.equal(copia.openBlank(() => null), null);
  assert.equal(
    copia.openBlank(() => {
      throw new Error("blocked");
    }),
    null,
  );
  const tab = { location: { href: "about:blank" }, opener: {} as unknown, closed: false, close() { this.closed = true; } };
  assert.equal(copia.openBlank(() => tab), tab);
  assert.equal(copia.sendTab(tab, "http://localhost:4350/inicio"), true);
  assert.equal(tab.location.href, "http://localhost:4350/inicio");
  assert.equal(tab.opener, null);
  assert.equal(copia.sendTab(null, "http://x"), false);
  const shut = { location: { href: "" }, opener: null, closed: false, close() { this.closed = true; } };
  assert.equal(copia.sendTab(shut, null), false);
  assert.equal(shut.closed, true, "no address: the blank tab closes");
  const stuck = {
    get location(): { href: string } {
      throw new Error("cross-origin");
    },
    opener: null,
    close() {},
  };
  assert.equal(copia.sendTab(stuck, "http://x"), false);
});

test("the card renders the copy as a plain link with plain words, and polls while it waits", () => {
  const es = entregaWords.ENTREGA_WORDS.es;
  assert.equal(es.openCopy, "Abrir la copia");
  assert.ok(es.copySlow && !/sandbox|PLA-|localhost/i.test(es.copySlow));
  const src = readFileSync(new URL("../ui/src/components/corriente/entrega.tsx", import.meta.url), "utf8");
  assert.match(src, /control\.kind === "link" &&/);
  assert.match(src, /href=\{control\.href\} target="_blank" rel="noopener noreferrer" data-control="abrir-copia"/);
  assert.match(src, /api\s*\.vivoEstado\(p\.slug\)/);
  assert.match(src, /\}, ENTER_POLL_MS\);/);
  assert.doesNotMatch(src, /setOpening/, "«Entrando…» is derived, never left set");
  const api = readFileSync(new URL("../ui/src/lib/api.ts", import.meta.url), "utf8");
  assert.match(api, /vivoEstado: \(slug: string\) => request<\{ vivo: VivoRead \| null \}>\("GET", `\/projects\/\$\{encodeURIComponent\(slug\)\}\/entrega\/vivo`\)/);
});
