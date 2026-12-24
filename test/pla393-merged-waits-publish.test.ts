// PLA-393: a project that ships from an integration branch and has a deploy host. Its merged steps wait for the owner's
// Publicar with no limit; the deploy wait starts once they are published. Seen on MIC-I21: an hour after the merge the
// watchdog asked «espera algo de fuera que no llega» on three finished steps, and Publicar stopped counting them.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { makeDb } = await import("../src/db/client.js");
const writes = await import("../src/mcp/writes.js");
const { ask } = await import("../src/mcp/questions.js");
const { SYSTEM_ACTOR } = await import("../src/mcp/tx.js");
const { findProject } = await import("../src/mcp/queries.js");
const { releasePlan } = await import("../src/mcp/release-plan.js");
const { projectEtapas } = await import("../src/api/etapa.js");
const { sweepTurns, resetTurnWatchForTests } = await import("../src/jobs/turns.js");
const { releaseMerged, WITHDRAWN_PUBLISH_CARD } = await import("../src/jobs/github.js");

const A = { actor: { agent: "test-agent", session_id: "s-393" } };
const ON = { PLANIA_JOBS: "1" } as NodeJS.ProcessEnv;
const MIN = 60_000;
const REPO = "Jorg3L3on/micasa";
const FROM = "1".repeat(40);
const INTO = "2".repeat(40);
let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
let pid = "";
let prNo = 390;

const project = () => findProject(db, "micasa");
const turnOfKey = async (key: string) => (await projectEtapas(db, await project(), new Date())).byTicket.get(key)!.turn;
const status = async (key: string) => (await raw.query(`select status from tasks where key = $1`, [key])).rows[0].status as string;
const openQuestions = async (key: string) => (await raw.query(`select q.question from questions q join tasks t on t.id = q.task_id where t.key = $1 and q.answered_at is null`, [key])).rows.map((r) => r.question as string);
const PUBLISH = { turn: "owner", card: "publish", detail: null };

// A step merged into `base` `minutesAgo` minutes ago. viaUrl: the PR row is the initiative's, the step has only its url.
async function mergedStep(title: string, c: string, minutesAgo: number, base = "sandbox", viaUrl = false): Promise<string> {
  const { key } = (await writes.createTask(db, { project: "micasa", title, scope: "s", checks: ["c"], status: "Ready" } as never, A)) as { key: string };
  const n = ++prNo;
  const url = `https://github.com/${REPO}/pull/${n}`;
  await raw.query(
    `insert into pull_requests (project_id, repo, number, url, title, task_id, state, merged_at, merge_sha, base_branch)
     select $1, $2, $3, $4, $5, case when $8 then null else id end, 'merged', now() - make_interval(mins => $9), $6, $7 from tasks where key = $5`,
    [pid, REPO, n, url, key, c.repeat(40), base, viaUrl, minutesAgo],
  );
  await raw.query(`update tasks set status = 'Merged', pr_url = $2, status_changed_at = now() - make_interval(mins => $3) where key = $1`, [key, url, minutesAgo]);
  return key;
}
// What the poller knows: both heads, when it read them, and the commits `sandbox` has ahead.
async function heads(fromAgo: number, intoAgo: number, commits: string[], ahead = commits.length) {
  for (const [name, sha, ago] of [["sandbox", FROM, fromAgo], ["main", INTO, intoAgo]] as const)
    await raw.query(`insert into branches (project_id, name, head_sha, head_at) values ($1, $2, $3, now() - make_interval(mins => $4)) on conflict (project_id, name) do update set head_sha = excluded.head_sha, head_at = excluded.head_at, deleted_at = null`, [pid, name, sha, ago]);
  const release = { key: `${FROM}...${INTO}`, from_head: FROM, into_head: INTO, ahead, status: ahead ? "ahead" : "identical", contains: ahead === 0, commits };
  await raw.query(`insert into poll_state (project_id, source, cursor) values ($1, 'github', $2) on conflict (project_id, source) do update set cursor = excluded.cursor`, [pid, JSON.stringify({ release })]);
}
const shipped = (keys: string[], minutesAgo: number) =>
  raw.query(`insert into events (project_id, type, actor, payload, created_at) values ($1, 'release.merged', '{"agent":"owner","session_id":"web"}', $2, now() - make_interval(mins => $3))`, [pid, JSON.stringify({ tickets: keys, merge_sha: "f".repeat(40) }), minutesAgo]);
// The card as the watchdog left it: its question, then its reason in the log.
async function card(key: string, reason: string) {
  await ask(db, { project: "micasa", key, question: "Nadie mueve…: espera algo de fuera que no llega", human_only: true }, { actor: SYSTEM_ACTOR, tool: "turn.watchdog" });
  await raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload) select project_id, id, key, 'turn.unhealed', '{"agent":"plania","session_id":"system"}', $2 from tasks where key = $1`, [key, JSON.stringify({ reason })]);
  assert.equal(await status(key), "Needs owner");
}
async function sweepFor(minutes: number) {
  const t0 = Date.now();
  for (let m = 0; m <= minutes; m += 3) await sweepTurns(db, new Date(t0 + m * MIN), ON);
}

before(async () => {
  raw = await resetTestDb();
  ({ db, close: closeDb } = makeDb());
  await raw.query(`update projects set runs_paused = true`);
  pid = (
    await raw.query(`update projects set runs_paused = false, settings = (settings - 'vercel' - 'release_on') || $1::jsonb where slug = 'micasa' returning id`, [
      JSON.stringify({ github: { repo: REPO }, release: { from: "sandbox", into: "main", env: "prod", mode: "merge" } }),
    ])
  ).rows[0].id;
});

beforeEach(async () => {
  resetTurnWatchForTests();
  await raw.query(`delete from questions`);
  await raw.query(`delete from poll_state where project_id = $1`, [pid]);
  await raw.query(`delete from branches where project_id = $1`, [pid]);
  await raw.query(`update tasks set status = 'Won''t do' where project_id = $1 and kind = 'ticket'`, [pid]);
  // Production runs a deploy the pollers saw: this project does not release by branch.
  await raw.query(`delete from env_states where project_id = $1`, [pid]);
  await raw.query(`insert into env_states (project_id, env, commit, by) values ($1, 'prod', $2, '{"agent":"t","session_id":"s"}')`, [pid, INTO]);
});

after(async () => {
  await closeDb?.();
  await raw?.end();
});

test("a step not published yet waits for Publicar however long ago it merged, and the watchdog raises no card", async () => {
  await heads(1, 5000, ["aaaaaaa"]);
  const known = await mergedStep("Integrado hace tres días", "a", 3 * 24 * 60, "sandbox", true);
  assert.deepEqual(await turnOfKey(known), PUBLISH);
  await sweepFor(9);
  assert.deepEqual(await openQuestions(known), []);
  assert.equal(await status(known), "Merged");
});

test("with nothing that says it was published, a step waits for Publicar: no compare, a head older than the merge, a cut list", async () => {
  const key = await mergedStep("Integrado hace dos horas", "b", 120);
  assert.deepEqual(await turnOfKey(key), PUBLISH, "no compare yet");
  await heads(180, 5000, ["ccccccc"]);
  assert.deepEqual(await turnOfKey(key), PUBLISH, "the head was read before this merge");
  await heads(1, 5000, ["ccccccc"], 80);
  assert.deepEqual(await turnOfKey(key), PUBLISH, "the list holds 1 of 80 commits");
});

test("once published, the deploy wait counts from the publish, and a late deploy still reaches the owner", async () => {
  const key = await mergedStep("Publicado hace diez minutos", "d", 600);
  await shipped([key], 10);
  const t = await turnOfKey(key);
  assert.equal(t?.turn === "outside" && t.on, "deploy");
  const left = Date.parse((t as { until: string }).until) - Date.now();
  assert.ok(left > 49 * MIN && left <= 50 * MIN, `${left / MIN} minutes left`);

  await raw.query(`update events set created_at = now() - interval '2 hours' where type = 'release.merged' and project_id = $1`, [pid]);
  await sweepFor(6);
  assert.equal((await openQuestions(key)).length, 1);
  await releaseMerged(db, await project(), async () => false);
  assert.equal((await openQuestions(key)).length, 1, "a card about a deploy that really is late stays");
});

test("a push by hand and a PR straight into main count as published too", async () => {
  const pushed = await mergedStep("Publicado a mano", "e", 600);
  const direct = await mergedStep("Directo a main", "9", 10, "main");
  await heads(20, 20, ["ccccccc"]);
  for (const k of [pushed, direct]) {
    const t = await turnOfKey(k);
    assert.equal(t?.turn === "outside" && t.on, "deploy", k);
  }
});

test("steps the late-deploy card pulled out before they were published go back to Merged, and Publicar counts them", async () => {
  await heads(1, 5000, ["3333333", "4444444", "5555555"]);
  const wrong = await mergedStep("Con la tarjeta equivocada", "3", 300);
  const mixed = await mergedStep("Con otra pregunta", "4", 300);
  const build = await mergedStep("Con la construcción rota", "5", 300);
  await card(wrong, "overdue");
  await card(mixed, "overdue");
  await card(build, "deploy_failed");
  await ask(db, { project: "micasa", key: mixed, question: "¿Lo dejo así?" }, A);
  assert.equal((await releasePlan(db, await project()))?.ship.reason, "nothing_to_ship");

  await releaseMerged(db, await project(), async () => false);

  assert.equal(await status(wrong), "Merged");
  assert.deepEqual(await openQuestions(wrong), []);
  assert.equal((await raw.query(`select q.answer from questions q join tasks t on t.id = q.task_id where t.key = $1`, [wrong])).rows[0].answer, WITHDRAWN_PUBLISH_CARD);
  assert.deepEqual(await turnOfKey(wrong), PUBLISH);
  assert.deepEqual((await releasePlan(db, await project()))?.tickets.map((t) => t.key), [wrong]);
  assert.equal(await status(mixed), "Needs owner", "a question of the team keeps the step with the owner");
  assert.equal((await openQuestions(mixed)).length, 2);
  assert.equal(await status(build), "Needs owner", "another card of the watchdog is not this one");
});
