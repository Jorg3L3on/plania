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

// ---- PLA-I81-2: every open thing at its stop (fictional project «tienda»)

const { cosasOf } = await load("lib/cosas.ts");
const etapa = (e: string, over: Record<string, unknown> = {}) => ({ etapa: e, qa: null, holder: null, live: false, since: "2026-11-17T10:00:00Z", ci: null, reason: null, ...over });
const tk = (key: string, e: string, over: Record<string, unknown> = {}, et: Record<string, unknown> = {}) => ({ key, title: `Paso ${key}`, status: "Ready", phase: 1, parent_key: null, etapa: etapa(e, et), ...over });
const ini = (key: string, tickets: any[], over: Record<string, unknown> = {}) => ({ key, title: `Iniciativa ${key}`, status: "Active", done: tickets.filter((t) => ["hecho", "publicado", "integrado"].includes(t.etapa.etapa)).length, total: tickets.length, tickets, ...over });
const member = (agent: string, role: string, ticket: string | null = null, run = "run-1") => ({ agent, role, template: role, state: ticket ? "running" : "idle", now: ticket ? { ticket, since: "2026-11-17T18:00:00Z", run_id: run } : null, last: null, produced: null, waiting: null });
const project = (over: Record<string, unknown> = {}): any => ({
  slug: "tienda",
  title: "Tienda",
  paused: false,
  light: "ok",
  goal: null,
  usage: { used: 0 },
  team: [member("po-tienda", "product-owner"), member("research-tienda", "research"), member("artist-tienda", "artist"), member("taller-tienda", "taller")],
  thread: { id: "t", unread: 0, last: null },
  plan: null,
  this_week: { done: 0, docs: 0, prs: 0, last_at: null },
  next: null,
  work: { open: 0, in_progress: 0 },
  tablero: { initiatives: [], loose: [], loose_done: 0, done_initiatives: [] },
  pedidos: [],
  ...over,
});
const fIdea = (key: string, over: Record<string, unknown> = {}) => ({ key, title: `Idea ${key}`, stage: "idea", waits: null, updated_at: "2026-11-17T08:53:00Z", docs: { Idea: null, Research: null, Design: null, Plan: null }, summary: "", unseen: 0, promoted_to: null, origin: "owner", stop: null, state: null, guardada: false, question: null, ...over });
const delivery = (id: string, ref: string) => ({ id, project: "tienda", title: `Entrega ${ref}`, kind: "deliverable", options: null, actions: ["aceptar", "cambios"], state: null, at: "2026-11-17T12:00:00Z", ref, detail: null });
const release = () => ({ id: "rel", project: "tienda", title: "Publicar lo aceptado", kind: "release", options: null, actions: [], state: null, at: "2026-11-17T13:00:00Z", ref: null, detail: null });
const NOW = Date.parse("2026-11-17T18:12:00Z");

// One thing at every kind of place: requests along the idea stops, a plan waiting for «Constrúyelo», a quiet
// initiative, one being built, one in tests, one delivered, a loose step in line, a release to publish.
const busy = () => {
  const p = project({
    team: [member("po-tienda", "product-owner", "TND-IDEA2"), member("research-tienda", "research", "TND-IDEA3"), member("artist-tienda", "artist"), member("taller-tienda", "taller", "TND-11", "run-9")],
    tablero: {
      initiatives: [
        ini("TND-I1", [tk("TND-10", "hecho"), tk("TND-11", "construyendo", { phase: 2 }, { live: true, holder: { agent: "taller-tienda", role: "taller" } })]),
        ini("TND-I2", [tk("TND-20", "en_qa", {}, { qa: "queued" })]),
        ini("TND-I3", [tk("TND-30", "te_toca", {}, { reason: "Entregada: espera que la aceptes." })]),
        ini("TND-I4", [tk("TND-40", "despues", { status: "Backlog" }, { reason: "Está en Backlog: nadie la pasó a Lista." })]),
      ],
      loose: [tk("TND-50", "lista")],
      loose_done: 7,
      done_initiatives: [{ key: "TND-I0", title: "Arranque", done_at: "2026-11-16T12:00:00Z" }],
    },
  });
  const ficha = {
    ideas: [
      fIdea("TND-IDEA1", { stop: "buzon", state: "cola" }),
      fIdea("TND-IDEA2", { stop: "entendido", state: "trabajando" }),
      fIdea("TND-IDEA3", { stop: "investigacion", state: "trabajando" }),
      fIdea("TND-IDEA4", { stop: "diseno", state: "espera", question: { id: "q1", text: "¿Con o sin fotos?" } }),
      fIdea("TND-IDEA5", { stop: "lista", stage: "ready" }),
    ],
    promoted: [],
  };
  const decisions = [delivery("d30", "TND-30"), release()];
  const cosas = cosasOf({ p, decisions, ficha });
  return { p, cosas, c: cir.circuitoOf(cosas) };
};
const stopsOf = (c: any) => Object.fromEntries(c.fichas.map((f: any) => [f.key, `${f.stop}:${f.tono}`]));

test("I81-2 #1: the circuit holds exactly the list's open things, each at the stop the list names for it", () => {
  const { cosas, c } = busy();
  assert.equal(c.counts.total, cosas.abiertas, "the same total as the list");
  assert.equal(c.fichas.length, cosas.grupos.reduce((n: number, g: any) => n + g.cosas.length, 0));
  assert.deepEqual(stopsOf(c), {
    "TND-IDEA1": "buzon:fila",
    "TND-IDEA2": "entender:vivo",
    "TND-IDEA3": "investigar:vivo",
    "TND-IDEA4": "disenar:toca",
    // A request whose plan is ready waits for «Constrúyelo»: before building, and it is the owner's.
    "TND-IDEA5": "valvula:toca",
    "TND-I1": "obra:vivo",
    "TND-I2": "pruebas:fila",
    "TND-I3": "visto:toca",
    "TND-I4": "valvula:quieto",
    "TND-50": "obra:fila",
    publicar: "publicar:toca",
  });
  // Each group of the list is one tone on the circuit.
  assert.deepEqual({ toca: c.counts.toca, vivo: c.counts.vivo, fila: c.counts.fila, quieto: c.counts.quieto }, { toca: 4, vivo: 3, fila: 3, quieto: 1 });
  // The three initiatives under construction each get a lane, in key order; the loose step rides the main line.
  assert.deepEqual(c.lanes.map((f: any) => [f.key, f.lane]), [["TND-I1", 0], ["TND-I2", 1], ["TND-I3", 2]]);
  assert.equal(c.at.obra.find((f: any) => f.key === "TND-50").lane, null);
});

test("I81-2 #1: every thing is drawn once; a lane's thing sits where its lane crosses its stop; the rest queue behind their stop", () => {
  const { c } = busy();
  const g = cir.geoOf(1000, 524, c.lanes.length);
  const { tokens, more } = cir.place(g, c);
  assert.equal(tokens.length, c.counts.total);
  assert.deepEqual(more, {});
  const t = (key: string) => tokens.find((x: any) => x.key === key);
  assert.deepEqual([t("TND-I1").x, t("TND-I1").y], [963, g.at.obra[1]]);
  assert.deepEqual([t("TND-I2").x, t("TND-I2").y], [850, 398]);
  assert.deepEqual([t("TND-I3").x, t("TND-I3").y], [690, 385]);
  // Before building: the one that is the owner's stands at the valve, the quiet one behind it (up the line).
  assert.equal(t("TND-IDEA5").x, 976);
  assert.equal(t("TND-I4").x, 976);
  assert.equal(t("TND-IDEA5").y - t("TND-I4").y, cir.GEO.gap);
  // Work moves on the stretch after each stop where someone works, on its lane.
  const live = cir.liveStretches(g, c);
  assert.equal(live.length, 3, "Entender, Investigar and the lane being built");
  assert.ok(live.some((d: string) => d.startsWith("M963 ")), "lane 1 from Construcción");
});

test("I81-2 #4: past the cap a stop shows a count and draws no more", () => {
  const many = Array.from({ length: 11 }, (_, i) => fIdea(`TND-IDEA${i + 1}`, { stop: "buzon", state: "cola" }));
  const cosas = cosasOf({ p: project(), decisions: [], ficha: { ideas: many, promoted: [] } });
  const c = cir.circuitoOf(cosas);
  assert.equal(c.at.buzon.length, 11);
  const g = cir.geoOf(1000, 524, 0);
  const { tokens, more } = cir.place(g, c);
  assert.equal(tokens.length, cir.GEO.cap);
  assert.equal(more.buzon, 11 - cir.GEO.cap);
  assert.ok(tokens.every((t: any) => t.y === 58 && t.x <= 150 && t.x >= 150 - cir.GEO.gap * (cir.GEO.cap - 1)), "the line stays behind the Buzón, on the track");
  assert.equal(cir.stopViews(project(), c, NOW, "es").buzon.line, "11 pedidos sin leer");
});

test("I81-2 #2: the sentence, the pill and the bar for nothing open, only quiet things, something of the owner's, agents working", () => {
  const empty = cir.circuitoOf(cosasOf({ p: project(), decisions: [], ficha: { ideas: [], promoted: [] } }));
  assert.deepEqual(cir.fraseOf(project(), empty), { main: "empty", working: 0, you: { kind: "none", n: 0 }, lanesFull: 0 });
  assert.equal(empty.counts.total, 0);

  const quietP = project({ tablero: { initiatives: [ini("TND-I4", [tk("TND-40", "despues", { status: "Backlog" })])], loose: [], loose_done: 0, done_initiatives: [] } });
  const quiet = cir.circuitoOf(cosasOf({ p: quietP, decisions: [], ficha: { ideas: [], promoted: [] } }));
  assert.deepEqual(cir.fraseOf(quietP, quiet), { main: "still", working: 0, you: { kind: "none", n: 0 }, lanesFull: 0 });
  assert.deepEqual({ ...quiet.counts }, { total: 1, toca: 0, vivo: 0, fila: 0, quieto: 1 });

  const { p, c } = busy();
  const f = cir.fraseOf(p, c);
  assert.equal(f.main, "moving");
  assert.equal(f.working, 3);
  assert.deepEqual(f.you, { kind: "thing", n: 4 });
  assert.equal(cir.fraseOf({ ...p, paused: true }, c).main, "paused");
  assert.equal(cir.fraseOf(p, c, true).main, "paused", "a stopped company stops the project too");

  // Only deliveries wait: the sentence says deliveries.
  const dP = project({ tablero: { initiatives: [ini("TND-I3", [tk("TND-30", "te_toca")])], loose: [], loose_done: 0, done_initiatives: [] } });
  const d = cir.circuitoOf(cosasOf({ p: dP, decisions: [delivery("d30", "TND-30")], ficha: { ideas: [], promoted: [] } }));
  assert.deepEqual(cir.fraseOf(dP, d).you, { kind: "delivery", n: 1 });
  // Five or more at once is «a toda máquina».
  const five = project({ team: ["a", "b", "c", "d", "e"].map((x) => member(x, "taller", `TND-${x}`)) });
  assert.equal(cir.fraseOf(five, busy().c).main, "full");
});

test("I81-2: what each stop says: who works there and since when, who is free, what waits", () => {
  const { p, c } = busy();
  const v = cir.stopViews(p, c, NOW, "es");
  assert.deepEqual([v.buzon.n, v.buzon.line, v.buzon.tone], [1, "1 pedido sin leer", ""]);
  assert.deepEqual([v.entender.line, v.entender.lit, v.entender.tone], ["PO · 12 min", 1, "vivo"]);
  assert.deepEqual([v.investigar.line, v.investigar.lit], ["Research · 12 min", 1]);
  assert.deepEqual([v.disenar.line, v.disenar.tone, v.disenar.lit], ["Artist · libre", "toca", 0]);
  // The PO is one seat: while it reads a request, Planear says it is busy.
  assert.equal(v.planear.line, "PO · ocupado");
  assert.equal(v.visto.state.text, "1 entrega te espera");
  assert.equal(v.visto.state.tone, "toca");
  assert.equal(v.publicar.state.text, "Lista para salir");
  assert.equal(v.pruebas.line, "", "no QA seat: the stop says nothing about one");
  assert.equal(v.obra.tone, "vivo");
  assert.equal(cir.stopViews(p, c, NOW, "en").entender.line, "PO · 12 min");
  assert.equal(cir.stopViews(p, c, NOW, "en").disenar.line, "Artist · free");
});
