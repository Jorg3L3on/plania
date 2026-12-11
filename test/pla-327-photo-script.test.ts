// PLA-327: a muestra step that finds nothing is the delivery's mistake. The fill «input[type=text]» also tries inputs
// written with no type; the screen says a retake will not help and offers «Pedir cambios» instead.
import assert from "node:assert/strict";
import { test } from "node:test";
import { useTestEnv } from "./helpers.js";

useTestEnv();
const { fillFallback } = await import("../src/captures/run.js");
const load = async (p: string) => (await import(new URL(`../ui/src/${p}`, import.meta.url).href)) as Record<string, any>;
const { photoFailNote } = await load("lib/probador.ts");
const { sinFotosOf } = await load("lib/ficha-paso.ts");

test("a fill on [type=text] also tries the same selector with no type attribute; other selectors are left alone", () => {
  assert.equal(fillFallback("input[type=text]"), "input:not([type])");
  assert.equal(fillFallback('form input[type="text"]'), "form input:not([type])");
  assert.equal(fillFallback("input[type='TEXT']"), "input:not([type])");
  assert.equal(fillFallback("#grupo-nombre"), null);
  assert.equal(fillFallback("input[type=email]"), null);
  // Called twice in a row (the global regex keeps no state between calls).
  assert.equal(fillFallback("input[type=text]"), "input:not([type])");
});

const failedState = (over: Record<string, unknown> = {}) => ({ state: "lista", attempts: 2, error: "No salió ninguna foto de la entrega: En /grupo no hay input[type=text]", commit: null, at: new Date().toISOString(), machine: false, ...over });

test("the card says the photo steps are wrong, not the machine; a machine failure keeps its own line", () => {
  const script = photoFailNote({ state: failedState({ script: true }) }, "es");
  assert.match(script.script!, /Volver a tomarlas no lo arregla: pídele cambios/);
  assert.equal(script.machine, null);
  const machine = photoFailNote({ state: failedState({ machine: true }) }, "es");
  assert.equal(machine.script, null);
  assert.ok(machine.machine);
  assert.equal(photoFailNote({ state: failedState() }, "es").script, null);
});

test("the step page offers no retake for a broken photo step and says what to do", () => {
  const step = { icon: "you", evidence: [] };
  const broken = sinFotosOf({ state: failedState({ script: true }), muestra: null, vistas: [] }, step);
  assert.equal(broken.retake, false);
  assert.match(broken.how!, /pídele cambios/);
  const fallo = sinFotosOf({ state: failedState({ script: true, state: "fallo" }), muestra: null, vistas: [] }, step);
  assert.equal(fallo.retake, false);
  const other = sinFotosOf({ state: failedState(), muestra: null, vistas: [] }, step);
  assert.equal(other.retake, true, "any other failure keeps «Volver a tomar las fotos»");
  assert.equal(other.how, null);
});
