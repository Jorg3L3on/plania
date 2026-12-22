// PLA-I92-10: screen polish. F-5: every page logged «An unknown error occurred when fetching the script» (the service
// worker), and /pedir sometimes showed no form while the projects loaded. F-4 was the Compañía header's clock, gone since
// PLA-I123-3. The idea title (F-7) is in test/audit8-stage-data.test.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const lib = (f: string) => new URL(`../ui/src/lib/${f}`, import.meta.url).href;
// pwa.ts reads import.meta.env (Vite), which the server type-check does not know: typed by hand.
const pwa = (await import(lib("pwa.ts"))) as { swAllowed: (e: { prod: boolean; supported: boolean; secure: boolean }) => boolean; swScriptOk: (r: { ok: boolean; redirected: boolean; contentType: string | null }) => boolean };
const read = (f: string) => readFileSync(new URL(`../ui/src/${f}`, import.meta.url), "utf8");

test("PLA-I92-10 F-5: the service worker registers only where it can, after /sw.js answers as a script, and never logs", () => {
  assert.equal(pwa.swAllowed({ prod: true, supported: true, secure: true }), true);
  assert.equal(pwa.swAllowed({ prod: false, supported: true, secure: true }), false, "dev (Vite) has no sw.js");
  assert.equal(pwa.swAllowed({ prod: true, supported: true, secure: false }), false, "an insecure origin cannot fetch a worker");
  assert.equal(pwa.swAllowed({ prod: true, supported: false, secure: true }), false);
  assert.equal(pwa.swScriptOk({ ok: true, redirected: false, contentType: "text/javascript; charset=utf-8" }), true);
  assert.equal(pwa.swScriptOk({ ok: true, redirected: false, contentType: "text/html" }), false, "the SPA fallback is not a worker");
  assert.equal(pwa.swScriptOk({ ok: true, redirected: true, contentType: "text/javascript" }), false, "a worker may not sit behind a redirect");
  assert.equal(pwa.swScriptOk({ ok: false, redirected: false, contentType: "text/javascript" }), false);
  assert.equal(pwa.swScriptOk({ ok: true, redirected: false, contentType: null }), false);
  const src = read("lib/pwa.ts");
  assert.doesNotMatch(src, /console\.(warn|error|log)/, "no console line on any path");
  assert.match(src, /swScriptOk\(script\)/);
  assert.match(src, /\.catch\(\(\) => markSw\("off:register"\)\)/);
});

test("PLA-I92-10 F-5: the Pedir bar picks a project even when mounted before the projects arrive (PLA-373: the /pedir page is gone)", () => {
  // The bar mounted before the projects arrived kept an empty pick; it now falls back to the first.
  assert.match(read("components/corriente/pedir-bar.tsx"), /const slug = entries\.some\(\(x\) => x\.project\.slug === picked\) \? picked : firstPick\(entries, initial\);/);
});
