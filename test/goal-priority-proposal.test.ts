// ADR 0025, protocol 2.41: a PO proposes another level for one of its project's goals (propose kind priority). Te toca
// shows Sí / No; Sí sets the level as the owner's screen does, No changes nothing, and neither makes a ticket.
// Throwaway DB, fake values only.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type pg from "pg";
import { resetTestDb, useOwnerCode, useTestEnv } from "./helpers.js";

useTestEnv();
await useOwnerCode();
const { makeDb } = await import("../src/db/client.js");
const { app } = await import("../src/app.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth/session.js");
const { seedOrg } = await import("../scripts/seed-org.js");
const { propose } = await import("../src/mcp/proposals.js");
const { setGoal } = await import("../src/mcp/goals.js");
const { webCtx } = await import("../src/mcp/tx.js");
const { postMessage, projectThread } = await import("../src/runner/threads.js");
const { ToolError } = await import("../src/mcp/errors.js");

type Json = Record<string, any>;
let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
const owner = () => ({ Cookie: `${SESSION_COOKIE}=${createSession()}`, "Content-Type": "application/json" });
let po = "";
const decisions = async (): Promise<Json[]> => {
  const res = await app.request("/api/company", { headers: owner() });
  assert.equal(res.status, 200);
  return ((await res.json()) as Json).decisions;
};
const act = (id: string, body: unknown) => app.request(`/api/company/decisions/${encodeURIComponent(id)}`, { method: "POST", headers: owner(), body: JSON.stringify(body) });
const level = async (id: string) => (await raw.query(`select priority from goals where id = $1`, [id])).rows[0].priority as string;
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    if (e instanceof ToolError) return `${e.code}:${String((e.detail as Json).field ?? "")}`;
    throw e;
  }
};

let pagos: string;
let precios: string;
let otro: string;

before(async () => {
  raw = await resetTestDb();
  ({ db, close: closeDb } = makeDb());
  await seedOrg(db);
  po = (await raw.query(`select a.slug from agents a join projects p on p.id = a.project_id where p.slug = 'workia' and a.role_template = 'product-owner'`)).rows[0].slug;
  pagos = (await setGoal(db, { project: "workia", title: "Configurar pasarela de pagos", why: "Mercado Pago, tarjeta y OXXO" }, webCtx)).id;
  precios = (await setGoal(db, { project: "workia", title: "Configurar precios", why: "Dependen de las comisiones" }, webCtx)).id;
  otro = (await setGoal(db, { project: "filmia", title: "Meta de otro proyecto" }, webCtx)).id;
});

after(async () => {
  await closeDb?.();
  await raw?.end();
});

const ask = (over: Json = {}) =>
  propose(db, { project: "workia", kind: "priority", title: "Subir la pasarela de pagos a Urgente", goal_id: pagos, level: "urgent", reason: "Los tipos de pago fijan las comisiones, y de ellas salen los precios.", ...over } as never, { actor: { agent: po, session_id: "s-po-workia" } } as never);

test("the PO's level proposal is checked: its own active goal, a new level, a reason, one open per goal", async () => {
  assert.equal(await code(ask({ goal_id: otro })), "GOAL_NOT_FOUND:goal_id", "another project's goal");
  assert.equal(await code(ask({ goal_id: "nope" })), "GOAL_NOT_FOUND:goal_id");
  assert.equal(await code(ask({ level: "normal" })), "INVALID_GOAL:priority", "already that level");
  assert.equal(await code(ask({ level: "high" })), "INVALID_GOAL:priority");
  assert.equal(await code(ask({ reason: " " })), "INVALID_FILTER:reason");
  const out = (await ask()) as Json;
  assert.deepEqual(out.proposal.goal, { id: pagos, title: "Configurar pasarela de pagos", from: "normal", to: "urgent" });
  assert.match(out.message.body, /1\. Sí, márcala Urgente\n2\. No, déjala Normal\nPasa de Normal a Urgente\.\nPor qué: Los tipos de pago/);
  assert.equal(await code(ask()), "INVALID_FILTER:goal_id", "one open per goal");
  assert.equal(await level(pagos), "normal", "proposing changes nothing");
});

test("Te toca shows it as Sí / No with the reason; Sí sets the level, makes no ticket and leaves no order row", async () => {
  const d = (await decisions()).find((x) => x.project === "workia" && x.title === "Subir la pasarela de pagos a Urgente")!;
  assert.ok(d, "the proposal is in Te toca");
  assert.equal(d.kind, "proposal");
  assert.deepEqual(d.actions, ["elegir"]);
  assert.deepEqual(d.options.map((o: Json) => [o.n, o.label, o.recommended]), [
    [1, "Sí, márcala Urgente", true],
    [2, "No, déjala Normal", false],
  ]);
  assert.equal(d.recommended_reason, "Los tipos de pago fijan las comisiones, y de ellas salen los precios.");
  const tickets = Number((await raw.query(`select count(*) from tasks`)).rows[0].count);
  assert.equal((await act(d.id, { action: "responder", text: "otra cosa" })).status, 400, "only Sí or No");
  const res = await act(d.id, { action: "elegir", option: 1 });
  assert.equal(res.status, 200, await res.clone().text());
  assert.equal(await level(pagos), "urgent");
  assert.equal(Number((await raw.query(`select count(*) from tasks`)).rows[0].count), tickets, "no ticket");
  assert.equal((await act(d.id, { action: "elegir", option: 1 })).status, 409, "answered once");
  const state = (await raw.query(`select action_state from thread_messages where id = $1`, [d.id.slice(2)])).rows[0].action_state;
  assert.deepEqual([state.action, state.result.applied, state.result.level], ["elegir", true, "urgent"]);
  const card = ((await (await app.request("/api/company", { headers: owner() })).json()) as Json).projects.find((p: Json) => p.slug === "workia");
  assert.equal(card.orders.some((o: Json) => o.id === d.id), false, "an applied level is not an order");
  // The goal now leads the project: Urgente before Normal.
  const goals = ((await (await app.request("/api/goals?project=workia", { headers: owner() })).json()) as Json).goals;
  assert.deepEqual(goals.map((g: Json) => g.id), [pagos, precios]);
});

test("No changes nothing; a goal gone by the time of Sí is refused and the proposal stays open", async () => {
  await ask({ goal_id: precios, level: "important", title: "Subir precios a Importante", reason: "La tienda abre con ellos." });
  let d = (await decisions()).find((x) => x.title === "Subir precios a Importante")!;
  const declined = async () => Number((await raw.query(`select count(*) from events where type = 'proposal.declined'`)).rows[0].count);
  assert.equal((await act(d.id, { action: "elegir", option: 2 })).status, 200);
  assert.equal(await level(precios), "normal");
  assert.equal(await declined(), 1, "the screen hears about a No too");
  await ask({ goal_id: precios, level: "urgent", title: "Precios urgentes", reason: "Cambió la fecha de apertura." });
  d = (await decisions()).find((x) => x.title === "Precios urgentes")!;
  await raw.query(`update thread_messages set proposal = jsonb_set(proposal, '{goal,id}', '"00000000-0000-0000-0000-000000000000"') where id = $1`, [d.id.slice(2)]);
  const res = await act(d.id, { action: "elegir", option: 1 });
  assert.equal(res.status, 404);
  assert.equal(((await res.json()) as Json).error, "GOAL_NOT_FOUND");
  assert.equal((await raw.query(`select action_state from thread_messages where id = $1`, [d.id.slice(2)])).rows[0].action_state, null, "still open");
  assert.equal((await act(d.id, { action: "elegir", option: 2 })).status, 200, "No closes it");
});

test("an unanswered level proposal stays in Te toca however much the team writes after it, and its answer frees the goal", async () => {
  const title = "Pasarela otra vez Normal";
  const back = () => ask({ level: "normal", title, reason: "Ya no bloquea los precios." });
  await back();
  const [p] = (await raw.query(`select * from projects where slug = 'workia'`)).rows;
  const ref = { thread: await projectThread(db, p.id), project: p };
  for (let i = 0; i < 45; i++) await postMessage(db, ref as never, { author: { agent: po, role: "product-owner" }, body: `Avance ${i}.` }, { actor: { agent: po, session_id: "s-po-workia" } });
  const found = async () => (await decisions()).filter((x) => x.title === title);
  const [d, ...twice] = await found();
  assert.ok(d, "still in Te toca past the newest 40 messages");
  assert.equal(twice.length, 0, "once");
  assert.deepEqual(d.actions, ["elegir"]);
  assert.equal(await code(back()), "INVALID_FILTER:goal_id", "it still waits, so no second one");
  assert.equal((await act(d.id, { action: "elegir", option: 2 })).status, 200);
  assert.equal((await found())[0]?.state?.action, "elegir", "the answered card stays a day, as any other");
  assert.equal(await code(back()), "ok", "answered, so the goal takes a new one");
  assert.equal((await found()).length, 2);
});

test("the MCP tool takes kind priority; the protocol and the PO's kit say the level is the owner's", async () => {
  const { protocolText, PROTOCOL_VERSION } = await import("../src/mcp/protocol.js");
  assert.equal(PROTOCOL_VERSION, "2.43");
  assert.match(protocolText(), /another level for one of its goals: propose/);
  const { readFileSync } = await import("node:fs");
  const kit = readFileSync(new URL("../kit/roles/product-owner.md", import.meta.url), "utf8");
  assert.match(kit, /`propose` kind `priority`/);
  const src = readFileSync(new URL("../src/mcp/proposals.ts", import.meta.url), "utf8");
  assert.match(src, /kind: z\.enum\(\["choice", "plan", "priority"\]\)/);
});
