// PLA-I125-6: what the audit left: two copies given one port, a test account prepared in the app's own database, and
// capture errors nobody was told about.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { makeDb } = await import("../src/db/client.js");
const { freePort } = await import("../src/runner/qa.js");
const { givePickedPort } = await import("../src/captures/prueba.js");
const { holdPort, letGoPort, portHeld } = await import("../src/lib/ports.js");
const { photoCheck, prepareAccount, runCapture, sessionCookies } = await import("../src/captures/run.js");
type Browser = import("../src/captures/camara/tipos.js").Browser;

let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let close: () => Promise<void>;
before(async () => {
  raw = await resetTestDb();
  ({ db, close } = makeDb());
});
after(async () => {
  await close?.();
  await raw?.end();
});

describe("the port race", () => {
  test("two that ask at once for the project's port get two ports, and one that answered is free to be looked at again", async () => {
    const got = await Promise.all([givePickedPort(db, 47310), givePickedPort(db, 47310), givePickedPort(db, 47310)]);
    assert.equal(new Set(got).size, 3, got.join(", "));
    for (const p of got) letGoPort(p);
    const next = await givePickedPort(db, 47310);
    assert.equal(next, Math.min(...(got as number[])));
    letGoPort(next);
  });
  test("a free port the system names twice is given once", async () => {
    const said = [47401, 47401, 47401, 47402];
    const ask = async () => said.shift()!;
    assert.deepEqual([await freePort(ask), await freePort(ask)], [47401, 47402]);
    letGoPort(47401);
    letGoPort(47402);
  });
  test("a port whose app never came is let go by itself", () => {
    holdPort(47500, 1_000);
    assert.deepEqual([portHeld(47500, 2_000), portHeld(47500, 200_000), portHeld(47500, 2_000)], [true, false, false]);
  });
});

const SESSION = { login_path: "/entrar", user_field: "u", password_field: "p", user: "ana@example.com", password_command: "set-password {user}" };
const S = { start_command: "x {port}", port: 4000, pages: [{ key: "panel", label: "Panel", path: "/panel", session: true }], session: SESSION, database: { env_var: "DATABASE_URL", migrate_command: "m" } };

describe("the test account", () => {
  const ran: string[] = [];
  const exec = async (command: string) => (ran.push(command), { code: 0, stdout: "", stderr: "" });
  test("without a database of its own no command runs, whoever asks", async () => {
    const acct = { as: null, user: SESSION.user, password_command: SESSION.password_command } as Parameters<typeof prepareAccount>[1];
    const got = await prepareAccount(exec, acct, { checkout: ".", settings: S });
    assert.equal("reason" in got && got.reason, "data_failed");
    const deps = { exec, launch: async () => ({ page: { setViewport: async () => undefined }, close: async () => undefined }) as unknown as Browser };
    await assert.rejects(sessionCookies({ base_url: "http://localhost:1", checkout: ".", settings: S as never }, deps), /propia base/);
    const check = await photoCheck({ base_url: "http://localhost:1", checkout: ".", settings: S as never }, deps);
    assert.ok(!check.ok && /propia base/.test(check.error));
    assert.deepEqual(ran, []);
  });
  test("with the copy's it does; and a project with no database of its own set up goes on as before", async () => {
    const acct = { as: null, user: SESSION.user, password_command: SESSION.password_command } as Parameters<typeof prepareAccount>[1];
    assert.ok("password" in (await prepareAccount(exec, acct, { checkout: ".", settings: S, env: { DATABASE_URL: "postgres://localhost/app_mirada" } })));
    assert.ok("password" in (await prepareAccount(exec, acct, { checkout: ".", settings: {} })));
    assert.equal(ran.length, 2);
  });
});

describe("an error nobody was told about", () => {
  const png = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47]).copy(png);
  png.write("IHDR", 12, "ascii");
  png.writeUInt32BE(1440, 16);
  png.writeUInt32BE(800, 20);
  const launch = (measure: () => unknown) => async () => {
    let at = "";
    const page = {
      setViewport: async () => undefined,
      goto: async (url: string) => ((at = url), { status: 200, url }),
      evaluate: async (js: string) => (js === "location.href" ? at : js.includes("__planiaScroll") ? "ok" : js.includes("__planiaPart") ? measure() : null),
      screenshot: async () => png,
    };
    return { page, close: async () => undefined } as unknown as Browser;
  };
  const one = async (measure: () => unknown, onPage?: () => Promise<void>) => {
    await raw.query("update projects set settings = $1 where slug = 'zigzag'", [JSON.stringify({ capture: { ...S, session: undefined, database: undefined, pages: [{ key: "a", label: "A", path: "/a" }] } })]);
    const r = await runCapture(db, { project: "zigzag", checkout: ".", commit: "a".repeat(40), branch: "b", base_url: "http://localhost:1", views: [{ key: "a", label: "A", path: "/a", scroll: "#x" }] as never, viewports: ["desktop"], actor: { agent: "t", session_id: "s" } }, { launch: launch(measure), fetch: (async () => new Response("ok")) as never, ...(onPage ? { onPage } : {}) });
    return r.stills[0]!;
  };
  test("a part that could not be measured gives no photo, instead of one with no word of it", async () => {
    const got = await one(() => {
      throw new Error("the page went away");
    });
    assert.equal(got.status, "error");
    assert.match(got.error!, /the page went away/);
  });
  test("a page photographed but not read says so to whoever asked to read it", async () => {
    const got = await one(
      () => ({ x: 0, y: 0, w: 10, h: 10 }),
      async () => {
        throw new Error("no reading");
      },
    );
    assert.deepEqual([got.status, got.unread], ["ok", "no reading"]);
  });
});
