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

// PLA-I125-7: handing over the rows left every reader free to pick the newest of any commit. A photo is current, or a proof,
// only as a StillOf, and only src/captures/of-version.ts makes one: these are the compiler's to hold (tsc fails), and this
// test holds that nobody casts around it. Who else reads rows of any commit, and why, is a closed list.
const ANY_VERSION: Record<string, Record<string, string>> = {
  stillsOfTasks: { "src/captures/proof.ts": "tells current from work", "src/captures/veredicto/ronda.ts": "whether the room was already tested" },
  looksOf: { "src/captures/once.ts": "through stillsOf", "src/captures/access.ts": "whether the last look was refused", "src/captures/codigo-real.ts": "compares images across commits" },
  samePageStills: { "src/captures/codigo-real.ts": "compares images across commits" },
  stillsById: {
    "src/captures/proof.ts": "through stillsOf",
    "src/mcp/visual-proof.ts": "through stillsOf",
    "src/runner/close-qa.ts": "through stillsOf",
    "src/api/review-answer.ts": "the file of a photo the result already gave",
    "src/captures/preguntas.ts": "the crop of a pin",
    "src/captures/detalles.ts": "one photo somebody opened",
    "src/captures/repetir.ts": "one photo somebody opened",
  },
};
const code = (f: string) => readFileSync(path.join(ROOT, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");

test("only one file makes a photo of a version, and nobody casts to one", () => {
  const files = sources("src").filter((f) => f !== "src/captures/of-version.ts");
  assert.deepEqual(files.filter((f) => /\bas (unknown as )?StillOf\b|\bis StillOf\b|<StillOf>/.test(code(f))), []);
  assert.match(code("src/captures/proof.ts"), /function fotoOf\(slug: string, r: StillOf, proof: "current"/);
});

test("whoever reads rows of any commit is on the list, with its reason", () => {
  for (const [reader, who] of Object.entries(ANY_VERSION)) {
    const found = sources("src").filter((f) => f !== "src/captures/store.ts" && new RegExp(`\\b${reader}\\(`).test(code(f)));
    assert.deepEqual(found.sort(), Object.keys(who).sort(), `${reader}: choose through stillsOf (src/captures/of-version.ts), or say here why any commit is right`);
  }
});
