// PLA-109 (guided test PLA-86): the delivery card and the floor at a narrow pane. F-36: the two button groups wrap
// instead of running into the decision column. F-37: a photo still on its way says «Cargando la foto…» instead of an
// empty dark box. F-41: the stops' header shows three letters when its own width is small. PLA-93: the initiative
// ficha opens a delivery; Aceptar lives on the delivery's card. No browser: source and pure words.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const src = (f: string) => readFile(new URL(`../ui/src/${f}`, import.meta.url), "utf8");

test("PLA-109 F-37: a still says it is loading until its image arrives (PLA-I109: in the change's gallery)", async () => {
  const fotos = await src("components/corriente/fotos-cambio.tsx");
  assert.match(fotos, /onLoad=\{\(\) => setLoaded\(src\)\}/);
  assert.match(fotos, /<span className="fc-loading" role="status">/);
  assert.match(await src("lib/fotos-cambio.ts"), /cargando: "Cargando la foto…",/);
});

test("PLA-109 F-41: the header's three-letter names, without accents, switched by a container query", async () => {
  const hilo = await src("components/corriente/hilo.tsx");
  assert.match(hilo, /<span className="t">\{TINY\(p\)\}<\/span>/);
  // The same rule as TINY, on the stops' names: three letters without accents, none of them alike.
  const tiny = (n: string) => n.normalize("NFD").replace(/[\u0300-\u036f]/g, "").slice(0, 3);
  assert.match(hilo, /normalize\("NFD"\)\.replace\(\/\[\\u0300-\\u036f\]\/g, ""\)\.slice\(0, 3\)/);
  const names = ["Buzón", "Entendido", "Investigación", "Diseño", "Plan", "Lista", "Construcción", "Publicado"].map(tiny);
  assert.deepEqual(names, ["Buz", "Ent", "Inv", "Dis", "Pla", "Lis", "Con", "Pub"]);
  assert.equal(new Set(names).size, names.length);
  const css = await src("corriente.css");
  assert.match(css, /\.cor-hilo-wrap \{ display: block; min-width: 0; container-type: inline-size; \}/);
  assert.match(css, /@container \(max-width: 520px\) \{ \.cor-hilo\.head \.l, \.cor-hilo\.head \.s \{ display: none; \} \.cor-hilo\.head \.t \{ display: inline; \} \}/);
});

test("PLA-93: the ficha's «Te toca» opens a delivery instead of accepting it", async () => {
  const ficha = await src("components/corriente/ficha.tsx");
  // PLA-296: also hidden while a question on the step waits (the bar names it instead).
  assert.match(ficha, /\{accept && !dl && !asked && \(/);
});
