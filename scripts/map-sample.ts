// Usage: node --import tsx scripts/map-sample.ts <slug> [--large]
// PLA-I110-3: --large puts the larger sample (11 parts, 65 screens) instead.
// PLA-I110-1: puts the sample shop's map (src/screen/map/sample.ts) on a project of a demo or test database, so the
// Mapa door has something to draw before the reader (PLA-I110-2) exists. Reads DATABASE_URL. Refuses Plania's own
// database (named plania): the map of a real project is only ever read from its code.
import { eq } from "drizzle-orm";
import { withDb } from "../src/db/client.js";
import { projects } from "../src/db/schema.js";
import { SAMPLE_MAP, SAMPLE_MAP_LARGE } from "../src/screen/map/sample.js";
import { saveMap } from "../src/screen/map/store.js";

const slug = process.argv[2];
if (!slug) throw new Error("usage: map-sample <slug>");
const dbName = new URL(process.env.DATABASE_URL ?? "postgres://localhost/plania").pathname.slice(1);
if (dbName === "plania") throw new Error("refusing to write a sample map into the plania database");
await withDb(async (db) => {
  const [p] = await db.select({ id: projects.id }).from(projects).where(eq(projects.slug, slug)).limit(1);
  if (!p) throw new Error(`no project ${slug}`);
  await saveMap(db, p.id, process.argv.includes("--large") ? SAMPLE_MAP_LARGE : SAMPLE_MAP);
});
console.log(`sample map saved on ${slug} (${dbName})`);
process.exit(0);
