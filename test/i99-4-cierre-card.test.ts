// PLA-I99-4 browser pass: the module review card's close part stays one screen tall at 100% (1440x800 and 390 wide).
// The photos are one row of thumbnails (a phone photo in a portrait box), the findings fold behind one line, blocking
// ones first when open. Pure logic and a render, no database and no browser.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

(globalThis as { React?: unknown }).React = React;

const cierre = await import("../ui/src/lib/cierre.js");
const { SECCIONES, ajustesWords } = await import("../ui/src/lib/ajustes.js");
const pendiente = (await import(new URL("../ui/src/components/corriente/pendiente.tsx", import.meta.url).href)) as Record<string, any>;

const photo = (n: number, viewport: "desktop" | "phone") => ({ label: `Página ${n}`, path: `p${n}`, viewport, image_url: `/api/projects/x/captures/${viewport}-${n}.png` });
const finding = (n: number, blocks: boolean) => ({ step: null, step_title: n % 2 ? `Paso ${n}` : null, what: `Hallazgo ${n}`, where: `src/a${n}.ts:1`, blocks });
const card = (photos: number, findings: number, blocking: number[]) => ({
  photos: Array.from({ length: photos }, (_, i) => photo(i + 1, i < photos / 2 ? "desktop" : "phone")),
  findings: Array.from({ length: findings }, (_, i) => finding(i + 1, blocking.includes(i + 1))),
  notes: null,
  qa: true,
});

test("the findings fold behind one line that counts them and the blocking ones; open, blocking ones come first", () => {
  const c = card(4, 3, [3]);
  assert.equal(cierre.cierreQaLinea(c, "es"), "QA revisó la iniciativa completa: 3 hallazgos, 1 hay que corregirlo");
  assert.equal(cierre.cierreQaLinea(card(12, 8, [2, 5]), "es"), "QA revisó la iniciativa completa: 8 hallazgos, 2 hay que corregirlos");
  assert.equal(cierre.cierreQaLinea(card(1, 0, []), "es"), "QA revisó la iniciativa completa: nada que corregir");
  assert.equal(cierre.cierreQaLinea(card(1, 1, []), "en"), "QA reviewed the whole initiative: 1 finding");
  const h = cierre.cierreHallazgos(card(12, 8, [2, 5]), "es");
  assert.deepEqual(h.map((x) => x.texto), ["Hallazgo 2", "Hallazgo 5", "Hallazgo 1", "Hallazgo 3", "Hallazgo 4", "Hallazgo 6", "Hallazgo 7", "Hallazgo 8"]);
  assert.deepEqual([h[0]!.donde, h[1]!.donde], ["En la iniciativa", "En «Paso 5»"]);
});

test("a phone photo gets a portrait thumbnail and a desktop one a landscape thumbnail", () => {
  const t = cierre.cierreTiras(card(4, 0, []), "es");
  assert.deepEqual(t.map((x) => x.forma), ["pantalla", "pantalla", "telefono", "telefono"]);
  assert.equal(t[2]!.texto, "Página 3 · en el teléfono");
  const css = readFileSync(new URL("../ui/src/index.css", import.meta.url), "utf8");
  assert.match(css, /\.cor-cierre-tira\[data-forma="telefono"\] \{ aspect-ratio: 390 \/ 844; \}/);
  assert.match(css, /\.cor-cierre-tiras \{ display: flex;[^}]*overflow-x: auto;/, "one row, never a grid that grows down");
});

test("the card renders 12 photos as one row of buttons and only the summary line of 8 findings", () => {
  const html = renderToStaticMarkup(React.createElement(pendiente.Cierre, { c: card(12, 8, [2, 5]) }));
  assert.equal((html.match(/class="cor-cierre-tira"/g) ?? []).length, 12);
  assert.equal((html.match(/data-forma="telefono"/g) ?? []).length, 6);
  assert.match(html, /La iniciativa completa: 12 fotos · toca una para verla grande/);
  assert.match(html, /8 hallazgos, 2 hay que corregirlos · <button[^>]*aria-expanded="false"[^>]*>Ver<\/button>/);
  assert.doesNotMatch(html, /cor-cierre-hallazgos|Hallazgo 1/, "folded until «Ver»");
  assert.doesNotMatch(html, /figcaption|cor-reel/, "no big photo grid");
  const nada = renderToStaticMarkup(React.createElement(pendiente.Cierre, { c: card(2, 0, []) }));
  assert.doesNotMatch(nada, />Ver</, "nothing to open when QA found nothing");
});

test("Ajustes says when the checks run now that some run at the close", () => {
  assert.match(SECCIONES.pruebas.texto, /«En cada paso» corren con cada entrega; los de «Al cerrar la iniciativa», una sola vez/);
  assert.doesNotMatch(SECCIONES.pruebas.texto, /QA los corre en orden en cada entrega/);
  assert.match(ajustesWords("en").secciones.pruebas.texto, /«At the initiative's close» ones run once/);
});
