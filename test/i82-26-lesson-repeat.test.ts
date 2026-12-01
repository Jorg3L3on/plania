// PLA-I82-26 (guided test 4): the owner approved «toma la captura en una pantalla que exista» after El Probador refused
// a sample page that answered 404; a later run of the same seat repeated it. The approved lesson rides in the seat's
// run prompt, and El Probador refusing the same mistake again reports it on the lesson and in the note to the seat.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { makeDb } = await import("../src/db/client.js");
const { agents, lessonRepeats } = await import("../src/db/schema.js");
const { lessonBlock, lessonsForRun } = await import("../src/runner/lessons.js");
const { lessonsBrokenBy, mistakeSignature, repeatsOf } = await import("../src/runner/lesson-watch.js");
const { PROBADOR_WORDS } = await import("../src/captures/probador.js");
const { say } = await import("../src/words.js");

let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
let projectId: string;
let seat: string;
let lessonId: string;
const LESSON = "Toma la captura en una pantalla que exista.";

before(async () => {
  raw = await resetTestDb();
  projectId = (await raw.query("insert into projects (slug, title, key_prefix) values ('tienda','Tienda','TND') returning id")).rows[0].id;
  seat = (await raw.query("insert into agents (slug, name, role, kind, project_id) values ('taller-tienda','Taller','taller','bot',$1) returning id", [projectId])).rows[0].id;
  // El Probador refused TND-1 for a page that answered 404; the owner's correction became a lesson, approved.
  await raw.query(
    "insert into events (project_id, task_key, type, actor, payload, created_at) values ($1, 'TND-1', 'probador.returned', '{\"agent\":\"plania\"}', $2, now() - interval '2 hours')",
    [projectId, JSON.stringify({ error: "No salió ninguna foto de la entrega: /panel/novias respondió 404" })],
  );
  lessonId = (
    await raw.query(
      "insert into lessons (project_id, agent_id, scope, role, text, state, proposed_by, task_key, approved_at, created_at) values ($1, $2, 'agent', 'taller', $3, 'active', 'reflector', 'TND-1', now() - interval '1 hour', now() - interval '1 hour') returning id",
      [projectId, seat, LESSON],
    )
  ).rows[0].id;
  const made = makeDb();
  db = made.db;
  closeDb = made.close;
});
after(async () => {
  await closeDb?.();
  await raw?.end();
});

test("the approved lesson rides in the seat's run prompt", async () => {
  const [a] = await db.select().from(agents).where(eq(agents.id, seat));
  const carried = await lessonsForRun(db, a!);
  assert.deepEqual(carried.map((l) => l.text), [LESSON]);
  assert.match(lessonBlock(carried)!, /Lessons the owner approved for you[\s\S]*- Toma la captura en una pantalla que exista\./);
});

test("the same page answering 404 again is reported on the lesson and named in the note; another mistake is not", async () => {
  assert.equal(mistakeSignature("No salió ninguna foto: /panel/novias respondió 404"), "404 /panel/novias");
  assert.equal(mistakeSignature("x /panel/novias/0b5f3c1e-1111-2222-3333-444455556666 respondió 404"), "404 /panel/novias/:id");

  const other = await lessonsBrokenBy(db, { id: projectId }, seat, { key: "TND-4" }, "La copia no respondió en 30 s");
  assert.deepEqual(other, []);

  const broken = await lessonsBrokenBy(db, { id: projectId }, seat, { key: "TND-4" }, "No salió ninguna foto de la entrega: /panel/novias respondió 404");
  assert.deepEqual(broken, [{ id: lessonId, text: LESSON }]);
  const view = (await repeatsOf(db, [lessonId])).get(lessonId)!;
  assert.equal(view.suggested.length, 1, "a repeat the owner confirms on the lesson's page");
  assert.equal(view.suggested[0]!.task_key, "TND-4");
  assert.equal(view.confirmed, 0);
  const note = say(PROBADOR_WORDS, "es").againstLesson(`«${LESSON}»`);
  assert.match(note, /mismo error que dejó una lección aprobada por el dueño: «Toma la captura/);

  // A seat with no such lesson, or no seat, reports nothing.
  assert.deepEqual(await lessonsBrokenBy(db, { id: projectId }, null, { key: "TND-5" }, "/panel/novias respondió 404"), []);
  assert.equal((await db.select().from(lessonRepeats)).length, 1);
});
