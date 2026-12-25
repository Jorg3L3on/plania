// PLA-255: resetTestDb copies a template built once per migration set. A copy must equal a database rebuilt from
// the migrations the old way (tables, columns, indexes, migration record, rows), and a changed file needs a new one.
import assert from "node:assert/strict";
import { test } from "node:test";
import pg from "pg";
import { ADMIN_URL, CHECKOUT_DB, PG_USER, SEED_SQL, TEST_DB, resetTestDb, templateName, useTestEnv } from "./helpers.js";
import { migrate, readMigrations } from "../src/db/migrate.js";

useTestEnv();

const REF_DB = `${TEST_DB}_ref`;

type Q = Pick<pg.Client, "query">;
async function shape(c: Q) {
  const cols = await c.query(
    `select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns
      where table_schema = 'public' order by table_name, column_name`,
  );
  const idx = await c.query(`select tablename, indexname, indexdef from pg_indexes where schemaname = 'public' order by indexname`);
  const cons = await c.query(
    `select conrelid::regclass::text as rel, conname, pg_get_constraintdef(oid) as def from pg_constraint
      where connamespace = 'public'::regnamespace order by rel, conname`,
  );
  const record = await c.query(`select name, checksum from plania_migrations order by name`);
  const tables = await c.query(`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`);
  const counts: Record<string, number> = {};
  for (const { table_name } of tables.rows) {
    counts[table_name] = (await c.query(`select count(*)::int as n from "${table_name}"`)).rows[0].n;
  }
  // Every column but the clock-set ones and the random uuid, which differ between any two rebuilds too.
  const projects = await c.query(`select * from projects order by slug`);
  const rows = projects.rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k, v]) => k !== "id" && !(v instanceof Date))));
  return { cols: cols.rows, idx: idx.rows, cons: cons.rows, record: record.rows, counts, rows };
}

test("a database copied from the template equals one rebuilt from the migrations", async () => {
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`drop database if exists ${REF_DB} with (force)`);
  await admin.query(`create database ${REF_DB}`);
  const ref = new pg.Client({ connectionString: `postgres://${PG_USER}@localhost:5432/${REF_DB}` });
  await ref.connect();
  const copy = await resetTestDb();
  try {
    await migrate(ref, { named: true });
    await ref.query(SEED_SQL);
    const [a, b] = [await shape(copy), await shape(ref)];
    assert.ok(a.record.length > 70, "the copy carries the migration record");
    assert.equal(a.counts.projects, 4);
    assert.deepEqual(a, b);
  } finally {
    await copy.end();
    await ref.end();
    await admin.query(`drop database if exists ${REF_DB} with (force)`);
    await admin.end();
  }
});

test("the template is not connectable and a reset after the first is quick", async () => {
  await (await resetTestDb()).end();
  const t0 = performance.now();
  await (await resetTestDb()).end();
  const ms = performance.now() - t0;
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  try {
    const { rows } = await admin.query("select datistemplate, datallowconn from pg_database where datname = $1", [templateName()]);
    assert.deepEqual(rows, [{ datistemplate: true, datallowconn: false }]);
  } finally {
    await admin.end();
  }
  // Generous for a loaded CI box; on the MacBook it is ~220 ms against ~1.5 s for a rebuild.
  assert.ok(ms < 1000, `reset took ${Math.round(ms)} ms`);
});

test("adding, renaming or changing a migration file names a new template", () => {
  const files = readMigrations();
  const base = templateName(files);
  assert.match(base, new RegExp(`^${CHECKOUT_DB}_tpl_[0-9a-f]{16}$`));
  assert.ok(base.length <= 61, "room for the _b build suffix within Postgres' 63 characters");
  assert.equal(templateName(files), base);
  const changed = files.map((f, i) => (i === files.length - 1 ? { ...f, checksum: "0".repeat(64) } : f));
  const added = [...files, { name: "9999_new.sql", checksum: "a".repeat(64) }];
  const renamed = files.map((f, i) => (i === 0 ? { ...f, name: "0000_other.sql" } : f));
  for (const other of [changed, added, renamed]) assert.notEqual(templateName(other), base);
});
