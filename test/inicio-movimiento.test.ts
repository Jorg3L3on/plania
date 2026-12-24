// The home page sits open all day, so its motion only marks a change while the owner watches: a count that moves, a warning
// that changes. Nothing loops.
// Read from the sources; no browser, no database.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p: string) => readFileSync(new URL(`../ui/src/${p}`, import.meta.url), "utf8");

// PLA-373: the old nav and its animated Bandeja badge are gone (Bandeja's count sits in the «…» menu); the header's one
// count is Te toca's.
test("the Te toca count: it rolls, and nothing loops on a page open all day", () => {
  const nav = read("components/main-nav.tsx");
  const badge = nav.slice(nav.indexOf("const ScreenBadge"), nav.indexOf("export const ScreenHeaderNav"));
  assert.match(badge, /<Cifra value=\{n\} \/>/);
  assert.doesNotMatch(badge, /repeat|animate-ping|infinite/, "no loop on a page open all day");
});

test("La máquina's warning crossfades when it changes, and not on first paint", () => {
  const parts = read("components/home/la-maquina.tsx");
  const cambia = parts.slice(parts.indexOf("function Cambia"), parts.indexOf("const Apagadas"));
  assert.match(cambia, /<AnimatePresence initial=\{false\} mode="popLayout">/);
  assert.match(parts, /<Cambia clave=\{pendiente\}>/);
  assert.doesNotMatch(parts, /repeat|infinite/, "no loop on a page open all day");
  const css = read("todos.css");
  assert.match(css, /prefers-reduced-motion: reduce\) \{[^@]*\.tds-v:is\(:hover, :active\) \{ transform: none; \}/);
});
