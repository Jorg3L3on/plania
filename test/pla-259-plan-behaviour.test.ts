// PLA-259: El mundo starts from the screen. The PO records how the owner will know an order works (propose_behaviour)
// before its plan; the plan card shows it, editable; «Empezar» approves it on the plan's last step, so the verifier is
// wanted before the builder (rule scenarios-first). Throwaway DB, server-rendered card, fake names only.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type pg from "pg";
import { resetTestDb, useOwnerCode, useTestEnv } from "./helpers.js";

useTestEnv();
await useOwnerCode();
process.env.PLANIA_EVENT_WAKES = "1";
const { makeDb } = await import("../src/db/client.js");
const { app } = await import("../src/app.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth/session.js");
const { seedOrg } = await import("../scripts/seed-org.js");
const { ensureMember } = await import("../src/runner/team.js");
const { propose } = await import("../src/mcp/proposals.js");
const { proposeBehaviour, worldBlock } = await import("../src/world/records.js");
const { desired } = await import("../src/runner/loop/model.js");
const { loadLoopState } = await import("../src/runner/loop/state.js");

(globalThis as { React?: unknown }).React = React;
const pend = (await import(new URL("../ui/src/components/corriente/pendiente.tsx", import.meta.url).href)) as Record<string, any>;

type Json = Record<string, any>;
let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
let po = "";
let qa = "";
const jorge = () => ({ Cookie: `${SESSION_COOKIE}=${createSession()}`, "Content-Type": "application/json" });
const company = async (): Promise<Json> => (await (await app.request("/api/company", { headers: jorge() })).json()) as Json;
const post = (url: string, body: unknown = {}, method = "POST") => app.request(url, { method, headers: jorge(), body: JSON.stringify(body) });
const act = (id: string, body: unknown) => post(`/api/company/decisions/${encodeURIComponent(id)}`, body);
const PO = () => ({ actor: { agent: po, session_id: "s-po-workia" } });
const project = async () => (await raw.query(`select id, slug, settings from projects where slug = 'workia'`)).rows[0] as Json;
const plan = (order: string, steps = 1) => ({
  project: "workia",
  kind: "plan" as const,
  title: "Horario en la portada",
  order,
  understood: "una línea con el horario debajo del título",
  steps: Array.from({ length: steps }, (_, i) => ({ title: `Paso ${i + 1}`, done_when: "se lee el horario", work_type: "code" })),
  cost: { tickets: steps },
});
const ask = async (text: string) => ((await (await post("/api/company/projects/workia/ask", { text, now: false })).json()) as Json).key as string;
const noop = () => undefined;
const fakeActs = { refresh: noop, decisions: { decide: noop, withActed: (d: Json[]) => d, busy: null, errors: {}, prefill: {}, setPrefill: noop }, busy: null };
const render = (d: Json) =>
  renderToStaticMarkup(React.createElement(QueryClientProvider, { client: new QueryClient() }, React.createElement(MemoryRouter, null, React.createElement(pend.Pendiente, { d, p: null, acts: fakeActs, links: { entrega: () => "/e", publicar: () => "/pub", project: () => "/p" } }))));
const behavioursOf = async (key: string) => (await raw.query(`select b.text, b.state from behaviours b join tasks t on t.id = b.task_id where t.key = $1 order by b.created_at`, [key])).rows as { text: string; state: string }[];

before(async () => {
  raw = await resetTestDb();
  ({ db, close: closeDb } = makeDb());
  await seedOrg(db);
  await raw.query(`update projects set runs_paused = false where slug = 'workia'`);
  await raw.query(`update runner_settings set max_concurrent = 0`);
  const p = (await raw.query(`select id, slug, title from projects where slug = 'workia'`)).rows[0] as { id: string; slug: string; title: string };
  await ensureMember(db, p, "product-owner", { reportsTo: "ceo", note: "test" });
  await ensureMember(db, p, "qa", { reportsTo: "ceo", note: "test" });
  po = (await raw.query(`select slug from agents where project_id = $1 and role_template = 'product-owner'`, [p.id])).rows[0].slug;
  qa = (await raw.query(`select id from agents where project_id = $1 and role_template = 'qa'`, [p.id])).rows[0].id;
  assert.equal((await post("/api/company/projects/workia/options", { plan_approval: true }, "PUT")).status, 200);
});

after(async () => {
  await closeDb?.();
  await raw?.end();
});

test("PLA-259: without El mundo the plan card has no behaviours and the PO gets no world block", async () => {
  const order = await ask("Pon el horario en la portada");
  const p = await project();
  assert.equal(await worldBlock(db, { project: p as never, taskKey: order, role: "product-owner" }), null);
  const out = (await propose(db, plan(order), PO() as never)) as Json;
  const row = (await company()).decisions.find((d: Json) => d.id === `m-${out.message.id}`);
  assert.equal(row.plan.behaviours, undefined);
  assert.ok(!render(row).includes("data-plan-behaviours"));
});

test("PLA-259: with El mundo on, the PO is told to record the behaviour; the card shows it; Empezar approves it on the last step and QA goes first", async () => {
  await raw.query(`update projects set settings = settings || '{"world": {"on": true}}'::jsonb where slug = 'workia'`);
  const order = await ask("En la portada, debajo del título, agrega el horario");
  const p = await project();
  const block = await worldBlock(db, { project: p as never, taskKey: order, role: "product-owner" });
  assert.ok(block?.includes(`propose_behaviour {project: "workia", key: "${order}"`), String(block));
  assert.equal(await worldBlock(db, { project: p as never, taskKey: order, role: "taller" }), null, "only the PO is asked");

  await proposeBehaviour(db, { project: "workia", key: order, text: "Cuando abro la portada, veo el horario debajo del título." }, { actor: PO().actor } as never);
  assert.equal(await worldBlock(db, { project: p as never, taskKey: order, role: "product-owner" }), null, "asked once: it is recorded");
  const out = (await propose(db, plan(order, 2), PO() as never)) as Json;
  const row = (await company()).decisions.find((d: Json) => d.id === `m-${out.message.id}`);
  assert.equal(row.plan.behaviours.length, 1);
  assert.equal(row.plan.behaviours[0].text, "Cuando abro la portada, veo el horario debajo del título.");
  const html = render(row);
  for (const t of ["data-plan-behaviours", "Así sabrás que funciona", "Cuando abro la portada, veo el horario debajo del título.", "Plania lo comprueba sola"]) assert.ok(html.includes(t), t);

  const go = await act(row.id, { action: "empezar", behaviours: [{ id: row.plan.behaviours[0].id, text: "Cuando abro la portada, veo «Abierto de 10 a 7» debajo del título." }] });
  assert.equal(go.status, 200, await go.clone().text());
  const created = ((await go.json()) as Json).state.result.created as string[];
  assert.equal(created.length, 2);
  assert.deepEqual(await behavioursOf(order), [], "nothing stays on the order");
  assert.deepEqual(await behavioursOf(created[0]!), []);
  assert.deepEqual(await behavioursOf(created[1]!), [{ text: "Cuando abro la portada, veo «Abierto de 10 a 7» debajo del título.", state: "approved" }]);
  // The plan's last step wants the verifier, never its builder.
  const wants = desired(await loadLoopState(db, new Date())).filter((w) => w.taskKey === created[1]);
  assert.deepEqual(wants.map((w) => [w.rule, w.agentId]), [["scenarios-first", qa]]);
});

test("PLA-259: the owner adds the behaviour himself when the PO recorded none, and an emptied line is retired", async () => {
  const order = await ask("Agrega un mapa al pie");
  const out = (await propose(db, plan(order), PO() as never)) as Json;
  const row = (await company()).decisions.find((d: Json) => d.id === `m-${out.message.id}`);
  assert.deepEqual(row.plan.behaviours, []);
  assert.ok(render(row).includes("Cuando abro …, veo …"), "one empty line to write in");
  const go = await act(row.id, { action: "empezar", behaviours: [{ text: "Cuando bajo al pie, veo el mapa." }] });
  assert.equal(go.status, 200, await go.clone().text());
  const [step] = ((await go.json()) as Json).state.result.created as string[];
  assert.deepEqual(await behavioursOf(step!), [{ text: "Cuando bajo al pie, veo el mapa.", state: "approved" }]);

  const order2 = await ask("Agrega teléfono al pie");
  await proposeBehaviour(db, { project: "workia", key: order2, text: "Cuando bajo al pie, veo el teléfono." }, { actor: PO().actor } as never);
  const out2 = (await propose(db, plan(order2), PO() as never)) as Json;
  const row2 = (await company()).decisions.find((d: Json) => d.id === `m-${out2.message.id}`);
  const go2 = await act(row2.id, { action: "empezar", behaviours: [{ id: row2.plan.behaviours[0].id, text: "  " }] });
  assert.equal(go2.status, 200, await go2.clone().text());
  const [step2] = ((await go2.json()) as Json).state.result.created as string[];
  assert.deepEqual(await behavioursOf(step2!), []);
  assert.deepEqual(await behavioursOf(order2), [{ text: "Cuando bajo al pie, veo el teléfono.", state: "retired" }]);
});
