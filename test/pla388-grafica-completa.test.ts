// PLA-388: a chart that draws itself after the page loads is photographed once it stops changing; one that never stops
// is photographed at the limit; a page with only icons is not waited for. Fake browser and DOM.
import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";
import { useTestEnv } from "./helpers.js";

useTestEnv();
const { CHARTS_SCRIPT, untilDrawn } = await import("../src/captures/loading.js");
const { shoot } = await import("../src/captures/run.js");
type Page = Parameters<typeof shoot>[0];

type Svg = { html: string; w?: number; h?: number; hidden?: boolean; decor?: boolean };
const read = (svgs: Svg[], animation?: { on: number; state?: string; endTime?: number }, now = 0): string => {
  const els = svgs.map((s) => ({ outerHTML: s.html, getBoundingClientRect: () => ({ width: s.w ?? 600, height: s.h ?? 300 }), checkVisibility: () => !s.hidden, closest: (sel: string) => (s.decor && sel === '[aria-hidden="true"]' ? s : null), contains: (t: unknown) => t === s }));
  const getAnimations = () => (animation ? [{ playState: animation.state ?? "running", effect: { target: svgs[animation.on], getComputedTiming: () => ({ endTime: animation.endTime ?? 1500 }) } }] : []);
  return vm.runInNewContext(CHARTS_SCRIPT, { document: { querySelectorAll: () => els, getAnimations }, performance: { now: () => now } });
};

test("PLA-388: what a page's charts look like", () => {
  assert.equal(read([]), "");
  assert.equal(read([{ html: "<svg icon/>", w: 24, h: 24 }, { html: "<svg/>", hidden: true }]), "", "icons and hidden ones are not charts");
  assert.equal(read([{ html: "<svg blinking squares/>", decor: true }]), "", "nor is decoration");
  const a = read([{ html: '<svg><path stroke-dasharray="10 90"/></svg>' }]);
  assert.notEqual(a, "");
  assert.equal(read([{ html: '<svg><path stroke-dasharray="10 90"/></svg>' }]), a);
  assert.notEqual(read([{ html: '<svg><path stroke-dasharray="20 80"/></svg>' }]), a);
});

test("PLA-388: an animation that ends reads as a change while it runs; an endless or finished one does not", () => {
  const c = [{ html: "<svg/>" }];
  assert.notEqual(read(c, { on: 0 }, 1), read(c, { on: 0 }, 2));
  assert.equal(read(c, { on: 0, endTime: Infinity }, 1), read(c, { on: 0, endTime: Infinity }, 2));
  assert.equal(read(c, { on: 0, state: "finished" }, 1), read(c, { on: 0, state: "finished" }, 2));
});

test("PLA-388: waits until the chart stops, gives up at the limit, and does not wait without a chart", async () => {
  let n = 0;
  await untilDrawn(async () => String(Math.min(++n, 6)), 2_000, 1);
  assert.equal(n, 9, "drawn at the sixth read, then three equal ones");
  n = 0;
  const t = Date.now();
  await untilDrawn(async () => String(++n), 60, 5);
  assert.ok(n > 2 && Date.now() - t < 1_000, "one that never stops ends at the limit");
  for (const none of [async () => "", async () => null as never, async () => Promise.reject(new Error("mid-navigation"))]) {
    n = 0;
    await untilDrawn(() => (n++, none()), 2_000, 1);
    assert.equal(n, 1);
  }
});

test("PLA-388: the photo is taken after the last change", async () => {
  let reads = 0;
  let atPhoto = 0;
  const page = {
    async setViewport() {},
    async goto(url: string) {
      return { status: 200, url };
    },
    async evaluate(js: string) {
      if (js.includes("__planiaCharts")) return `d${Math.min(++reads, 3)}`;
      if (js === "location.href") return "http://localhost:4700/analisis";
      return null;
    },
    async screenshot() {
      atPhoto = reads;
      return Buffer.from("png");
    },
  } as unknown as Page;
  await shoot(page, "http://localhost:4700", { key: "a", label: "a", path: "/analisis" } as never, { pages: [] } as never);
  assert.equal(atPhoto, 6);
});
