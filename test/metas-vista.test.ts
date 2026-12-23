// ADR 0025: the screen's goal rules, without a browser: Metas on Compañía (lib/metas.ts), Inicio's totals
// (lib/metas-linea.ts), the delete sheet's goal rows (lib/borrar.ts) and where the places link.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { borrarMetas } from "../ui/src/lib/borrar.js";
import { metasLinea, metasPrincipales } from "../ui/src/lib/metas-linea.js";
import { METAS_WORDS, desglosePorProyecto, iniciativasAbiertas, metasDeProyecto, puedeMover, vistaMetas, type MetaVista } from "../ui/src/lib/metas.js";

const meta = (id: string, over: Partial<MetaVista> = {}): MetaVista => ({
  id,
  title: id,
  why: "",
  status: "active",
  priority: "normal",
  effective_priority: "normal",
  priority_from: null,
  target_on: null,
  project: null,
  parent_ids: [],
  progress: { done: 0, total: 0 },
  initiatives: [],
  children: [],
  ...over,
});

// The owner's example, as list_goals returns it (already in order).
const catalogo = meta("catalogo", { project: "tienda", priority: "urgent", effective_priority: "urgent", parent_ids: ["desplegar", "vender"], progress: { done: 1, total: 2 } });
const credenciales = meta("credenciales", { project: "tienda", priority: "urgent", effective_priority: "urgent", parent_ids: ["desplegar"] });
const servidor = meta("servidor", { project: "infra", effective_priority: "urgent", priority_from: { id: "desplegar", title: "Desplegar sitio" }, parent_ids: ["desplegar"], progress: { done: 3, total: 4 } });
const pasarela = meta("pasarela", { project: "tienda", parent_ids: ["vender"], progress: { done: 0, total: 2 } });
const desplegar = meta("desplegar", { priority: "urgent", effective_priority: "urgent", children: [catalogo, credenciales, servidor], progress: { done: 4, total: 6 } });
const vender = meta("vender", { children: [catalogo, pasarela], progress: { done: 1, total: 4 } });
const suelta = meta("suelta", { project: "app" });
const archivada = meta("archivada", { project: "app", status: "dropped" });
const GOALS = [desplegar, vender, suelta, archivada];

test("Metas draws company goals with their children, then loose goals by project; closed ones behind the switch", () => {
  const v = vistaMetas(GOALS, false);
  assert.deepEqual(v.empresa.map((e) => [e.meta.id, e.hijas.map((h) => h.id)]), [
    ["desplegar", ["catalogo", "credenciales", "servidor"]],
    ["vender", ["catalogo", "pasarela"]],
  ]);
  assert.deepEqual(v.sueltas, [{ project: "app", metas: [suelta] }]);
  assert.equal(v.cerradas, 1);
  assert.deepEqual(vistaMetas(GOALS, true).sueltas[0]!.metas.map((g) => g.id), ["suelta", "archivada"]);
});

test("a closed company goal stays in sight while an active project goal sits under it", () => {
  const hija = meta("hija", { project: "tienda", parent_ids: ["vieja"] });
  const vieja = meta("vieja", { status: "done", children: [hija] });
  const sola = meta("sola", { status: "done" });
  const v = vistaMetas([vieja, sola], false);
  assert.deepEqual(v.empresa.map((e) => e.meta.id), ["vieja"]);
  assert.equal(v.cerradas, 2);
});

test("Subir / Bajar only past a neighbour of the same level, the same source of it and the same state", () => {
  const hijas = desplegar.children;
  assert.equal(puedeMover(hijas, "catalogo", "up"), false, "first");
  assert.equal(puedeMover(hijas, "catalogo", "down"), true, "both set urgent");
  assert.equal(puedeMover(hijas, "credenciales", "down"), false, "servidor's urgent is inherited");
  assert.equal(puedeMover(hijas, "servidor", "down"), false, "last");
  assert.equal(puedeMover(vender.children, "pasarela", "up"), false, "normal never passes urgent");
});

test("Subir / Bajar passes a closed goal in between, as the server does (moveGoal)", () => {
  const conCerrada = [meta("a"), meta("b", { status: "dropped" }), meta("c")];
  assert.equal(puedeMover(conCerrada, "a", "down"), true);
  assert.equal(puedeMover(conCerrada, "c", "up"), true);
  assert.equal(puedeMover(conCerrada, "a", "up"), false, "first");
  assert.equal(puedeMover(conCerrada, "b", "up"), false, "the only closed one has nobody to swap with");
});

test("a project's goals once each, active first; open initiatives; each project's share under a company goal", () => {
  assert.deepEqual(metasDeProyecto(GOALS, "tienda").map((g) => g.id), ["catalogo", "credenciales", "pasarela"]);
  assert.deepEqual(metasDeProyecto(GOALS, "app").map((g) => g.id), ["suelta", "archivada"]);
  assert.equal(iniciativasAbiertas(meta("x", { initiatives: [{ key: "A", title: "A", status: "Done" }, { key: "B", title: "B", status: "Active" }, { key: "C", title: "C", status: "Won't do" }, { key: "D", title: "D", status: "Planning" }] })), 2);
  const nombres: Record<string, string> = { tienda: "Tienda", infra: "Infra" };
  assert.deepEqual(desglosePorProyecto(desplegar, (s) => nombres[s] ?? s), [
    { project: "tienda", label: "Tienda", pct: 50 },
    { project: "infra", label: "Infra", pct: 75 },
  ]);
});

test("Inicio's total counts a shared project goal once, and its list puts urgent company goals first", () => {
  // desplegar (4/6) and vender (1/4) both hold catalogo's 1/2; counted once: catalogo 1/2 + servidor 3/4 + pasarela 0/2.
  assert.deepEqual(metasLinea(GOALS), { hay: true, activas: 2, done: 4, total: 8 });
  const lista = metasPrincipales([
    { id: "a", title: "A", position: 0, project: null, status: "active", priority: "normal", progress: { done: 0, total: 0 } },
    { id: "b", title: "B", position: 1, project: null, status: "active", priority: "urgent", progress: { done: 0, total: 0 } },
  ]).lista;
  assert.deepEqual(lista.map((g) => g.id), ["b", "a"]);
});

test("the delete sheet names the project's goals and the company goals whose progress changes", () => {
  assert.deepEqual(borrarMetas(GOALS, "tienda", "es"), [
    ["Sus metas", "Se borran sus 3 metas: «catalogo», «credenciales», «pasarela»."],
    ["Cambia el avance de", "«desplegar», «vender»: dejan de contar el trabajo de este proyecto."],
  ]);
  assert.deepEqual(borrarMetas(GOALS, "app", "es"), [["Sus metas", "Se borran sus 2 metas: «suelta», «archivada»."]]);
  assert.deepEqual(borrarMetas(GOALS, "nada", "es"), []);
});

test("both languages carry the same words, and «Archivada» names a dropped goal", () => {
  assert.deepEqual(Object.keys(METAS_WORDS.en).sort(), Object.keys(METAS_WORDS.es).sort());
  assert.equal(METAS_WORDS.es.estado.dropped, "Archivada");
  assert.equal(METAS_WORDS.en.estado.dropped, "Archived");
  assert.deepEqual(METAS_WORDS.es.nivel, { urgent: "Urgente", important: "Importante", normal: "Normal" });
});

test("Metas is a Compañía view with a header tab; /goals and the project's Meta sheet lead there", () => {
  const corriente = readFileSync(new URL("../ui/src/lib/corriente.ts", import.meta.url), "utf8");
  assert.match(corriente, /export const VIEWS = \[[^\]]*"metas"/);
  const header = readFileSync(new URL("../ui/src/components/corriente/header.tsx", import.meta.url), "utf8");
  assert.match(header, /hrefOf\(\{ view: "metas" \}\)/);
  const compania = readFileSync(new URL("../ui/src/lib/compania.ts", import.meta.url), "utf8");
  assert.match(compania, /"\/goals": "\/ceo\?v=metas"/);
  // PLA-I123-1: the floating button never covers the last goal.
  assert.match(readFileSync(new URL("../ui/src/barra-inicio.css", import.meta.url), "utf8"), /\.bi-shell:has\(\.bi-flota\) main :is\([^{]*\.cor-metas,/);
  const hojas = readFileSync(new URL("../ui/src/components/corriente/hojas.tsx", import.meta.url), "utf8");
  const sheet = hojas.slice(hojas.indexOf("export const Meta = "), hojas.indexOf("export const DocHoja"));
  assert.match(sheet, /data-control="meta-porque"/);
  assert.match(sheet, /body\.parent_ids = parents/);
  assert.match(sheet, /w\.andMore\(otras\)/);
  assert.doesNotMatch(sheet, /priority:/, "the level changes only in Metas");
});
