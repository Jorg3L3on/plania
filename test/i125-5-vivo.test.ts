// PLA-I125-5: the live app of a final review.
//   the proxy    Plania's own cookies never reach the app, nor come back from it; only addresses it knows are answered; a
//                framed page loses the refusals to be framed and gains one script, whole, compressed or in parts; anything
//                else passes byte for byte;
//   the room     it fronts the initiative's room (commit, database, test account); the owner's traffic keeps it on and
//                reading its state does not; it says why it is off;
//   the pins     what was touched reaches whoever builds, never the owner's screen; approving needs no live app.
// A fake app on this machine's loopback with a fake room and server, and one real room; throwaway databases. No browser, no network.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import net, { type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import zlib from "node:zlib";
import { eq } from "drizzle-orm";
import pg from "pg";
import { ADMIN_URL, PG_USER, resetTestDb, TEST_DB, useTestEnv } from "./helpers.js";
import { needs } from "./platform.js";

useTestEnv();
const TMP = realpathSync(mkdtempSync(path.join(tmpdir(), "plania-i125-5-")));
process.env.PLANIA_CAPTURES_DIR = path.join(TMP, "captures");
const { makeDb } = await import("../src/db/client.js");
const { app } = await import("../src/app.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth/session.js");
const { tasks } = await import("../src/db/schema.js");
const { findProject } = await import("../src/mcp/queries.js");
const { createTask } = await import("../src/mcp/writes.js");
const one = await import("../src/runner/one-branch.js");
const vivo = await import("../src/captures/vivo.js");
const { framedPolicy, putFirst } = await import("../src/captures/vivo-html.js");
const sala = await import("../src/captures/sala-viva.js");
const { holdRoom } = await import("../src/captures/rooms.js");
const { askModuleReview, reviewRounds } = await import("../src/api/module-review.js");
const { actOnDecision, decisionsRead } = await import("../src/api/company-decisions.js");
const { cleanMarcas, marcasText, sinMarcas } = await import("../src/captures/preguntas.js");
const { closePhotos, finalProof } = await import("../src/captures/proof.js");
const { encodePng } = await import("../src/captures/png.js");

type Json = Record<string, any>;
const PLANIA = "http://localhost:3738";
const HTML = `<!doctype html><html lang="es"><head><title>Tienda</title></head><body><h1>Pagos</h1></body></html>`;
const sha = (c: string) => c.repeat(40);
let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
let upstream: http.Server;
let upPort = 0;
const seen: http.IncomingHttpHeaders[] = [];
const sockets = new Set<net.Socket>();

const PAGES: Record<string, { type: string; encoding?: string; body: Buffer; headers?: http.OutgoingHttpHeaders }> = {
  "/": { type: "text/html; charset=utf-8", body: Buffer.from(HTML), headers: { "x-frame-options": "DENY", "content-security-policy": "default-src 'self'; frame-ancestors 'none'", etag: '"a"' } },
  "/gzip": { type: "text/html", encoding: "gzip", body: zlib.gzipSync(HTML) },
  "/br": { type: "text/html", encoding: "br", body: zlib.brotliCompressSync(HTML) },
  "/raro": { type: "text/html", encoding: "zstd", body: Buffer.from([1, 2, 3, 250]) },
  "/datos": { type: "application/json", encoding: "gzip", body: zlib.gzipSync('{"html":"<head></head>"}') },
  "/bytes": { type: "application/octet-stream", body: Buffer.from(Array.from({ length: 256 }, (_, i) => i)) },
};

before(async () => {
  raw = await resetTestDb();
  ({ db, close: closeDb } = makeDb());
  upstream = http.createServer((q, s) => {
    seen.push(q.headers);
    const p = PAGES[q.url!];
    if (!p) return void s.writeHead(200, { "content-type": "text/plain", "set-cookie": ["plania_session=robada; Path=/", "__Host-plania_x=1", "tienda=2; Path=/"] }).end("ok");
    s.writeHead(200, { "content-type": p.type, "content-length": p.body.length, ...(p.encoding ? { "content-encoding": p.encoding } : {}), ...p.headers }).end(p.body);
  });
  upstream.on("upgrade", (q, socket) => {
    seen.push(q.headers);
    socket.end("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n");
  });
  upstream.on("connection", (c) => (sockets.add(c), c.once("close", () => sockets.delete(c))));
  await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", () => r()));
  upPort = (upstream.address() as AddressInfo).port;
  vivo.setVivoDeps({ tailscale: null });
  const capture = { start_command: "tienda --port {port}", port: 4100, pages: [], session: { login_path: "/entrar", user: "ana@example.com", user_field: "u", password_field: "p", password_command: "true" } };
  await raw.query(`insert into projects (slug, title, key_prefix, runs_paused, settings) values ('tienda', 'Tienda', 'TND', false, $1::jsonb)`, [JSON.stringify({ capture })]);
});
after(async () => {
  await sala.stopAllSalas();
  await vivo.stopAllVivo();
  for (const c of sockets) c.destroy();
  upstream?.close();
  await closeDb?.();
  await raw?.end();
  rmSync(TMP, { recursive: true, force: true });
});
beforeEach(() => void (seen.length = 0));

type Got = { status: number; headers: http.IncomingHttpHeaders; body: Buffer };
const get = (url: string, headers: http.OutgoingHttpHeaders = {}) =>
  new Promise<Got>((resolve, reject) => {
    http
      .get(url, { host: "127.0.0.1", headers: { host: new URL(url).host, ...headers }, agent: false }, (r) => {
        const parts: Buffer[] = [];
        r.on("data", (d: Buffer) => parts.push(d));
        r.on("end", () => resolve({ status: r.statusCode ?? 0, headers: r.headers, body: Buffer.concat(parts) }));
      })
      .on("error", reject);
  });
const framed = { "sec-fetch-dest": "iframe", "accept-encoding": "gzip, deflate, br, zstd" };
async function withFront(fn: (url: string, uses: () => number) => Promise<void>): Promise<void> {
  let uses = 0;
  const f = await vivo.openFront("prueba-i125-5", { target: upPort, cookies: [{ name: "sesion", value: "ana" }], used: () => { uses++; }, framed: { origins: () => [PLANIA] } });
  try {
    await fn(f.local_url, () => uses);
  } finally {
    await f.close();
  }
}

describe("the proxy", () => {
  const COOKIE = "plania_session=secreta; otra=1; __Host-plania_x=2; plania_light=3; mi_plania_=4";

  test("Plania's own cookies never reach the app: a page, a form, a live socket", async () => {
    await withFront(async (url) => {
      await get(`${url}/x`, { cookie: COOKIE });
      assert.equal(seen.at(-1)!.cookie, "otra=1; mi_plania_=4; sesion=ana");
      await get(`${url}/x`, { cookie: "plania_session=secreta" });
      assert.equal(seen.at(-1)!.cookie, "sesion=ana; tienda=2", "its own come back to it (PLA-394)");
      const port = Number(new URL(url).port);
      await new Promise<void>((r) => {
        const c = net.connect(port, "127.0.0.1", () => c.write(`GET /hmr HTTP/1.1\r\nHost: en-vivo.localhost:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nCookie: ${COOKIE}\r\n\r\n`));
        c.once("data", () => (c.destroy(), r()));
      });
      assert.equal(seen.at(-1)!.upgrade, "websocket");
      assert.equal(seen.at(-1)!.cookie, "otra=1; mi_plania_=4; sesion=ana; tienda=2");
      assert.doesNotMatch(JSON.stringify(seen), /secreta/);
    });
  });

  test("the delivery's live copy loses them too, and an app cannot set one of Plania's", async () => {
    vivo.setVivoDeps({ target: () => ({ port: upPort, worktree: null }), signIn: async () => [], tailscale: null });
    const r = await vivo.startVivo(db, "tienda");
    const back = await get(`${r.local_url}/x`, { cookie: COOKIE });
    assert.equal(seen.at(-1)!.cookie, "otra=1; mi_plania_=4");
    assert.deepEqual(back.headers["set-cookie"], ["tienda=2; Path=/"]);
    await vivo.stopVivo("tienda");
    vivo.setVivoDeps({ tailscale: null });
  });

  test("it answers its own name and the tailnet's name, and no other name that points here", async () => {
    vivo.setVivoDeps({ tailscale: { on: async (port) => `https://mac.tailnet.ts.net:${port}`, off: async () => undefined } });
    await withFront(async (url) => {
      const { port } = new URL(url);
      for (const host of [`en-vivo.localhost:${port}`, `mac.tailnet.ts.net:${port}`]) assert.equal((await get(`${url}/x`, { host })).status, 200, host);
      seen.length = 0;
      // PLA-394: nor the name of Plania's own page, whose cookies a browser would send here.
      for (const host of [`malo.example.com:${port}`, `localhost:${port}`, `127.0.0.1:${port}`]) assert.equal((await get(`${url}/x`, { host })).status, 403, host);
      assert.equal(seen.length, 0, "the app never heard of it");
    });
    vivo.setVivoDeps({ tailscale: null });
  });

  test("a framed page may be framed by Plania alone and carries one script; its own tab is the app's page untouched", async () => {
    await withFront(async (url, uses) => {
      const r = await get(`${url}/`, framed);
      assert.equal(r.headers["x-frame-options"], undefined);
      assert.match(String(r.headers["content-security-policy"]), /frame-ancestors http:\/\/localhost:3738$/);
      assert.doesNotMatch(String(r.headers["content-security-policy"]), /'none'/);
      assert.equal(r.headers.etag, undefined);
      const nonce = /'nonce-([^']+)'/.exec(String(r.headers["content-security-policy"]))![1]!;
      assert.ok(r.body.toString().includes(`nonce="${nonce}"`));
      assert.equal(uses(), 1);

      const tab = await get(`${url}/`, { "sec-fetch-dest": "document" });
      assert.equal(tab.body.toString(), HTML);
      assert.equal(tab.headers["x-frame-options"], "DENY");
    });
  });

  test("compressed pages are opened and get the script; data, files and unknown encodings pass byte for byte", async () => {
    await withFront(async (url) => {
      for (const at of ["/gzip", "/br"]) {
        const r = await get(url + at, framed);
        const s = r.body.toString();
        assert.equal(r.headers["content-encoding"], undefined, at);
        assert.match(s, /^<!doctype html><html lang="es"><head><script[^>]*>/, at);
        assert.equal(s.replace(/<script[\s\S]*?<\/script>/, ""), HTML, `${at}: nothing else changed`);
      }
      assert.doesNotMatch(String(seen.at(-1)!["accept-encoding"]), /zstd/, "the app is asked for what can be opened");
      for (const at of ["/raro", "/datos", "/bytes"]) {
        const r = await get(url + at, framed);
        assert.deepEqual(r.body, PAGES[at]!.body, at);
        assert.equal(r.headers["content-encoding"], PAGES[at]!.encoding, at);
        assert.equal(Number(r.headers["content-length"]), PAGES[at]!.body.length, at);
      }
    });
  });

  test("the script goes in at the head's start however the page is cut", async () => {
    const run = async (html: string, size: number) => {
      const t = putFirst("[X]");
      const out: Buffer[] = [];
      t.on("data", (d: Buffer) => out.push(d));
      const b = Buffer.from(html);
      for (let i = 0; i < b.length; i += size) t.write(b.subarray(i, i + size));
      await new Promise<void>((r) => (t.once("end", r), t.end()));
      return Buffer.concat(out).toString();
    };
    for (const [html, want] of [
      ["<!DOCTYPE html>\n<!-- a > b --><html data-a='>'><head x><meta><p>ñ", "<!DOCTYPE html>\n<!-- a > b --><html data-a='>'><head x>[X]<meta><p>ñ"],
      ["<header>uno</header>", "[X]<header>uno</header>"],
    ] as const)
      for (const size of [1, 3, 7, 1000]) assert.equal(await run(html, size), want, `${html.slice(0, 20)} by ${size}`);
  });

  test("the policy: the page's own nonce is used, a rule that forbids scripts lets this one in, an open one is left alone", () => {
    assert.deepEqual(framedPolicy(undefined, [PLANIA]), { csp: `frame-ancestors ${PLANIA}`, nonce: null });
    assert.deepEqual(framedPolicy("script-src 'nonce-abc' 'strict-dynamic'", [PLANIA]), { csp: `script-src 'nonce-abc' 'strict-dynamic', frame-ancestors ${PLANIA}`, nonce: "abc" });
    assert.equal(framedPolicy("script-src 'self' 'unsafe-inline'", [PLANIA]).nonce, null);
    const shut = framedPolicy("script-src 'none'", [PLANIA]);
    assert.equal(shut.csp, `script-src 'nonce-${shut.nonce}', frame-ancestors ${PLANIA}`);
    assert.equal(framedPolicy(undefined, []).csp, "frame-ancestors 'none'", "nobody has opened it: nobody frames it");
  });
});

// ---- the room

let n = 0;
async function initiative(): Promise<{ key: string; id: string; steps: string[] }> {
  n += 1;
  const A = { actor: { agent: "test-agent", session_id: "s-i125-5" } };
  const ev = (key: string, type: string, payload: Json) =>
    raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload) select project_id, id, key, $2, '{"agent":"t","session_id":"s"}'::jsonb, $3::jsonb from tasks where key = $1`, [key, type, JSON.stringify(payload)]);
  const i = (await createTask(db, { project: "tienda", kind: "initiative", title: `Módulo ${n}`, scope: "s" } as never, A as never)) as Json;
  await raw.query("update tasks set branch = $2, status = 'Active' where key = $1", [i.key, `plania/modulo-${n}`]);
  await ev(i.key, one.ONE_BRANCH_EVENT, { branch: `plania/modulo-${n}` });
  const steps: string[] = [];
  for (const [k, v] of [
    { key: "pagos", label: "Pagos", path: "/pagos#recibos" },
    { key: "menu", label: "Menú", path: "/", follow: "/menu", scroll: ".menu" },
  ].entries()) {
    const t = (await createTask(db, { project: "tienda", title: `Paso ${k + 1}`, scope: "s", checks: ["c"], work_type: "code", parent_key: i.key, phase: k + 1 } as never, A as never)) as Json;
    await raw.query("update tasks set status = 'Merged', status_changed_at = now(), cambio = 'se_ve', muestra = $2::jsonb where key = $1", [t.key, JSON.stringify({ frase: `Se ve ${v.label}`, vistas: [v] })]);
    await ev(t.key, one.STEP_COMMITS_EVENT, { from: null, to: sha(String(k + 1)), branch: "x" });
    await raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload) select project_id, id, key, 'pr.merged', '{"agent":"t","session_id":"s"}'::jsonb, '{"by":"auto","number":1}'::jsonb from tasks where key = $1`, [t.key]);
    steps.push(t.key);
  }
  return { key: i.key, id: (await raw.query("select id from tasks where key = $1", [i.key])).rows[0].id, steps };
}

let clock = 0;
let started: Json[] = [];
let stopped = 0;
type Deps = Parameters<typeof sala.setSalaDeps>[0];
const fakes = (over: Deps = {}): void =>
  sala.setSalaDeps({
    footprints: false,
    timers: false,
    now: () => clock,
    freePort: async () => upPort,
    prepareRoom: (async (_db: unknown, q: Json) => ({ ok: true, reused: false, room: { id: `room-${q.initiative.key}`, commit: q.commit, path: `/rooms/${q.initiative.key}`, database: "tienda_room", data: null, timings: {} }, env: () => ({ DATABASE_URL: "postgres://localhost/tienda_room" }) })) as never,
    startApp: (async (q: Json) => (started.push(q), { ok: true, log: "", stop: async () => { stopped++; } })) as never,
    signIn: (async () => [{ name: "sesion", value: "ana" }]) as never,
    ...over,
  });
async function until(key: string, phase: string): Promise<Json> {
  for (let i = 0; i < 200; i++) {
    const r = await sala.leerSala(db, "tienda", key);
    if (r.phase === phase) return r;
    await new Promise((r) => setTimeout(r, 10));
  }
  return assert.fail(`never ${phase}: ${JSON.stringify(await sala.leerSala(db, "tienda", key))}`);
}
const abrir = (key: string) => sala.abrirSala(db, "tienda", key, PLANIA);

describe("the room", () => {
  beforeEach(async () => {
    await sala.stopAllSalas();
    clock = 0;
    started = [];
    stopped = 0;
    fakes();
  });

  test("it fronts the initiative's room: its commit, its database, the test account", async () => {
    const i = await initiative();
    assert.equal((await sala.leerSala(db, "tienda", i.key)).phase, "stopped");
    let go = () => {};
    const wait = new Promise<void>((r) => (go = r));
    fakes({ signIn: (async () => (await wait, [{ name: "sesion", value: "ana" }])) as never });
    const first = await abrir(i.key);
    assert.deepEqual([first.phase, first.local_url], ["starting", null], "it answers before the app is up");
    go();
    const r = await until(i.key, "running");
    assert.deepEqual([r.commit, r.signed_in, r.user, r.newer], [sha("2"), true, "ana@example.com", false]);
    assert.equal(started[0]!.cwd, `/rooms/${i.key}`);
    assert.equal(started[0]!.env.DATABASE_URL, "postgres://localhost/tienda_room");
    assert.equal(started[0]!.command, `tienda --port ${upPort}`);
    const page = await get(`${r.local_url}/`, { ...framed, cookie: "plania_session=secreta" });
    assert.match(String(page.headers["content-security-policy"]), /frame-ancestors http:\/\/localhost:3738$/, "the page that opened it may frame it");
    assert.equal(seen.at(-1)!.cookie, "sesion=ana");
    await abrir(i.key);
    assert.equal(started.length, 1, "opening it again is the same one");
  });

  test("the owner's traffic keeps it on past the idle limit; reading its state does not", async () => {
    const i = await initiative();
    await abrir(i.key);
    const { local_url } = await until(i.key, "running");
    clock = 19 * 60_000;
    await get(`${local_url}/x`);
    clock = 38 * 60_000;
    sala.seguirSala("tienda", i.key);
    assert.deepEqual(await sala.sweepSalas(), [], "used 19 minutes ago");
    sala.usarSala("tienda", i.key);
    clock = 57 * 60_000;
    sala.seguirSala("tienda", i.key);
    assert.deepEqual(await sala.sweepSalas(), [], "he scrolled 19 minutes ago");
    await sala.leerSala(db, "tienda", i.key);
    clock = 59 * 60_000;
    sala.seguirSala("tienda", i.key); // its page is open, which is not using it
    assert.deepEqual(await sala.sweepSalas(), [i.key]);
    const r = await sala.leerSala(db, "tienda", i.key);
    assert.deepEqual([r.phase, r.stopped, r.local_url, stopped], ["stopped", "idle", null, 1]);
    await assert.rejects(get(`${local_url}/x`), "its address is closed");
  });

  test("a failure says why and whose it is; it can be tried again", async () => {
    const i = await initiative();
    fakes({ prepareRoom: (async () => ({ ok: false, reason: "data_failed", error: "psql" })) as never });
    await abrir(i.key);
    let r = await until(i.key, "failed");
    assert.deepEqual([r.reason, r.owner], ["data_failed", "data"]);
    fakes({ startApp: (async () => ({ ok: false, error: "boom", log: "", stop: async () => undefined })) as never });
    await abrir(i.key);
    r = await until(i.key, "failed");
    assert.deepEqual([r.reason, r.owner], ["setup_failed", "setup"]);
    fakes();
    await abrir(i.key);
    assert.equal((await until(i.key, "running")).reason, null);
  });

  test("Plania needs the room: the live app leaves it first. Plania is in it: the live app does not come in", async () => {
    const i = await initiative();
    await abrir(i.key);
    await until(i.key, "running");
    await holdRoom(`room-${i.key}`, async () => {
      assert.equal(stopped, 1, "it was off before the work began");
      await abrir(i.key);
      assert.equal((await until(i.key, "stopped")).stopped, "needed");
    });
    await abrir(i.key);
    await until(i.key, "running");
  });

  test("one is on at a time, and a later version replaces the one that is on", async () => {
    const [a, b] = [await initiative(), await initiative()];
    await abrir(a.key);
    await until(a.key, "running");
    await abrir(b.key);
    await until(b.key, "running");
    assert.equal((await sala.leerSala(db, "tienda", a.key)).stopped, "other");
    await raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload) select project_id, id, key, $2, '{"agent":"t","session_id":"s"}'::jsonb, $3::jsonb from tasks where key = $1`, [b.steps[1], one.STEP_COMMITS_EVENT, JSON.stringify({ from: null, to: sha("9"), branch: "x" })]);
    assert.equal((await sala.leerSala(db, "tienda", b.key)).newer, true);
    await abrir(b.key);
    const r = await until(b.key, "running");
    assert.deepEqual([r.commit, r.newer], [sha("9"), false]);
  });

  test("closed while it starts, it does not come up", async () => {
    const i = await initiative();
    let go = () => {};
    const wait = new Promise<void>((r) => (go = r));
    fakes({ startApp: (async () => (await wait, { ok: true, log: "", stop: async () => { stopped++; } })) as never });
    await abrir(i.key);
    for (let k = 0; k < 100 && (await sala.leerSala(db, "tienda", i.key)).doing !== "app"; k++) await new Promise((r) => setTimeout(r, 5));
    await sala.cerrarSala("tienda", i.key);
    go();
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual([(await sala.leerSala(db, "tienda", i.key)).phase, stopped], ["stopped", 1]);
  });

  test("what was asked for: each step with its place in the app", async () => {
    const i = await initiative();
    const { asked } = await sala.leerSala(db, "tienda", i.key);
    assert.deepEqual(asked.map((p) => [p.id, p.sentence, p.state]), [[i.steps[0], "Se ve Pagos", null], [i.steps[1], "Se ve Menú", null]]);
    assert.deepEqual(asked.flatMap((p) => p.places), [
      { view: "pagos", label: "Pagos", path: "/pagos", part: "#recibos", by_id: true, follow: null, steps: false },
      { view: "menu", label: "Menú", path: "/", part: ".menu", by_id: false, follow: 'a[href^="/menu"]', steps: false },
    ]);
  });

  test("the route: only the owner's session, and what it does", async () => {
    const i = await initiative();
    const at = `/api/projects/tienda/sala/${i.key}`;
    assert.equal((await app.request(at)).status, 401);
    const token = createSession();
    const call = (body?: Json) => app.request(`${PLANIA}${at}`, { method: body ? "POST" : "GET", headers: { cookie: `${SESSION_COOKIE}=${token}`, origin: PLANIA, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    assert.equal(((await (await call()).json()) as Json).phase, "stopped");
    assert.equal((await call({ action: "abrir" })).status, 200);
    await until(i.key, "running");
    for (const action of ["usar", "sigo", "salir"]) assert.equal((await call({ action, pagina: "otra" })).status, 200);
    assert.equal((await call({ action: "otra" })).status, 400);
    assert.equal((await call({ action: "cerrar" })).status, 200);
    assert.equal((await sala.leerSala(db, "tienda", i.key)).stopped, "closed");
  });
});

describe("a real one: git, a database and a process", { skip: needs({ posix: true }) }, () => {
  const APP_DB = `${TEST_DB}_vivo`;
  const REPO = path.join(TMP, "repo");
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: REPO, stdio: "pipe" }).toString().trim();
  let admin: pg.Client;
  let settings = "";
  before(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    await admin.connect();
    await admin.query(`create database "${APP_DB}"`);
    settings = JSON.stringify((await raw.query("select settings from projects where slug = 'tienda'")).rows[0].settings);
  });
  after(async () => {
    await sala.stopAllSalas();
    await raw.query("update projects set settings = $1::jsonb where slug = 'tienda'", [settings]);
    // Only ever this file's own databases: the test database's name, then _vivo.
    for (const { datname } of (await admin.query("select datname from pg_database where datname like $1", [`${APP_DB}%`])).rows) await admin.query(`drop database if exists "${datname}" with (force)`);
    await admin.end();
  });

  test("the app that answers runs the initiative's commit, not the repository's, on a database of the room's own; it goes when it is closed", async () => {
    mkdirSync(REPO, { recursive: true });
    git("init", "-q", "-b", "main");
    writeFileSync(path.join(REPO, ".gitignore"), ".env.local\n");
    writeFileSync(path.join(REPO, ".env.local"), `DATABASE_URL=postgres://${PG_USER}@localhost:5432/${APP_DB}\n`);
    writeFileSync(
      path.join(REPO, "app.mjs"),
      `import http from "node:http"; import { readFileSync } from "node:fs";
http.createServer((q, s) => s.end(JSON.stringify({ version: readFileSync("version.txt", "utf8"), db: process.env.DATABASE_URL, cookie: q.headers.cookie ?? null }))).listen(Number(process.argv[2]), "127.0.0.1");`,
    );
    const commits = ["uno", "dos"].map((v) => {
      writeFileSync(path.join(REPO, "version.txt"), v);
      git("add", "-A");
      git("commit", "-q", "-m", v);
      return git("rev-parse", "HEAD");
    });
    const capture = { start_command: `${process.execPath} app.mjs {port}`, port: 4100, pages: [], database: { env_var: "DATABASE_URL", migrate_command: "psql \"$DATABASE_URL\" -q -c 'create table if not exists pagos (id int)'" } };
    await raw.query("update projects set settings = $1::jsonb where slug = 'tienda'", [JSON.stringify({ capture, local: { repo_path: REPO } })]);
    const i = await initiative();
    await raw.query("update events set payload = jsonb_set(payload, '{to}', to_jsonb($2::text)) where task_key = any($1) and type = $3", [i.steps, commits[0], one.STEP_COMMITS_EVENT]);

    sala.setSalaDeps({ footprints: false, timers: false, room: { worktreeRoot: path.join(TMP, "worktrees"), footprints: false } });
    await abrir(i.key);
    let r: Json = {};
    for (let k = 0; k < 300 && !["running", "failed"].includes(r.phase); k++) {
      await new Promise((ok) => setTimeout(ok, 100));
      r = await sala.leerSala(db, "tienda", i.key);
    }
    assert.equal(r.phase, "running", JSON.stringify(r));
    assert.equal(r.commit, commits[0]);
    const said = JSON.parse((await get(`${r.local_url}/`, { cookie: "plania_session=secreta; suya=1" })).body.toString()) as Json;
    assert.deepEqual([said.version, said.cookie], ["uno", "suya=1"]);
    assert.match(said.db, new RegExp(`/${APP_DB}.+$`), "a copy, not the project's own");
    await sala.cerrarSala("tienda", i.key);
    await assert.rejects(get(`${r.local_url}/`));
  });
});

describe("the pins", () => {
  const PIN = { vista: "pagos", width: "desktop", x: 0.5, y: 0.25, note: "Hazlo más grande", route: "/pagos?mes=1", selector: "#pagar", text: "Pagar ahora", box: { x: 100, y: 900, w: 200, h: 40 }, viewport: { w: 1440, h: 800 } } as const;
  const browser = (text: string) =>
    (async () => ({
      page: {
        setViewport: async () => undefined,
        goto: async () => undefined,
        evaluate: async () => ({ text, x: 100, y: 200, w: 200, h: 40 }),
        screenshot: async () => encodePng({ width: 2880, height: 1800, data: Buffer.alloc(2880 * 1800 * 4, 200) } as never),
      },
      close: async () => undefined,
    })) as never;
  const review = async (i: { key: string; id: string; steps: string[] }) => {
    const p = await findProject(db, "tienda");
    const steps = await db.select().from(tasks).where(eq(tasks.parentId, i.id));
    await askModuleReview(db, p, { id: i.id, key: i.key, title: "Pagos", steps } as never, { onPhotos: 0, oneBranch: true });
    return (await decisionsRead(db)).find((d) => d.kind === "question" && d.ref === i.key)!;
  };
  const answerOf = async (i: { id: string }) => (await raw.query("select answer from questions where task_id = $1 order by asked_at desc limit 1", [i.id])).rows[0].answer as string;

  test("a live pin carries route, element, words, box, window, account and version, with a crop; the builder reads all of it, the owner's screen none", async () => {
    const i = await initiative();
    fakes({ launch: browser("Pagar ahora") });
    await abrir(i.key);
    await until(i.key, "running");
    const m = await sala.marcarSala(db, "tienda", i.key, { ...PIN, commit: "f".repeat(40), account: "otra" });
    assert.match(m.still!, /^[0-9a-f-]{36}$/);
    assert.deepEqual({ ...m, still: undefined }, { ...PIN, commit: sha("2"), account: "ana@example.com", still: undefined }, "the version and the account are the server's word");

    const { text, crops } = await marcasText(db, "tienda", i.key, [m]);
    assert.deepEqual(crops, [m.still]);
    for (const part of ["/pagos?mes=1", "#pagar", "Pagar ahora", "200×40", "100,900", "1440×800", "ana@example.com", sha("2").slice(0, 12), "Hazlo más grande"]) assert.ok(text.includes(part), `${part} in ${text}`);

    // The crop is not a photo of the work.
    assert.deepEqual(await closePhotos(db, "tienda", i.id), []);
    assert.doesNotMatch(JSON.stringify(await finalProof(db, "tienda", i.key)), new RegExp(m.still!));

    const d = await review(i);
    const done = (await actOnDecision(db, d.id, { action: "elegir", option: 2, marcas: [m] } as never)) as Json;
    assert.equal(done.ok, true, JSON.stringify(done));
    assert.equal(done.state.result.answer, "Quiero cambios");
    const kept = await answerOf(i);
    assert.ok(kept.startsWith("Quiero cambios\n\n") && kept.includes("#pagar") && kept.includes(".png"));
    assert.equal(sinMarcas(kept), "Quiero cambios");
    assert.doesNotMatch(JSON.stringify(await reviewRounds(db, i.id)), /#pagar/);
    assert.doesNotMatch(JSON.stringify((await decisionsRead(db)).filter((x) => x.ref === i.key)), /#pagar/);
  });

  test("no crop when the same page shows something else there; the pin stays", async () => {
    const i = await initiative();
    fakes({ launch: browser("Otra cosa") });
    await abrir(i.key);
    await until(i.key, "running");
    const m = await sala.marcarSala(db, "tienda", i.key, PIN);
    assert.equal(m.still, undefined);
    assert.equal(m.selector, "#pagar");
    await sala.cerrarSala("tienda", i.key);
    await assert.rejects(sala.marcarSala(db, "tienda", i.key, PIN), "nothing is on");
  });

  test("what comes in is cleaned: another site's address, a path to a file, a size that is not one", () => {
    const [m] = cleanMarcas([{ ...PIN, route: "//malo.example.com", still: "../../x", box: { x: 1 }, commit: "zz", text: "a\n\nb" }]);
    assert.deepEqual([m!.route, m!.still, m!.box, m!.commit, m!.text], [undefined, undefined, undefined, undefined, "a b"]);
    // PLA-394: sizes of a window and of a page there can be.
    const [big] = cleanMarcas([{ ...PIN, viewport: { w: 999_999, h: 999_999 }, box: { x: -999_999, y: 999_999, w: -5, h: 999_999 } }]);
    assert.deepEqual([big!.viewport, big!.box], [{ w: 3840, h: 4320 }, { x: -100_000, y: 100_000, w: 0, h: 100_000 }]);
    assert.deepEqual(cleanMarcas([{ ...PIN, viewport: { w: 0, h: -4 } }])[0]!.viewport, { w: 240, h: 240 });
  });

  test("approving takes no live app, and is refused with something pointed at", async () => {
    const i = await initiative();
    const d = await review(i);
    const no = (await actOnDecision(db, d.id, { action: "elegir", option: 1, marcas: [PIN] } as never)) as Json;
    assert.deepEqual([no.ok ?? false, no.error], [false, "INVALID_OPTION"]);
    assert.equal(await answerOf(i), null);
    const yes = (await actOnDecision(db, d.id, { action: "elegir", option: 1, commit: d.resultado!.commit } as never)) as Json;
    assert.equal(yes.ok, true, JSON.stringify(yes));
    assert.equal(await answerOf(i), "Se ve bien");
    assert.equal((await sala.leerSala(db, "tienda", i.key)).phase, "stopped", "never opened");
    assert.equal(started.filter((s) => s.cwd === `/rooms/${i.key}`).length, 0);
  });
});
