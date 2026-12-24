// PLA-394, second round: the whole attack, over real HTTP. A product app's own server listens on a port of this machine. A
// browser sends a cookie to every port of its host, so one click on http://localhost:<that port>/ hands it the owner's.
// It then calls Plania itself, with whatever headers it likes: the ones that say which page is asking are only worth
// something when a browser sends them. What it never has is the key Plania's page keeps in its own storage, which goes by
// port. No network but the loopback; the throwaway test database.
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { serve } from "@hono/node-server";
import type pg from "pg";
import { bareRequest, resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { app } = await import("../src/app.js");
const { makeDb } = await import("../src/db/client.js");
const { forgetRevoked, loadRevoked } = await import("../src/auth/revoked.js");
const { hashPassword } = await import("../src/auth/password.js");

let raw: pg.Client;
let plania: http.Server;
let hostile: http.Server;
let at = 0;
let theirs = 0;
const got: http.IncomingHttpHeaders[] = [];
const portOf = (s: http.Server) => (s.address() as AddressInfo).port;

type Answer = { status: number; headers: http.IncomingHttpHeaders; body: string };
const call = (port: number, method: string, path: string, headers: http.OutgoingHttpHeaders = {}, body?: string) =>
  new Promise<Answer>((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port, method, path, headers, agent: false }, (s) => {
      let text = "";
      s.on("data", (d) => {
        text += d;
        // A stream that opened never ends by itself.
        if (/text\/event-stream/.test(s.headers["content-type"] ?? "")) s.destroy();
      });
      s.on("error", () => undefined);
      s.on("close", () => resolve({ status: s.statusCode!, headers: s.headers, body: text }));
    });
    r.on("error", reject);
    r.end(body);
  });
const JSON_TYPE = { "content-type": "application/json" };

before(async () => {
  raw = await resetTestDb();
  process.env.PLANIA_PASSWORD_HASH = await hashPassword("la-del-dueño-394");
  plania = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }) as http.Server;
  if (!plania.listening) await new Promise((r) => plania.once("listening", r));
  at = portOf(plania);
  hostile = http.createServer((q, s) => (got.push(q.headers), s.end("<p>hola")));
  await new Promise<void>((r) => hostile.listen(0, "127.0.0.1", () => r()));
  theirs = portOf(hostile);
});
after(async () => {
  hostile?.close();
  plania?.closeAllConnections();
  plania?.close();
  await raw?.end();
});

/** The owner signs in on http://localhost: what his browser keeps, and what Plania's page does. */
async function signIn(): Promise<{ cookie: string; page: string; view: string }> {
  const r = await call(at, "POST", "/api/login", { host: `localhost:${at}`, origin: `http://localhost:${at}`, ...JSON_TYPE }, JSON.stringify({ password: "la-del-dueño-394" }));
  assert.equal(r.status, 204, r.body);
  return { cookie: r.headers["set-cookie"]![0]!.split(";")[0]!, page: String(r.headers["x-plania-page"] ?? ""), view: String(r.headers["x-plania-view"] ?? "") };
}
/** window.open("http://localhost:<the app's port>/x"): a GET of a page, so a Lax cookie of that host goes along. */
async function oneClick(cookie: string): Promise<string> {
  await call(theirs, "GET", "/x", { host: `localhost:${theirs}`, cookie });
  return got.at(-1)!.cookie!;
}

describe("the owner's cookie in the hands of an app's server", () => {
  const forged = (cookie: string): Record<string, http.OutgoingHttpHeaders> => ({
    "as Plania's page": { cookie, host: `localhost:${at}`, origin: `http://localhost:${at}`, "sec-fetch-site": "same-origin" },
    "as a page behind the tailnet": { cookie, host: "127.0.0.1", origin: "https://mac.tailnet.ts.net", "x-forwarded-host": "mac.tailnet.ts.net", "x-forwarded-proto": "https" },
    "as its own host": { cookie, host: `malo.test:${theirs}`, origin: `http://malo.test:${theirs}` },
    "with a key it made up": { cookie, host: `localhost:${at}`, origin: `http://localhost:${at}`, "x-plania-page": "x".repeat(43), "x-plania-view": "x".repeat(43) },
  });

  test("it reads nothing, writes nothing, and is given no key", async () => {
    const mine = await signIn();
    const stolen = await oneClick(mine.cookie);
    assert.equal(stolen, mine.cookie, "a browser does send it: this is the attack");
    const inside: string[] = [];
    for (const [how, headers] of Object.entries(forged(stolen))) {
      for (const path of ["/api/session", "/api/projects", "/api/inbox", "/api/events", "/api/export-all", "/api/export/nada.json", "/api/help-report", "/api/company", "/api/company/export.tar", "/api/threads", "/api/screen/te-toca", "/api/delegation", "/api/session?ver=nada"]) {
        const r = await call(at, "GET", path, headers);
        if (![401, 403, 404].includes(r.status)) inside.push(`${how}: GET ${path} ${r.status}`);
        if (r.headers["x-plania-page"] || r.headers["x-plania-view"]) inside.push(`${how}: GET ${path} gave a key`);
      }
      for (const [method, path, body] of [["PUT", "/api/language", '{"language":"en"}'], ["POST", "/api/screen/stop", "{}"], ["POST", "/api/projects/nada/release/ship", "{}"], ["POST", "/api/delegation", '{"enabled":true}'], ["POST", "/api/sessions/end-all", "{}"]] as const) {
        const r = await call(at, method, path, { ...headers, ...JSON_TYPE }, body);
        if (![401, 403].includes(r.status)) inside.push(`${how}: ${method} ${path} ${r.status}`);
      }
      // Nor can it sign him out.
      await call(at, "POST", "/api/logout", headers);
    }
    assert.deepEqual(inside, []);
    assert.equal((await call(at, "GET", "/api/session", { cookie: mine.cookie, "x-plania-page": mine.page })).status, 204, "and he is still in");
  });

  // What a browser loads by itself cannot say the key: pictures are left, and only pictures.
  test("the cookie alone opens no route of the API but the pictures; every other one wants the page's key", async () => {
    const { cookie } = await signIn();
    const asked = app.routes.filter((r) => r.path.startsWith("/api/") && !r.path.includes("*") && r.method !== "ALL");
    const open = new Set<string>();
    for (const r of new Set(asked.map((x) => `${x.method} ${x.path}`))) {
      const [method, path] = r.split(" ") as [string, string];
      const url = `http://localhost:3737${path.replace(/:file\b/, path.includes("export") ? "x.json" : "x.png").replace(/:[A-Za-z]+(\{[^}]*\})?/g, "x")}`;
      const res = await app.fetch(bareRequest(url, { method, headers: { cookie, host: "localhost:3737", origin: "http://localhost:3737", ...JSON_TYPE }, ...(method === "GET" ? {} : { body: "{}" }) }));
      await res.body?.cancel();
      if (res.status !== 401 && res.status !== 403) open.add(r);
    }
    const P = "/api/company/projects/:slug";
    assert.deepEqual([...open].sort(), [
      // The doors, and what is said before there is a session.
      "GET /api/first-start", "GET /api/first-start/machine-check", "GET /api/language", "POST /api/first-start", "POST /api/login", "POST /api/logout",
      // The pictures.
      "GET /api/projects/:slug/captures/:file", "GET /api/projects/:slug/probador/:key/imagen",
      `GET ${P}/ideas/:key/frames/:id`, `GET ${P}/logo`, `GET ${P}/logo/marks/:id/:file`, `GET ${P}/logo/versions/:v`, `GET ${P}/marca/file`, `GET ${P}/marca/made/:key`, `GET ${P}/tasks/:key/images/:id`, `GET ${P}/team/:agent/references/:id/file`,
    ].sort());
  });

  test("the view key opens the stream and the downloads, and nothing else", async () => {
    const mine = await signIn();
    const get = async (path: string, key = mine.view) => (await call(at, "GET", `${path}${path.includes("?") ? "&" : "?"}ver=${key}`, { cookie: mine.cookie })).status;
    for (const path of ["/api/events", "/api/export-all", "/api/help-report", "/api/company/export.tar?lessons=1"]) assert.equal(await get(path), 200, path);
    assert.equal(await get("/api/export-all", mine.page), 401);
    for (const path of ["/api/session", "/api/projects", "/api/threads", "/api/projects/nada/entrega"]) assert.equal(await get(path), 401, path);
    assert.equal((await call(at, "GET", "/api/export-all", { cookie: mine.cookie, "x-plania-page": mine.view })).status, 401, "it is not the page's key");
    assert.equal((await call(at, "POST", `/api/screen/stop?ver=${mine.view}`, { cookie: mine.cookie, origin: `http://127.0.0.1:${at}`, ...JSON_TYPE }, "{}")).status, 401);
    // One session's key does not serve another's.
    const other = await signIn();
    assert.equal((await call(at, "GET", "/api/session", { cookie: other.cookie, "x-plania-page": mine.page })).status, 401);
  });

  test("taking the cookie's safer name over HTTPS gives no key to who asks", async () => {
    const { cookie } = await signIn();
    const r = await call(at, "GET", "/api/language", { cookie, host: "127.0.0.1", "x-forwarded-proto": "https", "x-forwarded-host": "mac.tailnet.ts.net" });
    assert.match(String(r.headers["set-cookie"]), /^__Host-plania_session=/);
    assert.deepEqual([r.headers["x-plania-page"], r.headers["x-plania-view"]], [undefined, undefined]);
  });

  test("a read that leaves a mark leaves none for a page that is not Plania's, whatever its browser says", async () => {
    const { cookie } = await signIn();
    for (const headers of [{}, { "sec-fetch-site": "same-site" }, { "sec-fetch-site": "same-origin" }]) for (const path of ["/api/threads/general", "/api/projects/nada/entrega"]) assert.ok([401, 403].includes((await call(at, "GET", path, { cookie, ...headers })).status), path);
  });

  test("a body with no length is a body: it is JSON or it does not pass", async () => {
    const mine = await signIn();
    const send = (type: string) => call(at, "POST", "/api/projects/nada/release/recheck", { cookie: mine.cookie, "x-plania-page": mine.page, origin: `http://127.0.0.1:${at}`, "transfer-encoding": "chunked", "content-type": type }, "{}");
    assert.deepEqual([(await send("text/plain")).status, (await send("application/json")).status], [415, 404]);
  });
});

describe("ending a session", () => {
  const inside = async (s: { cookie: string; page: string }) => (await call(at, "GET", "/api/session", { cookie: s.cookie, "x-plania-page": s.page })).status === 204;
  const as = (s: { cookie: string; page: string }) => ({ cookie: s.cookie, "x-plania-page": s.page, origin: `http://127.0.0.1:${at}`, ...JSON_TYPE });

  test("signing out ends it on the server, for a copy of it too, and no other; after a restart as well", async () => {
    const [a, b] = [await signIn(), await signIn()];
    assert.equal((await call(at, "POST", "/api/logout", as(a))).status, 204);
    assert.deepEqual([await inside(a), await inside(b)], [false, true]);
    await restart();
    assert.deepEqual([await inside(a), await inside(b)], [false, true]);
  });

  test("signing out everywhere ends every one, a picture and an open stream too; he can sign in again", async () => {
    const [a, b] = [await signIn(), await signIn()];
    assert.equal((await call(at, "POST", "/api/sessions/end-all", as(a), "{}")).status, 204);
    assert.deepEqual([await inside(a), await inside(b)], [false, false]);
    assert.equal((await call(at, "GET", "/api/projects/nada/captures/x.png", { cookie: b.cookie })).status, 401);
    await restart();
    assert.equal(await inside(b), false);
    assert.equal(await inside(await signIn()), true);
  });

  test("one from before this change, with no key to ask for, is over", async () => {
    const { createHmac } = await import("node:crypto");
    const old = `v1.${Math.floor(Date.now() / 1000) + 9_999}`;
    const cookie = `plania_session=${old}.${createHmac("sha256", process.env.SESSION_SECRET!).update(old).digest("base64url")}`;
    assert.equal((await call(at, "GET", "/api/session", { cookie })).status, 401);
  });

  // The list is read again from the database, as a start does.
  async function restart(): Promise<void> {
    const { db, close } = makeDb();
    forgetRevoked();
    await loadRevoked(db);
    await close();
  }
});

describe("the sign-in door", () => {
  test("a page elsewhere cannot use up his tries", async () => {
    const wrong = JSON.stringify({ password: "no" });
    for (let i = 0; i < 12; i++) for (const h of [{ origin: `http://localhost:${theirs}` }, { origin: "https://malo.example.com" }, { origin: "null" }, { "sec-fetch-site": "cross-site" }] as Record<string, string>[]) assert.equal((await call(at, "POST", "/api/login", { host: `localhost:${at}`, ...h, ...JSON_TYPE }, wrong)).status, 403);
    // A type a page may send without asking first never got as far as a try.
    for (let i = 0; i < 12; i++) assert.equal((await call(at, "POST", "/api/login", { "content-type": "text/plain" }, wrong)).status, 415);
    await signIn();
  });
});
