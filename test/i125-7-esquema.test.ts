// PLA-I125-7: the schema file says what migration 0113 made (checks and indexes of the rooms and the stills), and both
// say the closed list of reasons; and the nightly rehearsal always ends.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { getTableConfig, PgDialect } from "drizzle-orm/pg-core";
import type pg from "pg";
import { FAILURE_REASONS } from "../src/captures/reasons.js";
import { captureRooms, captureStills } from "../src/db/schema.js";
import { runProgram } from "../src/jobs/ensayo.js";
import { resetTestDb } from "./helpers.js";
import { needs } from "./platform.js";

let raw: pg.Client;
before(async () => {
  raw = await resetTestDb();
});
after(() => raw?.end());

const quoted = (s: string) => [...s.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]!).sort();

describe("PLA-I125-7", () => {
  for (const [name, table] of [["capture_rooms", captureRooms], ["capture_stills", captureStills]] as const)
    test(`${name}: the schema file has every check and index of the database, with the same words`, async () => {
      const c = getTableConfig(table);
      const checks = (await raw.query("select conname as name, pg_get_constraintdef(oid) as def from pg_constraint where conrelid = $1::regclass and contype = 'c' order by 1", [name])).rows as { name: string; def: string }[];
      assert.deepEqual(c.checks.map((x) => x.name).sort(), checks.map((x) => x.name).sort());
      for (const x of checks.filter((k) => /_(reason|owner)_check$/.test(k.name))) {
        const words = x.name.endsWith("owner_check") ? [...new Set(Object.values(FAILURE_REASONS))].sort() : Object.keys(FAILURE_REASONS).sort();
        assert.deepEqual(quoted(x.def), words, x.name);
        assert.deepEqual(quoted(new PgDialect().sqlToQuery(c.checks.find((k) => k.name === x.name)!.value).sql), words, x.name);
      }
      const indexes = (await raw.query("select indexname as name from pg_indexes where tablename = $1 and indexname not like '%_pkey' order by 1", [name])).rows.map((r) => r.name as string);
      assert.deepEqual(c.indexes.map((x) => x.config.name!).sort(), [...indexes].sort());
    });

  test("a rehearsal that ignores being asked to stop is killed with what it started", { skip: needs({ posix: true }) }, async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "plania-ensayo-"));
    try {
      const pids = path.join(dir, "pids");
      const file = path.join(dir, "terco.mjs");
      const deaf = "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);";
      writeFileSync(file, `import { spawn } from "node:child_process"; import { writeFileSync } from "node:fs"; ${deaf} const c = spawn(process.execPath, ["-e", ${JSON.stringify(deaf)}], { stdio: "inherit" }); writeFileSync(${JSON.stringify(pids)}, process.pid + " " + c.pid);`);
      await assert.rejects(runProgram([file], { cwd: dir, env: process.env, limitMs: 2_000, graceMs: 300 }), /stopped after 2 s/);
      const alive = (pid: number) => {
        try {
          return process.kill(pid, 0);
        } catch {
          return false;
        }
      };
      const both = readFileSync(pids, "utf8").split(" ").map(Number);
      for (let k = 0; k < 50 && both.some(alive); k++) await new Promise((r) => setTimeout(r, 50));
      assert.deepEqual(both.map(alive), [false, false]);
      assert.equal(await runProgram(["-e", "console.log('bien'); process.exit(1)"], { cwd: dir, env: process.env, limitMs: 10_000, graceMs: 300 }), "bien\n");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
