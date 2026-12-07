// PLA-I92-8: on a project whose Despliegue has a Vercel production server, the Publicar sheet said «Este proyecto no se
// despliega» (the server's by-branch rule only knew settings.vercel), and after «Publicar cambios» its clock read
// «-1:-24». The rule now counts Camino's production host, the sheet says the host deploys it and watches production
// reach the merge commit, and the clock never goes below zero.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import type pg from "pg";
import type { CaminoConfig } from "../src/camino/types.js";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { makeDb } = await import("../src/db/client.js");
const { deployHostFrom, releasesByBranch } = await import("../src/jobs/deploy-truth.js");
const lib = (await import(new URL("../ui/src/lib/publicar.ts", import.meta.url).href)) as typeof import("../ui/src/lib/publicar.js");

let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
let pid = "";

const prodEnv = (provider: string | null) =>
  ({
    envs: [{ id: "prod", name: "Producción", kind: "produccion", runs: { kind: "branch", branch: "main" }, url: "https://tienda.example", server: { provider, project: provider ? "prj_1" : null, note: null }, database: null }],
  }) as unknown as CaminoConfig;

before(async () => {
  raw = await resetTestDb();
  ({ db, close: closeDb } = makeDb());
  pid = (await raw.query(`select id from projects where slug = 'micasa'`)).rows[0].id;
  await raw.query(`update projects set settings = (settings - 'vercel' - 'release_on') where id = $1`, [pid]);
  await raw.query(`delete from env_states where project_id = $1`, [pid]);
  await raw.query(`delete from poll_state where project_id = $1 and source = 'deploy'`, [pid]);
});
after(async () => {
  await closeDb();
  await raw.end();
});

test("PLA-I92-8: the host comes from Vercel settings or Camino's production server; a Mac service is not a deploy", () => {
  assert.deepEqual(deployHostFrom({ settings: {} } as never, prodEnv("vercel")), { provider: "vercel", project: "prj_1", url: "https://tienda.example" });
  assert.equal(deployHostFrom({ settings: {} } as never, prodEnv("mac_service")), null);
  assert.equal(deployHostFrom({ settings: {} } as never, prodEnv(null)), null);
  assert.equal(deployHostFrom({ settings: {} } as never, {}), null);
  assert.equal(deployHostFrom({ settings: { vercel: { project_id: "prj_9" } } } as never, {})?.provider, "vercel");
});

test("PLA-I92-8: a production host on Despliegue means it deploys, before its first deploy is read; none releases by branch", async () => {
  const p = { id: pid, settings: {} } as never;
  await raw.query(`delete from camino where project_id = $1`, [pid]);
  assert.equal(await releasesByBranch(db, p), true, "no host, no deploy seen: by branch");
  await raw.query(`insert into camino (project_id, config) values ($1, $2::jsonb)`, [pid, JSON.stringify(prodEnv("vercel"))]);
  assert.equal(await releasesByBranch(db, p), false, "a Vercel production server deploys it");
  assert.equal(await releasesByBranch(db, { id: pid, settings: { release_on: "branch" } } as never), true, "the owner's explicit choice wins");
  await raw.query(`delete from camino where project_id = $1`, [pid]);
});

test("PLA-I92-8: a project with a production host gets «se despliega en …»; one by branch keeps its sentence", () => {
  const host = lib.deploySentence({ into: "main", deploy_host: { provider: "vercel", project: "prj_1", url: null } }, "es");
  assert.equal(host?.kind, "host");
  assert.match(host!.text, /^Se despliega en Vercel: /);
  assert.match(host!.text, /Plania mira hasta que esté en línea/);
  assert.doesNotMatch(host!.text, /no se despliega/);
  const branch = lib.deploySentence({ into: "main", by_branch: true }, "es");
  assert.deepEqual(branch, { kind: "branch", text: "Este proyecto no se despliega: publicar pone los cambios en main y ahí queda publicado." });
  assert.equal(lib.deploySentence({ into: "main", by_branch: true, deploy_host: { provider: "vercel" } }, "es")?.kind, "branch", "by branch (the owner's choice) wins");
  assert.equal(lib.deploySentence({ into: "main" }, "es"), null, "nothing known: nothing said, never «no se despliega»");
  assert.match(lib.deploySentence({ into: "main", deploy_host: { provider: "netlify" } }, "en")!.text, /^It deploys on Netlify/);
});

test("PLA-I92-8: after publishing, the sheet says when production has the merge commit", () => {
  const merge = "abc1234def5678abc1234def5678abc1234def56";
  assert.equal(lib.productionHas(merge, [{ env: "prod", commit: "0000000" }], "prod"), false);
  assert.equal(lib.productionHas(merge, [{ env: "prod", commit: merge }], "prod"), true);
  assert.equal(lib.productionHas(merge, [{ env: "prod", commit: "abc1234" }], "prod"), true, "a short sha");
  assert.equal(lib.productionHas(merge, [{ env: "staging", commit: merge }], "prod"), false, "another env is not production");
  assert.equal(lib.productionHas(null, [{ env: "prod", commit: merge }], "prod"), false);
  const host = { provider: "vercel" };
  assert.deepEqual(lib.deployAfterLine(host, false, 30_000, "es"), { state: "waiting", text: "Vercel está desplegando. Plania avisa aquí cuando producción tenga estos cambios." });
  assert.deepEqual(lib.deployAfterLine(host, true, 90_000, "es"), { state: "live", text: "En producción: Vercel ya sirve estos cambios." });
  assert.equal(lib.deployAfterLine(host, false, 16 * 60_000, "es").state, "slow");
  const sheet = readFileSync(new URL("../ui/src/components/corriente/hojas.tsx", import.meta.url), "utf8");
  assert.match(sheet, /productionHas\(mergeSha, q\.state\.data\?\.plania\?\.envs/, "the sheet polls Despliegue's environment record");
  assert.match(sheet, /data-publish-deploy=\{after\.state\}/);
  const plan = readFileSync(new URL("../src/mcp/release-plan.ts", import.meta.url), "utf8");
  assert.match(plan, /deploy_host: deployHostFrom\(p, cam\?\.config \?\? \{\}\)/);
  assert.match(readFileSync(new URL("../src/api/company-decisions.ts", import.meta.url), "utf8"), /deploy_host: plan\.deploy_host/);
});

test("PLA-I92-8: the publish clock never formats a negative duration", () => {
  assert.equal(lib.elapsedClock(-84_000), "0:00", "the old «-1:-24»");
  assert.equal(lib.elapsedClock(-1), "0:00");
  assert.equal(lib.elapsedClock(0), "0:00");
  assert.equal(lib.elapsedClock(84_000), "1:24");
  assert.equal(lib.elapsedClock(Number.NaN), "0:00");
  const sheet = readFileSync(new URL("../ui/src/components/corriente/hojas.tsx", import.meta.url), "utf8");
  assert.match(sheet, /\{elapsedClock\(t - since\)\}/);
  assert.match(sheet, /setSince\(now\);\s*setT\(now\);/, "the clock starts at the click");
});
