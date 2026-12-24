// `pnpm test` runs with --test-force-exit: node ends a file's process once the tests registered so far are done. A
// top-level await after a test lets that happen while the import is still loading, so the tests below it are cancelled
// («Promise resolution is still pending…») or, further down, never registered and never reported. Every top-level await
// goes above the file's first test. Pure, no database.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { parseSync } from "oxc-parser";

type Node = Record<string, any>;
const TESTS = new Set(["test", "it", "describe", "suite"]);

// An await that runs while the module loads: not one inside a function.
function awaits(n: unknown): boolean {
  if (Array.isArray(n)) return n.some(awaits);
  if (!n || typeof n !== "object") return false;
  const node = n as Node;
  if (node.type === "AwaitExpression" || (node.type === "ForOfStatement" && node.await)) return true;
  if (typeof node.type === "string" && node.type.includes("Function")) return false;
  return Object.values(node).some(awaits);
}

// test(…), describe.skip(…), await test(…)
function registers(s: Node): boolean {
  let e = s.type === "ExpressionStatement" ? s.expression : null;
  if (e?.type === "AwaitExpression") e = e.argument;
  if (e?.type !== "CallExpression") return false;
  let callee = e.callee;
  while (callee.type === "MemberExpression") callee = callee.object;
  return TESTS.has(callee.name);
}

function lateAwaits(file: string, src: string): number[] {
  const { program, errors } = parseSync(file, src);
  assert.deepEqual(errors, [], `${file} parses`);
  const body = program.body as unknown as Node[];
  const first = body.findIndex(registers);
  if (first < 0) return [];
  return body.slice(first + 1).filter(awaits).map((s) => src.slice(0, s.start).split("\n").length);
}

test("no test file awaits at its top level after its first test", () => {
  const dir = new URL("./", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".test.ts"));
  assert.ok(files.length > 300, "the test files are read");
  const late = files.flatMap((f) => lateAwaits(f, readFileSync(new URL(f, dir), "utf8")).map((l) => `test/${f}:${l}`));
  assert.deepEqual(late, [], "move these awaits above the file's first test");
});

test("the check sees a late await, and leaves an early one or one inside a function alone", () => {
  assert.deepEqual(lateAwaits("a.ts", `test("a", () => {});\nconst m = await import("./m.js");`), [2]);
  assert.deepEqual(lateAwaits("a.ts", `describe.skip("a", () => {});\nconst x = (await import("node:fs")).readFileSync;`), [2]);
  assert.deepEqual(lateAwaits("a.ts", `const m = await import("./m.js");\ntest("a", async () => { await m.go(); });\nconst f = async () => await m.go();`), []);
});
