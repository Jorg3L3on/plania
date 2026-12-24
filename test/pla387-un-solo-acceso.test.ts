// PLA-387: a Mapa photo pass signs in once per account, whatever its rounds, and the next pass on the same test copy
// does not sign in again. The real capture (runCapture) over a fake browser and a pretend app that counts sign-ins.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import type pg from "pg";
import type { Browser, SavedCookie } from "../src/captures/camara/tipos.js";
import type { CaptureDeps } from "../src/captures/run.js";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const STORE = mkdtempSync(path.join(tmpdir(), "plania-387-store-"));
process.env.PLANIA_CAPTURES_DIR = STORE;
const { makeDb } = await import("../src/db/client.js");
const { runCapture } = await import("../src/captures/run.js");
const { saveMap } = await import("../src/screen/map/store.js");
const F = await import("../src/screen/map/fotos.js");

const USER = "persona@example.com";
const ADMIN = "admin@example.com";
const CAPTURE = {
  start_command: "start-app --port {port}",
  port: 4700,
  ready_path: "/",
  pages: [{ key: "inicio", path: "/", label: "Inicio" }],
  session: { login_path: "/entrar", user: USER, user_field: "email", password_field: "password", password_command: "set-password {user}", accounts: [{ as: "admin", user: ADMIN }] },
};

function png(width: number, height: number): Buffer {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12, "ascii");
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

// The pretend app: /entrar is its sign-in; every other page needs a session it still knows.
const app = { sessions: new Map<string, string>(), logins: [] as string[], n: 0 };
const LINKS: Record<string, string[]> = { "/lista": ["/lista/7"], "/lista/7": ["/lista/7/notas"], "/admin": ["/admin/u/3"] };
const open = { launches: 0, closes: 0 };
const passwords = new Map<string, string>();

const launch = async (): Promise<Browser> => {
  open.launches += 1;
  let at = "";
  let jar: SavedCookie[] = [];
  let vp = { width: 0, height: 0, scale: 1 };
  const who = () => jar.map((c) => app.sessions.get(c.value)).find(Boolean);
  return {
    page: {
      async setViewport(v) {
        vp = v;
      },
      async goto(url) {
        const p = new URL(url).pathname;
        const may = p === "/entrar" || (p.startsWith("/admin") ? who() === ADMIN : !!who());
        at = may ? url : new URL("/entrar", url).href;
        return { status: 200, url: at };
      },
      async evaluate<T>(js: string): Promise<T> {
        if (js.includes("__planiaFormReady")) return true as T;
        if (js.includes("requestSubmit")) {
          const user = [...passwords.keys()].find((u) => js.includes(JSON.stringify(u)) && js.includes(JSON.stringify(passwords.get(u))));
          if (user) {
            const sid = `s${(app.n += 1)}`;
            app.sessions.set(sid, user);
            app.logins.push(user);
            jar = [{ name: "sid", value: sid, domain: "localhost", path: "/", httpOnly: true }];
            at = new URL("/lista", at).href;
          }
          return "ok" as T;
        }
        if (js === "location.pathname") return new URL(at).pathname as T;
        if (js === "location.href") return at as T;
        if (js.includes("a[href]")) return (LINKS[new URL(at).pathname] ?? []) as T;
        return null as T;
      },
      async screenshot() {
        return png(vp.width * vp.scale, 900 * vp.scale);
      },
      async session() {
        return jar.map((c) => ({ ...c }));
      },
      async restore(cookies) {
        jar = cookies.map((c) => ({ ...c }));
      },
    },
    async close() {
      open.closes += 1;
    },
  };
};
const fetchOk = (async () => new Response("ok", { status: 200 })) as unknown as typeof fetch;
const exec: NonNullable<CaptureDeps["exec"]> = async (command, opts) => {
  // PLA-I125-1: a photo names the commit of the checkout it was taken in.
  if (command === "git rev-parse HEAD") return { code: 0, stdout: `${"a".repeat(40)}\n`, stderr: "" };
  const set = /^set-password (\S+)$/.exec(command);
  if (set) passwords.set(set[1]!, (opts.stdin ?? "").split("\n")[0]!);
  return { code: 0, stdout: "", stderr: "" };
};

let raw: pg.Client;
let handle: ReturnType<typeof makeDb>;
let started = 1;
let rounds = 0;
let breaks = 0; // the round that throws, 0 for none

before(async () => {
  raw = await resetTestDb();
  handle = makeDb();
  const { rows } = await raw.query("insert into projects (slug, title, key_prefix, settings) values ('tienda', 'Tienda', 'TND', $1::jsonb) returning id", [JSON.stringify({ capture: CAPTURE })]);
  const screen = (route: string) => ({ route, file: `app${route}/page.tsx`, part: "todo", files: [] });
  await saveMap(handle.db, rows[0].id, {
    status: "ok",
    parts: [{ key: "todo", name: "Todo", place: "barra", menuOrder: 0 }],
    screens: ["/lista", "/lista/[id]", "/lista/[id]/notas", "/admin", "/admin/u/[id]"].map(screen),
  });
});
beforeEach(() => {
  F.resetFotos();
  app.sessions.clear();
  app.logins = [];
  open.launches = open.closes = rounds = breaks = 0;
  started = 1;
  F.setFotosDeps({
    live: () => ({ checkout: STORE, base_url: "http://localhost:4700", env: {}, branch: "sandbox", started_at: started }),
    capture: async (db, input, d) => {
      if (++rounds === breaks) {
        await runCapture(db, input, { ...d, launch, exec, fetch: fetchOk, loginWaitMs: 600, formWaitMs: 50 });
        throw new Error("se cayó");
      }
      return runCapture(db, input, { ...d, launch, exec, fetch: fetchOk, loginWaitMs: 600, formWaitMs: 50 });
    },
  });
});
after(async () => {
  F.resetFotos();
  await handle?.close();
  await raw?.end();
  rmSync(STORE, { recursive: true, force: true });
});

const ALL = ["/lista", "/lista/[id]", "/lista/[id]/notas", "/admin", "/admin/u/[id]"];
const pass = async () => {
  assert.ok((await F.takeMapPhotos(handle.db, "tienda", { routes: ALL })).ok);
  await F.fotosSettled("tienda");
  return F.fotosOf("tienda")!;
};
const allTaken = (p: Awaited<ReturnType<typeof pass>>) => {
  assert.equal(p.state, "done", String(p.error));
  assert.deepEqual(p.failedWhy, {});
  assert.equal(p.taken, 5);
};

test("PLA-387: three rounds with two accounts sign in once each, and close their browsers", async () => {
  allTaken(await pass());
  assert.equal(rounds, 3);
  assert.deepEqual([...app.logins].sort(), [ADMIN, USER]);
  assert.equal(open.launches, 2, "one browser per account");
  assert.equal(open.closes, 2);
});

test("PLA-387: a second pass on the same copy does not sign in; a copy that started again does", async () => {
  allTaken(await pass());
  allTaken(await pass());
  assert.equal(app.logins.length, 2, "the second pass used the kept sign-ins");
  started = 2;
  allTaken(await pass());
  assert.equal(app.logins.length, 4, "another copy, another database");
  assert.equal(open.closes, open.launches);
});

test("PLA-387: a kept session the app forgot is one new sign-in, and the photos come out", async () => {
  allTaken(await pass());
  app.sessions.clear();
  app.logins = [];
  allTaken(await pass());
  assert.deepEqual([...app.logins].sort(), [ADMIN, USER]);
});

test("PLA-387: a pass that fails midway closes its browsers too", async () => {
  breaks = 2;
  const p = await pass();
  assert.equal(p.state, "failed");
  assert.equal(p.error, "se cayó");
  assert.ok(open.launches > 0);
  assert.equal(open.closes, open.launches);
});
