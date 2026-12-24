// PLA-I125-5: the live app's page, its pure part (ui/src/lib/sala.ts, marcas-revision.ts): what it hears from the frame and
// refuses to, where it sends it, the pin it makes, and the sizes. No browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { direccionDe, encajar, lugarNota, marcaDe, nombreDe, oir, pasoHacia, SALA_WORDS, salaHref, type Picked } from "../ui/src/lib/sala.js";
import { marcasDe, MAX_MARCAS, paraMandar } from "../ui/src/lib/marcas-revision.js";
import { cleanMarcas } from "../src/captures/preguntas.js";
import * as reasons from "../src/captures/reasons.js";

const win = {};
const from = { origin: "http://localhost:5001", window: win };
const say = (data: unknown, over: Record<string, unknown> = {}) => oir({ data, origin: from.origin, source: win, ...over }, from);
const picked = { plania: 1, type: "picked", route: "/pagos", selector: "#pagar", text: "Pagar  ahora", kind: "button", box: { x: 100, y: 900, w: 200, h: 40 }, seen: { x: 100, y: 300, w: 200, h: 40 }, page: { w: 1440, h: 1840 }, viewport: { w: 1440, h: 800 } };

test("only the frame's own window at its own address is heard, and only messages that are whole", () => {
  assert.deepEqual(say({ plania: 1, type: "ready", route: "/a" }), { type: "ready", route: "/a" });
  assert.equal(say({ plania: 1, type: "ready", route: "/a" }, { origin: "http://localhost:5002" }), null);
  assert.equal(say({ plania: 1, type: "ready", route: "/a" }, { source: {} }), null);
  assert.equal(oir({ data: { plania: 1, type: "ready", route: "/a" }, origin: "null", source: null }, { origin: null, window: null }), null);
  for (const bad of [null, "ready", { type: "ready", route: "/a" }, { plania: 1, type: "ready", route: "//x.example" }, { plania: 1, type: "ready", route: "https://x" }, { plania: 1, type: "borrar", route: "/a" }, { ...picked, box: { x: 1 } }, { ...picked, selector: "" }]) assert.equal(say(bad), null, JSON.stringify(bad));
  const p = say({ ...picked, text: "x".repeat(900), kind: "<b>" }) as Picked;
  assert.deepEqual([p.text.length, p.kind], [200, "part"]);
});

test("the way to an asked thing: its page, its link, its part", () => {
  const place = { view: "a", label: "A", path: "/pagos", part: ".recibo", by_id: false, follow: null, steps: false };
  assert.deepEqual(pasoHacia(place, "1", null, false), { type: "go", path: "/pagos" });
  assert.deepEqual(pasoHacia(place, "1", "/otra", false), { type: "go", path: "/pagos" });
  assert.deepEqual(pasoHacia(place, "1", "/pagos#x", false), { type: "part", selector: ".recibo", byId: false, id: "1" });
  const linked = { ...place, follow: "a.uno" };
  assert.deepEqual(pasoHacia(linked, "1", "/pagos", false), { type: "follow", selector: "a.uno", id: "1" });
  assert.deepEqual(pasoHacia(linked, "1", "/pagos/1", true), { type: "part", selector: ".recibo", byId: false, id: "1" });
  assert.equal(pasoHacia({ ...place, part: null }, "1", "/pagos", false), null);
});

test("the pin of what was touched passes the server's own cleaning whole", () => {
  const p = say(picked) as Picked;
  const m = marcaDe(p, { width: "desktop", note: " Más grande ", view: null, commit: "a".repeat(40), account: "ana@example.com" });
  assert.deepEqual([m.vista, m.x, m.y, m.note, m.text], ["en-vivo", 200 / 1440, 0.5, "Más grande", "Pagar ahora"]);
  assert.deepEqual(cleanMarcas([m]), [m]);
  assert.equal(nombreDe(p, "es"), "El botón «Pagar ahora»");
  assert.equal(nombreDe({ kind: "image", text: "" }, "es"), "La imagen");
});

test("the list of one review: shared, limited, sent without what is only the screen's", () => {
  const list = marcasDe("tienda", "TND-I1");
  const m = { vista: "a", width: "phone", x: 0, y: 0, note: "" } as const;
  const id = list.add(m, true)!;
  list.set(id, { note: "Quitar esto.", saving: undefined });
  assert.deepEqual(paraMandar(list.list()), [{ ...m, note: "Quitar esto." }]);
  assert.equal(marcasDe("tienda", "TND-I2").list().length, 0);
  for (let i = 1; i < MAX_MARCAS; i++) assert.ok(list.add(m));
  assert.equal(list.add(m), null);
  list.remove(id);
  assert.equal(list.list().length, MAX_MARCAS - 1);
  list.clear();
  assert.equal(list.list().length, 0);
});

test("the app's window at its own size: a desktop fills the height there is, a phone is seen whole; the note stays inside", () => {
  assert.deepEqual(encajar("desktop", { w: 720, h: 400 }), { w: 1440, h: 800, scale: 0.5 });
  assert.deepEqual(encajar("phone", { w: 900, h: 422 }), { w: 390, h: 844, scale: 0.5 });
  assert.equal(encajar("desktop", { w: 2000, h: 900 }).scale, 1);
  const room = { w: 700, h: 500 };
  const note = { w: 340, h: 260 };
  for (const seen of [{ x: 0, y: 0, w: 10, h: 10 }, { x: 1390, y: 980, w: 50, h: 20 }, { x: 0, y: 0, w: 1440, h: 1000 }]) {
    const at = lugarNota(seen, 0.5, room, note);
    assert.ok(at.left >= 0 && at.left + note.w <= room.w && at.top >= 0 && at.top + note.h <= room.h, JSON.stringify(at));
  }
});

test("its address: this machine's when Plania's page is here, the tailnet's from anywhere else", () => {
  const s = { local_url: "http://localhost:5001", tailnet_url: null };
  assert.equal(direccionDe(s, { hostname: "localhost" }), s.local_url);
  assert.equal(direccionDe(s, { hostname: "mac.tailnet.ts.net" }), null);
  assert.equal(salaHref("tienda", "TND-I1", "TND-I1-2"), "/ceo/sala/tienda/TND-I1?pedido=TND-I1-2");
});

test("every reason a start can fail with, and everybody whose it can be, has its sentence", () => {
  assert.deepEqual(Object.keys(SALA_WORDS.es.reasons).sort(), Object.keys(reasons.FAILURE_REASONS).sort());
  for (const r of Object.keys(reasons.FAILURE_REASONS) as (keyof typeof reasons.FAILURE_REASONS)[]) assert.ok(SALA_WORDS.es.owners[reasons.ownerOf(r)]);
});
