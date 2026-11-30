// PLA-I81-4: the Panel's read (src/api/company-panel.ts): how long a run of each seat usually takes, from that seat's
// own finished runs in this project. Throwaway database, fictional project only.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { app } = await import("../src/app.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth/session.js");
const { USUAL_MIN, USUAL_SAMPLE } = await import("../src/api/company-panel.js");

let raw: pg.Client;
const get = (path: string) => app.request(path, { headers: { Cookie: `${SESSION_COOKIE}=${createSession()}` } });
/** A run of `agent` that started `ago` minutes ago and lasted `mins` (null: still running). */
const run = (agent: string, ago: number, mins: number | null, status = "ok") =>
  raw.query(
    `insert into agent_runs (agent_id, project_id, role, status, summary, queued_at, started_at, ended_at)
     select a.id, a.project_id, a.role, $2, 'x', now() - make_interval(mins => $3), now() - make_interval(mins => $3), case when $4::int is null then null else now() - make_interval(mins => $3) + make_interval(mins => $4::int) end
     from agents a where a.slug = $1`,
    [agent, status, ago, mins],
  );

before(async () => {
  raw = await resetTestDb();
  await raw.query(`insert into projects (slug, title, key_prefix) values ('tienda', 'Tienda Luna', 'TLU'), ('otra', 'Otra', 'OTR')`);
  for (const [slug, role, project] of [["taller-tienda", "taller", "tienda"], ["research-tienda", "research", "tienda"], ["po-tienda", "product-owner", "tienda"], ["taller-otra", "taller", "otra"]] as const)
    await raw.query(`insert into agents (slug, name, role, kind, project_id, role_template) select $1, $1, $2, 'bot', id, $2 from projects where slug = $3`, [slug, role, project]);
  // Taller: five finished runs of 10, 20, 30, 40 and 200 minutes: the median is 30 (one long run does not move it).
  for (const [i, m] of [10, 20, 30, 40, 200].entries()) await run("taller-tienda", 1000 + i * 300, m);
  // A failed run, a stopped one and one still running are not counted.
  await run("taller-tienda", 50, 500, "fail");
  await run("taller-tienda", 40, 500, "stopped");
  await run("taller-tienda", 5, null, "running");
  // Research: two finished runs, fewer than the least needed: no duration is claimed.
  await run("research-tienda", 300, 12);
  await run("research-tienda", 200, 14);
  // Another project's runs never leak in.
  for (let i = 0; i < 4; i++) await run("taller-otra", 400 + i * 10, 1);
});
after(async () => {
  await raw?.end();
});

test("I81-4: the usual duration of a seat is the median of its finished runs here; too few runs claim nothing", async () => {
  const res = await get("/api/company/projects/tienda/panel");
  assert.equal(res.status, 200);
  const body = (await res.json()) as { usual: { role: string; seconds: number | null; runs: number }[] };
  const by = Object.fromEntries(body.usual.map((u) => [u.role, u]));
  assert.deepEqual(by.taller, { role: "taller", seconds: 30 * 60, runs: 5 });
  assert.equal(USUAL_MIN, 3);
  assert.deepEqual(by.research, { role: "research", seconds: null, runs: 2 });
  assert.equal(by["product-owner"], undefined, "a seat with no finished run is not listed");
});

test("I81-4: only the newest runs count, and a project with no runs answers an empty list", async () => {
  // Twenty newer one-minute runs push the old ones out of the sample.
  for (let i = 0; i < USUAL_SAMPLE; i++) await run("taller-tienda", 100 + i, 1);
  const body = (await (await get("/api/company/projects/tienda/panel")).json()) as { usual: { role: string; seconds: number | null; runs: number }[] };
  assert.deepEqual(body.usual.find((u) => u.role === "taller"), { role: "taller", seconds: 60, runs: USUAL_SAMPLE });
  await raw.query(`insert into projects (slug, title, key_prefix) values ('vacia', 'Vacía', 'VAC')`);
  assert.deepEqual(await (await get("/api/company/projects/vacia/panel")).json(), { usual: [] });
  const missing = await get("/api/company/projects/no-existe/panel");
  assert.equal(missing.status, 404);
  assert.equal(((await missing.json()) as { error: string }).error, "PROJECT_NOT_FOUND");
  assert.equal((await app.request("/api/company/projects/tienda/panel")).status, 401, "the screen's session only");
});
