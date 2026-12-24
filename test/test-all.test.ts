// `pnpm test` in parts (scripts/test-all.mjs): how many run at once, and one set of totals at the end. No database.
import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error plain JavaScript script, no types
import { MAX_PARTS, PART_CONNECTIONS, SPARE_CONNECTIONS, addTotals, partsFor, withoutTotals } from "../scripts/test-all.mjs";

const mac = { cores: 12, memGb: 32, freeConnections: 78, asked: undefined };

test("the parts follow the cores, the memory and what Postgres has free", () => {
  assert.equal(partsFor(mac), MAX_PARTS);
  assert.equal(partsFor({ ...mac, cores: 4 }), 1, "a hosted runner keeps one");
  assert.equal(partsFor({ ...mac, cores: 8, memGb: 8 }), 1, "an 8 GB machine keeps one");
  assert.equal(partsFor({ ...mac, freeConnections: PART_CONNECTIONS * 2 + SPARE_CONNECTIONS }), 2, "a second suite is already running");
  assert.equal(partsFor({ ...mac, freeConnections: 3 }), 1, "never none");
  assert.equal(partsFor({ ...mac, freeConnections: null }), 1, "Postgres did not answer: the tests say why");
});

test("PLANIA_TEST_PARTS asks for fewer, and never gets more than Postgres can serve", () => {
  assert.equal(partsFor({ ...mac, asked: "1" }), 1);
  assert.equal(partsFor({ ...mac, cores: 4, asked: "2" }), 2);
  assert.equal(partsFor({ ...mac, asked: "9" }), MAX_PARTS);
  assert.equal(partsFor({ ...mac, asked: "3", freeConnections: 30 }), 1);
  assert.equal(partsFor({ ...mac, asked: "no" }), MAX_PARTS);
});

test("each batch's totals are added up and only the sum is printed", () => {
  const batch = (pass: number, fail: number) => `✔ a test (1ms)\nℹ tests ${pass + fail}\nℹ suites 0\nℹ pass ${pass}\nℹ fail ${fail}\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 12.5\n`;
  const totals = addTotals(addTotals({}, batch(7, 0)), batch(3, 2));
  assert.deepEqual(totals, { tests: 12, suites: 0, pass: 10, fail: 2, cancelled: 0, skipped: 0, todo: 0 });
  assert.equal(withoutTotals(batch(7, 0)), "✔ a test (1ms)\n");
});
