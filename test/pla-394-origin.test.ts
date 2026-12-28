// PLA-394: a page that is not Plania's cannot act with the owner's session. Cookies belong to a host and not to a port, so
// an app on another port of this machine sends the owner's cookie with whatever it asks of Plania: the server looks at
// which page is asking. Also here: which cookie is his, and what Plania's own page may frame. No network.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type pg from "pg";
import { resetTestDb, TEST_BEARER, useTestEnv } from "./helpers.js";

useTestEnv();
const { app } = await import("../src/app.js");
const { createSession, sessionIn, SECURE_SESSION_COOKIE } = await import("../src/auth/session.js");
const { ownPage, ownPageOnly, pagePolicy } = await import("../src/auth/origin.js");
const { Hono } = await import("hono");

const SESSION = createSession();
const COOKIE = `plania_session=${SESSION}`;
const HERE = "http://localhost:3737";
const APP = "http://localhost:4352";
const TAILNET = "https://mac.tailnet.ts.net";
type Ask = { method?: string; at?: string; origin?: string | null; site?: string; body?: string; type?: string; headers?: Record<string, string> };
/** A request as a browser sends it to Plania at `at`. */
const ask = (path: string, { method = "POST", at = HERE, origin = null, site, body, type, headers }: Ask = {}) =>
  app.request(`${at}${path}`, {
    method,
    headers: { cookie: COOKIE, host: new URL(at).host, ...(at.startsWith("https") ? { "x-forwarded-proto": "https" } : {}), ...(origin ? { origin } : {}), ...(site ? { "sec-fetch-site": site } : {}), ...(type ? { "content-type": type } : {}), ...headers },
    ...(body === undefined ? {} : { body }),
  });
const errorOf = async (r: Response) => ((await r.json().catch(() => ({}))) as { error?: string }).error;

let raw: pg.Client;
before(async () => {
  raw = await resetTestDb();
});
after(() => raw.end());

// What the review named, and one PUT and one DELETE.
const NAMED: [string, string][] = [
  ["POST", "/api/projects/nada/release/ship"],
  ["POST", "/api/projects/nada/release/recheck"],
  ["POST", "/api/screen/stop"],
  ["POST", "/api/projects/nada/tasks/NAD-1/release"],
  ["POST", "/api/projects/nada/blockers/1/resolve"],
  ["POST", "/api/machine/footprints/00000000-0000-0000-0000-000000000000/release"],
  ["POST", "/api/machine/limpieza/00000000-0000-0000-0000-000000000000/borrar"],
  ["POST", "/api/machine/limpieza/00000000-0000-0000-0000-000000000000/detener"],
  ["POST", "/api/projects/nada/maquinas/migrar"],
  ["POST", "/api/projects/nada/maquinas/vaciar-y-sembrar"],
  ["POST", "/api/projects/nada/maquinas/llaves"],
  ["POST", "/api/projects/nada/maquinas/copias/inicio/borrar"],
  ["POST", "/api/projects/nada/revision"],
  ["POST", "/api/projects/nada/entrega/encender"],
  ["POST", "/api/projects/nada/entrega/vivo"],
  ["POST", "/api/projects/nada/entrega/apagar"],
  ["POST", "/api/projects/nada/sala/NAD-1"],
  ["POST", "/api/projects/nada/probador/NAD-1/preguntar"],
  ["PUT", "/api/language"],
  ["DELETE", "/api/projects/nada/maquinas/sobrantes"],
];

describe("a page of another address", () => {
  test("the routes the review named refuse it, with and without a body", async () => {
    const let_in: string[] = [];
    for (const [method, path] of NAMED)
      for (const body of [undefined, '{"action":"abrir","key":"NAD-1","text":"x","language":"en"}']) {
        const r = await ask(path, { method, origin: APP, site: "same-site", body, type: body && "text/plain" });
        if (r.status !== 403 || (await errorOf(r)) !== "FOREIGN_ORIGIN") let_in.push(`${method} ${path} ${body ? "with" : "without"} a body: ${r.status}`);
      }
    assert.deepEqual(let_in, []);
  });

  // The guard comes before every handler: nothing here runs one.
  test("every write of the API refuses it, now and whenever a route is added", async () => {
    const writes = [...new Set(app.routes.filter((r) => /^(POST|PUT|PATCH|DELETE)$/.test(r.method) && r.path.startsWith("/api/")).map((r) => `${r.method} ${r.path}`))];
    assert.ok(writes.length > 150, `${writes.length} routes`);
    const let_in: string[] = [];
    for (const w of writes) {
      const [method, path] = w.split(" ") as [string, string];
      const at = path.replace(/:[A-Za-z]+(\{[^}]*\})?/g, "x");
      for (const body of [undefined, "{}"]) if ((await errorOf(await ask(at, { method, origin: APP, body, type: body && "text/plain" }))) !== "FOREIGN_ORIGIN") let_in.push(w);
    }
    assert.deepEqual(let_in, []);
  });

  test("whatever it says of itself: another host, a sandboxed frame, the tailnet's other ports, no word at all", async () => {
    for (const q of [
      { origin: "https://malo.example.com", site: "cross-site" },
      { origin: "null" },
      { origin: "http://127.0.0.1:3737" },
      { origin: "http://localhost" },
      { site: "same-site" },
      { site: "none" },
      { at: TAILNET, origin: `${TAILNET}:4352` },
      { at: TAILNET, origin: "http://mac.tailnet.ts.net" },
    ] satisfies Ask[])
      assert.equal(await errorOf(await ask("/api/projects/nada/release/recheck", q)), "FOREIGN_ORIGIN", JSON.stringify(q));
    const only = new Hono().use("*", ownPageOnly).post("/x", (c) => c.text("in"));
    const silent = new Request(`${HERE}/x`, { method: "POST", headers: { cookie: COOKIE } });
    silent.headers.delete("origin"); // what the tests' own helper adds
    assert.equal((await only.request(silent)).status, 403);
  });

  test("it cannot make a read either, nor load, frame or run what the API answers", async () => {
    assert.equal((await ask("/api/session", { method: "GET", site: "same-site" })).status, 403);
    const r = await ask("/api/session", { method: "GET", site: "same-origin" });
    assert.equal(r.status, 204);
    assert.deepEqual(["cross-origin-resource-policy", "x-frame-options", "x-content-type-options", "content-security-policy"].map((h) => r.headers.get(h)), ["same-origin", "DENY", "nosniff", "default-src 'none'; frame-ancestors 'none'; sandbox"]);
  });
});

describe("Plania's own page", () => {
  test("it writes from this machine, the tailnet and the dev server's proxy", async () => {
    for (const q of [
      { origin: HERE, site: "same-origin" },
      { at: "http://127.0.0.1:3737", origin: "http://127.0.0.1:3737" },
      { site: "same-origin" },
      { at: TAILNET, origin: TAILNET },
      { at: "http://127.0.0.1:3737", origin: TAILNET, headers: { "x-forwarded-proto": "https", "x-forwarded-host": "mac.tailnet.ts.net" } },
      { at: "http://localhost:5173", origin: "http://localhost:5173" },
    ] satisfies Ask[])
      assert.equal(await errorOf(await ask("/api/projects/nada/release/recheck", q)), "PROJECT_NOT_FOUND", JSON.stringify(q));
    const { default: vite } = await import("../vite.config.js");
    for (const p of Object.values((vite as { server: { proxy: Record<string, { changeOrigin?: boolean }> } }).server.proxy)) assert.equal(p.changeOrigin, false, "the dev proxy keeps the browser's Host");
  });

  test("a body is JSON, except where a file is taken", async () => {
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "application/jsonx"])
      assert.equal((await ask("/api/projects/nada/release/recheck", { origin: HERE, body: "{}", type })).status, 415, type);
    assert.equal((await ask("/api/projects/nada/release/recheck", { origin: HERE, body: "{}", type: "application/json; charset=utf-8" })).status, 404);
    for (const at of ["tasks/NAD-1/images", "logo/upload", "team/nadie/references/file"]) {
      const r = await ask(`/api/company/projects/nada/${at}`, { origin: HERE, body: "x", type: "image/png" });
      assert.notEqual(await errorOf(r), "JSON_REQUIRED", at);
    }
  });

  test("who has no session of the owner's is not asked: agents and workers with their token, a sign-in", async () => {
    const mcp = await app.request("/mcp", { method: "POST", headers: { authorization: `Bearer ${TEST_BEARER}`, "content-type": "application/json", accept: "application/json, text/event-stream", origin: "https://claude.ai" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
    assert.equal(mcp.status, 200);
    assert.equal(await errorOf(await app.request("/api/runner/admit", { method: "POST", headers: { authorization: "Bearer plw_no" } })), "UNAUTHORIZED");
    assert.equal(await errorOf(await app.request("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: '{"password":"no"}' })), "INVALID_PASSWORD");
  });

  test("nobody frames it, and its frame cannot reach a port of its own host", () => {
    for (const host of ["localhost:3737", "127.0.0.1:3737", "[::1]:3737", "plania.localhost:3737"]) assert.match(pagePolicy(host), /frame-ancestors 'none'; frame-src http:\/\/en-vivo\.localhost:\* https:;/);
    assert.match(pagePolicy("mac.tailnet.ts.net"), /frame-src https:;/);
    assert.equal(ownPage(new Request(HERE, { headers: { host: "localhost:3737", origin: APP } })), null);
  });
});

describe("his cookie", () => {
  test("another cookie of the same name in front of it does not lock him out", async () => {
    assert.equal(sessionIn(`plania_session=basura; ${COOKIE}`)?.value, SESSION);
    assert.equal(sessionIn("plania_session=basura"), null);
    assert.equal(sessionIn(`otra_plania_session=${SESSION}`), null);
    assert.equal((await app.request("/api/session", { headers: { cookie: `plania_session=basura; ${COOKIE}` } })).status, 204);
  });

  test("over HTTPS it takes the name no other port can use, without signing in again", async () => {
    const r = await ask("/api/session", { method: "GET", at: TAILNET });
    const [set, gone] = r.headers.getSetCookie();
    assert.match(set!, new RegExp(`^${SECURE_SESSION_COOKIE}=${SESSION.replaceAll(".", "\\.")};`));
    for (const part of [/; Path=\//, /; Secure/, /; HttpOnly/]) assert.match(set!, part);
    assert.doesNotMatch(set!, /Domain/i);
    assert.match(gone!, /^plania_session=; Max-Age=0/);
    const next = await app.request(`${TAILNET}/api/session`, { headers: { cookie: `${SECURE_SESSION_COOKIE}=${SESSION}`, "x-forwarded-proto": "https" } });
    assert.deepEqual([next.status, next.headers.getSetCookie()], [204, []]);
    assert.deepEqual((await ask("/api/session", { method: "GET" })).headers.getSetCookie(), [], "over HTTP on this machine it keeps its name");
  });
});
