// PLA-I125-6: «Detalles» on a photo (check 3), the project's camera in Ajustes (check 4) and the command that takes one
// photo again: what the server reads, what the screen says, and that a repeat leaves nothing behind.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";
import { sha, tarjeta } from "./tarjeta-fixture.js";

useTestEnv();
(globalThis as { React?: unknown }).React = React;
const TMP = mkdtempSync(path.join(tmpdir(), "plania-i125-6d-"));
process.env.PLANIA_CAPTURES_DIR = path.join(TMP, "stills");
const { makeDb } = await import("../src/db/client.js");
const { app } = await import("../src/app.js");
const { SESSION_COOKIE, createSession } = await import("../src/auth/session.js");
const { runCapture } = await import("../src/captures/run.js");
const { recordStill, tieToRoom } = await import("../src/captures/store.js");
const { repetirFoto } = await import("../src/captures/repetir.js");
type Browser = import("../src/captures/camara/tipos.js").Browser;
type Json = Record<string, any>;
const load = async (p: string) => (await import(new URL(`../ui/src/${p}`, import.meta.url).href)) as Json;
const lib = await load("lib/camara.ts");
const { Camara } = await load("components/corriente/camara.tsx");
const { DetallesFoto } = await load("components/corriente/detalles-foto.tsx");
const { QueryClient, QueryClientProvider } = (await import(import.meta.resolve("@tanstack/react-query"))) as Json;

let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let close: () => Promise<void>;
const owner = { cookie: `${SESSION_COOKIE}=${createSession()}` };
const get = async (p: string, headers: Record<string, string> = owner) => {
  const r = await app.request(`/api/projects/${p}`, { headers });
  return { status: r.status, body: (await r.json()) as Json };
};
const SETTINGS = {
  github: { repo: "acme/cine" },
  qa: { enabled: false },
  local: { repo_path: path.join(TMP, "repo") },
  capture: {
    start_command: "start --port {port}",
    port: 4000,
    install_command: "true",
    pages: [{ key: "ficha", label: "Ficha", path: "/ficha" }],
    session: { login_path: "/entrar", user_field: "u", password_field: "p", user: "ana@example.com", password_command: "clave {user}" },
    database: { env_var: "DATABASE_URL", migrate_command: "m" },
  },
};
const PNG = Buffer.alloc(33);
Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(PNG);
PNG.write("IHDR", 12, "ascii");
PNG.writeUInt32BE(1440, 16);
PNG.writeUInt32BE(8000, 20);
const shots: string[] = [];
const launch = async (): Promise<Browser> => {
  let at = "";
  const page = {
    setViewport: async () => undefined,
    goto: async (url: string) => ((at = url), { status: 200, url }),
    evaluate: async (js: string) => {
      if (js === "location.href") return at;
      if (js === "location.pathname") return at.endsWith("/entrar") ? "/inicio" : new URL(at).pathname;
      if (js.includes("__planiaPart")) return { x: 0, y: 10, w: 100, h: 50 };
      return js.includes("__planiaScroll") ? "ok" : js.includes("u") && js.includes("form") ? true : null;
    },
    screenshot: async (full: boolean) => (shots.push(`${new URL(at).pathname}${full ? " whole" : ""}`), PNG),
    proof: () => ({ url: at, http_status: 200, console_errors: ["Uncaught boom"], failed_requests: [{ url: `${at}/api?token=abc`, status: 500, error: null }], full_height: 13120, bars: 2, timings: { open: 400, ready: 1500, photo: 700 } }),
  };
  return { page, close: async () => undefined } as unknown as Browser;
};

before(async () => {
  mkdirSync(path.join(TMP, "repo"));
  raw = await resetTestDb();
  await raw.query("insert into projects (slug, title, key_prefix, runs_paused, settings) values ('cine', 'Cine', 'CIN', false, $1)", [JSON.stringify(SETTINGS)]);
  ({ db, close } = makeDb());
});
after(async () => {
  await close?.();
  await raw?.end();
  rmSync(TMP, { recursive: true, force: true });
});

let ini: Awaited<ReturnType<typeof tarjeta>>;
let still = "";
describe("check 3: «Detalles» on a proof", () => {
  test("the version, the account, the data's fingerprint, the size, the times and the command to repeat it", async () => {
    ini = await tarjeta(raw, db, "cine", "La ficha");
    await raw.query("update capture_rooms set data = 'f00dcafe1234', timings = '{\"total\": 5900}' where id = $1", [ini.room]);
    const view = { key: "ficha", label: "Ficha", path: "/ficha", full_page: true, scroll: "main", estado: "con dos funciones" };
    const r = await runCapture(db, { project: "cine", checkout: ".", commit: sha("a"), branch: "b", base_url: "http://localhost:1", task_key: ini.steps[0]!, views: [view] as never, viewports: ["desktop"], actor: { agent: "plania", session_id: "close" }, env: { DATABASE_URL: "postgres://localhost/x" } }, { launch, fetch: (async () => new Response("ok")) as never });
    assert.equal(r.ok, 1, JSON.stringify(r.stills));
    still = r.stills[0]!.id;
    await tieToRoom(db, { id: ini.room, commit: sha("a") }, r.run_id);
    const { status, body } = await get(`cine/captures/${still}/detalles`);
    assert.equal(status, 200);
    assert.deepEqual([body.commit, body.confirmed, body.account, body.state, body.data], [sha("a"), true, null, "con dos funciones", "f00dcafe1234"]);
    assert.deepEqual(body.size, { viewport: "desktop", width: 1440, height: 8000, whole: true, full: 13120 });
    assert.deepEqual(body.timings, [{ what: "room", ms: 5900 }, { what: "open", ms: 400 }, { what: "ready", ms: 1500 }, { what: "photo", ms: 700 }]);
    assert.deepEqual(body.failed_requests, [{ url: "http://localhost:1/ficha/api", status: 500, error: null }], "no address with its query");
    assert.equal(body.command, `pnpm capture cine --still ${still}`);

    const rows = lib.filasDe(body, "es");
    const say = Object.fromEntries([...rows.shows, ...rows.happened].map((f: Json) => [f.key, f.value]));
    assert.equal(say.version, `${"a".repeat(12)} · confirmada en su propia copia`);
    assert.equal(say.account, "Sin entrar");
    assert.equal(say.data, "Copia propia (huella f00dcafe1234)");
    assert.equal(say.size, "1,440 × 8,000, página entera, la página sigue hasta 13,120");
    assert.equal(say.bars, "2 dibujadas una sola vez, en su lugar");
    assert.equal(say.result, "Lista en 2,6 s");
    assert.deepEqual(lib.tiemposDe(body, "es").map((t: Json) => [t.label, t.value]).at(0), ["Copia limpia y base nueva", "5,9 s"]);
  });

  test("it is drawn on a photo's address, closed until it is asked for; not of another project, nor without a session", async () => {
    const url = `/api/projects/cine/captures/${still}.png`;
    assert.equal(lib.detallesUrl(url), `/api/projects/cine/captures/${still}/detalles`);
    assert.equal(lib.detallesUrl("/x/otra.png"), null);
    const client = new QueryClient();
    client.setQueryData(["detalles", lib.detallesUrl(url)], (await get(`cine/captures/${still}/detalles`)).body);
    const html = renderToStaticMarkup(React.createElement(QueryClientProvider, { client }, React.createElement(DetallesFoto, { image: url })));
    assert.match(html, /<details class="det"(?! open)/);
    assert.ok(html.includes(`pnpm capture cine --still ${still}`));
    for (const k of ["version", "account", "data", "size", "requests"]) assert.ok(html.includes(`data-fila="${k}"`), k);
    assert.equal((await get(`filmia/captures/${still}/detalles`)).status, 404);
    assert.equal((await get(`cine/captures/${still}/detalles`, {})).status, 401);
  });

  test("a picture handed in says so and gives no command", async () => {
    const [t] = (await raw.query("select id, project_id from tasks where key = $1", [ini.steps[0]])).rows;
    const row = await recordStill(db, "cine", { projectId: t.project_id, taskId: t.id, runId: ini.room, pageKey: "x", pageLabel: "X", path: "/", viewport: "phone", width: 390, height: 844, commit: sha("a"), branch: "b", actor: { agent: "t", session_id: "s" }, side: "mira", ok: true, png: PNG, url: null, proof: { url: "", http_status: null, console_errors: [], failed_requests: [], given: true } });
    const { body } = await get(`cine/captures/${row.id}/detalles`);
    assert.deepEqual([body.given, body.command, "account" in body], [true, null, false]);
    assert.match(lib.filasDe(body, "es").shows[0].value, /La entregó quien construye/);
  });
});

describe("«Repetirla tú»", () => {
  test("the same page, state and version on a copy of its own; a file, no new photo in Plania, and nothing left", async () => {
    const ran: string[] = [];
    const seen: Json = {};
    const count = async () => (await raw.query("select count(*)::int as n from capture_stills")).rows[0].n;
    const before = await count();
    const wt = { path: "" };
    const deps = {
      env: { ...process.env },
      worktreeRoot: path.join(TMP, "copies"),
      git: async (args: string[]) => {
        ran.push(args.slice(0, 2).join(" "));
        if (args[1] === "add") mkdirSync((wt.path = args[3]!), { recursive: true });
        if (args[1] === "remove") rmSync(args[3]!, { recursive: true, force: true });
        return { code: 0, stdout: args[0] === "worktree" ? "" : `${sha("a")}\n`, stderr: "" };
      },
      exec: async () => ({ code: 0, stdout: "", stderr: "" }),
      copyDatabase: async (_db: unknown, a: Json) => ((seen.suffix = a.suffix), { ok: true as const, env: { DATABASE_URL: "postgres://localhost/copy" }, name: "copy", drop: async () => void (seen.dropped = true) }),
      loadDatos: async () => undefined,
      freePort: async () => 47611,
      startApp: async (a: Json) => ((seen.start = [a.command, a.env.DATABASE_URL, a.cwd]), { ok: true, stop: async () => void (seen.stopped = true) }),
      launch,
    };
    shots.length = 0;
    const out = path.join(TMP, "again.png");
    const r = await repetirFoto(db, "cine", still, out, deps as never);
    assert.equal(r.file, out);
    assert.deepEqual(readFileSync(out), PNG);
    assert.deepEqual(shots, ["/ficha whole"]);
    assert.deepEqual(seen.start, ["start --port 47611", "postgres://localhost/copy", wt.path]);
    assert.match(seen.suffix, /^_mira_rep[0-9a-f]{8}$/);
    assert.deepEqual([seen.dropped, seen.stopped, existsSync(wt.path), await count()], [true, true, false, before]);
    // One that fails cleans the same.
    Object.assign(seen, { dropped: false, stopped: false });
    await assert.rejects(repetirFoto(db, "cine", still, out, { ...deps, startApp: async () => ({ ok: false, error: "the port is taken", stop: async () => void (seen.stopped = true) }) } as never), /the port is taken/);
    assert.deepEqual([seen.dropped, seen.stopped, existsSync(wt.path)], [true, true, false]);
  });
});

describe("check 4: the camera in Ajustes", () => {
  const draw = (c: Json) => {
    const client = new QueryClient();
    client.setQueryData(["camara", "cine"], c);
    return renderToStaticMarkup(React.createElement(QueryClientProvider, { client }, React.createElement(Camara, { slug: "cine", title: "Cine" })));
  };
  const flat = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

  test("before anything: it says so, and that it never rehearsed here", async () => {
    const { status, body } = await get("filmia/camara");
    assert.deepEqual([status, body.settings, body.failed, body.rehearsal], [200, false, [], null]);
    assert.equal(lib.lineaCamara(body, "es"), "Falta decirle a Plania cómo se enciende la app.");
    assert.equal((await get("nada/camara")).status, 404);
  });

  test("the screens with no photo, each with its reason and owner; one that came out later is not there", async () => {
    const [t] = (await raw.query("select id, project_id from tasks where key = $1", [ini.key])).rows;
    const base = { projectId: t.project_id, taskId: t.id, runId: ini.room, width: 1440, commit: sha("a"), branch: "b", actor: { agent: "plania", session_id: "close" }, side: null, url: null };
    const fail = (key: string, label: string, viewport: string, reason: string) => recordStill(db, "cine", { ...base, pageKey: key, pageLabel: label, path: `/${key}`, viewport, height: null, ok: false, error: "x", reason } as never);
    await fail("panel", "Panel", "desktop", "login_required");
    await fail("panel", "Panel", "phone", "login_required");
    await fail("perfil", "Perfil", "desktop", "page_error");
    await fail("lista", "Lista", "desktop", "camera_crashed");
    await recordStill(db, "cine", { ...base, pageKey: "lista", pageLabel: "Lista", path: "/lista", viewport: "desktop", height: 800, ok: true, png: PNG } as never);
    // A builder's own look that failed is not the project's.
    await recordStill(db, "cine", { ...base, side: "mira", pageKey: "borrador", pageLabel: "Borrador", path: "/b", viewport: "desktop", height: null, ok: false, error: "x", reason: "page_error" } as never);
    const cases = [{ key: "a", name: "Página lenta", ok: true, ms: 1, reason: null, detail: null }, { key: "b", name: "Barra fija", ok: false, ms: 1, reason: "camera_not_ready", detail: "secret detail" }];
    await raw.query("insert into machine_state (key, value) values ('camera_rehearsal', $1) on conflict (key) do update set value = excluded.value", [JSON.stringify({ at: new Date().toISOString(), day: "2026-12-23", ok: false, cases, error: null })]);
    const { body } = await get("cine/camara");
    assert.deepEqual(body.failed.map((f: Json) => [f.page, f.viewports.sort(), f.reason, f.owner]).sort(), [["Panel", ["desktop", "phone"], "login_required", "setup"], ["Perfil", ["desktop"], "page_error", "change"]]);
    assert.deepEqual([body.rehearsal.passed, body.rehearsal.total, body.rehearsal.failed], [1, 2, [{ name: "Barra fija", owner: "camera" }]]);
    const html = draw(body);
    const said = flat(html);
    assert.match(said, /Panel \/panel · .*La cuenta de prueba no pudo entrar\. Es de esta máquina o de los ajustes del proyecto, no del cambio\. .*Preparación/);
    assert.match(said, /La app respondió con un error\. Lo tiene que arreglar quien hizo el cambio\./);
    assert.match(said, /1 de 2 pruebas/);
    assert.doesNotMatch(said, /CIN-|sandbox|secret|Borrador|Lista/);
    assert.equal(lib.lineaCamara(body, "es"), "2 pantallas sin foto");
  });

  test("a copy that did not start is said too: none of its screens was tried", async () => {
    await raw.query("update capture_rooms set state = 'failed', reason = 'data_failed', owner = 'data' where id = $1", [ini.room]);
    const { body } = await get("cine/camara");
    assert.deepEqual(body.rooms.map((r: Json) => [r.initiative, r.reason, r.owner]), [["La ficha", "data_failed", "data"]]);
    assert.equal(lib.lineaCamara(body, "es"), "2 pantallas sin foto · 1 copia no arrancó");
    assert.match(flat(draw(body)), /«La ficha»: la copia para probarla no se pudo preparar .*No se pudieron preparar los datos de prueba\./);
  });
});
