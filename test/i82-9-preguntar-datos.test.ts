// PLA-I82-9 (guided test 4): a data question to Preguntar came back with no number, file paths, DISTINCT and
// timestamptz. Preguntar still reads code only (the safe option): a data question it cannot count ends with a plain
// next step and a request to calculate it, and the owner's text carries no paths, code or SQL words.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { makeDb } = await import("../src/db/client.js");
const { consultas: consultasTable } = await import("../src/db/schema.js");
const consultas = await import("../src/pedidos/consultas.js");

let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
let projectId: string;
let poId: string;

before(async () => {
  raw = await resetTestDb();
  projectId = (await raw.query("insert into projects (slug, title, key_prefix) values ('tienda','Tienda','TND') returning id")).rows[0].id;
  poId = (await raw.query("insert into agents (slug, name, role, kind, project_id) values ('po-tienda','PO','product-owner','bot',$1) returning id", [projectId])).rows[0].id;
  const made = makeDb();
  db = made.db;
  closeDb = made.close;
});
after(async () => {
  await closeDb?.();
  await raw?.end();
});

// A fake consulta: the question row as askConsulta keeps it, with no run behind it.
async function consulta(text: string): Promise<string> {
  const [row] = await db.insert(consultasTable).values({ projectId, agentId: poId, text }).returning({ id: consultasTable.id });
  return row!.id;
}
const stored = async (id: string) => (await db.select().from(consultasTable).where(eq(consultasTable.id, id)))[0]!.answer!;

test("a data question answered without a number ends with a plain next step and a ready request; paths and SQL stay out", async () => {
  const q = "¿Cuántas novias se registraron en noviembre por sucursal?";
  const id = await consulta(q);
  await consultas.answerConsulta(
    db,
    {
      project: "tienda",
      id,
      short: "El código no trae ese número: se saca contando registros en `src/db/schema.ts:42` con DISTINCT por sucursal. No lo corrí en vivo.",
      why: ["La fecha de alta es timestamptz en novias.created_at (src/db/schema.ts).", "Cada novia guarda su sucursal."],
      sources: [{ path: "src/db/schema.ts", line: 42 }],
      sure: "seen",
    },
    { agent: "po-tienda" },
  );
  const a = await stored(id);
  assert.doesNotMatch(a.short, /src\/|\.ts|DISTINCT|`/);
  assert.match(a.short, /¿Quieres que lo calcule\? Pídelo como pedido\.$/);
  assert.equal(a.fix, `Calcula y dime: ${q}`, "the request is ready for «Pedirlo»");
  for (const w of a.why) assert.doesNotMatch(w, /src\/|timestamptz|\.ts\b/);
  assert.deepEqual(a.sources, [{ path: "src/db/schema.ts", line: 42, missing: false }], "where it read stays as data");
});

test("a data question answered with a number, and a question that is not about data, get no added step", async () => {
  const n = await consulta("¿Cuántas sucursales hay en la app?");
  await consultas.answerConsulta(db, { project: "tienda", id: n, short: "Hay 3 sucursales fijas en la app.", sure: "seen" }, { agent: "po-tienda" });
  assert.equal((await stored(n)).short, "Hay 3 sucursales fijas en la app.");
  assert.equal((await stored(n)).fix, null);

  const plain = await consulta("¿Qué pasa si dos sucursales registran a la misma novia?");
  await consultas.answerConsulta(db, { project: "tienda", id: plain, short: "Quedan dos registros.", sure: "seen" }, { agent: "po-tienda" });
  assert.equal((await stored(plain)).short, "Quedan dos registros.");
});

test("the question's prompt keeps paths out of the owner's text and says a number from the data is not guessed", () => {
  const p = consultas.consultaPrompt({ agent: "PO", project: { slug: "tienda", title: "Tienda" }, consulta: { id: "c1", text: "¿Cuántas?" }, cwd: "/tmp/x", sessionId: "run-x" });
  assert.match(p, /short and why carry no file paths, code, SQL or column types/);
  assert.match(p, /you cannot query any database/);
});
