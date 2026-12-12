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

// ---- PLA-I104-2: QA returns count as lesson repeats

const lessonsMod = await import("../src/runner/lessons.js");
const watch = await import("../src/runner/lesson-watch.js");
const { feedbackEvents } = await import("../src/db/schema.js");
const { eq } = await import("drizzle-orm");

async function seatWithLesson(): Promise<{ seat: string; qa: string; lesson: string; key: string }> {
  await raw.query(`delete from lesson_repeats; delete from lessons; delete from feedback_events; delete from agent_runs; delete from events; delete from tasks; delete from agents where project_id = '${pid}'`);
  const seat = (await raw.query(`insert into agents (slug, name, role, kind, capabilities, project_id, role_template, adapter) values ('taller-tienda', 'Taller', 'taller', 'bot', '{engineering}', $1, 'taller', 'claude_code') returning id`, [pid])).rows[0].id;
  const qa = (await raw.query(`insert into agents (slug, name, role, kind, capabilities, project_id, role_template, adapter) values ('qa-tienda', 'QA', 'qa', 'bot', '{engineering}', $1, 'qa', 'claude_code') returning id`, [pid])).rows[0].id;
  const key = "TND-07";
  await raw.query(`insert into tasks (project_id, key, kind, title, status) values ($1, $2, 'ticket', 'Envío gratis', 'In review')`, [pid, key]);
  const lesson = (await raw.query(`insert into lessons (project_id, agent_id, scope, role, text, state, proposed_by, approved_at) values ($1, $2, 'agent', 'taller', 'Los precios llevan dos decimales y el signo $.', 'active', 'reflector', now()) returning id`, [pid, seat])).rows[0].id;
  // The seat's run did the step; QA's own run came after and is never the corrected seat.
  await raw.query(`insert into agent_runs (agent_id, project_id, task_key, role, status, queued_at, started_at, ended_at) values ($1, $2, $3, 'taller', 'ok', now() - interval '2 hours', now() - interval '2 hours', now() - interval '100 minutes')`, [seat, pid, key]);
  await raw.query(`insert into agent_runs (agent_id, project_id, task_key, role, status, queued_at, started_at, ended_at) values ($1, $2, $3, 'qa', 'ok', now() - interval '1 hour', now() - interval '1 hour', now() - interval '50 minutes')`, [qa, pid, key]);
  return { seat, qa, lesson, key };
}
const qaReturned = (key: string, notes: string | null) =>
  raw.query(`insert into events (project_id, task_key, type, actor, payload) values ($1, $2, 'qa.returned', $3, $4)`, [pid, key, JSON.stringify({ agent: "plania", session_id: "qa" }), JSON.stringify({ lane_id: "x", attempt: 1, ...(notes ? { notes } : {}) })]);

test("I104-2 #1: a QA send-back is captured once as a qa correction for the seat that did the step", async () => {
  const { seat, key } = await seatWithLesson();
  await qaReturned(key, "- El resumen muestra 99.9, sin el signo ni dos decimales.");
  assert.equal(await lessonsMod.captureFeedback(_db, new Date()), 1);
  // A second read finds nothing new.
  assert.equal(await lessonsMod.captureFeedback(_db, new Date()), 0);
  const rows = (await raw.query(`select kind, words, agent_id, status, task_key from feedback_events`)).rows;
  assert.equal(rows.length, 1);
  assert.deepEqual({ kind: rows[0].kind, agent: rows[0].agent_id, status: rows[0].status, key: rows[0].task_key }, { kind: "qa", agent: seat, status: "queued", key });
  assert.match(rows[0].words, /99\.9/);
  // A send-back written before this change carries no findings: read once, nothing to learn.
  await qaReturned(key, null);
  assert.equal(await lessonsMod.captureFeedback(_db, new Date()), 0);
  assert.equal((await raw.query(`select count(*)::int as n from feedback_events where status = 'skipped'`)).rows[0].n, 1);
  // The migration's wider kind check still refuses anything else.
  await assert.rejects(raw.query(`insert into feedback_events (project_id, kind, words) values ($1, 'ci', 'x')`, [pid]));
  // The reflector is told these are QA's findings, not the owner's words.
  const prompt = lessonsMod.reflectPrompt({ seat: "Taller", role: "taller", delivery: { key, title: "Envío gratis" }, words: "x", kind: "qa", lessons: [] });
  assert.match(prompt, /QA sent the delivery back/);
  assert.doesNotMatch(prompt, /The owner /);
});

test("I104-2 #2: a qa correction never activates or creates a lesson without the owner", async () => {
  const { lesson, key } = await seatWithLesson();
  await qaReturned(key, "- El resumen muestra 99.9.");
  await lessonsMod.captureFeedback(_db, new Date());
  const [fb] = await _db.select().from(feedbackEvents).where(eq(feedbackEvents.kind, "qa"));
  // Whatever the reflector answers, a QA send-back proposes no lesson.
  assert.equal(await lessonsMod.applyVerdict(_db, fb!, { verdict: "new", lesson: "Siempre usa formatoPrecio en el resumen.", why: "x" }), null);
  assert.equal((await raw.query(`select count(*)::int as n from lessons`)).rows[0].n, 1);
  assert.equal((await raw.query(`select state from lessons where id = $1`, [lesson])).rows[0].state, "active");
  // «repeats» on an active lesson is only a suggestion: it does not count, and the lesson is not flagged.
  await raw.query(`update feedback_events set status = 'queued'`);
  const out = await lessonsMod.reflectQueued(_db, async (i) => {
    assert.equal(i.kind, "qa");
    return { verdict: "repeats", lesson_id: lesson, why: "same rule" };
  });
  assert.deepEqual(out, { done: 1, failed: 0 });
  let view = (await watch.repeatsOf(_db, [lesson])).get(lesson)!;
  assert.equal(view.confirmed, 0);
  assert.equal(view.flagged, false);
  assert.equal(view.suggested.length, 1);
  assert.equal(view.suggested[0]!.source, "qa");
  // An agent cannot confirm it; the owner can, and only then it counts, marked as QA's.
  await assert.rejects(watch.confirmRepeat(_db, view.suggested[0]!.id, true, { owner: false }), (e: Error & { code?: string }) => e.code === "LESSON_OWNER_ONLY");
  await watch.markRepeat(_db, lesson, { owner: true }, { task_key: key, words: "Otra vez el precio sin decimales." });
  await watch.confirmRepeat(_db, view.suggested[0]!.id, true, { owner: true });
  view = (await watch.repeatsOf(_db, [lesson])).get(lesson)!;
  assert.equal(view.confirmed, 2);
  assert.equal(view.flagged, true);
  assert.deepEqual(view.past.map((r) => r.source).sort(), ["owner", "qa"]);
  // The page's read names the delivery by its title and the agent's history tells QA's repeat apart.
  const read = await call("GET", "/api/company/projects/tienda/team/taller-tienda/lessons");
  assert.equal(read.status, 200);
  const past = read.json.lessons[0].repeats.past as { source: string; task_title: string | null }[];
  assert.equal(past.find((r) => r.source === "qa")!.task_title, "Envío gratis");
  assert.ok((read.json.history as { kind: string }[]).some((h) => h.kind === "lesson_repeat_qa"));
});
