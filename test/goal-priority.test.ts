// ADR 0025: goal priority, project goals under several company goals, one #1 for every reader, Subir / Bajar.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { eq } from "drizzle-orm";
import type pg from "pg";
import { tasks } from "../src/db/schema.js";
import { indexGoals, sortCompany, sortSiblings, topOfProject, type OrderGoal } from "../src/mcp/goal-order.js";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { app } = await import("../src/app.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth/session.js");
const { hashPassword } = await import("../src/auth/password.js");
const { makeDb } = await import("../src/db/client.js");
const { createMcpServer } = await import("../src/mcp/register.js");
const { projectGoal } = await import("../src/runner/hold.js");
const { topProjectGoal } = await import("../src/mcp/goal-top.js");
const { whyChainOf } = await import("../src/mcp/goals.js");
const { companyRead } = await import("../src/api/company-org.js");

type Json = Record<string, any>;
const A = { agent: "test-agent", session_id: "s-goal-priority", machine: "ci" };

let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
let client: Client;
let cookie: string;

async function tool(name: string, args: Json = {}): Promise<Json> {
  const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
  const data = JSON.parse(r.content[0]!.text) as Json;
  return r.isError ? { __error: data.error, ...data } : data;
}
const write = (name: string, args: Json) => tool(name, { actor: A, ...args });

async function web(method: string, url: string, body?: unknown): Promise<{ status: number; json: Json }> {
  const headers: Record<string, string> = { Cookie: cookie };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await app.request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as Json };
}
const goal = async (body: Json) => {
  const r = await web("POST", "/api/goals", body);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json;
};
const projectId = async (slug: string) => (await raw.query<{ id: string }>("select id from projects where slug = $1", [slug])).rows[0]!.id;

before(async () => {
  process.env.PLANIA_PASSWORD_HASH = await hashPassword("test-password-123");
  raw = await resetTestDb();
  const opened = makeDb();
  db = opened.db;
  closeDb = opened.close;
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createMcpServer(db).connect(serverSide);
  client = new Client({ name: "test", version: "0" });
  await client.connect(clientSide);
  cookie = `${SESSION_COOKIE}=${createSession()}`;
});

after(async () => {
  await client?.close();
  await closeDb?.();
  await raw?.end();
});

const g = (id: string, over: Partial<OrderGoal> = {}): OrderGoal => ({
  id,
  projectId: "p",
  title: id,
  status: "active",
  priority: "normal",
  position: 0,
  createdAt: 0,
  parents: [],
  legacyParentId: null,
  ...over,
});

describe("goal order (pure)", () => {
  test("the owner's example: levels sort siblings, an urgent company goal lifts its children, set beats inherited", () => {
    const vender = g("vender", { projectId: null, position: 0 });
    const desplegar = g("desplegar", { projectId: null, position: 1, priority: "urgent" });
    const pasarela = g("pasarela", { parents: [{ id: "vender", position: 0 }] });
    const precios = g("precios", { parents: [{ id: "vender", position: 1 }] });
    const catalogo = g("catalogo", { priority: "urgent", parents: [{ id: "vender", position: 2 }, { id: "desplegar", position: 0 }] });
    const servidor = g("servidor", { parents: [{ id: "desplegar", position: 1 }] });
    const credenciales = g("credenciales", { priority: "urgent", parents: [{ id: "desplegar", position: 2 }] });
    const all = [vender, desplegar, pasarela, precios, catalogo, servidor, credenciales];
    const ix = indexGoals(all);

    assert.deepEqual(sortCompany(ix, all).map((x) => x.id), ["desplegar", "vender"], "an urgent company goal goes first");
    assert.deepEqual(
      sortSiblings(ix, "vender", [pasarela, precios, catalogo]).map((x) => x.id),
      ["catalogo", "pasarela", "precios"],
      "the urgent child leads although it was added last",
    );
    assert.deepEqual(
      sortSiblings(ix, "desplegar", [catalogo, servidor, credenciales]).map((x) => x.id),
      ["catalogo", "credenciales", "servidor"],
      "set urgent (catálogo, credenciales by position) before inherited urgent (servidor)",
    );
    assert.deepEqual(ix.effective.get("servidor"), { priority: "urgent", from: "desplegar" });
    assert.deepEqual(ix.effective.get("pasarela"), { priority: "normal", from: null });
    assert.equal(topOfProject(ix, "p")?.id, "catalogo");
  });

  test("a closed company goal lifts nothing; a goal with no company goal comes last in its level", () => {
    const done = g("hecha", { projectId: null, priority: "urgent", status: "done" });
    const under = g("debajo", { parents: [{ id: "hecha", position: 0 }], createdAt: 2 });
    const loose = g("suelta", { createdAt: 1 });
    const co = g("co", { projectId: null });
    const placed = g("colocada", { parents: [{ id: "co", position: 0 }], createdAt: 3 });
    const ix = indexGoals([done, under, loose, co, placed]);
    assert.deepEqual(ix.effective.get("debajo"), { priority: "normal", from: null });
    assert.equal(topOfProject(ix, "p")?.id, "colocada", "under an active company goal before loose ones");
  });

  test("PLA-I46-4: a sub-goal of the same project is never the project's #1", () => {
    const top = g("vender-online", { position: 1 });
    const sub = g("pasarela", { position: 0, legacyParentId: "vender-online" });
    assert.equal(topOfProject(indexGoals([top, sub]), "p")?.id, "vender-online");
  });
});

describe("goal priority (database)", () => {
  test("migration 0095 runs twice and copies only company parents into goal_parents", async () => {
    const workia = await projectId("workia");
    const company = (await raw.query<{ id: string }>("insert into goals (title) values ('Migrada') returning id")).rows[0]!.id;
    const child = (await raw.query<{ id: string }>("insert into goals (title, project_id, parent_id, position) values ('Hija', $1, $2, 4) returning id", [workia, company])).rows[0]!.id;
    const sub = (await raw.query<{ id: string }>("insert into goals (title, project_id, parent_id) values ('Nieta', $1, $2) returning id", [workia, child])).rows[0]!.id;
    const sql = readFileSync(path.resolve(import.meta.dirname, "../drizzle/migrations/0112_goal_priority.sql"), "utf8");
    await raw.query(sql);
    await raw.query(sql);
    const links = await raw.query<{ goal_id: string; parent_id: string; position: number }>("select goal_id, parent_id, position from goal_parents where goal_id = any($1)", [[child, sub]]);
    assert.deepEqual(links.rows, [{ goal_id: child, parent_id: company, position: 4 }]);
    const level = await raw.query<{ priority: string }>("select priority from goals where id = $1", [child]);
    assert.equal(level.rows[0]!.priority, "normal");
    await assert.rejects(raw.query("update goals set priority = 'p0' where id = $1", [child]), /goals_priority_check/);
    await raw.query("delete from goals where id = any($1)", [[sub, child, company]]);
  });

  test("an agent cannot set priority; the screen can, and a bad level is INVALID_GOAL", async () => {
    const byAgent = await write("set_goal", { project: "micasa", title: "Del agente", why: "x", priority: "urgent" });
    assert.equal(byAgent.__error, undefined, JSON.stringify(byAgent));
    assert.equal(byAgent.priority, "normal");
    const raised = await write("set_goal", { id: byAgent.id, priority: "urgent" });
    assert.equal(raised.priority, "normal", "set_goal leaves the level as it was");

    const byOwner = await web("PATCH", `/api/goals/${byAgent.id}`, { priority: "important" });
    assert.equal(byOwner.status, 200, JSON.stringify(byOwner.json));
    assert.equal(byOwner.json.priority, "important");
    const bad = await web("PATCH", `/api/goals/${byAgent.id}`, { priority: "p0" });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.error, "INVALID_GOAL");
    assert.equal(bad.json.field, "priority");
  });

  test("a shared project goal counts under each company goal and once for its project; the why chain names both", async () => {
    const vender = await goal({ title: "Vender en línea", why: "ingresos" });
    const desplegar = await goal({ title: "Desplegar sitio en producción", why: "que exista", priority: "urgent" });
    const catalogo = await write("set_goal", { project: "workia", title: "Subir catálogo de productos", why: "que haya qué vender", parent_ids: [vender.id, desplegar.id] });
    assert.equal(catalogo.__error, undefined, JSON.stringify(catalogo));
    assert.equal(catalogo.effective_priority, "urgent");
    assert.deepEqual(catalogo.priority_from, { id: desplegar.id, title: "Desplegar sitio en producción" });
    assert.deepEqual(catalogo.parent_ids, [desplegar.id, vender.id], "in the company order: the urgent one first");

    const init = await write("create_task", { project: "workia", kind: "initiative", title: "Catálogo", scope: "PRD", goal_id: catalogo.id });
    const t = await write("create_task", { project: "workia", title: "Fotos", scope: "x", work_type: "decision-needed", parent_key: init.key, status: "Backlog" });
    await write("set_task", { project: "workia", key: t.key, status: "Done", version: t.version });

    const tree = (await tool("list_goals")).goals as Json[];
    for (const id of [vender.id, desplegar.id]) {
      const root = tree.find((x) => x.id === id)!;
      assert.deepEqual(root.progress, { done: 1, total: 1 }, "counts in each company goal");
      assert.deepEqual(root.children.map((c: Json) => c.id), [catalogo.id]);
    }
    const own = (await tool("list_goals", { project: "workia" })).goals as Json[];
    assert.equal(own.filter((x) => x.id === catalogo.id).length, 1, "once for its project");

    const [initiative] = await db.select().from(tasks).where(eq(tasks.key, init.key));
    const chain = await whyChainOf(db, initiative!);
    assert.deepEqual(
      chain?.filter((l) => l.level === "company_goal").map((l) => l.title),
      ["Desplegar sitio en producción", "Vender en línea"],
    );

    const both = await write("set_goal", { id: catalogo.id, parent_id: vender.id, parent_ids: [vender.id] });
    assert.equal(both.__error, "INVALID_GOAL");
    assert.equal(both.field, "parent_ids");
    const cleared = await write("set_goal", { id: catalogo.id, parent_ids: [] });
    assert.deepEqual(cleared.parent_ids, []);
    const mirror = await raw.query<{ parent_id: string | null }>("select parent_id from goals where id = $1", [catalogo.id]);
    assert.equal(mirror.rows[0]!.parent_id, null, "goals.parent_id follows the first company goal");
  });

  test("the runner, Compañía and list_goals name the same #1, and an urgent company goal makes the newest goal #1", async () => {
    const zig = await projectId("zigzag");
    const first = await goal({ project: "zigzag", title: "Configurar precios", why: "a" });
    await goal({ project: "zigzag", title: "Configurar pasarela de pagos", why: "b" });
    assert.equal((await projectGoal(db, zig))?.title, "Configurar precios", "FIFO while nothing is set");

    const mexico = await goal({ title: "Abrir en México", why: "c", priority: "urgent" });
    const pesos = await goal({ project: "zigzag", title: "Pagos en pesos", why: "d", parent_ids: [mexico.id] });
    assert.equal(pesos.effective_priority, "urgent");
    assert.equal((await projectGoal(db, zig))?.title, "Pagos en pesos");
    assert.equal((await topProjectGoal(db, zig))?.id, pesos.id);
    assert.equal(((await tool("list_goals", { project: "zigzag" })).goals as Json[])[0]!.id, pesos.id);
    const read = await companyRead(db);
    assert.equal(read.projects.find((p) => p.slug === "zigzag")?.rumbo.goal_id, pesos.id, "Compañía's heading");

    await web("PATCH", `/api/goals/${mexico.id}`, { status: "done" });
    assert.equal((await projectGoal(db, zig))?.title, "Configurar precios", "a closed company goal lifts nothing");
    assert.equal(first.priority, "normal");
  });

  test("Subir / Bajar swaps with a neighbour of the same level, never across levels", async () => {
    const parent = await goal({ title: "Ordenar", why: "x" });
    const a = await goal({ project: "micasa", title: "A", why: "x", parent_ids: [parent.id] });
    const b = await goal({ project: "micasa", title: "B", why: "x", parent_ids: [parent.id] });
    const c = await goal({ project: "micasa", title: "C", why: "x", parent_ids: [parent.id], priority: "urgent" });
    const children = async () => (((await tool("list_goals")).goals as Json[]).find((x) => x.id === parent.id)!.children as Json[]).map((x) => x.title);
    assert.deepEqual(await children(), ["C", "A", "B"]);

    const moved = await web("POST", `/api/goals/${b.id}/move`, { parent_id: parent.id, direction: "up" });
    assert.equal(moved.status, 200, JSON.stringify(moved.json));
    assert.deepEqual(await children(), ["C", "B", "A"]);

    await web("POST", `/api/goals/${b.id}/move`, { parent_id: parent.id, direction: "up" });
    assert.deepEqual(await children(), ["C", "B", "A"], "B does not pass the urgent C");
    await web("POST", `/api/goals/${a.id}/move`, { parent_id: parent.id, direction: "down" });
    assert.deepEqual(await children(), ["C", "B", "A"], "the last one stays last");

    const wrong = await web("POST", `/api/goals/${c.id}/move`, { direction: "up" });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.json.field, "parent_id");
  });

  test("Subir / Bajar skips a closed goal in between, which keeps its place", async () => {
    // Three groups of siblings: under a company goal, the company goals, a project's goals with no company goal.
    const parent = await goal({ title: "Saltar", why: "x" });
    const under = { project: "micasa", why: "x", parent_ids: [parent.id] };
    const board = async () => (await tool("list_goals")).goals as Json[];
    const groups: { name: string; body: Json; parent_id: string | null; siblings: () => Promise<Json[]> }[] = [
      { name: "children", body: under, parent_id: parent.id, siblings: async () => (await board()).find((x) => x.id === parent.id)!.children as Json[] },
      { name: "company", body: { why: "x" }, parent_id: null, siblings: async () => (await board()).filter((x) => x.project === null) },
      { name: "loose", body: { project: "micasa", why: "x" }, parent_id: null, siblings: async () => (await board()).filter((x) => x.project === "micasa") },
    ];
    for (const { name, body, parent_id, siblings } of groups) {
      const ids: string[] = [];
      for (const t of ["1", "2", "3"]) ids.push((await goal({ ...body, title: `${name} ${t}` })).id);
      const [, two, three] = ids as [string, string, string];
      const order = async () => (await siblings()).filter((x) => ids.includes(x.id)).map((x) => x.title.slice(-1)).join("");
      const move = async (id: string, direction: "up" | "down") => {
        const r = await web("POST", `/api/goals/${id}/move`, { parent_id, direction });
        assert.equal(r.status, 200, JSON.stringify(r.json));
        return order();
      };
      for (const status of ["dropped", "done"]) {
        await web("PATCH", `/api/goals/${two}`, { status });
        assert.equal(await order(), "123", name);
        assert.equal(await move(three, "up"), "321", `${name}: up past a ${status} goal`);
        assert.equal(await move(three, "down"), "123", `${name}: down past a ${status} goal`);
        assert.equal(await move(three, "down"), "123", `${name}: the last one stays last`);
      }
      await web("PATCH", `/api/goals/${two}`, { status: "active" });
      assert.equal(await move(three, "up"), "132", `${name}: with 2 active again, one step`);
    }
  });
});
