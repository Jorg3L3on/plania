// PLA-394: the screen's own code (ui/src/lib) against the server, through a browser made here: it keeps cookies by host,
// storage by host and port, and says which page is asking. The other tests get their Origin and their key from
// test/helpers.ts; here nothing is added for the screen, so a call that forgets either is seen.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { runInNewContext } from "node:vm";
import type pg from "pg";
import { bareRequest, resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { app } = await import("../src/app.js");
const { hashPassword } = await import("../src/auth/password.js");
const { conVer, pedir, soltarLlave } = await import("../ui/src/lib/llave.js");
const { HERE_MS, presente } = await import("../ui/src/lib/sala.js");

/** One tab, on a page at `origin`. */
const jar = new Map<string, string>(); // host name → its cookies
const stores = new Map<string, Map<string, string>>(); // origin → its storage
let origin = "";
function goTo(o: string): void {
  origin = o;
  const s = stores.get(o) ?? stores.set(o, new Map()).get(o)!;
  globalThis.localStorage = { getItem: (k: string) => s.get(k) ?? null, setItem: (k: string, v: string) => void s.set(k, v), removeItem: (k: string) => void s.delete(k) } as unknown as Storage;
}
const PLANIA = "http://localhost:3737";
const load = async (url: string, init: RequestInit = {}): Promise<Response> => {
  const to = new URL(url, origin);
  const headers = new Headers(init.headers);
  headers.set("host", to.host);
  const cookie = jar.get(to.hostname);
  if (cookie) headers.set("cookie", cookie);
  headers.set("sec-fetch-site", to.origin === origin ? "same-origin" : to.hostname === new URL(origin).hostname ? "same-site" : "cross-site");
  if (!/^(GET|HEAD)$/.test(init.method ?? "GET")) headers.set("origin", origin);
  const r = await app.fetch(bareRequest(`${PLANIA}${to.pathname}${to.search}`, { method: init.method, body: init.body, headers }));
  const set = r.headers.getSetCookie()[0];
  if (set) jar.set(to.hostname, /Max-Age=0/i.test(set) ? "" : set.split(";")[0]!);
  return r;
};

let raw: pg.Client;
const realFetch = globalThis.fetch;
before(async () => {
  raw = await resetTestDb();
  process.env.PLANIA_PASSWORD_HASH = await hashPassword("la-del-dueño-394");
  globalThis.fetch = load as typeof fetch;
});
after(async () => {
  globalThis.fetch = realFetch;
  await raw?.end();
});
beforeEach(() => (jar.clear(), stores.clear(), goTo(PLANIA)));
const send = (method: string, url: string, body?: unknown) => pedir(url, { method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
const signIn = () => send("POST", "/api/login", { password: "la-del-dueño-394" });

describe("Plania's page", () => {
  test("signs in, reads, writes, listens and downloads; signed out, it has nothing left", async () => {
    assert.equal((await send("GET", "/api/session")).status, 401);
    assert.equal((await signIn()).status, 204);
    assert.equal((await send("GET", "/api/session")).status, 204);
    assert.equal((await send("PUT", "/api/language", { language: "es" })).status, 200);
    for (const url of ["/api/events", "/api/export-all", "/api/company/export.tar?lessons=1&references=0"]) {
      const r = await load(await conVer(url));
      await r.body?.cancel();
      assert.equal(r.status, 200, url);
      assert.equal((await load(url)).status, 401, `${url} without its key`);
    }
    assert.equal((await send("POST", "/api/logout")).status, 204);
    soltarLlave();
    assert.deepEqual([[...stores.get(PLANIA)!], await conVer("/api/events")], [[], "/api/events"]);
  });

  test("the app's page on another port of the same host has the cookie and not the key: it does nothing", async () => {
    await signIn();
    for (const app of ["http://localhost:4352", "http://en-vivo.localhost:4352"]) {
      goTo(app);
      for (const [method, url] of [["GET", "/api/projects"], ["POST", "/api/screen/stop"], ["GET", "/api/threads/general"]] as const) assert.ok([401, 403].includes((await send(method, `${PLANIA}${url}`)).status), `${app} ${method} ${url}`);
    }
  });

  test("no call to the API goes around it, and what the browser loads by itself carries the key", () => {
    const root = path.resolve(import.meta.dirname, "../ui/src");
    const around: string[] = [];
    for (const f of readdirSync(root, { recursive: true, encoding: "utf8" }).filter((x) => /\.tsx?$/.test(x))) {
      const text = readFileSync(path.join(root, f), "utf8");
      const name = f.replaceAll("\\", "/");
      text.split("\n").forEach((line, i) => {
        if (/(?<![\w.])fetch\(/.test(line) && !/^\s*(\/\/|\*)/.test(line)) around.push(`${name}: ${line.trim()}`);
        if (/new EventSource\((?!url\)\))|sendBeacon\(/.test(line)) around.push(`${name}:${i + 1}`);
        if (/href=\{(HELP_REPORT_URL|EXPORT_ALL_URL|zipUrl\()/.test(line)) around.push(`${name}:${i + 1}`);
      });
    }
    assert.deepEqual(around.sort(), [
      "components/corriente/pedir.tsx: const r = await fetch(a.photo);", // a picture
      "lib/llave.ts: const res = await fetch(url, { credentials: \"same-origin\", ...init, headers });",
      "lib/pwa.ts: const script = await fetch(\"/sw.js\", { cache: \"no-store\" })", // a public file
    ]);
  });
});

test("a page that shows the app says it is here, says it goes, and says it is back", () => {
  const page = new EventTarget() as unknown as Window;
  const said: string[] = [];
  let tick = () => {};
  let ticking = true;
  const stop = presente(page, { here: () => said.push("here"), gone: () => said.push("gone"), back: () => said.push("back") }, (fn) => ((tick = fn), () => void (ticking = false)));
  tick();
  page.dispatchEvent(new Event("pagehide"));
  page.dispatchEvent(new Event("pageshow")); // the first load of any page
  page.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  assert.deepEqual(said, ["here", "gone", "here", "back"]);
  stop();
  page.dispatchEvent(new Event("pagehide"));
  assert.deepEqual([said.length, ticking], [4, false]);
  assert.ok(HERE_MS * 4 < 90_000, "a few may be lost before the server gives up on it (PAGE_MS)");
});

// Seen in a real Chrome: with the worker in between, 4 of 30 goodbyes of a closing page never reached the server.
test("the service worker is not asked about the API: a closing page's goodbye goes straight to the server", async () => {
  const run = async (event: Record<string, unknown>) => {
    const on: Record<string, (e: unknown) => void> = {};
    const waits: Promise<unknown>[] = [];
    const cache = { addAll: async () => undefined };
    const code = readFileSync(new URL("../ui/sw.js", import.meta.url), "utf8").replace("__PRECACHE__", "[]");
    runInNewContext(code, { self: { addEventListener: (n: string, f: (e: unknown) => void) => (on[n] = f), skipWaiting: async () => undefined }, caches: { open: async () => cache } });
    on.install!({ ...event, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  };
  let routes: { condition: { urlPattern: string }; source: string }[] = [];
  await run({ addRoutes: async (r: typeof routes) => void (routes = r) });
  assert.ok(routes.some((r) => r.condition.urlPattern === "/api/*" && r.source === "network"));
  await run({ addRoutes: async () => Promise.reject(new TypeError("not here")) }); // refused: it still installs
  await run({}); // a browser that does not know it
});
