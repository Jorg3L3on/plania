// `pnpm test` in parts (scripts/test-all.mjs): how many run at once, and one set of totals at the end. No database.
import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error plain JavaScript script, no types
import { MAX_PARTS, PART_CONNECTIONS, SPARE_CONNECTIONS, addTotals, hasRoom, partsFor, withoutTotals } from "../scripts/test-all.mjs";

const mac = { cores: 12, memGb: 32, asked: undefined };

test("the parts follow the cores and the memory", () => {
  assert.equal(partsFor(mac), MAX_PARTS);
  assert.equal(partsFor({ ...mac, cores: 4 }), 1, "a hosted runner keeps one");
  assert.equal(partsFor({ ...mac, cores: 8, memGb: 8 }), 1, "an 8 GB machine keeps one");
  assert.equal(partsFor({ ...mac, asked: "1" }), 1);
  assert.equal(partsFor({ ...mac, cores: 4, asked: "2" }), 2);
  assert.equal(partsFor({ ...mac, asked: "9" }), MAX_PARTS);
  assert.equal(partsFor({ ...mac, asked: "no" }), MAX_PARTS);
});

test("the first part never waits; the others wait while Postgres is short of connections", () => {
  assert.equal(hasRoom(1, 0), true);
  assert.equal(hasRoom(1, null), true);
  assert.equal(hasRoom(2, SPARE_CONNECTIONS + PART_CONNECTIONS), true);
  assert.equal(hasRoom(2, SPARE_CONNECTIONS + PART_CONNECTIONS - 1), false);
  assert.equal(hasRoom(3, SPARE_CONNECTIONS + PART_CONNECTIONS), false, "two parts looking at once do not share the same room");
  assert.equal(hasRoom(3, SPARE_CONNECTIONS + PART_CONNECTIONS * 2), true);
  assert.equal(hasRoom(2, null), false);
});

test("each batch's totals are added up and only the sum is printed", () => {
  const batch = (pass: number, fail: number) => `✔ a test (1ms)\nℹ tests ${pass + fail}\nℹ suites 0\nℹ pass ${pass}\nℹ fail ${fail}\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 12.5\n`;
  const totals = addTotals(addTotals({}, batch(7, 0)), batch(3, 2));
  assert.deepEqual(totals, { tests: 12, suites: 0, pass: 10, fail: 2, cancelled: 0, skipped: 0, todo: 0 });
  assert.equal(withoutTotals(batch(7, 0)), "✔ a test (1ms)\n");
});
