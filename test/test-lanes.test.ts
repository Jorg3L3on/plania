// The files of one checkout run side by side, each in a lane with its own database, and no more files at once on this
// machine than Postgres has connections for (test/helpers.ts: slotsFor, takeLane).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";
import { ADMIN_URL, CHECKOUT_DB, laneDb, resetTestDb, slotsFor, TEST_DB, TEST_LANE, useTestEnv } from "./helpers.js";

useTestEnv();

test("every lane has a throwaway database of its own; lane 0 keeps the checkout's name", () => {
  const names = Array.from({ length: 64 }, (_, i) => laneDb(i));
  assert.equal(names[0], CHECKOUT_DB);
  assert.equal(new Set(names).size, 64);
  for (const n of names) assert.match(n, /^plania_test_[0-9a-f]{6}$/);
  assert.equal(TEST_DB, laneDb(TEST_LANE));
});

test("the slots leave the live server and the other apps their connections, and part of the processor", () => {
  assert.equal(slotsFor({ max: 100, others: 0, cores: 12 }), 8, "two thirds of the processor at most");
  assert.equal(slotsFor({ max: 100, others: 26, cores: 12 }), 7);
  assert.equal(slotsFor({ max: 100, others: 50, cores: 12 }), 3);
  assert.equal(slotsFor({ max: 100, others: 99, cores: 12 }), 1, "one file at a time always goes on");
  assert.equal(slotsFor({ max: 100, others: 5, cores: 4 }), 3);
});

test("another test process gets another lane, a child of this one gets this one, and a killed process leaves its lane free", async () => {
  const raw = await resetTestDb();
  const start = (env: NodeJS.ProcessEnv) => {
    const child = spawn(process.execPath, ["--import", "tsx", "-e", `import(${JSON.stringify(new URL("./helpers.ts", import.meta.url).href)}).then((h) => { console.log("lane " + h.TEST_LANE + " " + h.TEST_DB); setInterval(() => {}, 1000); })`], { env, stdio: ["ignore", "pipe", "inherit"] });
    const line = new Promise<string>((ok, no) => {
      child.stdout.on("data", (d) => ok(String(d).trim()));
      child.once("exit", (code) => no(new Error(`exit ${code}`)));
    });
    return { child, line };
  };
  const { PLANIA_TEST_LANE: _mine, ...outside } = process.env;
  const inside = start(process.env);
  assert.equal(await inside.line, `lane ${TEST_LANE} ${TEST_DB}`);
  inside.child.kill("SIGKILL");
  // On a full machine the other process waits for a slot, and this file holds one: it is only asked for when one is free.
  const { rows } = await raw.query("select count(*)::int as n from pg_stat_activity where application_name = 'plania-test-lane'");
  if (rows[0].n < 3) {
    const other = start(outside);
    const line = await other.line;
    assert.notEqual(line, `lane ${TEST_LANE} ${TEST_DB}`);
    const key = Number.parseInt(CHECKOUT_DB.slice(-6), 16);
    const lane = Number(line.split(" ")[1]);
    const { default: pg } = await import("pg");
    const admin = new pg.Client({ connectionString: ADMIN_URL });
    await admin.connect();
    try {
      const free = async () => (await admin.query("select pg_try_advisory_lock($1::int, $2::int) as ok", [key, lane])).rows[0].ok as boolean;
      assert.equal(await free(), false, "held while it lives");
      other.child.kill("SIGKILL");
      let ok = false;
      for (let i = 0; i < 100 && !ok; i++) if (!(ok = await free())) await new Promise((r) => setTimeout(r, 50));
      assert.ok(ok, "a killed process frees its lane");
    } finally {
      await admin.end();
    }
  }
  await raw.end();
});
