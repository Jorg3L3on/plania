// PLA-397: what a real product does in the live room that the test apps did not: links that open a tab, an app that changes
// page without loading, words for a room that went off with the phone locked. The overlay runs here on a page of paper.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { runInNewContext } from "node:vm";
import { overlayScript } from "../src/captures/vivo-overlay.js";
import { leToca, oir, SALA_WORDS } from "../ui/src/lib/sala.js";

const PLANIA = "https://mac.example.ts.net";
type El = Record<string, any>;
/** A page with one <main>, framed by Plania, and what its overlay did: what it said, and the outlines on screen. */
function page() {
  const said: { type: string }[] = [];
  const on: Record<string, ((e: El) => void)[]> = {};
  const frames: (() => void)[] = [];
  let watch = () => {};
  const made: El[] = [];
  const el = (): El => {
    const css: Record<string, string> = {};
    const style = new Proxy(css, { get: (t, k) => (k === "setProperty" ? (a: string, b: string) => void (t[a] = b) : t[String(k)]), set: (t, k, v) => ((t[String(k)] = v), true) });
    const e: El = { style, css, isConnected: true, setAttribute() {}, append() {}, attachShadow: () => el(), scrollHeight: 0, clientHeight: 0, parentElement: null, getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 200 }) };
    made.push(e);
    return e;
  };
  const main = el();
  const location = { pathname: "/diario", search: "", hash: "", origin: "https://mac.example.ts.net:4352", ancestorOrigins: [PLANIA] };
  const window: El = { addEventListener: (t: string, f: (e: El) => void) => (on[t] ??= []).push(f), scrollBy() {} };
  const parent: El = { postMessage: (m: { type: string }) => void said.push(m) };
  window.top = window.parent = parent;
  const document: El = { readyState: "complete", body: el(), documentElement: el(), createElement: el, elementFromPoint: () => null, querySelector: (s: string) => (s === "main" ? main : null) };
  runInNewContext(overlayScript([PLANIA]), {
    window, parent, document, location, innerHeight: 800, innerWidth: 390, scrollX: 0, scrollY: 0, URL, Date, Object, String, Array, JSON, setTimeout: () => 0,
    setInterval: (f: () => void) => ((watch = f), 0), requestAnimationFrame: (f: () => void) => frames.push(f), getComputedStyle: () => ({}),
  });
  const fire = (type: string, e: El) => { for (const f of on[type] ?? []) f({ stopImmediatePropagation() {}, preventDefault() {}, ...e }); };
  return {
    said, location,
    tell: (m: El) => fire("message", { source: parent, origin: PLANIA, data: { plania: 1, ...m } }),
    click: (a: El | null, more: El = {}) => fire("click", { target: { closest: (s: string) => (s === "a[href]" ? a : null) }, ...more }),
    look: () => watch(),
    /** How many outlines are drawn, once the browser has painted. */
    outlined: () => { for (const f of frames.splice(0)) f(); return made.filter((x) => (x.css.border ?? "").startsWith("3px") && x.css.display === "block").length; },
  };
}

describe("PLA-397: a real product in the live room", () => {
  test("the outline of an asked part goes when the app changes page by itself, even if the element is still there", () => {
    const p = page();
    p.tell({ type: "part", selector: "main", id: "1" });
    assert.equal(p.outlined(), 1);
    p.location.search = "?mes=11";
    p.look();
    assert.equal(p.outlined(), 1, "a filter on the same page is the same page");
    p.location.pathname = "/cine";
    p.look();
    assert.equal(p.outlined(), 0);
    p.tell({ type: "part", selector: "main", id: "2" });
    assert.equal(p.outlined(), 1, "another one asked for is outlined where it is");
  });

  test("a link that opens a tab is said, because the frame lets none open; any other is the app's", () => {
    const p = page();
    const tabs = () => p.said.filter((m) => m.type === "tab").length;
    p.click({ target: "", href: "https://mac.example.ts.net:4352/listas" });
    p.click({ target: "_self", href: "https://otra.example/" });
    p.click(null);
    p.click({ target: "_blank", href: "https://otra.example/" }, { defaultPrevented: true });
    assert.equal(tabs(), 0);
    p.click({ target: "_blank", href: "https://otra.example/" });
    assert.equal(tabs(), 1);
    p.tell({ type: "point", on: true });
    p.click({ target: "_blank", href: "https://otra.example/" });
    assert.equal(tabs(), 1, "while he points, the app hears no touch and opens nothing");
  });

  test("the page hears it, and has words that are true", () => {
    const win = {};
    const m = oir({ data: { plania: 1, type: "tab", route: "/a" }, origin: "http://localhost:5001", source: win }, { origin: "http://localhost:5001", window: win });
    assert.deepEqual(m, { type: "tab", route: "/a" });
    assert.equal(leToca(m!, true), false, "nothing of the app opens while he points");
    for (const w of [SALA_WORDS.es, SALA_WORDS.en]) {
      assert.doesNotMatch(w.stopped.left, /cerraste|you closed/, "a locked phone is not him closing it");
      for (const s of [w.tabLink, w.away, w.awayHint, w.backToApp]) assert.ok(s.length > 5);
    }
  });

  test("no effect of the screen gives React what a scroll answers: in new browsers it is a promise, and leaving went blank", () => {
    const ui = path.resolve(import.meta.dirname, "../ui/src");
    const files = readdirSync(ui, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));
    const bad = files.filter((f) => /use(Layout)?Effect\(\s*\(\) =>\s*(?!void\b)[^{;]*?\.?scroll(To|By|IntoView)?\(/.test(readFileSync(path.join(ui, f), "utf8")));
    assert.deepEqual(bad, []);
  });
});
