// PLA-192: the GitHub reader keeps the pull list's new ETag only once every PR in the list was stored. A pass that
// throws partway keeps the old one, so the next read gets the whole list again and stores the PR it missed (here a
// merge, which moves its ticket). A pass that completes keeps the new ETag and the next read sends it (304).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { makeDb } = await import("../src/db/client.js");
const { createTask } = await import("../src/mcp/writes.js");
const { findProject } = await import("../src/mcp/queries.js");
const { pollGithubProject } = await import("../src/jobs/github.js");

const ctx = { actor: { agent: "t", session_id: "s-192", machine: "ci" } };
const SLUG = "tienda-etag";
const REPO = "o/tienda";
const ETAG = 'W/"list-1"';
let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;

const pr = (n: number, key: string, merged: boolean) => ({
  number: n,
  html_url: `https://github.com/${REPO}/pull/${n}`,
  title: `Paso ${key}`,
  state: merged ? "closed" : "open",
  body: `Cambio.\n\nPlania: ${key}\n`,
  merged_at: merged ? "2026-11-29T07:56:24Z" : null,
  merge_commit_sha: merged ? "abcdef1234567890abcdef1234567890abcdef12" : "0000000000000000000000000000000000000000",
  updated_at: merged ? "2026-11-29T07:56:24Z" : "2026-11-29T07:50:00Z",
  head: { sha: `${n}`.repeat(40).slice(0, 40), ref: `jl/paso-${n}` },
  base: { ref: "main" },
});

/** GitHub: the pull list honors If-None-Match; the open PR's reviews fail while `failReviews` is on. */
function github(list: unknown[]) {
  const sent: (string | null)[] = [];
  let failReviews = true;
  const fetch = async (url: string, init?: { headers?: Record<string, string> }) => {
    const path = url.replace("https://api.github.com", "");
    const answer = (status: number, body: unknown, etag: string | null = null) => ({ status, headers: { get: (h: string) => (h === "etag" ? etag : null) }, json: async () => body });
    if (path.startsWith(`/repos/${REPO}/pulls?`)) {
      const inm = init?.headers?.["If-None-Match"] ?? null;
      sent.push(inm);
      return inm === ETAG ? answer(304, null) : answer(200, list, ETAG);
    }
    if (/\/pulls\/\d+\/reviews/.test(path)) return failReviews ? answer(500, {}) : answer(200, []);
    return answer(404, {});
  };
  return { fetch, sent, heal: () => (failReviews = false) };
}
const deps = (fetch: unknown) => ({ fetch: fetch as never, env: { GITHUB_TOKEN: "ghp_test" }, tokenFile: () => ({ token: null }), fallback: false });
const status = async (key: string) => (await raw.query("select status from tasks where key = $1", [key])).rows[0].status as string;
const etagSaved = async (id: string) => (await raw.query("select cursor->>'pulls_etag' as e from poll_state where project_id = $1 and source = 'github'", [id])).rows[0]?.e ?? null;

let openKey = "";
let mergedKey = "";
let projectId = "";

before(async () => {
  raw = await resetTestDb();
  ({ db, close: closeDb } = makeDb());
  await raw.query("update projects set runs_paused = true");
  projectId = (await raw.query(`insert into projects (slug, title, key_prefix, settings, runs_paused) values ($1, $1, 'ETG', $2, true) returning id`, [SLUG, JSON.stringify({ github: { repo: REPO } })])).rows[0].id;
  for (const title of ["Abierto", "Fusionado"]) {
    const t = (await createTask(db, { project: SLUG, title, scope: "s", checks: ["c"], status: "Ready" } as never, ctx)) as { key: string };
    await raw.query("update tasks set status = 'In review' where key = $1", [t.key]);
    if (title === "Abierto") openKey = t.key;
    else mergedKey = t.key;
  }
});
after(async () => {
  await closeDb();
  await raw.end();
});

test("PLA-192 #1: a pass that throws partway keeps the old ETag; the next pass stores the merge it missed", async () => {
  // Newest change first: the open PR (whose reviews fail), then the merged one after it.
  const gh = github([pr(2, openKey, false), pr(1, mergedKey, true)]);
  const p = await findProject(db, SLUG);
  await assert.rejects(pollGithubProject(db, p, deps(gh.fetch)), /GitHub 500/);
  assert.equal(await etagSaved(projectId), null, "no ETag kept from a list not wholly stored");
  assert.equal(await status(mergedKey), "In review", "the merge after the failure was not reached");

  gh.heal();
  await pollGithubProject(db, p, deps(gh.fetch));
  assert.deepEqual(gh.sent, [null, null], "the second read asked for the whole list again");
  assert.equal(await status(mergedKey), "Merged", "the missed merge moved its ticket");
  assert.equal(await etagSaved(projectId), ETAG, "a complete pass keeps the list's ETag");
});

test("PLA-192 #2: after a complete pass the next read sends the ETag and an unchanged list costs nothing", async () => {
  const gh = github([pr(2, openKey, false), pr(1, mergedKey, true)]);
  gh.heal();
  const s = await pollGithubProject(db, await findProject(db, SLUG), deps(gh.fetch));
  assert.deepEqual(gh.sent, [ETAG]);
  assert.equal(s.prs ?? 0, 0, "304: no PR is read again");
});
