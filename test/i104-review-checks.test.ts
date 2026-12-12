// PLA-I104: what keeps coming back becomes a check («Revisiones»). Checks as data (migration 0099), the owner's read
// routes, and (later phases) the PO's proposal, the run in finish, «No sirve» and turning off by itself.
// Throwaway DB, fake values, no real claude.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { after, before, test } from "node:test";
import type pg from "pg";
import { TEST_BEARER, resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { makeDb } = await import("../src/db/client.js");
const { app } = await import("../src/app.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth/session.js");

type Json = Record<string, any>;
let raw: pg.Client;
let _db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
let pid: string;
let otherPid: string;
const owner = () => ({ Cookie: `${SESSION_COOKIE}=${createSession()}`, "Content-Type": "application/json" });
const call = async (method: string, url: string, body?: unknown, headers: Record<string, string> = owner()) => {
  const res = await app.request(url, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as Json };
};

before(async () => {
  raw = await resetTestDb();
  ({ db: _db, close: closeDb } = makeDb());
  pid = (await raw.query(`insert into projects (slug, title, key_prefix) values ('tienda', 'Tienda', 'TND') returning id`)).rows[0].id;
  otherPid = (await raw.query(`insert into projects (slug, title, key_prefix) values ('libreta', 'Libreta', 'LIB') returning id`)).rows[0].id;
});
after(async () => {
  await closeDb();
  await raw.end();
});

test("I104-1 #1: the migration creates both tables and is safe to run twice", async () => {
  const dir = new URL("../drizzle/migrations/", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const mine = files.find((f) => f.endsWith("_review_checks.sql"));
  assert.ok(mine, "a review_checks migration exists");
  const sql = readFileSync(new URL(mine, dir), "utf8");
  await raw.query(sql);
  await raw.query(sql);
  const tables = (await raw.query(`select table_name from information_schema.tables where table_name in ('review_checks', 'review_catches') order by 1`)).rows.map((r) => r.table_name);
  assert.deepEqual(tables, ["review_catches", "review_checks"]);
  // The states and places a check may hold.
  await assert.rejects(raw.query(`insert into review_checks (project_id, name, what, runs_on, message) values ($1, 'Una revisión', 'x', 'ci', 'y')`, [pid]));
  await assert.rejects(raw.query(`insert into review_checks (project_id, name, what, runs_on, message, state) values ($1, 'Una revisión', 'x', 'photo', 'y', 'on')`, [pid]));
  const id = (await raw.query(`insert into review_checks (project_id, name, what, runs_on, message) values ($1, 'Una revisión', 'x', 'photo', 'y') returning id, state`, [pid])).rows[0];
  assert.equal(id.state, "proposed");
  await assert.rejects(raw.query(`insert into review_catches (check_id, project_id, outcome) values ($1, $2, 'maybe')`, [id.id, pid]));
  await raw.query(`delete from review_checks where id = $1`, [id.id]);
});

test("I104-1 #2: the read route returns an empty list for a project with no checks and refuses another project's", async () => {
  const empty = await call("GET", "/api/company/projects/tienda/revisiones");
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.json.checks, []);

  const theirs = (await raw.query(`insert into review_checks (project_id, name, what, runs_on, message, state) values ($1, 'Fechas con zona', 'Que las fechas lleven zona horaria', 'plania_step', 'Pon la zona', 'active') returning id`, [otherPid])).rows[0].id;
  // Still empty for tienda: libreta's check is libreta's.
  assert.deepEqual((await call("GET", "/api/company/projects/tienda/revisiones")).json.checks, []);
  const listed = await call("GET", "/api/company/projects/libreta/revisiones");
  assert.equal(listed.json.checks.length, 1);
  assert.equal(listed.json.checks[0].name, "Fechas con zona");
  assert.deepEqual(listed.json.checks[0].counts, { caught: 0, passed: 0, not_useful: 0, caught_month: 0 });

  const cross = await call("GET", `/api/company/projects/tienda/revisiones/${theirs}`);
  assert.equal(cross.status, 404);
  assert.equal(cross.json.error, "REVIEW_CHECK_NOT_FOUND");
  assert.equal((await call("GET", `/api/company/projects/libreta/revisiones/${theirs}`)).status, 200);
  assert.equal((await call("GET", "/api/company/projects/nadie/revisiones")).json.error, "PROJECT_NOT_FOUND");
  // An agent's Bearer never reaches the owner's routes.
  assert.equal((await call("GET", "/api/company/projects/libreta/revisiones", undefined, { Authorization: `Bearer ${TEST_BEARER}` })).status, 403);
  await raw.query(`delete from review_checks where id = $1`, [theirs]);
});
