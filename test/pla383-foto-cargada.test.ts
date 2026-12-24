// PLA-383: the Mapa kept an app's 404 (/admin, answered 200 under its own title) as a good photo: Next's not-found marker
// fails it. The other half of PLA-383, a page photographed while it loads, is the camera's own rule since PLA-I125-2
// (src/captures/camara/lista.ts, test/pla-i125-2-camara.test.ts and the rehearsal in test/ensayo/).
import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";
import { useTestEnv } from "./helpers.js";

useTestEnv();
const { notFoundOf, PAGE_HEADS_SCRIPT } = await import("../src/captures/not-found.js");
const { shoot } = await import("../src/captures/run.js");
const { viewOf } = await import("../src/screen/map/fotos.js");

const headsOf = (els: { sel: string; text?: string }[], title = "MiCasa") => {
  const pick = (sel: string) => els.filter((e) => sel.split(", ").includes(e.sel)).map((e) => ({ innerText: e.text ?? "" }));
  return vm.runInNewContext(PAGE_HEADS_SCRIPT, { document: { title, querySelectorAll: pick, querySelector: (s: string) => pick(s)[0] ?? null } });
};

test("PLA-383: Next's marker is the not-found page, under any title and with no heading", () => {
  const heads = headsOf([{ sel: 'meta[name="next-error"][content="not-found"]' }], "MiCasa | Admin");
  assert.equal(heads.next404, true);
  assert.equal(notFoundOf(heads), "404");
  assert.equal(notFoundOf(headsOf([{ sel: "h1", text: "Billeteras" }])), null);
});

test("PLA-383: a 200 that Next marked not-found is a failed photo", async () => {
  const page = {
    goto: async (url: string) => ({ status: 200, url }),
    evaluate: async (js: string) => (js.includes("__planiaHeads") ? { title: "MiCasa | Admin", heads: "", next404: true } : null),
    screenshot: async () => assert.fail("no photo is taken"),
  } as unknown as Parameters<typeof shoot>[0];
  await assert.rejects(shoot(page, "http://localhost:3999", viewOf("/admin", "/admin"), { pages: [] } as never, 20), /\/admin muestra la página de «no encontrada» \(404\)/);
});
