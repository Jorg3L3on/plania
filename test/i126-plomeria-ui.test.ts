// PLA-I126-2, PLA-I126-3: the sentences and the sums of Plomería and of «Limpiar tu Mac», without a browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { corridas, esperaDe, filaDe, macDe, onePerProgram, type PlomeriaProyecto } from "../ui/src/lib/plomeria.js";
import { liberado, pesoKb, porProyecto, type Copia } from "../ui/src/lib/limpieza.js";
import { LIMPIEZA } from "../ui/src/lib/limpieza-words.js";
import { PLOMERIA } from "../ui/src/lib/plomeria-words.js";

const now = (over: Partial<PlomeriaProyecto> = {}): PlomeriaProyecto => ({ slug: "a", working: [], queued: 0, saved: 0, spent: [], ...over });
const paso = (key: string, kind = "ticket") => ({ key, title: key, kind });
const fila = (n: PlomeriaProyecto, over: Partial<Parameters<typeof filaDe>[0]> = {}) => {
  const f = filaDe({ now: n, wait: { n: 0, questions: false }, paused: false, stopped: false, braked: false, ...over }, "es");
  return [f.tone, f.line, f.sub];
};

test("a project's row says who works, what waits for a turn, what waits on the owner, or that all is well", () => {
  const cc = { who: "Claude Code", role: null, steps: [paso("A"), paso("B")] };
  assert.deepEqual(fila(now({ working: [cc], queued: 1 }), { wait: { n: 1, questions: false } }), ["violet", "Claude Code trabaja en 2 pasos", "1 paso te espera · 1 paso espera turno"]);
  assert.deepEqual(fila(now({ working: [{ who: "Product Owner", role: "product-owner", steps: [paso("I", "idea")] }] })), ["violet", "Product Owner trabaja en una idea", null]);
  assert.deepEqual(fila(now({ working: [cc, { who: "Taller", role: "taller", steps: [paso("C")] }] }))[1], "Claude Code y Taller trabajan aquí");
  assert.deepEqual(fila(now({ queued: 2 }), { braked: true }), ["amber", "2 pasos esperan a que baje el plan", null]);
  assert.deepEqual(fila(now()), ["green", "Al día, sin nada pendiente", null]);
  assert.deepEqual(fila(now({ saved: 3 })), ["green", "Nada corriendo ahora", "3 pasos guardados"]);
  assert.deepEqual(fila(now({ saved: 46 }), { paused: true, wait: { n: 3, questions: true } }), ["amber", "3 preguntas te esperan · 46 pasos guardados", null]);
  assert.deepEqual(fila(now(), { paused: true }), ["grey", "Sin pasos pendientes", null]);
  assert.deepEqual(fila(now({ working: [cc] }), { stopped: true })[1], "Claude Code sigue en 2 pasos; lo demás, parado");
  assert.deepEqual(fila(now({ working: [{ who: "Taller", role: "taller", steps: [paso("C")] }] }), { stopped: true })[1], "Parado con todo");
});

test("what waits on the owner is Te toca's cards of that project", () => {
  const cards = [{ project: "a", kind: "pregunta" }, { project: "a", kind: "pregunta" }, { project: "b", kind: "listo" }];
  assert.deepEqual([esperaDe(cards, "a"), esperaDe(cards, "b"), esperaDe(cards, "c")], [{ n: 2, questions: true }, { n: 1, questions: false }, { n: 0, questions: false }]);
});

test("a program with several ports is one server; the Mac's size adds copies and databases", () => {
  const it = (kind: string, details: Record<string, unknown>, state = "live") => ({ kind, state, project: null, details });
  const items = [it("server", { pid: 1 }), it("server", { pid: 1 }), it("server", {}), it("server", {}), it("worktree", { size_kb: 1000 }), it("worktree", { size_kb: 9 }, "gone"), it("database", { size_bytes: 24 * 1024 })];
  assert.equal(onePerProgram(items).length, items.length - 1);
  assert.deepEqual(macDe(items), { kb: 1024, copies: 1, bases: 1, servers: 3 });
});

test("the same outcome again and again is told once, with how many times", () => {
  const r = (id: string, over = {}) => ({ id, agent: "t", role: "taller", project: "a", status: "fail", summary: "fail: x", ...over });
  assert.deepEqual(corridas([r("1"), r("2"), r("3", { status: "ok" }), r("4")]).map((x) => [x.run.id, x.times]), [["1", 2], ["3", 1], ["4", 1]]);
});

test("stopping says what closes, and what it closed", () => {
  const w = PLOMERIA.es;
  assert.match(w.stopBody(1, 2), /^Se cierra 1 corrida, se cancelan 2 que esperan turno y nada nuevo arranca\. Lo que tengas abierto en Claude Code sigue\./);
  assert.match(w.stopBody(0, 0), /^Nada nuevo arranca\./);
  assert.match(w.stoppedNow(1, 2), /^Se cerró 1 corrida y se cancelaron 2 que esperaban turno\./);
  assert.match(w.stoppedNow(0, 1), /^Se canceló 1 que esperaba turno\./);
  assert.match(w.stoppedNow(0, 0), /^Nada estaba corriendo\./);
});

test("cleaning: groups by project, says sizes, and never claims more than the disk gave back", () => {
  const c = (id: string, project: string, size_kb: number) => ({ id, project, title: project, size_kb }) as Copia;
  assert.deepEqual(porProyecto([c("1", "a", 1), c("2", "b", 5), c("3", "a", 2)]).map((g) => [g.id, g.copies.length, g.kb]), [["b", 1, 5], ["a", 2, 3]]);
  assert.deepEqual([pesoKb(512 * 1024), pesoKb(7 * 1024 * 1024)], ["512 MB", "7.0 GB"]);
  assert.equal(liberado([{ free_before: 0, free_after: 10 * 1024 }, { free_before: 10 * 1024, free_after: 30 * 1024 }], 100), 30);
  assert.equal(liberado([{ free_before: 0, free_after: 900 * 1024 }], 100), 100);
  assert.equal(liberado([{ free_before: 50, free_after: 10 }], 100), null, "something else filled the disk: no number");
  assert.match(LIMPIEZA.es.askBody(["«Paso»"]), /^No se puede deshacer\. Se pierden los cambios que solo están en «Paso»\./);
  assert.doesNotMatch(LIMPIEZA.es.askBody([]), /Se pierden/);
});
