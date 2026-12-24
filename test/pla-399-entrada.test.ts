// PLA-399: what a second review of the sign-in found (PLA-394). A list of ended sessions that is not loaded opens nothing;
// Plania holds both loopback addresses or does not start; a name that is not this machine's is refused; no route is left
// without its guard; a key in an address lasts minutes; and two tabs do not sign each other out. Loopback only.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import type pg from "pg";
import { bareRequest, resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const dir = mkdtempSync(path.join(tmpdir(), "plania-399-"));
process.env.PLANIA_LAST_GOOD_FILE = path.join(dir, "last-good.json");
const { app } = await import("../src/app.js");
const { makeDb } = await import("../src/db/client.js");
const revoked = await import("../src/auth/revoked.js");
const session = await import("../src/auth/session.js");
const { hashPassword } = await import("../src/auth/password.js");
const { holdLoopback, insist } = await import("../src/ops/start.js");
const { openFront, setVivoDeps, vivoPort } = await import("../src/captures/vivo.js");

let raw: pg.Client;
before(async () => {
  raw = await resetTestDb();
  process.env.PLANIA_PASSWORD_HASH = await hashPassword("la-del-dueño-399");
});
after(async () => {
  await raw?.end();
  rmSync(dir, { recursive: true, force: true });
});
const HERE = "http://localhost:3737";
type Him = { cookie: string; page: string; view: string };
const ask = (p: string, him: Partial<Him> | null, init: RequestInit = {}, host = "localhost:3737") =>
  app.fetch(bareRequest(`${HERE}${p}`, { ...init, headers: { host, ...(him?.cookie ? { cookie: him.cookie } : {}), ...(him?.page ? { "x-plania-page": him.page } : {}), ...(init.method && init.method !== "GET" ? { origin: `http://${host}`, "content-type": "application/json" } : {}), ...(init.headers as Record<string, string>) } }));
const signIn = async (cookie = ""): Promise<Him> => {
  const r = await ask("/api/login", { cookie }, { method: "POST", body: JSON.stringify({ password: "la-del-dueño-399" }) });
  assert.equal(r.status, 204);
  return { cookie: r.headers.getSetCookie()[0]!.split(";")[0]!, page: r.headers.get("x-plania-page")!, view: r.headers.get("x-plania-view")! };
};
const isIn = async (him: Him) => (await ask("/api/session", him)).status === 204;

describe("the list of ended sessions", () => {
  const { db } = makeDb();
  const broken = new Proxy(db, { get: (t, k) => (k === "insert" || k === "select" ? () => { throw new Error("the database does not answer"); } : Reflect.get(t, k)) }) as typeof db;
  beforeEach(async () => {
    revoked.forgetRevoked();
    await raw.query("delete from machine_state where key = 'sessions'");
    await revoked.loadRevoked(db);
  });

  test("until it is loaded nobody is in, and a load that fails leaves it so", async () => {
    const him = await signIn();
    assert.equal(await isIn(him), true);
    revoked.forgetRevoked();
    assert.equal(await isIn(him), false);
    await assert.rejects(revoked.loadRevoked(broken));
    assert.equal(await isIn(him), false);
    await revoked.loadRevoked(db);
    assert.equal(await isIn(him), true);
  });

  test("the start asks for it again until it answers, and gives up with an error, never without it", async () => {
    let n = 0;
    const waits: number[] = [];
    const sleep = async (ms: number) => void waits.push(ms);
    await insist(async () => { if (++n < 4) throw new Error("not yet"); }, { tries: 10, waitMs: 5, sleep });
    assert.deepEqual([n, waits.length], [4, 3]);
    await assert.rejects(insist(async () => { throw new Error("never"); }, { tries: 3, waitMs: 5, sleep }), /never/);
  });

  test("ended while the database does not answer: over at once, still over after a restart, and written later", async () => {
    const [a, b] = [await signIn(), await signIn()];
    const parts = session.sessionParts(a.cookie.split("=")[1])!;
    await revoked.endOne(broken, parts);
    assert.deepEqual([await isIn(a), await isIn(b)], [false, true]);
    assert.ok(existsSync(revoked.pendingFile()), "kept beside the server");
    revoked.forgetRevoked(); // a restart
    await revoked.loadRevoked(db);
    assert.deepEqual([await isIn(a), await isIn(b)], [false, true]);
    assert.equal(existsSync(revoked.pendingFile()), false, "the database has it now");
    revoked.forgetRevoked();
    await revoked.loadRevoked(db);
    assert.equal(await isIn(a), false);
    await revoked.endAll(broken);
    revoked.forgetRevoked();
    await revoked.loadRevoked(db);
    assert.equal(await isIn(b), false);
  });

  test("two that end at the same moment are both written", async () => {
    const all = await Promise.all([signIn(), signIn(), signIn()]);
    await Promise.all(all.map((x) => revoked.endOne(db, session.sessionParts(x.cookie.split("=")[1])!)));
    revoked.forgetRevoked();
    await revoked.loadRevoked(db);
    for (const x of all) assert.equal(await isIn(x), false);
  });

  test("the live stream stops the moment its session ends, and another's goes on", async () => {
    const [a, b] = [await signIn(), await signIn()];
    const open = async (x: Him) => (await ask(`/api/events?ver=${x.view}`, { cookie: x.cookie })).body!.getReader();
    const [ra, rb] = [await open(a), await open(b)];
    await ra.read();
    await rb.read();
    assert.equal((await ask("/api/logout", a, { method: "POST" })).status, 204);
    const next = (r: typeof ra) => Promise.race([r.read().then((x) => (x.done ? "ended" : "more"), () => "ended"), new Promise((ok) => setTimeout(ok, 700, "open"))]);
    assert.deepEqual([await next(ra), await next(rb)], ["ended", "open"]);
    await rb.cancel();
  });
});

describe("the door", () => {
  test("a name that is not this machine's is refused, whatever it says besides", async () => {
    const body = JSON.stringify({ password: "no" });
    for (const host of ["evil.example:3737", "evil.example", "localhost.evil.example:3737", "127.0.0.1.nip.io:3737", "ts.net.evil.example", "evilts.net", "0.0.0.0:3737", "en-vivo.localhost:3737"])
      for (const [p, init] of [["/api/login", { method: "POST", body }], ["/api/first-start", {}], ["/health", {}], ["/mcp", { method: "POST", body: "{}" }]] as [string, RequestInit][]) assert.equal((await ask(p, null, init, host)).status, 403, `${host} ${p}`);
    // Under rebinding the page is of the same origin, so it may write this header.
    assert.equal((await ask("/api/login", null, { method: "POST", body, headers: { "x-forwarded-host": "localhost:3737" } }, "evil.example:3737")).status, 403);
    assert.equal((await ask("/api/login", null, { method: "POST", body, headers: { "x-forwarded-host": "evil.example" } })).status, 403);
  });

  test("this machine's names, the tailnet's and the one he configured are not", async () => {
    const was = process.env.PLANIA_PUBLIC_URL;
    process.env.PLANIA_PUBLIC_URL = "https://plania.casa.example/";
    try {
      for (const host of ["localhost:3737", "LOCALHOST:3737", "127.0.0.1:3737", "[::1]:3737", "plania.localhost:3737", "localhost:5173", "mac.tail1234.ts.net", "mac.tail1234.ts.net:8443", "plania.casa.example"]) assert.equal((await ask("/api/language", null, {}, host)).status, 200, host);
    } finally {
      if (was === undefined) delete process.env.PLANIA_PUBLIC_URL;
      else process.env.PLANIA_PUBLIC_URL = was;
    }
  });

  test("no route answers somebody who has nothing, but the ones named here", async () => {
    const open: string[] = [];
    const seen = new Set(app.routes.filter((r) => !r.path.includes("*") && r.method !== "ALL").map((r) => `${r.method} ${r.path}`));
    assert.ok(seen.size > 250, `${seen.size} routes`);
    for (const r of seen) {
      const [method, p] = r.split(" ") as [string, string];
      const url = p.replace(/marca\/made\/:key/, "marca/made/ico").replace(/:file\b/, p.includes("export") ? "x.json" : "x.png").replace(/:[A-Za-z]+(\{[^}]*\})?/g, "micasa");
      const res = await ask(url, null, { method, ...(method === "GET" ? {} : { body: "{}" }) });
      await res.body?.cancel();
      if (res.status !== 401 && res.status !== 403) open.push(r);
    }
    assert.deepEqual(open.sort(), [
      "GET /api/first-start", "GET /api/first-start/machine-check", "GET /api/language", "GET /health",
      "POST /api/first-start", "POST /api/login", "POST /api/logout",
    ].sort());
  });
});

describe("the keys", () => {
  test("the one that goes in an address lasts five minutes; his page is given another", async () => {
    const him = await signIn();
    const value = him.cookie.split("=")[1]!;
    const get = async (ver: string) => {
      const r = await ask(`/api/export-all?ver=${ver}`, { cookie: him.cookie });
      await r.body?.cancel();
      return r.status;
    };
    const at = Date.now();
    assert.equal(await get(him.view), 200);
    assert.equal(await get(session.viewKey(value, at - 4 * 60_000)), 200);
    assert.equal(await get(session.viewKey(value, at - 6 * 60_000)), 401);
    const [, sig] = session.viewKey(value, at - 6 * 60_000).split(".");
    assert.equal(await get(`${at + 60_000}.${sig}`), 401, "the time is signed");
    const again = await ask("/api/session", him);
    assert.equal(await get(again.headers.get("x-plania-view")!), 200);
    assert.equal(again.headers.get("x-plania-page"), null);
    assert.equal((await ask("/api/session", { cookie: him.cookie })).headers.get("x-plania-view"), null, "not to who only has the cookie");
  });

  test("signing in where he is already in goes on with that session, so a second tab does not put out the first", async () => {
    const first = await signIn();
    const second = await signIn(first.cookie);
    assert.deepEqual([second.cookie, second.page], [first.cookie, first.page]);
    assert.equal(await isIn(first), true);
    // One that is nearly over, or is over, is not gone on with.
    const old = session.createSession(Date.now() - 25 * 86_400_000);
    assert.notEqual((await signIn(`plania_session=${old}`)).cookie, `plania_session=${old}`);
    await ask("/api/logout", first, { method: "POST" });
    assert.notEqual((await signIn(first.cookie)).cookie, first.cookie);
  });
});

describe("both loopback addresses", () => {
  const letGo = (s: http.Server) => {
    s.closeAllConnections();
    s.close();
  };
  const portOf = (s: http.Server) => (s.address() as AddressInfo).port;
  const hold = async (host: string, port = 0) => {
    const s = http.createServer((_q, r) => r.end("another program"));
    await new Promise<void>((ok, no) => s.once("error", no).listen(port, host, () => ok()));
    return s;
  };
  const read = (host: string, port: number, name: string) =>
    new Promise<string>((ok) => http.get({ host, port, headers: { host: `${name}:${port}` }, agent: false }, (r) => { let t = ""; r.on("data", (d) => (t += d)).on("end", () => ok(t)); }).on("error", (e) => ok(String(e))));
  const free = async () => { const s = await hold("127.0.0.1"); const p = portOf(s); await new Promise((r) => s.close(r)); return p; };

  test("Plania does not start when another program holds one, and lets go of the other", async () => {
    for (const taken of ["::1", "127.0.0.1"]) {
      const port = await free();
      const other = await hold(taken, port);
      await assert.rejects(holdLoopback(() => new Response("plania"), port), new RegExp(`${taken === "::1" ? "\\[::1\\]" : "127\\.0\\.0\\.1"}:${port}`));
      const rest = await hold(taken === "::1" ? "127.0.0.1" : "::1", port);
      rest.close();
      other.close();
    }
  });

  test("free, it answers on both", async () => {
    const port = await free();
    const servers = await holdLoopback(() => new Response("plania"), port);
    assert.deepEqual([await read("127.0.0.1", port, "localhost"), await read("::1", port, "localhost")], ["plania", "plania"]);
    for (const s of servers) letGo(s);
  });

  test("a header too long for most servers is still read: an app cannot lock him out with its cookies", async () => {
    const port = await free();
    const servers = await holdLoopback(() => new Response("plania"), port);
    const status = await new Promise<number>((ok) => http.get({ host: "127.0.0.1", port, headers: { cookie: Array.from({ length: 150 }, (_, i) => `g${i}=${"x".repeat(1000)}`).join("; ") }, agent: false }, (r) => (r.resume(), ok(r.statusCode!))));
    assert.equal(status, 200);
    for (const s of servers) letGo(s);
  });

  test("the live app holds both too, one jar of cookies behind them; with one taken it goes to another port", async () => {
    setVivoDeps({ tailscale: null });
    let heard: string | undefined;
    const up = http.createServer((q, r) => { heard = q.headers.cookie; r.setHeader("set-cookie", "visto=1; Path=/"); r.end("the app"); });
    await new Promise<void>((ok) => up.listen(0, "127.0.0.1", () => ok()));
    const input = { target: portOf(up), cookies: [], used: () => undefined, framed: { origins: () => [HERE] } };
    const f = await openFront("pla-399", input);
    assert.equal(await read("127.0.0.1", f.port, "en-vivo.localhost"), "the app");
    assert.equal(await read("::1", f.port, "en-vivo.localhost"), "the app");
    assert.match(heard ?? "", /visto=1/);
    await f.close();
    assert.match(await read("::1", f.port, "en-vivo.localhost"), /ECONNREFUSED/);
    const thief = await hold("::1", vivoPort("pla-399"));
    const g = await openFront("pla-399", input);
    assert.notEqual(g.port, vivoPort("pla-399"));
    assert.equal(await read("::1", g.port, "en-vivo.localhost"), "the app");
    await g.close();
    thief.close();
    up.close();
  });
});
