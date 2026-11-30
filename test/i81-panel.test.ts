// PLA-I81 (PLA-IDEA40): a project's Panel. Pure rules, no browser: the address (ui/src/lib/corriente.ts) and the
// circuit (ui/src/lib/circuito.ts). Fictional data.
import assert from "node:assert/strict";
import { test } from "node:test";

const load = async (rel: string) => (await import(new URL(`../ui/src/${rel}`, import.meta.url).href)) as Record<string, any>;
const lib = await load("lib/corriente.ts");
const cir = await load("lib/circuito.ts");
const { PANEL } = await load("lib/panel-words.ts");

test("I81-1: a project opens on its Panel; the list says its name; a thing or a step beside the list stays on the list", () => {
  assert.equal(lib.ENTRY, "panel");
  assert.equal(lib.TABS[0], "panel");
  assert.equal(lib.TABS[1], "todo");
  assert.equal(lib.atOf("?proyecto=tienda").tab, "panel");
  assert.equal(lib.searchOf({ slug: "tienda" }), "?proyecto=tienda");
  assert.equal(lib.searchOf({ slug: "tienda", tab: "panel" }), "?proyecto=tienda");
  assert.equal(lib.searchOf({ slug: "tienda", tab: "todo" }), "?proyecto=tienda&t=todo");
  assert.equal(lib.atOf("?proyecto=tienda&t=todo").tab, "todo");
  // Saved links of each kind open what they opened before: a thing over the list, a PR in Despliegue, a seat in Equipo.
  const things: [string, string, string][] = [
    ["?proyecto=tienda&ver=paso:TND-3", "todo", "paso"],
    ["?proyecto=tienda&ver=idea:TND-IDEA2", "todo", "idea"],
    ["?proyecto=tienda&ver=iniciativa:TND-I1", "todo", "iniciativa"],
    ["?proyecto=tienda&ver=entrega:d1", "todo", "entrega"],
    ["?proyecto=tienda&ver=pr:12", "camino", "pr"],
    ["?proyecto=tienda&ver=miembro:taller-tienda", "equipo", "miembro"],
  ];
  for (const [q, tab, kind] of things) {
    const at = lib.atOf(q);
    assert.equal(at.tab, tab, q);
    assert.equal(at.ver.kind, kind, q);
    assert.equal(lib.atOf(lib.searchOf(at)).tab, tab, `${q} round-trips`);
  }
  // A step beside the list (?paso=) is the list's, with or without t.
  assert.deepEqual(lib.atOf("?proyecto=tienda&paso=TND-2"), { view: "corriente", slug: "tienda", tab: "todo", ver: null, paso: "TND-2" });
  assert.equal(lib.searchOf(lib.pasoAt("tienda", "TND-2")), "?proyecto=tienda&paso=TND-2");
  // Every retired tab still lands on the list, by name.
  for (const old of ["ahora", "pedidos", "tablero", "ideas", "diseno", "archivo"]) assert.equal(lib.atOf(`?proyecto=tienda&t=${old}`).tab, "todo", old);
  // Opened from the Panel, a thing keeps the Panel in its address and comes back to it.
  const fromPanel = lib.searchOf({ slug: "tienda", tab: "panel", ver: { kind: "entrega", id: "d1" } });
  assert.equal(fromPanel, "?proyecto=tienda&t=panel&ver=entrega%3Ad1");
  assert.equal(lib.atOf(fromPanel).tab, "panel");
  assert.equal(lib.tabName("panel", "es"), "Panel");
});

test("I81-1: the circuit's geometry: fourteen stops on one closed loop, read clockwise", () => {
  const g = cir.geoOf(1000, 524, 0);
  assert.equal(cir.STOPS.length, 14);
  assert.match(g.track, /^M72 58H928Q976 58 976 106V376Q976 424 928 424H72Q24 424 24 376V106Q24 58 72 58Z$/);
  // Top, left to right; bottom, right to left.
  const top = ["buzon", "entender", "investigar", "disenar", "planear", "lista"];
  top.forEach((s, i) => {
    assert.equal(g.at[s][1], 58, s);
    if (i) assert.ok(g.at[s][0] > g.at[top[i - 1]!][0], s);
  });
  const bottom = ["pruebas", "visto", "integracion", "publicar", "produccion"];
  bottom.forEach((s, i) => {
    assert.equal(g.at[s][1], 424, s);
    if (i) assert.ok(g.at[s][0] < g.at[bottom[i - 1]!][0], s);
  });
  assert.equal(g.at.valvula[0], 976);
  assert.equal(g.at.obra[0], 976);
  assert.equal(g.at.hecho[0], 24);
  assert.ok(g.tu[1] < g.at.hecho[1], "the owner sits above Hecho, where the loop comes back");
  // The stops come in order along the way a thing travels.
  const s = g.stopS[0];
  for (let i = 1; i < cir.STOPS.length; i++) assert.ok(s[cir.STOPS[i]] > s[cir.STOPS[i - 1]], `${cir.STOPS[i]} after ${cir.STOPS[i - 1]}`);
  // A point on the way is on the loop.
  const [x, y] = cir.pointAt(g.routes[0], s.investigar);
  assert.ok(Math.abs(x - 430) < 0.5 && Math.abs(y - 58) < 0.5);
  // A smaller box keeps the loop inside it.
  const small = cir.geoOf(840, 450, 0);
  assert.ok(small.inner.bottom <= 450 - cir.GEO.foot + 0.5);
  assert.ok(small.at.valvula[1] < small.at.obra[1]);
});

test("I81-1: lanes fork after «Antes de construir» and join before Integración, each with its own stops", () => {
  const g = cir.geoOf(1000, 524, 3);
  assert.equal(g.lanes.length, 3);
  assert.equal(g.routes.length, 4);
  for (let k = 0; k < 3; k++) {
    const l = g.laneAt[k];
    assert.equal(l.obra[0], 976 - 13 * (k + 1));
    assert.equal(l.pruebas[1], 424 - 13 * (k + 1));
    assert.equal(l.visto[1], l.pruebas[1]);
    const s = g.stopS[k + 1];
    assert.ok(s.valvula < s.obra && s.obra < s.pruebas && s.pruebas < s.visto && s.visto < s.integracion, `lane ${k + 1} keeps the order`);
    const [x, y] = cir.pointAt(g.routes[k + 1], s.pruebas);
    assert.ok(Math.abs(x - 850) < 0.6 && Math.abs(y - l.pruebas[1]) < 0.6, `lane ${k + 1} passes its Pruebas`);
  }
  assert.equal(cir.geoOf(1000, 524, 9).lanes.length, cir.MAX_LANES, "never more than three lanes drawn");
});

test("I81-1: the Panel's words exist in both languages, a name for every stop", () => {
  for (const lang of ["es", "en"] as const) for (const s of cir.STOPS) assert.ok(PANEL[lang].stops[s] && PANEL[lang].about[s], `${lang} ${s}`);
  assert.equal(PANEL.es.stops.valvula, "Antes de construir");
});
