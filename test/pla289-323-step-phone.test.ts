// PLA-289 / PLA-323: a step on a phone. The standalone step ficha's head wraps and the step page's cards stack, only
// under 640px. Layout is measured in the real-browser pass; this keeps the rules where they are.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = (f: string) => readFileSync(new URL(`../ui/src/${f}`, import.meta.url), "utf8");
const phone = (s: string, marker: string) => {
  const at = s.indexOf(marker);
  assert.ok(at >= 0, `${marker} is there`);
  const block = s.slice(at, s.indexOf("\n}\n", at) + 2);
  assert.match(block, /@media \(max-width: 639px\) \{/, "only on a phone");
  return block;
};

test("PLA-289: on a phone the standalone step ficha's head wraps, the title takes its own lines and «Ahora» wraps", () => {
  const b = phone(css("corriente.css"), "/* PLA-289:");
  assert.match(b, /\.cor-pficha \.cor-ficha-head \{ flex-wrap: wrap;/);
  assert.match(b, /\.cor-pficha \.cor-ficha-ids \{ flex: 1 1 100%; \}/);
  assert.match(b, /\.cor-pficha \.cor-ficha-head h2 \{[^}]*white-space: normal;/);
  assert.match(b, /\.cor-pficha \.cor-ficha-ahora \{ flex-wrap: wrap;/);
});

test("PLA-323: on a phone the step page's cards and photos stack in one column", () => {
  const b = phone(css("ficha-paso.css"), "/* PLA-323:");
  assert.match(b, /\.fs \{ flex: none; flex-direction: column; \}/);
  assert.match(b, /\.fs-left \{ width: auto; \}/);
  assert.match(b, /\.fs-view \{ flex: none; flex-direction: column; \}/);
});
