// PLA-I120: Todos (/, the home page). The rows, the paths, what is overdue, what landed today and the one count of what waits on the
// owner are pure (ui/src/lib/todos.ts); the page is rendered to HTML. Looks were checked in a browser at 1440 and 390.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as { React?: unknown }).React = React;
const load = async (p: string) => (await import(new URL(`../ui/src/${p}`, import.meta.url).href)) as Record<string, any>;
const lib = await load("lib/todos.ts");
const ui = await load("components/corriente/stream.tsx");
const via = await load("components/corriente/via.tsx");
const { stagesSkipped } = (await import("../src/api/stream-read.js")) as Record<string, any>;
const { placeBy } = await load("components/corriente/ancla.tsx");
const h = React.createElement;
const html = (el: React.ReactElement) => renderToStaticMarkup(h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, null, el)));

const NOW = Date.parse("2026-12-21T21:02:00Z");
const TZ = "America/Mexico_City";
type J = Record<string, any>;
const etapa = (e: string) => ({ etapa: e, qa: null, holder: null, live: false, since: null, ci: null, reason: null });
const tk = (key: string, e: string, over: J = {}) => ({ key, title: `Paso ${key}`, status: "x", phase: 1, parent_key: null, etapa: etapa(e), ...over });
const member = (agent: string, role: string, over: J = {}) => ({ agent, role, template: role, state: "idle", now: null, last: null, produced: null, waiting: null, ...over });
const project = (slug: string, over: J = {}) => ({
  slug, title: slug[0]!.toUpperCase() + slug.slice(1), paused: false, light: "ok", goal: "Una meta", usage: { used: 0 }, team: [], thread: { id: "t", unread: 0, last: null },
  plan: null, this_week: { done: 0, docs: 0, prs: 0, last_at: null }, next: null, work: { open: 5, in_progress: 1 }, ...over,
});
const decision = (id: string, slug: string, kind: string, ref: string | null = null, over: J = {}) => ({ id, project: slug, title: `Decisión ${id}`, kind, options: null, actions: kind === "question" ? ["responder"] : ["aceptar", "cambios"], state: null, at: "2026-12-21T19:27:00Z", ref, detail: null, ...over });
const pedido = (key: string, stop: string, state: string | null = null) => ({ key, title: `Ficha ${key}`, stop, state, question: null, at: "2026-12-21T10:00:00Z", guardada: false });
const idea = (key: string, stage: string) => ({ key, kind: "idea", title: `La idea ${key}`, status: "Open", stage, promoted_to: null });
const summary = (slug: string, over: J = {}) => ({ slug, title: slug, tasks: [], ...over });
const board = (loose: J[], initiatives: J[] = []) => ({ initiatives, loose, loose_done: 0 });
const todosOf = (projects: J[], over: J = {}, lang = "es") => lib.todosOf({ projects, summaries: undefined, decisions: [], companyPaused: false, now: NOW, timeZone: TZ, ...over }, lang);
const itemOf = (t: J, key: string) => [...t.active, ...t.paused].flatMap((r: J) => r.items).find((i: J) => i.id.endsWith(`:${key}`));

test("PLA-I120-1: a thing stands on its stage with the stages it went through and the ones it skipped", () => {
  const p = project("filmia", { tablero: board([tk("FIL-1", "construyendo"), tk("FIL-2", "lista")]) });
  const t = todosOf([p], { summaries: [summary("filmia", { tasks: [idea("FIL-IDEA9", "planning")], paths: [{ key: "FIL-IDEA9", idea: "FIL-IDEA9", skip: ["research"] }, { key: "FIL-1", idea: "FIL-IDEA3", skip: ["design"] }] })] });
  const nine = itemOf(t, "FIL-IDEA9");
  assert.deepEqual([nine.col, nine.done, nine.skipped, nine.idea], ["plan", ["idea", "diseno"], ["investigacion"], "FIL-IDEA9"]);
  const one = itemOf(t, "FIL-1");
  assert.deepEqual([one.col, one.done, one.skipped], ["construccion", ["idea", "investigacion", "plan", "lista"], ["diseno"]]);
  const two = itemOf(t, "FIL-2");
  assert.deepEqual([two.col, two.done, two.skipped], ["lista", [], []], "work with no idea claims no idea stages");
});

test("PLA-I120-1: overdue is a day behind his calendar, not the server's; done today is his day too", () => {
  assert.equal(lib.daysLate("2026-12-21", Date.parse("2026-12-22T03:00:00Z"), TZ), 0, "9 at night there is still the 21st");
  assert.equal(lib.daysLate("2026-12-18", NOW, TZ), 3);
  const p = project("filmia", { tablero: board([tk("FIL-2", "lista"), tk("FIL-3", "lista")]) });
  const t = todosOf([p], { summaries: [summary("filmia", { due: [{ key: "FIL-2", due_on: "2026-12-18" }, { key: "FIL-3", due_on: "2026-12-30" }], landed: [{ key: "FIL-8", title: "Hoy", at: "2026-12-21T06:30:00Z" }, { key: "FIL-7", title: "Ayer", at: "2026-12-21T05:30:00Z" }] })] });
  assert.deepEqual([itemOf(t, "FIL-2").kind, itemOf(t, "FIL-2").sub], ["late", "Venció hace 3 días"]);
  assert.equal(itemOf(t, "FIL-3").kind, "ready");
  assert.deepEqual(t.active[0].landed.map((x: J) => x.key), ["FIL-8"]);
});

test("PLA-I120-1: one count: decisions, things with none and missing goals, the same in the rows and the headline", () => {
  const ps = [project("filmia", { pedidos: [pedido("FIL-IDEA9", "lista")] }), project("micasa", { goal: null, team: [member("po", "product-owner")] }), project("zigzag", { paused: true })];
  const ds = [decision("d1", "filmia", "question", "FIL-4"), decision("d2", "zigzag", "deliverable", "ZIG-2"), decision("d3", "filmia", "pr", null, { state: { action: "aceptar", at: "x", result: {} } })];
  const t = todosOf(ps, { decisions: ds });
  assert.equal(t.waiting, 4);
  assert.deepEqual(t.headline, { now: "Nadie trabaja ahora.", you: "Cuatro cosas te esperan.", why: null });
  assert.equal([...t.active, ...t.paused].flatMap((r: J) => r.items).filter((i: J) => i.kind === "you").length, 4);
  assert.deepEqual(t.things.map((x: J) => x.item.id), ["filmia:FIL-IDEA9"], "a missing goal is counted apart");
});

test("PLA-I120-1: all caught up, and who works", () => {
  assert.deepEqual(todosOf([project("filmia")]).headline, { now: "Todo al día.", you: null, why: "Nadie trabaja ahora y nada te espera." });
  assert.equal(todosOf([project("filmia")], {}, "en").headline.now, "All caught up.");
  const p = project("filmia", { team: [member("taller-filmia", "taller", { state: "running", now: { ticket: "FIL-1", title: "Pruebas", since: "2026-12-21T20:52:00Z" } })], tablero: board([tk("FIL-1", "construyendo", { etapa: { ...etapa("construyendo"), live: true } })]) });
  const t = todosOf([p]);
  assert.equal(t.headline.now, "Un agente trabajando.");
  const agents = t.active[0].items.filter((i: J) => i.kind === "agent");
  assert.equal(agents.length, 1, "the worker and its step are one card");
  assert.match(agents[0].sub, /^Taller · .*10 min/);
});

test("PLA-I120-2: with the company stopped nothing can be started, what he can answer still waits", () => {
  const p = project("filmia", { pedidos: [pedido("FIL-IDEA9", "lista")], tablero: board([tk("FIL-2", "lista")]) });
  const t = todosOf([p], { companyPaused: true, decisions: [decision("d1", "filmia", "question", "FIL-4")] });
  assert.equal(t.waiting, 1);
  assert.equal(itemOf(t, "FIL-IDEA9").kind, "wait");
  assert.equal(itemOf(t, "FIL-IDEA9").sub, "Lista: empieza al reanudar");
  assert.ok(t.active[0].items.every((i: J) => !i.start));
  assert.equal(t.headline.now, "La compañía está detenida.");
  const out = page(t, { stopped: { busy: false, onResume: () => {} } });
  assert.equal((out.match(/data-control="reanudar-compania"/g) ?? []).length, 1);
  assert.ok(!out.includes("data-start="));
});

test("«Las vías»: a busy row never hides what waits or is being worked on, and one leftover takes its link's place", () => {
  const item = (id: string, kind: string) => ({ id, kind, decisions: [] });
  const many = [item("a", "you"), item("b", "you"), item("c", "agent"), item("d", "ready"), item("e", "wait")];
  const cut = (n: number) => { const c = lib.cutItems(many, n); return [c.shown.map((i: J) => i.id).join(""), c.hidden]; };
  assert.deepEqual([cut(1), cut(3), cut(4), cut(9)], [["abc", 2], ["abc", 2], ["abcde", 0], ["abcde", 0]]);
});

test("«Las vías»: the stage that follows is the next one its route keeps; what has no road claims none", () => {
  assert.equal(lib.pathOf("investigacion", true, ["design"]).next, "plan");
  assert.equal(lib.pathOf("lista", false, []).next, "construccion");
  assert.equal(lib.pathOf("revision", true, []).next, null);
  const t = todosOf([project("micasa", { goal: null, team: [member("po", "product-owner")] })]);
  assert.equal(t.active[0].items[0].next, null, "a missing goal is on no road");
  // The server names the stages a route leaves out also while they are still ahead, and a missing doc only behind.
  assert.deepEqual(stagesSkipped(["idea", "research", "planning", "ready"], new Set(["Research"]), "planning"), ["design"]);
  assert.deepEqual(stagesSkipped(["idea", "research", "planning", "ready"], new Set(), "research"), ["design"]);
  assert.deepEqual(stagesSkipped(null, new Set(), "design"), ["research"]);
});

test("«Las vías»: one kind at a time, counted as the headline counts; with one kind there is nothing to choose", () => {
  const ps = [project("filmia", { tablero: board([tk("FIL-2", "lista"), tk("FIL-3", "lista")]) }), project("workia")];
  const t = todosOf(ps, { decisions: [decision("d1", "filmia", "question", "FIL-2"), decision("d2", "filmia", "question", "FIL-2")] });
  const kinds = lib.kindsOf(t.active) as { kind: string; n: number }[];
  assert.deepEqual(kinds, [{ kind: "you", n: 2 }, { kind: "ready", n: 1 }]);
  assert.equal(kinds[0]!.n, t.waiting);
  const ready = lib.onlyKind(t.active, "ready");
  assert.deepEqual(ready.map((r: J) => [r.slug, r.shown.map((i: J) => i.id)]), [["filmia", ["filmia:FIL-3"]]]);
  assert.equal(lib.onlyKind(t.active, null), t.active);
  assert.deepEqual(lib.kindsOf(todosOf([project("filmia", { tablero: board([tk("FIL-2", "lista")]) })]).active), []);
  const out = page(t);
  assert.match(out, /aria-label="Ver solo"[^]*aria-pressed="false" data-only="you"[^>]*><i aria-hidden="true"><\/i>Te esperan<span>2<\/span>/);
});

function acts(calls: unknown[][] = []): J {
  const rec = (name: string) => (...a: unknown[]) => void calls.push([name, ...a]);
  return { decisions: { decide: rec("decide"), busy: null, errors: {}, prefill: {}, setPrefill: () => {} }, busy: null, failed: {}, start: rec("start"), pickNext: rec("next"), pedido: rec("pedido"), empezar: rec("empezar"), despertar: rec("despertar"), resend: rec("resend"), entregar: rec("entregar"), cerrar: rec("cerrar"), plan: rec("plan"), answerQuestion: rec("answer") };
}
const links = { project: (s: string) => `/p/${s}`, list: (s: string) => `/l/${s}`, thing: (s: string, i: J) => `/t/${i.id}`, open: (s: string, i: J) => `/o/${i.id}`, idea: (s: string, k: string) => `/i/${k}`, step: (s: string, k: string) => `/s/${k}`, reason: (_s: string, x: string) => x, toca: "/tt" };
function page(t: J, over: J = {}) {
  return html(h(ui.Stream, { todos: t, projects: [], timeZone: TZ, acts: acts(), links, pendLinks: {}, onResume: () => {}, onNew: () => {}, onGoal: () => {}, resuming: null, pedir: null, ...over }));
}

test("PLA-I120-2: the page draws the table, one amber action per waiting thing, its track and the paused strip", () => {
  const ps = [project("filmia", { pedidos: [pedido("FIL-IDEA9", "lista")] }), project("workia"), project("zigzag", { paused: true })];
  const t = todosOf(ps, { decisions: [decision("d1", "filmia", "question", "FIL-4"), decision("d2", "zigzag", "deliverable", "ZIG-2")], summaries: [summary("filmia", { paths: [{ key: "FIL-IDEA9", idea: "FIL-IDEA9", skip: ["design"] }], landed: [{ key: "FIL-8", title: "Hoy", at: "2026-12-21T18:30:00Z" }] })] });
  const out = page(t);
  assert.match(out, /<h1 data-headline="true">Nadie trabaja ahora\. <a href="\/tt"[^>]*>Tres cosas te esperan\.<\/a><\/h1>/);
  for (const c of ["Idea", "Investigación", "Diseño", "Plan", "Lista", "Construcción", "Revisión"]) assert.ok(out.includes(`<b>${c}</b>`), c);
  const row = out.slice(out.indexOf('data-row="filmia"'), out.indexOf('data-row="workia"'));
  assert.equal((row.match(/class="tds-act"/g) ?? []).length, 2);
  assert.match(row, /data-act="construir"[^>]*>Constrúyelo</);
  assert.match(row, /aria-expanded="false"[^>]*data-act="answer"[^>]*>Responder</);
  assert.match(row, /class="tds-via" style="--desde:0;--hasta:4" aria-hidden="true"/);
  assert.equal((row.match(/class="tds-parada saltada"/g) ?? []).length, 1);
  // The track is for the eye: the line's one button says where the thing stands.
  assert.match(row, /<button type="button" class="tds-cosa" aria-expanded="false"><b>Ficha FIL-IDEA9<\/b>[^]*?<span class="sr-only">Está en Lista<\/span><\/button>/);
  assert.match(row, /aria-label="Una cosa hecha hoy en Filmia"/);
  assert.match(out, /data-row="workia"[^]*?Nada en camino\. Pídele algo abajo\./);
  assert.match(out, /data-paused="zigzag"[^]*?>Revisar<[^]*?aria-label="Reanudar Zigzag"/);
  assert.ok(!/Plania|Hoy \/ Después/.test(out));
});

test("the home page's slots: the guide first, La máquina beside the headline under Reanudar; with no project the guide is the page", () => {
  const slots = { guia: h("i", { id: "guia" }), maquina: h("i", { id: "maquina" }) };
  const out = page(todosOf([project("filmia")], { companyPaused: true }), { ...slots, stopped: { busy: false, onResume: () => {} } });
  const orden = ['id="guia"', "data-headline", 'data-control="reanudar-compania"', 'id="maquina"', 'data-control="nuevo-proyecto"', 'data-row="filmia"'].map((t) => out.indexOf(t));
  assert.ok(orden.every((n, k) => n > 0 && (k === 0 || n > orden[k - 1]!)), String(orden));
  const nada = todosOf([]);
  const bienvenida = page(nada, { ...slots, bienvenida: true });
  assert.match(bienvenida, /id="guia"/);
  assert.doesNotMatch(bienvenida, /data-headline|id="maquina"|nuevo-proyecto/);
  // No project and no guide to show: the empty state with its one button.
  const vacio = page(nada, slots);
  assert.match(vacio, /cn-empty-co[^]*data-control="nuevo-proyecto"/);
  assert.doesNotMatch(vacio, /id="maquina"|data-headline/);
  // The guide's wizard is open while the first project lands: both shapes of the page keep it in one place.
  const src = readFileSync(new URL("../ui/src/components/corriente/stream.tsx", import.meta.url), "utf8");
  assert.equal(src.match(/<div key="todos" className="tds-page"[^>]*>\s*\{guia\}/g)?.length, 2);
});

test("PLA-I120-2: one press runs today's call; a ready step starts exactly that step", () => {
  const calls: unknown[][] = [];
  const t = todosOf([project("filmia", { pedidos: [pedido("FIL-IDEA9", "lista")] })]);
  via.runTodo("filmia", itemOf(t, "FIL-IDEA9"), acts(calls));
  assert.deepEqual(calls, [["pedido", "filmia", "FIL-IDEA9", "construir"]]);
  // A delivery is reviewed before it is accepted; a question is answered in place.
  const d = (kind: string) => lib.actOf(todosOf([project("filmia")], { decisions: [decision("d", "filmia", kind, "FIL-1")] }).active[0].items[0], "es");
  assert.deepEqual([d("deliverable"), d("question")], [{ kind: "open", word: "Revisar" }, { kind: "answer", word: "Responder" }]);
});

test("«Las vías»: an open line says what was done, what it skipped and what follows, and is answered in place", () => {
  const ps = [project("filmia", { pedidos: [pedido("FIL-IDEA9", "lista")] }), project("micasa", { goal: null, team: [member("po", "product-owner")] })];
  const t = todosOf(ps, { decisions: [decision("d1", "filmia", "question", "FIL-4", { body: "¿Rojo o azul?" })], summaries: [summary("filmia", { paths: [{ key: "FIL-IDEA9", idea: "FIL-IDEA9", skip: ["design"] }] })] });
  const line = (slug: string, item: J) =>
    html(h(via.Linea, { p: ps.find((p) => p.slug === slug), slug, title: slug, item, hands: { acts: acts(), links, pendLinks: {}, onGoal: () => {}, abierta: { id: item.id, campo: false }, onAbrir: () => {}, borradores: { [item.id]: "a medias" }, onBorrador: () => {} } }));
  const nine = line("filmia", itemOf(t, "FIL-IDEA9"));
  assert.match(nine, /href="\/i\/FIL-IDEA9"[^>]*data-past="idea"|data-past="idea"[^>]*href="\/i\/FIL-IDEA9"/);
  assert.match(nine, /aria-label="Idea: ver lo que se hizo"/);
  assert.match(nine, /data-skip="diseno"[^]*?<b>Diseño<\/b><span>Se saltó<\/span>/);
  assert.match(nine, /aria-current="step"[^]*?<b>Lista<\/b><span>Te espera<\/span>[^]*?<b>Construcción<\/b><span>Sigue<\/span>[^]*?<b>Revisión<\/b><span><\/span>/);
  const asked = t.active[0].items.find((i: J) => i.decisions.length);
  const answer = line("filmia", asked);
  assert.match(answer, /data-answer="[^"]+"><p>¿Rojo o azul\?<\/p><textarea[^>]*>a medias<\/textarea>/);
  assert.equal((answer.match(/>Responder</g) ?? []).length, 1, "open, the button is beside its field");
  const goal = line("micasa", t.active[1].items[0]);
  assert.match(goal, /data-goal="micasa"[^]*value="a medias"[^]*data-act="meta"[^>]*>Fijar meta<[^]*>Añadir fecha y porqué</);
  assert.doesNotMatch(goal, />Sigue</);
});

test("PLA-I120-3: the panel beside its button stays inside the window; reduced motion stops the track", () => {
  const win = { width: 1440, height: 900 };
  assert.deepEqual(placeBy({ left: 600, right: 700, top: 200, bottom: 234 }, { width: 440, height: 300 }, win), { left: 260, top: 244 });
  assert.deepEqual(placeBy({ left: 20, right: 90, top: 800, bottom: 834 }, { width: 440, height: 300 }, win), { left: 16, top: 490 });
  const css = readFileSync(new URL("../ui/src/todos.css", import.meta.url), "utf8");
  assert.match(css, /prefers-reduced-motion: reduce\) \{[^@]*\.agent \.aqui > \.tds-punto \{ animation: none; \}/);
});
