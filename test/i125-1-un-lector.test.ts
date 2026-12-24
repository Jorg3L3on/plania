// PLA-I125-1, guarantee 2: one reader. Only the store (which writes and hands over the rows) and the reader (which
// decides what a card shows) touch the stills' table. A query anywhere else would choose its own photos again, with no
// rule for which version they are of: this test fails and names the file and the line.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

const ROOT = path.resolve(import.meta.dirname, "..");
const ALLOWED = new Set(["src/captures/store.ts", "src/captures/proof.ts", "src/db/schema.ts"]);

/** The lines of a source that name the stills' table, in Drizzle or in SQL. Comments may talk about it. */
function queriesOf(text: string): number[] {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
  return code.split("\n").flatMap((l, i) => (/\bcaptureStills\b|\bcapture_stills\b/.test(l.replace(/(^|\s)\/\/.*$/, "")) ? [i + 1] : []));
}
function sources(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir), { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && /\.(ts|tsx|mts|mjs|js)$/.test(e.name))
    .map((e) => path.relative(ROOT, path.join(e.parentPath, e.name)).split(path.sep).join("/"))
    .filter((f) => !f.includes("node_modules/"));
}

test("no file outside the store and the reader queries the stills", () => {
  const files = [...sources("src"), ...sources("scripts"), ...sources("ui/src")];
  assert.ok(files.length > 300, `the scan reads the whole server, not ${files.length} files`);
  for (const f of ALLOWED) assert.ok(files.includes(f), `${f} is still where the rule says`);
  const found = files.filter((f) => !ALLOWED.has(f)).flatMap((f) => queriesOf(readFileSync(path.join(ROOT, f), "utf8")).map((n) => `${f}:${n}`));
  assert.deepEqual(found, [], "ask src/captures/proof.ts which proof to show, or src/captures/store.ts for rows");
});

test("the scan catches a query in Drizzle and in SQL, and lets a comment talk about the table", () => {
  assert.deepEqual(queriesOf('import { captureStills } from "../db/schema.js";\nconst a = 1;\nawait db.select().from(captureStills);'), [1, 3]);
  assert.deepEqual(queriesOf("const r = await db.execute(sql`\n  select id from capture_stills where status = 'ok'`);"), [2]);
  assert.deepEqual(queriesOf("// capture_stills rows\n/* captureStills\n   capture_stills */\nconst a = 1; // of capture_stills"), []);
  assert.deepEqual(queriesOf('const url = "http://x"; from(captureStills)'), [1], "an address is not a comment");
});
