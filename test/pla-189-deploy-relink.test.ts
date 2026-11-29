// PLA-189: a failed release read first from the host's GitHub status and then from Vercel's own API (a key saved
// later) is the same release: its fix step stays linked, so «Pedir arreglo» does not make a second one, and the open
// fix step gets the real build log in its scope. A closed fix step is left alone. The Vercel key test passes a key
// that the user endpoint refuses (a token scoped to a team) when it can list projects.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { makeDb } = await import("../src/db/client.js");
const { seedOrg } = await import("../scripts/seed-org.js");
const { createTask } = await import("../src/mcp/writes.js");
const { findProject, findTask } = await import("../src/mcp/queries.js");
const { pollVercelProject } = await import("../src/jobs/vercel.js");
const { pollGithubProject } = await import("../src/jobs/github.js");
const { readDeployTruth, sameFailedRelease } = await import("../src/jobs/deploy-truth.js");
const { arregloDePaso } = await import("../src/api/deploy-fix.js");
const { testKey } = await import("../src/camino/providers.js");
const keys = await import("../src/camino/keys.js");

const ctx = { actor: { agent: "t", session_id: "s-189", machine: "ci" } };
const MIN = 60_000;
const MERGE = "beef1234567890beef1234567890beef12345678";
const T0 = Date.parse("2026-11-22T12:00:00Z");
const SLUG = "tienda-relink";
let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
const store = new keys.MemoryCaminoKeyStore();

type Hit = { status?: number; body?: unknown };
function net(routes: Record<string, Hit | ((url: string) => Hit)>) {
  const calls: string[] = [];
  const fetch = async (url: string) => {
    calls.push(url);
    const hit = Object.entries(routes).find(([prefix]) => url.startsWith(prefix));
    const r = hit ? (typeof hit[1] === "function" ? hit[1](url) : hit[1]) : { status: 404, body: {} };
    return { status: r.status ?? 200, headers: { get: () => null }, json: async () => r.body ?? {}, text: async () => JSON.stringify(r.body ?? {}) };
  };
  return { fetch, calls };
}
const githubRed = {
  "https://api.github.com/repos/o/relink/branches/main": { body: { name: "main", commit: { sha: MERGE } } },
  [`https://api.github.com/repos/o/relink/commits/${MERGE}/status`]: {
    body: { state: "failure", total_count: 1, statuses: [{ context: "Vercel", state: "failure", target_url: "https://vercel.com/o/p/dpl_status", description: "Deployment has failed" }] },
  },
  "https://api.github.com/repos/o/relink/compare/": { body: { status: "identical" } },
};
const ghDeps = (fetch: unknown) => ({ fetch: fetch as never, env: { GITHUB_TOKEN: "ghp_test" }, tokenFile: () => ({ token: null }), fallback: false });
/** Vercel's API: one failed production deploy of MERGE, and its build log. */
const vercelRed = (uid: string, created: number, line: string) => ({
  "https://api.vercel.com/v6/deployments?": { body: { deployments: [{ uid, url: `${uid}.vercel.app`, state: "ERROR", target: "production", created, meta: { githubCommitSha: MERGE } }] } },
  [`https://api.vercel.com/v3/deployments/${uid}/events?`]: { body: [{ type: "stderr", text: line }, { type: "stderr", text: "Error: Command \"npm run build\" exited with 1" }] },
});

let fixKey = "";
let stepKey = "";

before(async () => {
  raw = await resetTestDb();
  ({ db, close: closeDb } = makeDb());
  keys.useCaminoKeyStore(store);
  await raw.query("update projects set runs_paused = true");
  const pid = (await raw.query(`insert into projects (slug, title, key_prefix, settings, runs_paused) values ($1, $1, 'REL', $2, true) returning id`, [SLUG, JSON.stringify({ github: { repo: "o/relink" } })])).rows[0].id as string;
  await seedOrg(db);
  await raw.query(`insert into camino (project_id, config, version) values ($1, $2, 1)`, [pid, JSON.stringify({ envs: [{ id: "prod", name: "Producción", kind: "produccion", record: "prod", server: { provider: "vercel", project: "prj_relink", note: null } }] })]);
  const p = await findProject(db, SLUG);
  const init = (await createTask(db, { project: SLUG, kind: "initiative", title: "Catálogo", scope: "s" } as never, ctx)) as { key: string };
  const step = (await createTask(db, { project: SLUG, title: "Fichas", scope: "s", checks: ["c"], status: "Ready", parent_key: init.key } as never, ctx)) as { key: string };
  stepKey = step.key;
  const t = (await findTask(db, p.id, step.key))!;
  await raw.query("update tasks set status = 'Merged', status_changed_at = $2 where id = $1", [t.id, new Date(T0)]);
  await raw.query(
    "insert into pull_requests (project_id, repo, number, url, task_id, state, merged_at, merge_sha) values ($1, 'o/relink', 7, 'https://github.com/o/relink/pull/7', $2, 'merged', $3, $4)",
    [p.id, t.id, new Date(T0), MERGE],
  );
});
after(async () => {
  keys.useCaminoKeyStore(null);
  await closeDb();
  await raw.end();
});

describe("one failed release, two readers", () => {
  test("read from the GitHub status with no key: «Pedir arreglo» makes a fix step with the status line only", async () => {
    const p = await findProject(db, SLUG);
    await pollVercelProject(db, p, { fetch: net({}).fetch as never, env: {} });
    await pollGithubProject(db, p, ghDeps(net(githubRed).fetch));
    const t = (await readDeployTruth(db, p.id))!;
    assert.deepEqual([t.state, t.provider], ["error", "github"]);
    const made = (await arregloDePaso(db, SLUG, stepKey)) as { key: string; existing: boolean };
    assert.equal(made.existing, false);
    fixKey = made.key;
    assert.equal((await readDeployTruth(db, p.id))!.fix_key, fixKey);
    assert.doesNotMatch((await findTask(db, p.id, fixKey))!.scope ?? "", /Module not found/);
  });

  test("the key is saved and Vercel names the same failure: the fix stays linked and its scope gets the build log", async () => {
    const p = await findProject(db, SLUG);
    await store.set(SLUG, "vercel", "vc_test_key");
    await pollVercelProject(db, p, { fetch: net(vercelRed("dpl_r1", T0 + MIN, "Module not found: Can't resolve 'font'")).fetch as never, env: {} });
    const t = (await readDeployTruth(db, p.id))!;
    assert.deepEqual([t.state, t.provider, t.deployment_id], ["error", "vercel", "dpl_r1"]);
    assert.equal(t.fix_key, fixKey, "the other reader's id does not drop the fix step");
    const fix = (await findTask(db, p.id, fixKey))!;
    assert.match(fix.scope ?? "", /Module not found: Can't resolve 'font'/);
    assert.equal(fix.status, "Ready", "the status is left alone");
    assert.deepEqual(await arregloDePaso(db, SLUG, stepKey), { key: fixKey, existing: true }, "no second fix step");
  });

  test("a closed fix step is not rewritten when a later reading of the same failure brings another log", async () => {
    const p = await findProject(db, SLUG);
    await raw.query("update tasks set status = 'Done' where key = $1", [fixKey]);
    const before = (await findTask(db, p.id, fixKey))!.scope;
    await pollVercelProject(db, p, { fetch: net(vercelRed("dpl_r2", T0 + 2 * MIN, "Another error")).fetch as never, env: {} });
    assert.equal((await readDeployTruth(db, p.id))!.fix_key, fixKey);
    assert.equal((await findTask(db, p.id, fixKey))!.scope, before);
  });

  test("a failure on another commit is another release", () => {
    const a = { deployment_id: "1", state: "error" as const, sha: MERGE };
    assert.equal(sameFailedRelease(a, { deployment_id: "dpl_x", state: "error", sha: MERGE.slice(0, 7) }), true);
    assert.equal(sameFailedRelease(a, { deployment_id: "dpl_x", state: "error", sha: "0123456789" }), false);
    assert.equal(sameFailedRelease(a, { deployment_id: "dpl_x", state: "live", sha: MERGE }), false);
    assert.equal(sameFailedRelease(a, { deployment_id: "dpl_x", state: "error", sha: null }), false);
  });
});

describe("the Vercel key test", () => {
  const vercel = (user: Hit, projects: Hit) => net({ "https://api.vercel.com/v2/user": user, "https://api.vercel.com/v9/projects": projects }).fetch as never;

  test("a key the user endpoint refuses but that lists projects passes", async () => {
    const r = await testKey("vercel", "vc_team_key", vercel({ status: 404, body: { error: { code: "not_found", message: "User not found." } } }, { body: { projects: [] } }));
    assert.equal(r.ok, true);
    assert.equal(r.status, 200);
  });

  test("a key refused by both calls fails with the first refusal", async () => {
    const r = await testKey("vercel", "vc_bad", vercel({ status: 403, body: { error: { message: "Not authorized" } } }, { status: 403, body: { error: { message: "Not authorized" } } }));
    assert.deepEqual([r.ok, r.status, r.message], [false, 403, "Not authorized"]);
  });

  test("a full-account key passes on the first call with its account", async () => {
    const r = await testKey("vercel", "vc_full", vercel({ body: { user: { username: "someone" } } }, { status: 500 }));
    assert.deepEqual([r.ok, r.account], [true, "someone"]);
  });
});
