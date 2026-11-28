// PLA-184: goal progress is Done over the work still meant to happen. A Won't do ticket, and every ticket of a
// Won't do initiative (even a Done one), count in neither done nor the total; a sub-goal's work rolls up.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { makeDb } = await import("../src/db/client.js");
const { listGoals } = await import("../src/mcp/goals.js");

let raw: import("pg").Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;

before(async () => {
  raw = await resetTestDb();
  const opened = makeDb();
  db = opened.db;
  closeDb = opened.close;
});
after(async () => {
  await closeDb?.();
  await raw?.end();
});

test("PLA-184: dropped work counts nowhere in a goal's progress, a sub-goal's work rolls up", async () => {
  const q = (text: string, values: unknown[] = []) => raw.query<{ id: string }>(text, values);
  const project = (await q("select id from projects limit 1")).rows[0]!.id;
  const meta = (await q("insert into goals (title, why, position) values ('Primera entrega', 'Que alguien pague', 0) returning id")).rows[0]!.id;
  const sub = (await q("insert into goals (title, project_id, parent_id) values ('Sub', $1, $2) returning id", [project, meta])).rows[0]!.id;
  const ini = async (key: string, status: string, goal: string) =>
    (await q("insert into tasks (project_id, kind, key, title, status, goal_id) values ($1, 'initiative', $2, $2, $3, $4) returning id", [project, key, status, goal])).rows[0]!.id;
  const ticket = (key: string, status: string, parent: string) => q("insert into tasks (project_id, kind, key, title, status, parent_id) values ($1, 'ticket', $2, $2, $3, $4)", [project, key, status, parent]);

  const hecha = await ini("SEG-I1", "Done", meta);
  const activa = await ini("SEG-I2", "Active", meta);
  const descartada = await ini("SEG-I6", "Won't do", meta);
  const deSub = await ini("SEG-I7", "Active", sub);
  await ticket("SEG-I1-1", "Done", hecha);
  await ticket("SEG-I1-2", "Done", hecha);
  await ticket("SEG-I2-1", "Done", activa);
  await ticket("SEG-I2-2", "Ready", activa);
  await ticket("SEG-I7-1", "In progress", deSub);
  await ticket("SEG-I2-3", "Won't do", activa);
  await ticket("SEG-I6-1", "Ready", descartada);
  await ticket("SEG-I6-2", "Done", descartada);

  const { goals } = await listGoals(db);
  const g = goals.find((x) => x.id === meta)!;
  // 3 Done of 5 tickets, sub-goal included; the three dropped ones are in neither.
  assert.deepEqual(g.progress, { done: 3, total: 5 });
});
