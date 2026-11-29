// PLA-187: shipped work stops waiting as if it were queued.
// 1. A Ready or Backlog step whose linked PR merged after its last move follows the merge (Merged), and the screen
//    reads it as merged before the poller gets there; a merge from before that move (old work the step was reopened
//    from) moves nothing.
// 2. An In review phase with no PR of its own follows its initiative's merged PR.
// 3. A step a red check sent back from review returns to it once the same PR is green again (a re-run touches
//    neither the PR nor its head); a step sent back for another reason stays Ready.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { makeDb } = await import("../src/db/client.js");
const { createTask } = await import("../src/mcp/writes.js");
const { findProject } = await import("../src/mcp/queries.js");
const { pollGithubProject } = await import("../src/jobs/github.js");
const { etapaOf } = await import("../src/api/etapa.js");

const ctx = { actor: { agent: "t", session_id: "s-187", machine: "ci" } };
const SLUG = "tienda-cierre";
const REPO = "o/tienda";
const SHA = "1".repeat(40);
let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
let projectId = "";
let prNo = 100;

function github(routes: Record<string, unknown>) {
  return async (url: string) => {
    const path = url.replace("https://api.github.com", "");
    const hit = Object.entries(routes).find(([prefix]) => path.startsWith(prefix));
    return { status: hit ? 200 : 404, headers: { get: () => null }, json: async () => (hit ? hit[1] : {}) };
  };
}
const deps = (fetch: unknown) => ({ fetch: fetch as never, env: { GITHUB_TOKEN: "ghp_test" }, tokenFile: () => ({ token: null }), fallback: false });
const status = async (key: string) => (await raw.query("select status from tasks where key = $1", [key])).rows[0].status as string;
const idOf = async (key: string) => (await raw.query("select id from tasks where key = $1", [key])).rows[0].id as string;
const poll = async (routes: Record<string, unknown> = { [`/repos/${REPO}/pulls?`]: [], [`/repos/${REPO}/branches`]: [] }) =>
  pollGithubProject(db, await findProject(db, SLUG), deps(github(routes)));

async function ticket(title: string, st: string, extra: Record<string, unknown> = {}): Promise<string> {
  const t = (await createTask(db, { project: SLUG, title, scope: "s", checks: ["c"], status: "Ready", ...extra } as never, ctx)) as { key: string };
  await raw.query("update tasks set status = $2, status_changed_at = now() - interval '2 hours' where key = $1", [t.key, st]);
  return t.key;
}
/** A PR stored as merged, linked to taskId (or only sharing its url), merged `ago` before now. */
async function mergedPr(taskId: string | null, ago: string, url?: string): Promise<string> {
  const n = prNo++;
  const u = url ?? `https://github.com/${REPO}/pull/${n}`;
  await raw.query(
    `insert into pull_requests (project_id, repo, number, url, title, task_id, state, head_branch, base_branch, merged_at, merge_sha, gh_updated_at)
     values ($1, $2, $3, $4, 'pr', $5, 'merged', $6, 'main', now() - $7::interval, 'abcdef1234567890abcdef1234567890abcdef12', now())`,
    [projectId, REPO, n, u, taskId, `jl/p-${n}`, ago],
  );
  return u;
}

before(async () => {
  raw = await resetTestDb();
  ({ db, close: closeDb } = makeDb());
  await raw.query("update projects set runs_paused = true");
  projectId = (await raw.query(`insert into projects (slug, title, key_prefix, settings, runs_paused) values ($1, $1, 'CIE', $2, true) returning id`, [SLUG, JSON.stringify({ github: { repo: REPO } })])).rows[0].id;
});
after(async () => {
  await closeDb();
  await raw.end();
});

describe("PLA-187 #1: a Ready or Backlog step whose PR merged after its last move", () => {
  test("follows the merge with no claim; a merge from before the move stays a drift", async () => {
    const ready = await ticket("Lista enviada", "Ready");
    const backlog = await ticket("En backlog", "Backlog");
    const reopened = await ticket("Reabierta", "Ready");
    await mergedPr(await idOf(ready), "10 minutes");
    await mergedPr(await idOf(backlog), "10 minutes");
    await mergedPr(await idOf(reopened), "5 hours");
    const s = await poll();
    assert.equal(await status(ready), "Merged");
    assert.equal(await status(backlog), "Merged");
    assert.equal(await status(reopened), "Ready", "old work the step was reopened from moves nothing");
    assert.equal(s.drift, 1, "the reopened one is still said");
    const note = (await raw.query(`select e.payload->>'text' as t from events e where e.task_id = $1 and e.type = 'note' order by e.id desc limit 1`, [await idOf(ready)])).rows[0]?.t;
    assert.match(note, /^PR #\d+ merged into main \(abcdef1\)$/);
  });

  test("En fila does not count it: the step reads as merged before the poller moves it", () => {
    const now = new Date();
    const base = { owner: { agent: "taller", role: "taller" }, lease: null, run: null, qa: { applies: false, lane: null }, waitsOn: [], held: null, blockedNote: null, postponed: false, delivery: null };
    const moved = new Date(now.getTime() - 3_600_000);
    const pr = (minsAgo: number) => ({ state: "merged", ci: "success", head: null, mergedAt: new Date(now.getTime() - minsAgo * 60_000) });
    assert.equal(etapaOf({ ...base, status: "Ready", statusChangedAt: moved, pr: pr(5) }, now)?.etapa, "integrado");
    assert.equal(etapaOf({ ...base, status: "Backlog", statusChangedAt: moved, pr: pr(5) }, now)?.etapa, "integrado");
    assert.equal(etapaOf({ ...base, status: "Ready", statusChangedAt: moved, pr: pr(120) }, now)?.etapa, "lista", "reopened after the merge: still queued");
    assert.equal(etapaOf({ ...base, status: "Ready", statusChangedAt: moved, pr: { state: "open", ci: null, head: null } }, now)?.etapa, "lista");
  });
});

describe("PLA-187 #2: phases under an initiative whose one PR merged", () => {
  test("an In review phase with no PR of its own follows it; a phase with its own PR does not", async () => {
    const ini = (await createTask(db, { project: SLUG, kind: "initiative", title: "Iniciativa", scope: "s" } as never, ctx)) as { key: string };
    const iniId = await idOf(ini.key);
    const a = await ticket("Fase uno", "In review", { parent_key: ini.key });
    const b = await ticket("Fase dos", "In review", { parent_key: ini.key });
    const own = await ticket("Fase propia", "In review", { parent_key: ini.key });
    await raw.query("update tasks set pr_url = $2 where key = $1", [own, `https://github.com/${REPO}/pull/999`]);
    await raw.query(
      `insert into pull_requests (project_id, repo, number, url, title, task_id, state, head_branch, base_branch, gh_updated_at)
       values ($1, $2, 999, $3, 'own', null, 'open', 'jl/own', 'main', now())`,
      [projectId, REPO, `https://github.com/${REPO}/pull/999`],
    );
    await mergedPr(iniId, "1 minute");
    await poll();
    assert.equal(await status(a), "Merged");
    assert.equal(await status(b), "Merged");
    assert.equal(await status(own), "In review", "its own PR is still open");
  });
});

describe("PLA-187 #3: a red check's bounce undoes itself once the PR is green again", () => {
  test("re-run green on the same head returns the step to In review; a step sent back otherwise stays Ready", async () => {
    const bounced = await ticket("Rebotada", "In review");
    const other = await ticket("Devuelta a mano", "Ready");
    const n1 = prNo++;
    const n2 = prNo++;
    const pr = (n: number, key: string, sha: string) => ({
      number: n,
      html_url: `https://github.com/${REPO}/pull/${n}`,
      title: "pr",
      state: "open",
      body: `Plania: ${key}\n`,
      merged_at: null,
      merge_commit_sha: null,
      updated_at: "2026-11-29T08:00:00Z",
      head: { sha, ref: `jl/b-${n}` },
      base: { ref: "main" },
    });
    const OTHER = "2".repeat(40);
    const c = `/repos/${REPO}/commits`;
    const run = (conclusion: string | null) => ({ total_count: 1, check_runs: [{ name: "tests (macos)", status: conclusion ? "completed" : "in_progress", conclusion, html_url: "https://ci.test/1", head_sha: SHA }] });
    const routes: Record<string, unknown> = {
      [`/repos/${REPO}/pulls?`]: [pr(n1, bounced, SHA), pr(n2, other, OTHER)],
      [`/repos/${REPO}/branches`]: [],
      [`/repos/${REPO}/pulls/`]: [],
      [`${c}/${SHA}/check-runs`]: run("failure"),
      [`${c}/${SHA}/status`]: { state: "pending", total_count: 0, statuses: [] },
      [`${c}/${OTHER}/check-runs`]: { ...run("failure"), check_runs: [{ ...run("failure").check_runs[0], head_sha: OTHER }] },
      [`${c}/${OTHER}/status`]: { state: "pending", total_count: 0, statuses: [] },
    };
    await poll(routes);
    assert.equal(await status(bounced), "Ready", "red sends it back from review");
    assert.equal(await status(other), "Ready");

    // The flaky job is re-run: queued, then green. Neither the PR's updated_at nor its head moves.
    routes[`${c}/${SHA}/check-runs`] = run(null);
    await poll(routes);
    assert.equal(await status(bounced), "Ready", "still running");
    routes[`${c}/${SHA}/check-runs`] = run("success");
    routes[`${c}/${OTHER}/check-runs`] = { ...run("success"), check_runs: [{ ...run("success").check_runs[0], head_sha: OTHER }] };
    await poll(routes);
    assert.equal(await status(bounced), "In review", "green again: back in review");
    assert.equal(await status(other), "Ready", "nothing a red check did, so nothing a green one undoes");
    const note = (await raw.query(`select e.payload->>'text' as t from events e where e.task_id = $1 and e.type = 'note' order by e.id desc limit 1`, [await idOf(bounced)])).rows[0]?.t;
    assert.equal(note, `CI green again on PR #${n1}; back in review`);
    const again = await poll(routes);
    assert.equal(again.ci, 0, "a green PR is not asked again");
  });
});
