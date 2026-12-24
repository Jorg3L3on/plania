// La máquina's towers and windows (ui/src/lib/ciudad.ts). Pure, no database.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CABEN, ciudadDe, vecina } from "../ui/src/lib/ciudad.js";
import type { FootprintItem } from "../ui/src/lib/types.js";

let n = 0;
const item = (over: Partial<FootprintItem>): FootprintItem =>
  ({ id: `f${++n}`, kind: "database", state: "live", locator: `db${n}`, project: "zigzag", repo: "zigzag", details: {}, first_seen_at: "2026-12-01T00:00:00Z", ...over }) as FootprintItem;
const suelta = (over: Partial<FootprintItem> = {}) => item({ state: "orphan", project: null, repo: null, ...over });
const torre = (items: FootprintItem[], id: string) => ciudadDe(items).torres.find((t) => t.id === id)!;

test("an empty machine is three dark towers", () => {
  const { torres, sueltas } = ciudadDe([]);
  assert.deepEqual(torres.map((t) => [t.id, t.total, t.apagadas, t.ventanas.length, t.mas]), [["puertos", 0, 4, 0, 0], ["bases", 0, 12, 0, 0], ["copias", 0, 2, 0, 0]]);
  assert.deepEqual(sueltas, []);
});

test("each kind goes to its tower: green for a live port, quiet in use, amber when it needs a look", () => {
  const { torres } = ciudadDe([item({ kind: "server", locator: "port:3069" }), item({}), suelta(), item({ kind: "worktree", state: "stale" })]);
  assert.deepEqual(torres.map((t) => t.ventanas.map((v) => v.luz)), [["viva"], ["casa", "suelta"], ["suelta"]]);
});

test("what stopped has no window; Plania's own server and the shared ones are not live ports", () => {
  const items = (["gone", "ghost", "released", "self", "system"] as const).map((state) => item({ kind: "server", state }));
  assert.equal(torre(items, "puertos").total, 0);
  // The machine's own databases are databases, as the machine's page counts them.
  assert.equal(torre([item({ state: "system", project: null, repo: null }), item({ state: "gone" })], "bases").total, 1);
});

test("a fourth tower only for other things that need a look", () => {
  assert.equal(ciudadDe([item({ kind: "service", state: "system" }), item({ kind: "container" })]).torres.length, 3);
  const { torres, sueltas } = ciudadDe([suelta({ kind: "container" }), item({ kind: "browser" })]);
  assert.deepEqual([torres.length, torres[3]!.id, torres[3]!.total, sueltas.length], [4, "otros", 1, 1]);
});

test("more than fit: the last window says how many, both lights stay, and the count is whole", () => {
  const t = torre([...Array.from({ length: 31 }, () => item({})), ...Array.from({ length: 9 }, () => suelta())], "bases");
  assert.equal(t.ventanas.length, CABEN.bases - 1);
  assert.equal(t.ventanas.length + t.mas, 40);
  assert.equal(t.apagadas, 0);
  const luces = new Set(t.ventanas.map((v) => v.luz));
  assert.ok(luces.has("casa") && luces.has("suelta"));
  // One that needs a look among many is never hidden behind «+N».
  assert.equal(torre([...Array.from({ length: 60 }, () => item({})), suelta()], "bases").ventanas.filter((v) => v.luz === "suelta").length, 1);
  // Exactly full: every window is its own.
  const lleno = torre(Array.from({ length: 12 }, () => item({})), "bases");
  assert.deepEqual([lleno.ventanas.length, lleno.mas, lleno.apagadas], [12, 0, 0]);
});

test("what needs a look goes tower by tower, the oldest first, with the ones that have no window too", () => {
  const nueva = suelta({ first_seen_at: "2026-12-20T00:00:00Z" });
  const vieja = suelta({ first_seen_at: "2026-11-01T00:00:00Z" });
  const sinFecha = suelta({ first_seen_at: null });
  const puerto = suelta({ kind: "server" });
  assert.deepEqual(ciudadDe([nueva, sinFecha, vieja, puerto]).sueltas.map((v) => v.id), [puerto.id, vieja.id, nueva.id, sinFecha.id]);
  assert.equal(ciudadDe(Array.from({ length: 30 }, () => suelta())).sueltas.length, 30);
});

test("next and previous go round", () => {
  const { sueltas } = ciudadDe([suelta({ id: "a", locator: "a" }), suelta({ id: "b", locator: "b" }), suelta({ id: "c", locator: "c" })]);
  assert.equal(vecina(sueltas, "a", 1), "b");
  assert.equal(vecina(sueltas, "c", 1), "a");
  assert.equal(vecina(sueltas, "a", -1), "c");
  assert.equal(vecina([], "a", 1), null);
});
