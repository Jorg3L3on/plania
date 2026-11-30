// PLA-I79: environments that tell the truth. Each phase adds its describe block. Test DB only; every outside call
// (GitHub, the services, the clock) is a fake.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type pg from "pg";
import { TEST_DATABASE_URL, TEST_DB, resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { app } = await import("../src/app.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth/session.js");
const { makeDb } = await import("../src/db/client.js");
const { findProject } = await import("../src/mcp/queries.js");
const { caminoDeps, caminoRead } = await import("../src/camino/store.js");
const { applyChanges } = await import("../src/camino/changes.js");
const { derivedEnvs, effectiveConfig, legacyAssumed } = await import("../src/camino/config.js");
const { dataEvidence } = await import("../src/camino/evidence.js");
const E = (await import(new URL("../ui/src/lib/camino-entornos.ts", import.meta.url).href)) as typeof import("../ui/src/lib/camino-entornos.js");
const C = (await import(new URL("../ui/src/lib/camino.ts", import.meta.url).href)) as typeof import("../ui/src/lib/camino.js");

type Json = Record<string, any>;
let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
const SLUG = "tienda";
const cookie = () => `${SESSION_COOKIE}=${createSession()}`;
const post = (p: string, body: unknown) => app.request(`/api/company${p}`, { method: "POST", headers: { Cookie: cookie(), "Content-Type": "application/json" }, body: JSON.stringify(body) });
const version = async () => Number((await raw.query(`select coalesce((select version from camino where project_id = (select id from projects where slug = '${SLUG}')), 0) as v`)).rows[0].v);
// The part of a capture setup derivedEnvs reads: a copy with a database.
const CAPTURE = { pages: [{ path: "/" }], database: { env_var: "DATABASE_URL" } } as never;
const ok = (data: unknown, status = 200) => ({ status, headers: { get: () => null }, json: async () => data });

before(async () => {
  raw = await resetTestDb();
  const made = makeDb();
  db = made.db;
  closeDb = made.close;
  await raw.query(`insert into projects (slug, title, key_prefix) values ('${SLUG}', 'Tienda', 'TND') on conflict do nothing`);
  Object.assign(caminoDeps, { fetch: async () => ok({ message: "Not Found" }, 404), env: { ...process.env }, now: () => new Date(), listDatabases: async () => [] });
  // Raw settings: the shapes derivedEnvs reads (a capture with a database, a release step), not a full capture setup.
  const settings = { release: { from: "sandbox", into: "main", env: "prod", mode: "merge" } };
  await raw.query(`update projects set settings = $1 where slug = $2`, [settings, SLUG]);
});
after(async () => {
  await closeDb?.();
  await raw?.end();
});

describe("PLA-I79-1: each value says where it comes from", () => {
  test("#2 derived environments start «Sin confirmar» and mark Plania's guesses", async () => {
    const p = await findProject(db, SLUG);
    const envs = derivedEnvs({ ...p.settings, capture: CAPTURE });
    const copy = envs.find((e) => e.id === "copia")!;
    const prod = envs.find((e) => e.kind === "produccion")!;
    assert.equal(copy.database!.data, "sin_confirmar");
    assert.equal(prod.database!.data, "sin_confirmar");
    assert.ok(copy.assumed!.includes("when") && copy.assumed!.includes("backup"));
    // Nobody said who migrates production: that moment is a guess too.
    assert.ok(prod.assumed!.includes("when"));
    const said = derivedEnvs({ ...p.settings, release: { ...p.settings.release!, prod_migrations: "deploy" } });
    assert.ok(!said.find((e) => e.kind === "produccion")!.assumed!.includes("when"), "the release step's own setting is the owner's");
  });

  test("#2 a new environment of any kind starts «Sin confirmar», never «Falsos»", () => {
    for (const k of E.KINDS.filter((k) => k !== "versiones")) {
      const e = E.newEnv([], k, "X", "main");
      assert.equal(e.database!.data, "sin_confirmar", k);
      assert.ok(e.assumed!.includes("when") && e.assumed!.includes("backup"), k);
    }
  });

  test("#1 #6 a derived environment reads supuesto and elegido-from-settings; a saved one reads elegido with its date", async () => {
    const read = await caminoRead(db, SLUG);
    assert.equal(read.config.source.envs, "settings");
    const prod = read.config.envs.find((e) => e.kind === "produccion")!;
    const src = E.envSources(prod, read as never, {}, "es");
    assert.equal(src.when!.kind, "supuesto");
    assert.equal(src.backup!.kind, "supuesto");
    assert.equal(src.data, undefined, "«Sin confirmar» claims nothing, so it carries no source");
    assert.equal(src.runs!.kind, "elegido");
    assert.equal(src.runs!.from, "de los ajustes del proyecto");

    // The owner saves production with its database picked: those fields are theirs, the rest stays supuesto.
    const edited = E.touch(prod, { ...prod, database: { ...prod.database!, provider: "neon", data: "real" } });
    assert.ok(!edited.assumed!.includes("data") && !edited.assumed!.includes("db"));
    assert.ok(edited.assumed!.includes("backup"));
    const applied = await applyChanges(db, SLUG, { version: await version(), changes: [{ kind: "config", label: E.entornosWords("es").label(prod.name), patch: { envs: read.config.envs.map((e) => (e.id === prod.id ? edited : e)) } } as never] });
    assert.equal(applied.stopped, null, JSON.stringify(applied.stopped));
    const after = await caminoRead(db, SLUG);
    assert.equal(after.config.source.envs, "camino");
    const saved = after.config.envs.find((e) => e.kind === "produccion")!;
    const s2 = E.envSources(saved, after as never, {}, "es");
    assert.equal(s2.data!.kind, "elegido");
    assert.equal(s2.data!.from, "lo guardaste tú");
    assert.ok(s2.data!.at, `the date comes from Historial: ${JSON.stringify(after.history)} ${saved.name}`);
    assert.equal(s2.backup!.kind, "supuesto");
    // Detected wins when the value is the one read.
    const s3 = E.envSources(saved, after as never, { data: { value: "real", from: "x" } }, "es");
    assert.equal(s3.data!.kind, "detectado");
  });

  test("#2 an environment saved before I79 with Plania's old guesses reads them as supuesto, and «Falsos» as «Sin confirmar»", () => {
    const old = { ...E.newEnv([], "permanente", "Copia", "sandbox"), assumed: undefined, database: { ...E.newEnv([], "permanente", "Copia", "sandbox").database!, data: "falsos" as const } };
    const read = legacyAssumed(old);
    assert.equal(read.database!.data, "sin_confirmar");
    assert.ok(read.assumed!.includes("data") && read.assumed!.includes("when"));
    const chosen = legacyAssumed({ ...old, database: { ...old.database!, data: "copia" } });
    assert.equal(chosen.database!.data, "copia");
    assert.ok(!chosen.assumed!.includes("data"));
  });

  test("#5 Resumen's «usa datos falsos» appears only when the owner chose it", async () => {
    const read = await caminoRead(db, SLUG);
    const copy = derivedEnvs({ capture: CAPTURE }).find((e) => e.id === "copia")!;
    read.config.envs = [...read.config.envs, copy];
    const with_ = (e: typeof copy) => ({ ...read, config: { ...read.config, envs: read.config.envs.map((x) => (x.id === e.id ? e : x)) } }) as never;
    const fake = (F: { id: string }[]) => F.some((f) => f.id === `fake:${copy.id}`);
    assert.equal(fake(C.findings(with_({ ...copy, database: { ...copy.database!, data: "falsos" }, assumed: ["data"] }), new Date(), "es")), false);
    assert.equal(fake(C.findings(with_({ ...copy, database: { ...copy.database!, data: "falsos" }, assumed: [] }), new Date(), "es")), true);
  });

  test("#3 a local database shows account counts by test vs other domain; no email ever leaves", async () => {
    await raw.query(`drop schema if exists i79 cascade; create schema i79; create table i79.users (id serial primary key, email text, name text)`);
    await raw.query(`insert into i79.users (email, name) values ('a@example.com','A'), ('b@demo.test','B'), ('c@gmail.com','C'), ('D@Hotmail.com','D'), (null, 'E')`);
    try {
      const ev = await dataEvidence(TEST_DATABASE_URL);
      assert.deepEqual(ev, { ok: true, table: "i79.users", total: 4, test: 2, other: 2 });
      assert.deepEqual(await dataEvidence(TEST_DATABASE_URL.replace("localhost", "db.example.net")), { ok: false, reason: "not_local" });
      const res = await post(`/projects/${SLUG}/camino/data-evidence`, { database: TEST_DB });
      assert.equal(res.status, 200);
      const body = await res.text();
      assert.deepEqual(JSON.parse(body), { ok: true, table: "i79.users", total: 4, test: 2, other: 2 });
      assert.ok(!/@|gmail|hotmail/i.test(body), "never an email");
      const line = E.evidenceLine(JSON.parse(body) as Json as never, "falsos", "es");
      assert.equal(line.tone, "warn");
      assert.match(line.text, /4 cuentas en i79\.users: 2 con dominios de prueba, 2 con otros dominios\. No parecen datos falsos\./);
    } finally {
      await raw.query(`drop schema if exists i79 cascade`);
    }
  });

  test("#4 «Copia con datos reales» is an option, and the review names it", () => {
    assert.ok(E.DATA_OPTS.includes("copia_real"));
    const w = E.entornosWords("es");
    assert.equal(w.dataOpts.copia_real, "Copia con datos reales");
    const a = E.newEnv([], "permanente", "Copia", "sandbox");
    const b = { ...a, database: { ...a.database!, data: "copia_real" as const } };
    assert.deepEqual(E.envChanges([a], [b], "es"), ["Copia: los datos pasa de Sin confirmar a Copia con datos reales"]);
  });
});

void effectiveConfig;
