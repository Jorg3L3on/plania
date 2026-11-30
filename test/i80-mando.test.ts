// PLA-I80-1: El mando's registry: which actions each kind and status allows, and the reason for each disallowed one.
import assert from "node:assert/strict";
import { test } from "node:test";

const m = (await import(new URL("../ui/src/lib/mando.ts", import.meta.url).href)) as typeof import("../ui/src/lib/mando.js");
const { MANDO_WORDS } = (await import(new URL("../ui/src/lib/mando-words.ts", import.meta.url).href)) as typeof import("../ui/src/lib/mando-words.js");
const w = MANDO_WORDS.es;

type Item = import("../ui/src/lib/mando.js").MandoItem;
const item = (x: Partial<Item>): Item => ({ key: "X-1", kind: "ticket", title: "T", status: "Ready", priority: "P2", version: 1, ...x });
const ids = (i: Item) => m.actionsOf(i, "es").map((a) => a.id);
const why = (i: Item, id: string) => {
  const a = m.actionsOf(i, "es").find((x) => x.id === id);
  return a ? a.why : "absent";
};
const chip = (i: Item, s: string) => m.chipsOf(i, "es").find((c) => c.status === s);

test("an open item offers Descartar, a closed one Reabrir, never both", () => {
  for (const kind of ["ticket", "initiative", "idea"] as const) {
    const open = ids(item({ kind, status: kind === "idea" ? "Open" : kind === "initiative" ? "Active" : "Ready" }));
    assert.ok(open.includes("discard") && !open.includes("reopen"), kind);
    for (const status of ["Done", "Won't do"]) {
      const closed = ids(item({ kind, status }));
      assert.ok(closed.includes("reopen") && !closed.includes("discard"), `${kind} ${status}`);
      assert.deepEqual(closed, ["copy", "reopen"], `${kind} ${status}: only copy and reopen`);
      assert.deepEqual(m.chipsOf(item({ kind, status }), "es"), [], "no status chips once closed");
    }
  }
});

test("each kind gets its own actions: ideas have no order, chips or priority", () => {
  assert.deepEqual(ids(item({ kind: "ticket" })), ["first", "postpone", "note", "copy", "discard"]);
  assert.deepEqual(ids(item({ kind: "initiative", status: "Active" })), ["first", "postpone", "note", "copy", "discard"]);
  assert.deepEqual(ids(item({ kind: "idea", status: "Open" })), ["note", "copy", "discard"]);
  assert.deepEqual(m.chipsOf(item({ kind: "idea", status: "Open" }), "es"), []);
  assert.equal(m.hasPriority(item({ kind: "ticket" })), true);
  assert.equal(m.hasPriority(item({ kind: "initiative", status: "Active" })), false);
  assert.equal(m.hasPriority(item({ kind: "ticket", status: "Won't do" })), false);
});

test("Hacer primero and Aplazar: allowed on a Ready step, dimmed with their reason elsewhere", () => {
  assert.equal(why(item({ status: "Ready" }), "first"), null);
  assert.equal(why(item({ status: "Backlog" }), "first"), w.why.firstNotReady);
  assert.equal(why(item({ status: "Ready" }), "postpone"), null);
  assert.equal(why(item({ status: "In progress" }), "postpone"), w.why.postponeNotReady);
  const ini = item({ kind: "initiative", status: "Active", children: [{ key: "I-1", status: "Done" }, { key: "I-2", status: "Backlog" }] });
  assert.equal(why(ini, "first"), w.why.firstNoStep);
  const ready = { ...ini, children: [...ini.children!, { key: "I-3", status: "Ready" }] };
  assert.equal(why(ready, "first"), null);
  assert.equal(m.firstStep(ready), "I-3");
  assert.equal(why(item({ kind: "initiative", status: "On hold" }), "postpone"), w.why.postponeHeld);
  assert.equal(m.postponeTo("initiative"), "On hold");
  assert.equal(m.postponeTo("ticket"), "Backlog");
});

test("a step's chips: Done only once delivered, nothing but Done once on main, Blocked asks for a note", () => {
  assert.equal(chip(item({ status: "Ready" }), "Done")!.why, w.why.doneTooSoon);
  assert.equal(chip(item({ status: "In review" }), "Done")!.why, null);
  assert.equal(chip(item({ status: "Merged" }), "Ready")!.why, w.why.landed);
  assert.equal(chip(item({ status: "Merged" }), "Done")!.why, null);
  assert.equal(chip(item({ status: "Needs owner" }), "Blocked")!.why, w.why.blockFrom);
  const b = chip(item({ status: "Ready" }), "Blocked")!;
  assert.equal(b.asks, "note");
  assert.equal(b.label, w.blockChip);
  assert.equal(chip(item({ status: "Ready" }), "Ready")!.on, true);
});

test("an initiative is Done only once its steps are closed; the reason counts them", () => {
  const ini = item({ kind: "initiative", status: "Active", children: [{ key: "I-1", status: "Merged" }, { key: "I-2", status: "Ready" }, { key: "I-3", status: "Done" }] });
  assert.equal(chip(ini, "Done")!.why, w.why.stepsOpen(2));
  assert.equal(chip({ ...ini, children: [{ key: "I-3", status: "Done" }] }, "Done")!.why, null);
});

test("discarding an initiative discards its open steps and closes the ones already on main as done", () => {
  const ini = item({ kind: "initiative", status: "Active", children: [{ key: "I-1", status: "Merged" }, { key: "I-2", status: "Ready" }, { key: "I-3", status: "Done" }, { key: "I-4", status: "In progress" }, { key: "I-5", status: "Won't do" }] });
  assert.deepEqual(m.stepsOf(ini), { discard: ["I-2", "I-4"], done: ["I-1"] });
  assert.deepEqual(m.stepsOf(item({ kind: "initiative" })), { discard: [], done: [] });
});

test("a step on main with open checks holds the initiative's discard, named in the reason", () => {
  const ini = item({ kind: "initiative", status: "Active", children: [{ key: "I-1", status: "Merged", open_checks: 1 }, { key: "I-2", status: "Ready", open_checks: 2 }] });
  assert.deepEqual(m.stuckLanded(ini), ["I-1"]);
  assert.equal(why(ini, "discard"), w.why.landedChecks("I-1"));
  const closed = { ...ini, children: [{ key: "I-1", status: "Merged", open_checks: 0 }, { key: "I-2", status: "Ready", open_checks: 2 }] };
  assert.deepEqual(m.stuckLanded(closed), []);
  assert.equal(why(closed, "discard"), null);
  assert.equal(why(item({ kind: "ticket", status: "Merged" }), "discard"), null, "a step itself may always be discarded");
});

test("Reabrir puts each kind back at its start; a reason must be one real line", () => {
  assert.equal(m.reopenTo("ticket"), "Backlog");
  assert.equal(m.reopenTo("initiative"), "Planning");
  assert.equal(m.reopenTo("idea"), "Open");
  assert.equal(m.reasonOk("  "), false);
  assert.equal(m.reasonOk("Ya no aplica"), true);
  assert.equal(m.reasonOk("x".repeat(501)), false);
});

test("the menu's keys find their action, only while it is offered", () => {
  assert.equal(m.keyOf(item({}), "d", "es")?.id, "discard");
  assert.equal(m.keyOf(item({ status: "Done" }), "d", "es"), null);
  assert.equal(m.keyOf(item({ status: "Done" }), "r", "es")?.id, "reopen");
  const keys = m.actionsOf(item({}), "es").map((a) => a.key);
  assert.equal(new Set(keys).size, keys.length, "no two actions share a key");
});

test("both languages name every status, action and reason", () => {
  for (const lang of ["es", "en"] as const) {
    const x = MANDO_WORDS[lang];
    for (const s of ["Backlog", "Ready", "Blocked", "Done", "Planning", "Active", "On hold", "Won't do", "Open"]) assert.ok(x.status[s], `${lang} ${s}`);
    for (const a of m.actionsOf(item({}), lang).concat(m.actionsOf(item({ status: "Done" }), lang))) assert.ok(a.label && a.label !== a.id, `${lang} ${a.id}`);
  }
});
