// PLA-298: «La usan las compilaciones». A Taller build has no env file and may not read one; an app key reaches it
// only through settings.runner.test_env, which agents may not set. The owner turns a key on or off in Llaves: only
// that list changes, names only; TEST names and Plania's own are refused; screen only. Once on, the build's env
// (buildTestEnv) carries the value.
// Test DB only, fake repos in a temp dir, git faked through the Máquinas exec.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import type pg from "pg";
import { resetTestDb, TEST_BEARER, useTestEnv } from "./helpers.js";

useTestEnv();
const TMP = mkdtempSync(path.join(tmpdir(), "plania-298-"));
const WT = path.join(TMP, "wt");
const { app } = await import("../src/app.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth/session.js");
const maquinas = await import("../src/maquinas/machines.js");
const { buildTestEnv } = await import("../src/runner/runner.js");
type Json = Record<string, any>;

const REPO = path.join(TMP, "zigzag");
const PRUEBA = path.join(WT, "zigzag", "_prueba");
const BUILD = path.join(TMP, "build");
let raw: pg.Client;

const cookie = () => ({ Cookie: `${SESSION_COOKIE}=${createSession()}` });
const post = async (body: unknown, headers: Record<string, string> = cookie()) => {
  const r = await app.request("/api/projects/zigzag/maquinas/llaves/compilaciones", { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as Json };
};
const read = async () => (await (await app.request("/api/projects/zigzag/maquinas/llaves", { headers: cookie() })).json()) as Json;
const key = (r: Json, name: string) => (r.llaves as Json[]).find((l) => l.name === name)!;
const runner = async () => (await raw.query(`select settings->'runner' as r from projects where slug = 'zigzag'`)).rows[0].r as Json | null;
const project = async () => (await raw.query(`select * from projects where slug = 'zigzag'`)).rows[0];

before(async () => {
  raw = await resetTestDb();
  for (const d of [REPO, path.join(PRUEBA, "src"), BUILD]) mkdirSync(d, { recursive: true });
  writeFileSync(path.join(PRUEBA, ".env.example"), "DATABASE_URL=\nTMDB_API_KEY=\nRESEND_API_KEY=\nTEST_DATABASE_URL=\nPLANIA_TOKEN=\n");
  writeFileSync(path.join(PRUEBA, ".env.local"), "DATABASE_URL=postgres://a@127.0.0.1:5433/zig\nTMDB_API_KEY=tmdb_fake_value\nTEST_DATABASE_URL=postgres://a@127.0.0.1:5433/zig_test\nPLANIA_TOKEN=nope\n");
  await raw.query(`update projects set settings = settings || $1::jsonb where slug = 'zigzag'`, [JSON.stringify({ local: { repo_path: REPO }, runner: { max_concurrent: 2 } })]);
  maquinas.setMaquinasDeps({ env: { ...process.env, PLANIA_WORKTREES_ROOT: WT }, exec: async () => ({ code: 0, stdout: "", stderr: "" }) });
});

after(async () => {
  await raw.end();
  rmSync(TMP, { recursive: true, force: true });
});

describe("PLA-298 La usan las compilaciones", () => {
  test("GET reports builds per key: off by default, TEST names always and fixed, Plania's own never and fixed", async () => {
    const r = await read();
    assert.deepEqual([key(r, "TMDB_API_KEY").builds, key(r, "TMDB_API_KEY").builds_fixed], [false, false]);
    assert.deepEqual([key(r, "TEST_DATABASE_URL").builds, key(r, "TEST_DATABASE_URL").builds_fixed], [true, true]);
    assert.deepEqual([key(r, "PLANIA_TOKEN").builds, key(r, "PLANIA_TOKEN").builds_fixed], [false, true]);
  });

  test("on writes only runner.test_env, keeps the other runner fields, and the build's env gets the value", async () => {
    assert.deepEqual(buildTestEnv(await project(), BUILD), { TEST_DATABASE_URL: "postgres://a@127.0.0.1:5433/zig_test" });
    const on = await post({ name: "TMDB_API_KEY", on: true });
    assert.equal(on.status, 200);
    assert.equal(key(on.body, "TMDB_API_KEY").builds, true);
    assert.ok(!JSON.stringify(on.body).includes("tmdb_fake_value"), "never a value in the answer");
    assert.deepEqual(await runner(), { max_concurrent: 2, test_env: ["TMDB_API_KEY"] });
    assert.equal(buildTestEnv(await project(), BUILD).TMDB_API_KEY, "tmdb_fake_value");
    // Twice is the same list; a second name adds.
    await post({ name: "TMDB_API_KEY", on: true });
    await post({ name: "RESEND_API_KEY", on: true });
    assert.deepEqual((await runner())!.test_env, ["TMDB_API_KEY", "RESEND_API_KEY"]);
    const ev = await raw.query(`select count(*)::int as n from events where type = 'project.runner'`);
    assert.equal(ev.rows[0].n, 2, "one event per change, none for a no-op");
  });

  test("off removes only that name, and the build no longer gets it", async () => {
    const off = await post({ name: "TMDB_API_KEY", on: false });
    assert.equal(off.status, 200);
    assert.equal(key(off.body, "TMDB_API_KEY").builds, false);
    assert.deepEqual((await runner())!.test_env, ["RESEND_API_KEY"]);
    assert.equal(buildTestEnv(await project(), BUILD).TMDB_API_KEY, undefined);
  });

  test("refused: an unlisted name, a non-boolean, a TEST name, Plania's own", async () => {
    const before = JSON.stringify(await runner());
    for (const [body, code] of [
      [{ name: "NOT_IN_THE_APP", on: true }, "KEY_NOT_LISTED"],
      [{ name: "TMDB_API_KEY", on: "yes" }, "KEY_NOT_ALLOWED"],
      [{ name: "TEST_DATABASE_URL", on: false }, "KEY_NOT_ALLOWED"],
      [{ name: "PLANIA_TOKEN", on: true }, "KEY_NOT_ALLOWED"],
    ] as const) {
      const r = await post(body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(r.body.error, code);
    }
    assert.equal(JSON.stringify(await runner()), before);
  });

  test("screen only: no cookie, or an MCP bearer token, is refused", async () => {
    assert.equal((await post({ name: "TMDB_API_KEY", on: true }, {})).status, 401);
    assert.equal((await post({ name: "TMDB_API_KEY", on: true }, { Authorization: `Bearer ${TEST_BEARER}` })).status, 401);
  });
});
