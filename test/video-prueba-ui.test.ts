// PLA-I84-4 (Video de prueba, the fork's PLA-I3-10): the delivery card's clip block, built by a pure function from the
// server's read and rendered with react-dom/server (no browser, seeded reads). The words live in
// ui/src/lib/video-prueba.ts. Plania took the frames itself, so the reviewer line says Plania checked it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as { React?: unknown }).React = React;
const load = async (p: string) => (await import(new URL(`../ui/src/${p}`, import.meta.url).href)) as Record<string, any>;
const vp = await load("lib/video-prueba.ts");
const player = await load("components/corriente/video-prueba.tsx");
const h = React.createElement;
const text = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

type Json = Record<string, any>;
const CAPTION = "Cuando yo pago un pedido, veo el recibo con mi nombre";
const REVIEWED = "Lo comprobó Plania, no el que lo construyó";
const side = (n: number, s: string, stuck = false) => ({ url: `/api/projects/tienda/world/TND-1/clips/c1/${n}/${s}.png`, width: 1440, height: 900, ...(stuck ? { stuck: true } : {}) });
const clip = (patch: Json = {}): Json => ({
  id: "c1",
  behaviour_id: "b1",
  caption: CAPTION,
  duration_ms: 3000,
  frames: [
    { ms: 1500, old: side(0, "old"), new: side(0, "new") },
    { ms: 1500, old: side(1, "old", true), new: side(1, "new") },
  ],
  recorded_at: "2026-12-04T10:00:00Z",
  by_plania: true,
  current: true,
  others: { ok: 3, total: 3 },
  ...patch,
});
const read = (clips: Json[], on = true, missing: Json[] = []) => ({ key: "TND-1", on, clips, missing });

test("I84-4 #3: the clip block carries the owner's words, old left failing, new right passing, Plania's line and «Nada más cambió»", () => {
  const [b] = vp.clipBlocks(read([clip()]), "es");
  assert.equal(b.caption, CAPTION, "the caption is the behaviour's own text, unchanged");
  assert.equal(b.left, "Antes: falla");
  assert.equal(b.right, "Ahora: funciona");
  assert.equal(b.reviewed, REVIEWED);
  assert.equal(b.others, "Nada más cambió: 3 de 3 siguen bien");
  assert.equal(b.othersOk, true);
  assert.equal(b.length, "3 s");
  assert.deepEqual(b.starts, [0, 1500]);
  assert.equal(b.durationMs, 3000);
  assert.equal(b.title, "Video de prueba");
  const [en] = vp.clipBlocks(read([clip()]), "en");
  assert.equal(en.reviewed, "Checked by Plania, not by whoever built it");
  assert.equal(en.caption, CAPTION, "the owner's words are never translated or rewritten");
});

test("I84-4 #3: «Nada más cambió» is not invented: no count, no line; fewer than all, said plainly", () => {
  assert.equal(vp.clipBlocks(read([clip({ others: null })]), "es")[0].others, null);
  assert.equal(vp.clipBlocks(read([clip({ others: { ok: 0, total: 0 } })]), "es")[0].others, null);
  const some = vp.clipBlocks(read([clip({ others: { ok: 1, total: 2 } })]), "es")[0];
  assert.equal(some.others, "Ojo: solo 1 de 2 siguen bien");
  assert.equal(some.othersOk, false);
});

test("I84-4 #3: no block without the world, for a clip that no longer proves the behaviour, one not Plania's, or one with no frames; «Sin video» only when the delivery has no views", () => {
  assert.deepEqual(vp.clipBlocks(null), []);
  assert.deepEqual(vp.clipBlocks(read([clip()], false)), []);
  assert.deepEqual(vp.clipBlocks(read([clip({ current: false })])), []);
  assert.deepEqual(vp.clipBlocks(read([clip({ by_plania: false })])), []);
  assert.deepEqual(vp.clipBlocks(read([clip({ frames: [] })])), []);
  assert.equal(vp.clipMissingLine(read([])), null);
  assert.equal(vp.clipMissingLine(read([], false, [{ behaviour_id: "b1", caption: CAPTION, reason: "no_views" }])), null);
  assert.equal(vp.clipMissingLine(read([], true, [{ behaviour_id: "b1", caption: CAPTION, reason: "no_views" }]), "es"), "Sin video: la entrega no tiene vistas para fotografiar");
  // PLA-I88-9: every reason the server gives has its line; before, a proven behaviour with views and no clip said nothing.
  assert.equal(vp.clipMissingLine(read([], true, [{ behaviour_id: "b1", caption: CAPTION, reason: "not_taken" }]), "es"), "Sin video: Plania no pudo fotografiar la prueba");
  assert.equal(vp.clipMissingLine(read([], true, [{ behaviour_id: "b1", caption: CAPTION, reason: "real_data" }]), "es"), "Sin video: el proyecto trabaja con datos reales y Plania no lo graba");
  // finish hands the views it brings to its own pass, which runs before they are written.
  const surface = readFileSync(new URL("../src/mcp/agent-surface.ts", import.meta.url), "utf8");
  assert.ok(surface.indexOf("worldCheck(db, p, input.key, ctx, sample.muestra)") > surface.indexOf("const sample = await muestraCheck("));
});

test("I84-4 #2: playback walks the frames by their timings and stops on the last; a step goes to the next frame and back to the first", () => {
  const [b] = vp.clipBlocks(read([clip()]), "es");
  assert.deepEqual([0, 1499, 1500, 2999, 3000, 99_999].map((ms) => vp.frameAt(b, ms)), [0, 0, 1, 1, 1, 1]);
  assert.deepEqual([vp.nextStart(b, 0), vp.nextStart(b, 1)], [1500, 0]);
});

function card(data: Json | null): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (data) qc.setQueryData(["world-clips", "tienda", "TND-1"], data);
  return renderToStaticMarkup(h(QueryClientProvider, { client: qc }, h(player.VideoPrueba, { slug: "tienda", taskKey: "TND-1" })));
}

test("I84-4 #2/#3: the card's block renders from the seeded read: old on the left, new on the right, every line, play and step", () => {
  const html = card(read([clip()]));
  assert.match(html, /data-video-prueba/);
  assert.match(html, /data-clip="c1"/);
  const oldAt = html.indexOf('data-side="old"');
  const newAt = html.indexOf('data-side="new"');
  assert.ok(oldAt > 0 && newAt > oldAt, "old comes first (left), new second (right)");
  assert.ok(html.includes("/clips/c1/0/old.png") && html.includes("/clips/c1/0/new.png"));
  assert.match(html, /data-control="clip-play"[^>]*>Pausa</);
  assert.match(html, /data-control="clip-step"[^>]*>Siguiente</);
  const t = text(html);
  for (const line of ["Video de prueba", CAPTION, "Antes: falla", "Ahora: funciona", REVIEWED, "Nada más cambió: 3 de 3 siguen bien", "Cuadro 1 de 2"]) assert.ok(t.includes(line), `${line} in ${t}`);
  assert.equal(card(null), "", "no read (the world off or not loaded): nothing");
  assert.equal(card(read([], false)), "");
  assert.equal(card(read([clip({ current: false })])), "", "a stale clip is hidden");
  const none = card(read([], true, [{ behaviour_id: "b1", caption: CAPTION, reason: "no_views" }]));
  assert.match(none, /data-clip-missing[^>]*>Sin video: la entrega no tiene vistas para fotografiar</);
});

test("I84-4 #3: the card's clip words live in ui/src/lib, not in the component; the card mounts the block; the styles sit outside the phone block and respect reduced motion", () => {
  const src = readFileSync(new URL("../ui/src/components/corriente/video-prueba.tsx", import.meta.url), "utf8");
  for (const w of ["Lo comprobó", "Nada más cambió", "Antes: falla", "Ahora: funciona", "Sin video", "Ver paso a paso"]) assert.ok(!src.includes(w), `${w} is not spelled in the component`);
  assert.match(src, /prefers-reduced-motion: reduce/);
  const entrega = readFileSync(new URL("../ui/src/components/corriente/entrega.tsx", import.meta.url), "utf8");
  assert.match(entrega, /<VideoPrueba slug=\{p\.slug\} taskKey=\{d\.ref\} \/>/);
  const css = readFileSync(new URL("../ui/src/corriente.css", import.meta.url), "utf8");
  const at = css.indexOf(".cor-clip {");
  assert.ok(at > 0);
  // Every @media (max-width…) block before the rule is closed by then: the rule is at the top level.
  let depth = 0;
  for (const ch of css.slice(0, at)) depth += ch === "{" ? 1 : ch === "}" ? -1 : 0;
  assert.equal(depth, 0, ".cor-clip is not inside a media block");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.cor-clip/);
});
