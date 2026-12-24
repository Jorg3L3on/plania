// PLA-32: on Oficina who works and the plates read one source (teammates whose run is live), and an address with no
// floor named opens on Oficina. Pure functions with fake data; no browser, no database.
import assert from "node:assert/strict";
import { test } from "node:test";

const load = async (p: string) => (await import(new URL(`../ui/src/${p}`, import.meta.url).href)) as Record<string, any>;
const lib = await load("lib/edificio.ts");

type Json = Record<string, any>;
const NOW = new Date("2026-11-10T18:00:00Z").getTime();
const member = (slug: string, role: string, state = "idle"): Json => ({ agent: `${role}-${slug}`, role, template: role, state, now: null, last: null, produced: null, waiting: null, queue: [] });
const project = (slug: string, team: Json[], patch: Json = {}): Json => ({
  slug, title: slug[0]!.toUpperCase() + slug.slice(1), paused: false, light: "ok", light_reason: null, goal: null, rumbo: null, usage: { used: 0 }, team,
  thread: { id: `t-${slug}`, unread: 0, last: null }, plan: null, route: null, this_week: { done: 0, docs: 0, prs: 0, last_at: null }, next: null, ready: [], work: { open: 0, in_progress: 0 }, orders: [], next_move: null, ...patch,
});
const working = (projects: Json[], companyPaused = false) => lib.workingNow(projects, companyPaused).length as number;
const words = (projects: Json[], companyPaused = false) => projects.filter((p) => !p.paused).map((p) => lib.nowLine(p, [], NOW, { companyPaused }).state as string);

test("PLA-32 #1: who works now is what the plates show: nobody, one, several, a paused floor, a paused company", () => {
  const nobody = [project("alba", [member("alba", "taller")]), project("brisa", [member("brisa", "product-owner")])];
  assert.equal(working(nobody), 0);
  assert.equal(words(nobody).includes("work"), false);

  const one = [project("alba", [member("alba", "taller", "running")]), project("brisa", [member("brisa", "taller")])];
  assert.equal(working(one), 1);
  assert.deepEqual(words(one), ["work", words(one)[1]]);
  assert.notEqual(words(one)[1], "work");

  const several = [project("alba", [member("alba", "taller", "running"), member("alba", "research", "running")]), project("brisa", [member("brisa", "taller", "running")])];
  assert.equal(working(several), 3);
  assert.deepEqual(words(several), ["work", "work"]);

  // A paused floor is under the street: its running row does not count, as its plate is not drawn.
  const paused = [project("alba", [member("alba", "taller", "running")], { paused: true, light: "paused" }), project("brisa", [member("brisa", "taller")])];
  assert.equal(working(paused), 0);
  // The company paused: every plate says off and nobody works.
  assert.equal(working(one, true), 0);
  assert.deepEqual([...new Set(words(one, true))], ["off"]);
});

test("PLA-32 #2: the page opens on Oficina unless the address names a floor", () => {
  for (const s of ["", "?", "?edificio", "?asistente", "?doc=abc", "?nuevo", "?piso=alba&edificio"]) assert.equal(lib.oficinaOf(s), true, s);
  for (const s of ["?piso=alba", "?piso=alba&nivel=maquinas", "?f=member:taller-alba", "?m=alba:taller", "?plan=alba", "?add=alba", "?decision=d1"]) assert.equal(lib.oficinaOf(s), false, s);
});

