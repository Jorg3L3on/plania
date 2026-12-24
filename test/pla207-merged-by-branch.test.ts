// PLA-207: a project with no deploy service releases by branch. Its merged steps wait for the owner's Publicar (or, with
// no publish step, for the release rule), never for a deploy: the watchdog no longer asks the owner to «connect the
// service that publishes». Steps that wrong card already pulled into Needs owner go back to Merged and are released.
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
const { projectEtapas } = await import("../src/api/etapa.js");
const { sweepTurns, resetTurnWatchForTests } = await import("../src/jobs/turns.js");
const { releaseMerged, WITHDRAWN_DEPLOY_CARD } = await import("../src/jobs/github.js");

const A = { actor: { agent: "test-agent", session_id: "s-207" } };
const ON = { PLANIA_JOBS: "1" } as NodeJS.ProcessEnv;
const MIN = 60_000;
const REPO = "Jorg3L3on/micasa";
let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
let pid = "";
let prNo = 100;

const settings = (patch: Record<string, unknown>) =>
  raw.query(`update projects set settings = (settings - 'vercel' - 'release' - 'release_on') || $2::jsonb where id = $1`, [pid, JSON.stringify(patch)]);
const PUBLISH = { github: { repo: REPO }, release: { from: "sandbox", into: "main", env: "prod", mode: "merge" } };
const TRUNK = { github: { repo: REPO } };

// A step whose PR merged (merge commit c × 40) into the integration branch `minutesAgo` minutes ago.
async function mergedStep(title: string, c: string, minutesAgo: number): Promise<string> {
  const { key } = (await writes.createTask(db, { project: "micasa", title, scope: "s", checks: ["c"], status: "Ready" } as never, A)) as { key: string };
  const n = ++prNo;
  await raw.query(
    `insert into pull_requests (project_id, repo, number, url, title, task_id, state, merged_at, merge_sha, base_branch)
     select $1, $2, $3, $4, $5, id, 'merged', now() - interval '${minutesAgo} minutes', $6, 'sandbox' from tasks where key = $5`,
    [pid, REPO, n, `https://github.com/${REPO}/pull/${n}`, key, c.repeat(40)],
  );
  await raw.query(`update tasks set status = 'Merged', pr_url = $2, status_changed_at = now() - interval '${minutesAgo} minutes' where key = $1`, [key, `https://github.com/${REPO}/pull/${n}`]);
  return key;
}
const turnOfKey = async (key: string, now = new Date()) => (await projectEtapas(db, await findProject(db, "micasa"), now)).byTicket.get(key)!.turn;
const status = async (key: string) => (await raw.query(`select status from tasks where key = $1`, [key])).rows[0].status as string;
const openQuestions = async (key: string) => (await raw.query(`select q.question from questions q join tasks t on t.id = q.task_id where t.key = $1 and q.answered_at is null`, [key])).rows.map((r) => r.question as string);
async function sweepFor(minutes: number) {
  const t0 = Date.now();
  for (let m = 0; m <= minutes; m += 3) await sweepTurns(db, new Date(t0 + m * MIN), ON);
}

before(async () => {
  raw = await resetTestDb();
  ({ db, close: closeDb } = makeDb());
  await raw.query(`update projects set runs_paused = true`);
  pid = (await raw.query(`update projects set runs_paused = false where slug = 'micasa' returning id`)).rows[0].id;
});

beforeEach(async () => {
  resetTurnWatchForTests();
  await raw.query(`delete from questions`);
  await raw.query(`delete from env_states where project_id = $1`, [pid]);
  await raw.query(`delete from poll_state where project_id = $1 and source = 'deploy'`, [pid]);
  await raw.query(`delete from branches where project_id = $1 and name = 'main'`, [pid]);
  await raw.query(`update tasks set status = 'Won''t do' where project_id = $1 and kind = 'ticket'`, [pid]);
});

after(async () => {
  await closeDb?.();
  await raw?.end();
});

test("a merged step of a project that publishes by branch waits for the owner's Publicar, and the watchdog raises no card", async () => {
  await settings(PUBLISH);
  const key = await mergedStep("Paso integrado hace dos horas", "a", 120);
  assert.deepEqual(await turnOfKey(key), { turn: "owner", card: "publish", detail: null });
  await sweepFor(9);
  assert.deepEqual(await openQuestions(key), []);
  assert.equal(await status(key), "Merged");
});

test("with no publish step (trunk), a merged step waits for the release rule, not for a deploy", async () => {
  await settings(TRUNK);
  const key = await mergedStep("Paso en main", "b", 10);
  const t = await turnOfKey(key);
  assert.equal(t?.turn, "outside");
  assert.equal(t?.turn === "outside" && t.on, "close");
  // Past the wait the card says it waits on something outside, never «conecta … Despliegue».
  await raw.query(`update tasks set status_changed_at = now() - interval '3 hours' where key = $1`, [key]);
  await sweepFor(6);
  const asked = await openQuestions(key);
  assert.equal(asked.length, 1);
  assert.ok(!asked[0]!.includes("Despliegue"), asked[0]!);
});

// PLA-393: on a trunk project the merge itself deploys. One with an integration branch waits for Publicar first
// (test/pla393-merged-waits-publish.test.ts).
test("a trunk project whose release env runs a deploy still waits for it, and still says no deploy was seen", async () => {
  await settings(TRUNK);
  await raw.query(`insert into env_states (project_id, env, commit, by) values ($1, 'prod', $2, '{"agent":"t","session_id":"s"}')`, [pid, "f".repeat(40)]);
  const key = await mergedStep("Paso que espera el despliegue", "c", 10);
  const t = await turnOfKey(key);
  assert.equal(t?.turn === "outside" && t.on, "deploy");
  await raw.query(`update tasks set status_changed_at = now() - interval '3 hours' where key = $1`, [key]);
  await sweepFor(6);
  const asked = await openQuestions(key);
  assert.equal(asked.length, 1);
  assert.ok(asked[0]!.includes("ningún despliegue"), asked[0]!);
});

test("steps a wrong «no deploy» card left in Needs owner go back to Merged and are released once the branch has them", async () => {
  await settings(PUBLISH);
  const wrong = await mergedStep("Publicado, con la tarjeta equivocada", "d", 300);
  const mixed = await mergedStep("Con otra pregunta del dueño", "e", 300);
  const notYet = await mergedStep("Aún no publicado", "9", 300);
  for (const k of [wrong, mixed, notYet]) await ask(db, { project: "micasa", key: k, question: "Nadie mueve…: espera publicarse y Plania no ve ningún despliegue", human_only: true }, { actor: SYSTEM_ACTOR, tool: "turn.watchdog" });
  await ask(db, { project: "micasa", key: mixed, question: "¿Lo dejo así?" }, A);
  for (const k of [wrong, mixed, notYet]) assert.equal(await status(k), "Needs owner");

  // Publicar landed the first two on main; the third merge is not there.
  await raw.query(`insert into branches (project_id, name, head_sha) values ($1, 'main', $2)`, [pid, "d".repeat(40)]);
  const p = await findProject(db, "micasa");
  const contains = async (merge: string) => merge.startsWith("d") || merge.startsWith("e");
  await releaseMerged(db, p, contains);

  assert.equal(await status(wrong), "Released");
  assert.deepEqual(await openQuestions(wrong), []);
  const answered = (await raw.query(`select q.answer from questions q join tasks t on t.id = q.task_id where t.key = $1`, [wrong])).rows[0].answer;
  assert.equal(answered, WITHDRAWN_DEPLOY_CARD);
  // A person's question keeps the step with the owner.
  assert.equal(await status(mixed), "Needs owner");
  assert.equal((await openQuestions(mixed)).length, 2);
  // Withdrawn but not on main yet: back to Merged, where it waits for Publicar.
  assert.equal(await status(notYet), "Merged");
  assert.deepEqual(await turnOfKey(notYet), { turn: "owner", card: "publish", detail: null });
});
