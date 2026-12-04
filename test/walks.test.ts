// PLA-I84-3 (Tu uso es la ley, the fork's PLA-I3-9 tests on Postgres): the owner's walk through a preview, recorded by
// the script Plania injects when it serves the preview, saved by «Así está bien» as the behaviour's scenario, replayed
// by Plania itself in its pass of the checks (a verifier's replay is a note) and repaired by a verifier. Test DB only,
// a fake preview on a loopback port, the recorder run in node:vm with fake elements, a fake browser page, fake git and
// a fake world; no real Chrome and no real claude.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import vm from "node:vm";
import { after, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type pg from "pg";
import { TEST_BEARER, resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
process.env.PLANIA_PROMPTS_PROJECT = "tienda";
const TMP = mkdtempSync(path.join(tmpdir(), "plania-walks-"));
const { makeDb } = await import("../src/db/client.js");
const { app } = await import("../src/app.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth/session.js");
const { ensureTeam, ensureMember } = await import("../src/runner/team.js");
const { createMcpServer } = await import("../src/mcp/register.js");
const writes = await import("../src/mcp/writes.js");
const { waiveCheck } = await import("../src/mcp/checks.js");
const { webCtx } = await import("../src/mcp/tx.js");
const world = await import("../src/world/world.js");
const records = await import("../src/world/records.js");
const checks = await import("../src/world/checks.js");
const walks = await import("../src/world/walks.js");
const { replayWalk, stepScript } = await import("../src/world/replay.js");
const { RECORDER_JS, injectRecorder, WALK_EVENTS_PATH, WALK_RECORDER_PATH } = await import("../src/world/recorder.js");
const { stopAllWalkProxies, walkProxyPort } = await import("../src/world/walk-proxy.js");
const { setWalkRouteDeps } = await import("../src/api/walks.js");
const walkWords = await import("../ui/src/lib/walk.js");

type Json = Record<string, any>;
type OpenWorld = import("../src/world/world.js").OpenWorld;
const KEY = "TND-1";
const BRANCH = "plania/tnd-1";
const OLD = "a".repeat(40);
const NEW = "b".repeat(40);
const NEWER = "c".repeat(40);
const SECRET = "s3cret-PASS-9917";
const CARD = "4111111111111111";
const OTP = "804211";
// The fresh password Plania sets on the test user for a replay: used, never kept.
const PW = "fresh-PW-replay-5521";
// Placed in what the owner typed, a verifier's replay note and a repair: must never reach anything a worker can read.
const MARKER = "ZQX-WALK-4410";
const BEHAVIOUR = "Cuando yo guardo un cliente, veo «Guardado»";
const AGENT = { agent: "taller-tienda", session_id: "run-walk-test", machine: "test-mac" };
const SESSION = { login_path: "/entrar", user: "prueba@example.com", user_field: "email", password_field: "password", password_command: "node scripts/set-password.js {user}" };

let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let pid = "";
let workerRun = "";
let verifierRun = "";
let behaviourId = "";
const clients: Client[] = [];
let versions = { old: OLD, new: NEW };

const q = async (text: string, values: unknown[] = []) => (await raw.query(text, values)).rows as Json[];
const project = async () => {
  const { projects } = await import("../src/db/schema.js");
  const { eq } = await import("drizzle-orm");
  return (await db.select().from(projects).where(eq(projects.id, pid)))[0]!;
};
const setSettings = (s: Json) => q(`update projects set settings = $1::jsonb where id = $2`, [JSON.stringify(s), pid]);
const baseSettings = (on = true, session: Json | null = SESSION) => ({
  world: { on },
  sealed: { runs: "all" },
  local: { repo_path: TMP },
  capture: { start_command: "pnpm dev --port {port}", port: 4100, pages: [{ key: "inicio", path: "/", label: "Inicio" }], database: { env_var: "DATABASE_URL", migrate_command: "echo migrated" }, ...(session ? { session } : {}) },
});

// The preview's running copy: a page with a form, and what each request carried.
const seenCookies: (string | undefined)[] = [];
const PAGE = `<!doctype html><html><head><title>Clientes</title></head><body><form><label for="n">Nombre</label><input id="n"><input type="password" id="p"><button>Guardar</button></form></body></html>`;
const preview = http.createServer((req, res) => {
  seenCookies.push(req.headers.cookie);
  if (req.url === "/app.js") return void res.writeHead(200, { "content-type": "application/javascript" }).end("console.log(1)");
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(PAGE);
});

const owner = () => ({ Cookie: `${SESSION_COOKIE}=${createSession()}`, "Content-Type": "application/json" });
const http2 = async (method: string, url: string, body?: unknown, headers: Record<string, string> = owner()) => {
  const res = await app.request(url, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await res.text();
  let json: Json = {};
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: res.status, text, json };
};
// A real request to a loopback port (the walk's proxy).
const fetchLocal = (port: number, p: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
  new Promise<{ status: number; text: string }>((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: p, method: init.method ?? "GET", headers: init.headers }, (r) => {
      const chunks: Buffer[] = [];
      r.on("data", (c: Buffer) => chunks.push(c));
      r.on("end", () => resolve({ status: r.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.end(init.body);
  });

async function mcpAs(runId: string | null): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const identity = runId ? { tokenId: "00000000-0000-4000-8000-00000000000b", agent: "taller-tienda", machine: "test-mac", scopes: ["read", "write"] as never, runId } : undefined;
  await createMcpServer(db, { identity, scopes: ["read", "write"] as never }).connect(serverSide);
  const c = new Client({ name: "test", version: "0" });
  await c.connect(clientSide);
  clients.push(c);
  return c;
}
async function call(c: Client, name: string, args: Json): Promise<Json & { __raw: string }> {
  const r = (await c.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
  const text = r.content.map((x) => x.text).join("\n");
  let data: Json;
  try {
    data = JSON.parse(r.content[0]!.text);
  } catch {
    return { __error: "INVALID_INPUT", __raw: text };
  }
  return { ...(r.isError ? { __error: data.error } : {}), ...data, __raw: text };
}

// Fake git: the change's head and merge base follow `versions`.
const ok = { code: 0, stdout: "", stderr: "" };
const fakeGit = async (args: string[]) => {
  if (args[0] === "rev-parse") return { ...ok, stdout: `${versions.new}\n` };
  if (args[0] === "merge-base") return { ...ok, stdout: `${versions.old}\n` };
  return ok;
};

// ---- The fake world and the fake browser Plania's replay drives

// Each copy's app: the targets a person can find by name, and what appears after a click.
type App = { targets: string[]; texts: string[]; after: Record<string, string> };
const OLD_APP: App = { targets: ["nombre", "clave", "tarjeta"], texts: ["Clientes"], after: {} };
let newApp: App = { targets: ["nombre", "clave", "tarjeta", "guardar"], texts: ["Clientes"], after: { guardar: "Guardado" } };
const appAt = (port: string) => (port === "3301" ? OLD_APP : newApp);
const typed: string[] = [];
const execs: { command: string; stdin: string }[] = [];
let launches = 0;
const fakeLaunch = async () => {
  launches += 1;
  let port = "";
  const shown = new Set<string>();
  const page = {
    setViewport: async () => undefined,
    goto: async (url: string) => {
      port = new URL(url).port;
      return { status: 200, url };
    },
    evaluate: async <T,>(script: string): Promise<T> => {
      const step = JSON.parse(/const step = (.*);\n/.exec(script)![1]!) as Json;
      const value = JSON.parse(/const value = (.*);\n/.exec(script)![1]!) as string;
      const a = appAt(port);
      if (step.action === "see") return ([...a.texts, ...shown].some((t) => t.toLowerCase().includes(String(step.text).toLowerCase())) ? "ok" : "missing") as T;
      const name = String(step.name).toLowerCase();
      if (!a.targets.includes(name)) return "missing" as T;
      if (step.action === "type") typed.push(value);
      if (step.action === "click" && a.after[name]) shown.add(a.after[name]!);
      return "ok" as T;
    },
    screenshot: async () => Buffer.from("png"),
  };
  return { page, close: async () => undefined };
};
const fakeExec = async (command: string, opts: { stdin?: string }) => {
  execs.push({ command, stdin: opts.stdin ?? "" });
  return { code: 0, stdout: "", stderr: "" };
};
const replayDeps = { launch: fakeLaunch as never, exec: fakeExec as never, password: () => PW, waitMs: 30, pollMs: 5 };

let opens: string[] = [];
const fakeOpen = async (_db: unknown, input: { key: string; version?: "old" | "new" }): Promise<OpenWorld> => {
  const v = input.version ?? "new";
  opens.push(v);
  const lane = v === "old" ? "sandbox" : "entrega";
  const wt = path.join(TMP, "worktrees", `_${lane}`);
  mkdirSync(wt, { recursive: true });
  return {
    key: input.key,
    version: v,
    versions,
    copy: { lane, url: `http://127.0.0.1:${v === "old" ? 3301 : 3302}`, worktree: wt, commit: versions[v], database: "tienda_copy" },
    data: { database: "tienda_copy", real_data: false, people: 12, env: { DATABASE_URL: "postgres://app@localhost:5432/tienda_copy" } },
    warnings: [],
  };
};
const shellCalls: string[] = [];
const setDeps = (background = false) =>
  checks.setCheckDeps({
    run: async (_w, o) => {
      shellCalls.push(o.stdin);
      return { code: 1, stdout: "", stderr: "", timedOut: false };
    },
    open: fakeOpen as never,
    close: (async () => ({ key: KEY, removed: [] })) as never,
    versions: async () => versions,
    checkout: TMP,
    env: { ...process.env, PLANIA_SCENARIOS_DIR: path.join(TMP, "scenarios"), PLANIA_WORKTREES_ROOT: path.join(TMP, "worktrees") },
    background,
    replay: (input) => replayWalk(input, replayDeps),
    lane: (_slug, work) => work(),
    // PLA-I84-4: no proof-clip frames here (they would reopen a cached old for its pictures); world-clip.test.ts has them.
    clips: false,
  });
const pass = (v: ("old" | "new")[] = ["old", "new"]) => checks.runScenarioChecks(db, { project: "tienda", key: KEY, versions: v });

before(async () => {
  raw = await resetTestDb();
  ({ db } = makeDb());
  const actor = { agent: "test", session_id: "s" };
  await q(`insert into agents (slug, name, role, kind) values ('ceo', 'CEO', 'ceo', 'human') on conflict do nothing`);
  pid = (await q(`insert into projects (slug, title, key_prefix, runs_paused) values ('tienda', 'Tienda', 'TND', false) returning id`))[0]!.id;
  for (const t of ["Product owner", "Taller", "Research", "Artist", "QA"]) await q(`insert into docs (project_id, title, markdown, actor) values ($1, $2, $3, $4)`, [pid, `Prompt: ${t}`, `# ${t}`, actor]);
  const proj = { id: pid, slug: "tienda", title: "Tienda" };
  await ensureTeam(db, proj);
  await ensureMember(db, proj, "qa");
  await setSettings(baseSettings());
  await writes.createTask(db, { project: "tienda", key: KEY, title: "Guardar un cliente", scope: "s", checks: ["c"] }, webCtx);
  await q(`update tasks set branch = $1, status = 'Ready' where project_id = $2 and key = $3`, [BRANCH, pid, KEY]);
  world.setWorldDeps({ git: fakeGit as never, exists: () => true });
  setDeps();
  await new Promise<void>((r) => preview.listen(0, "127.0.0.1", () => r()));
  const port = (preview.address() as AddressInfo).port;
  setWalkRouteDeps({ target: (slug, key) => (slug === "tienda" && key === KEY ? port : null) });
  const added = await http2("POST", `/api/projects/tienda/world/${KEY}/behaviours`, { text: BEHAVIOUR });
  behaviourId = added.json.behaviour.id;
  const taller = (await q(`select id from agents where slug = 'taller-tienda'`))[0]!.id;
  const qa = (await q(`select id from agents where project_id = $1 and (role = 'qa' or slug like 'qa%')`, [pid]))[0]!.id;
  workerRun = (await q(`insert into agent_runs (agent_id, project_id, role, status, summary, task_key, work_key, trigger, lane) values ($1, $2, 'taller', 'running', 'w', $3, $4, 'event', 'work') returning id`, [taller, pid, KEY, `task:${KEY}`]))[0]!.id;
  verifierRun = (await q(`insert into agent_runs (agent_id, project_id, role, status, summary, task_key, work_key, trigger, lane) values ($1, $2, 'qa', 'running', 'v', $3, $4, 'qa', 'work') returning id`, [qa, pid, KEY, `task:${KEY}`]))[0]!.id;
});
after(async () => {
  await stopAllWalkProxies();
  setWalkRouteDeps(null);
  world.setWorldDeps(null);
  checks.setCheckDeps(null);
  for (const c of clients) await c.close().catch(() => undefined);
  await new Promise<void>((r) => preview.close(() => r()));
  await raw.end();
  rmSync(TMP, { recursive: true, force: true });
});

// ---- The migration

test("I84-3 check 1: migration 0086 applies twice, and deleting a behaviour, a ticket or a project removes its walks, replays and repairs", async () => {
  const sqlText = readFileSync(path.join(import.meta.dirname, "..", "drizzle", "migrations", "0086_walks.sql"), "utf8");
  await raw.query(sqlText);
  await raw.query(sqlText);
  const other = (await q(`insert into projects (slug, title, key_prefix) values ('cascada', 'Cascada', 'CAS') returning id`))[0]!.id;
  const make = async (key: string) => {
    const t = (await q(`insert into tasks (project_id, key, title, kind, status, scope) values ($1, $2, 'a', 'ticket', 'Ready', 's') returning id`, [other, key]))[0]!.id;
    const b = (await q(`insert into behaviours (project_id, task_id, text, state, recorded_by) values ($1, $2, 'x', 'approved', '{}') returning id`, [other, t]))[0]!.id;
    const w = (await q(`insert into walks (project_id, task_id, behaviour_id, state, recorded_by) values ($1, $2, $3, 'saved', '{}') returning id`, [other, t, b]))[0]!.id;
    await q(`insert into walk_replays (project_id, task_id, walk_id, version, "commit", outcome) values ($1, $2, $3, 'old', 'abc1234', 'passed')`, [other, t, w]);
    await q(`insert into walk_repairs (project_id, task_id, walk_id, step, before, after, actor) values ($1, $2, $3, 0, '{}', '{}', '{}')`, [other, t, w]);
    return { t, b, w };
  };
  const one = await make("CAS-1");
  const two = await make("CAS-2");
  await make("CAS-3");
  await assert.rejects(raw.query(`insert into walks (project_id, task_id, behaviour_id, state, recorded_by) values ($1, $2, $3, 'maybe', '{}')`, [other, one.t, one.b]));
  await assert.rejects(raw.query(`insert into walk_replays (project_id, task_id, walk_id, version, "commit", outcome, source) values ($1, $2, $3, 'old', 'abc1234', 'passed', 'someone')`, [other, one.t, one.w]));
  // One walk per scenario.
  const sid = "00000000-0000-4000-8000-0000000000c1";
  await q(`update walks set scenario_id = $1 where id = $2`, [sid, one.w]);
  await assert.rejects(raw.query(`update walks set scenario_id = $1 where id = $2`, [sid, two.w]));
  const count = async () => Number((await q(`select (select count(*) from walks where project_id = $1) + (select count(*) from walk_replays where project_id = $1) + (select count(*) from walk_repairs where project_id = $1) n`, [other]))[0]!.n);
  assert.equal(await count(), 9);
  await q(`delete from behaviours where id = $1`, [one.b]);
  assert.equal(await count(), 6, "the behaviour's walk went, with its replays and repairs");
  await q(`delete from tasks where id = $1`, [two.t]);
  assert.equal(await count(), 3, "the ticket's went with it; the other ticket's stay");
  await q(`delete from projects where id = $1`, [other]);
  assert.equal(await count(), 0);
});

// ---- The recorder at its own level: the very script the browser runs, in node:vm with fake elements

type Fake = Json;
function fakePage() {
  const listeners: Record<string, (ev: Json) => void> = {};
  const observers: ((recs: Json[]) => void)[] = [];
  const posts: { url: string; body: string }[] = [];
  const labels: Record<string, Fake> = {};
  const byId: Record<string, Fake> = {};
  const doc = {
    addEventListener: (type: string, fn: (ev: Json) => void) => (listeners[type] = fn),
    getElementById: (id: string) => byId[id] ?? null,
    querySelector: (sel: string) => {
      const m = /^label\[for="(.+)"\]$/.exec(sel);
      return m ? (labels[m[1]!] ?? null) : null;
    },
    documentElement: {},
  };
  const win: Json = {
    document: doc,
    location: { pathname: "/clientes/nuevo", search: `?token=${MARKER}`, hash: "#x" },
    fetch: (url: string, init: { body: string }) => posts.push({ url, body: init.body }),
    MutationObserver: class {
      constructor(cb: (recs: Json[]) => void) {
        observers.push(cb);
      }
      observe() {}
    },
    setInterval: () => 0,
    addEventListener: () => undefined,
    history: { pushState: () => undefined },
  };
  vm.runInNewContext(RECORDER_JS, { window: win });
  return { win, listeners, observers, posts, labels, byId, api: win.__planiaWalk as Json };
}
const el = (tag: string, attrs: Record<string, string> = {}, extra: Json = {}): Fake => ({ tagName: tag.toUpperCase(), nodeType: 1, parentElement: null, parentNode: null, textContent: "", getAttribute: (n: string) => (n in attrs ? attrs[n] : null), ...extra });
// A field whose value must never be read: reading it throws.
const sealed = (attrs: Record<string, string>): Fake => {
  const e = el("input", attrs);
  Object.defineProperty(e, "value", {
    get() {
      throw new Error(`the recorder read a secret field's value (${JSON.stringify(attrs)})`);
    },
  });
  return e;
};

test("I84-3 #1: the recorder turns DOM events into intent and never reads a password, one-time code or card field", () => {
  const { api, labels } = fakePage();
  labels.n = el("label", {}, { textContent: " Nombre " });
  assert.deepEqual({ ...api.eventOf("change", el("input", { id: "n" }, { value: "Ana Pérez" })) }, { action: "type", role: "textbox", name: "Nombre", text: "Ana Pérez", field_type: "", autocomplete: "" });
  labels.p = el("label", {}, { textContent: "Clave" });
  for (const attrs of <Record<string, string>[]>[{ type: "password", id: "p" }, { autocomplete: "one-time-code", "aria-label": "Código" }, { autocomplete: "cc-number", "aria-label": "Número" }, { autocomplete: "username new-password", "aria-label": "Nueva" }, { "aria-label": "Contraseña" }, { name: "card_cvc", "aria-label": "Seguridad" }]) {
    const e = api.eventOf("change", sealed(attrs));
    assert.equal(e.action, "type");
    assert.equal(e.secret, true, JSON.stringify(attrs));
    assert.equal("text" in e, false);
  }
  const button = el("button", {}, { textContent: " Guardar " });
  const span = el("span", {}, { parentElement: button, textContent: "Guardar" });
  assert.deepEqual({ ...api.eventOf("click", span) }, { action: "click", role: "button", name: "Guardar" });
  assert.deepEqual({ ...api.eventOf("click", el("a", { href: "/x", "aria-label": "Ver pedidos" })) }, { action: "click", role: "link", name: "Ver pedidos" });
  assert.equal(api.eventOf("click", el("div", {}, { textContent: "nada" })), null);
  assert.equal(api.eventOf("click", sealed({ type: "password" })), null);
  const opt = el("option", {}, { textContent: "Madrid" });
  assert.deepEqual({ ...api.eventOf("change", el("select", { "aria-label": "Ciudad" }, { options: [opt], selectedIndex: 0 })) }, { action: "choose", role: "combobox", name: "Ciudad", text: "Madrid" });
  assert.equal(api.eventOf("change", el("input", { type: "checkbox", "aria-label": "Acepto" }, { checked: true })).action, "check");
  assert.deepEqual({ ...api.appearedOf(el("div", { role: "status" }, { textContent: "Guardado" })) }, { action: "see", role: "status", text: "Guardado" });
  assert.equal(api.appearedOf(el("h2", {}, { textContent: "Clientes" })).action, "see");
  assert.equal(api.appearedOf(el("div", {}, { textContent: "x" })), null);
});

test("I84-3 #1: the installed recorder posts batches of intent to its own origin, with no coordinates and no secret value", () => {
  const { listeners, observers, posts, labels, api } = fakePage();
  labels.n = el("label", {}, { textContent: "Nombre" });
  listeners.change!({ target: el("input", { id: "n" }, { value: `Ana ${MARKER}` }), clientX: 10, clientY: 20 });
  listeners.change!({ target: sealed({ type: "password", "aria-label": "Contraseña" }) });
  listeners.click!({ target: el("button", {}, { textContent: "Guardar" }), clientX: 311, clientY: 422, pageX: 311, pageY: 900 });
  observers[0]!([{ type: "childList", addedNodes: [el("div", { role: "alert" }, { textContent: "Guardado" })], target: {} }]);
  api.flush();
  assert.equal(posts.length, 1);
  assert.equal(posts[0]!.url, WALK_EVENTS_PATH);
  const events = JSON.parse(posts[0]!.body).events as Json[];
  assert.deepEqual(
    events.map((e) => e.action),
    ["open", "type", "type", "click", "see"],
  );
  assert.equal(events[0]!.path, "/clientes/nuevo");
  assert.ok(!posts[0]!.body.includes(`token=${MARKER}`));
  for (const e of events) for (const k of ["x", "y", "clientX", "clientY", "pageX", "pageY", "selector"]) assert.equal(k in e, false);
  assert.equal(events[2]!.secret, true);
});

test("I84-3: the recorder's script tag goes right after <head>, once", () => {
  const out = injectRecorder(PAGE);
  assert.match(out, new RegExp(`<head><script src="${WALK_RECORDER_PATH}"></script><title>`));
  assert.equal(injectRecorder(out), out);
  assert.ok(injectRecorder("<p>hola</p>").startsWith("<script"));
});

test("I84-3 #1: the server strips a secret field's value however it arrives, and keeps only intent fields", () => {
  for (const rawEvent of [
    { action: "type", name: "Clave", text: SECRET, field_type: "password" },
    { action: "type", name: "Código", text: OTP, autocomplete: "one-time-code" },
    { action: "type", name: "Número", text: CARD, autocomplete: "cc-number" },
    { action: "type", name: "Contraseña", text: SECRET },
    { action: "type", name: "PIN", text: OTP },
    { action: "type", name: "Clave", text: SECRET, secret: true },
  ]) {
    const c = walks.cleanWalkEvent(rawEvent);
    assert.deepEqual(c.step, { action: "type", role: "textbox", name: rawEvent.name, secret: true }, JSON.stringify(rawEvent));
    assert.equal(c.stripped, true);
  }
  const click = walks.cleanWalkEvent({ action: "click", role: "button", name: "Guardar", x: 311, y: 422, selector: "#app > div:nth-child(3) button", outerHTML: "<button>" });
  assert.deepEqual(click.step, { action: "click", role: "button", name: "Guardar" });
  assert.deepEqual(walks.cleanWalkEvent({ action: "open", path: `/pedidos?token=${SECRET}#a` }).step, { action: "open", path: "/pedidos" });
  assert.equal(walks.cleanWalkEvent({ action: "mousemove", x: 1, y: 2 }).step, null);
  assert.equal(walks.cleanWalkEvent("type").step, null);
  const a = walks.appendSteps([], [
    { action: "type", role: "textbox", name: "Nombre", text: "An" },
    { action: "type", role: "textbox", name: "Nombre", text: "Ana" },
    { action: "click", role: "button", name: "Guardar" },
    { action: "click", role: "button", name: "Guardar" },
  ]);
  assert.deepEqual(a.steps.map((s) => s.text ?? s.name), ["Ana", "Guardar"]);
});

test("I84-3: step lines and the owner's words are plain Spanish", () => {
  assert.equal(walkWords.stepLine({ action: "click", role: "button", name: "Guardar" }), 'pulsa el botón "Guardar"');
  assert.equal(walkWords.stepLine({ action: "type", role: "textbox", name: "Nombre", text: "Ana" }), 'escribe "Ana" en "Nombre"');
  assert.equal(walkWords.stepLine({ action: "type", role: "textbox", name: "Contraseña", secret: true }), 'rellena "Contraseña" (lo escrito no se guarda)');
  assert.equal(walkWords.stepLine({ action: "see", text: "Guardado" }), 'aparece "Guardado"');
  assert.equal(walkWords.WALK_WORDS.es.okButton, "Así está bien");
  assert.equal(walkWords.WALK_WORDS.es.record, "Grabar mi recorrido");
  assert.equal(walkWords.WALK_WORDS.es.recording, "Grabando tu recorrido");
  assert.equal(walkWords.statusWords("needs_review", "es"), "sin revisar");
  assert.equal(walkWords.repairLine({ step: 2, before: { action: "click", role: "button", name: "Guardar" }, after: { action: "click", role: "button", name: "Guardar cliente" } }, "es"), 'Paso 3 reparado: antes «pulsa el botón "Guardar"», ahora «pulsa el botón "Guardar cliente"»');
  assert.equal(walkWords.replayTrouble({ replays: [{ version: "old", outcome: "error", step: 2, note: "secret_unreplayable", source: "plania", at: "" }] }), "secret");
});

// ---- The replayer at its own level: a fake page

test("I84-3 check 3: replayWalk finds each step by role and name: passed, a missing see is failed, a missing target is target_not_found; Chrome missing is an error", async () => {
  const steps = [
    { action: "open", path: "/clientes" },
    { action: "type", role: "textbox", name: "Nombre", text: "Ana" },
    { action: "click", role: "button", name: "Guardar" },
    { action: "see", text: "Guardado" },
  ];
  const frames: number[] = [];
  const passed = await replayWalk({ steps, base: "http://127.0.0.1:3302/", checkout: TMP }, { ...replayDeps, onStep: (i) => void frames.push(i) });
  assert.deepEqual([passed.outcome, passed.step, passed.note], ["passed", null, null]);
  assert.deepEqual(frames, [0, 1, 2, 3], "a still after every step, for the proof clip");
  const notSeen = await replayWalk({ steps: [...steps.slice(0, 3), { action: "see", text: "Borrado" }], base: "http://127.0.0.1:3302", checkout: TMP }, replayDeps);
  assert.deepEqual([notSeen.outcome, notSeen.step], ["failed", 3]);
  const gone = await replayWalk({ steps, base: "http://127.0.0.1:3301", checkout: TMP }, replayDeps);
  assert.deepEqual([gone.outcome, gone.step], ["target_not_found", 2]);
  const noChrome = await replayWalk({ steps, base: "http://127.0.0.1:3302", checkout: TMP }, { ...replayDeps, launch: async () => Promise.reject(new Error("no chrome")) });
  assert.deepEqual([noChrome.outcome, noChrome.note], ["error", "no_browser"]);
  // The step's script looks the target up by accessible name, never a selector the walk carried.
  const script = stepScript({ action: "click", role: "button", name: "Guardar" });
  assert.match(script, /aria-label/);
  assert.match(script, /label\[for=/);
});

test("I84-3 check 3: a secret step is filled with a fresh password set through the project's password_command; without a test user the replay is an error, secret_unreplayable", async () => {
  const steps = [
    { action: "open", path: "/entrar" },
    { action: "type", role: "textbox", name: "Clave", secret: true as const },
    { action: "click", role: "button", name: "Guardar" },
  ];
  typed.length = 0;
  execs.length = 0;
  const r = await replayWalk({ steps, base: "http://127.0.0.1:3302", checkout: TMP, session: SESSION }, replayDeps);
  assert.equal(r.outcome, "passed");
  assert.deepEqual(execs, [{ command: "node scripts/set-password.js prueba@example.com", stdin: `${PW}\n${PW}\n` }]);
  assert.deepEqual(typed, [PW], "the fresh password went into the field");
  assert.ok(!JSON.stringify(r).includes(PW), "and nowhere in what the replay returns");
  const launched = launches;
  const none = await replayWalk({ steps, base: "http://127.0.0.1:3302", checkout: TMP }, replayDeps);
  assert.deepEqual([none.outcome, none.step, none.note], ["error", 1, "secret_unreplayable"]);
  assert.equal(launches, launched, "no browser is started for a walk that cannot be replayed");
});

// ---- Check 1 end to end: the preview through Plania, recorded, stored as intent

let walkId = "";

test("I84-3 #1: the preview opens through Plania's proxy, owner only, with the recorder; a recorded walk is stored as intent with no secret value", async () => {
  // Without the world: nothing starts, and the card's read is refused (the block shows nothing).
  await setSettings(baseSettings(false));
  assert.equal((await http2("POST", `/api/projects/tienda/world/${KEY}/walks`, { behaviour_id: behaviourId })).json.error, "WORLD_OFF");
  assert.equal((await http2("GET", `/api/projects/tienda/world/${KEY}`)).json.error, "WORLD_OFF");
  assert.equal((await q(`select count(*)::int as n from walks where project_id = $1`, [pid]))[0]!.n, 0);
  await setSettings(baseSettings());
  assert.equal((await http2("POST", `/api/projects/tienda/world/${KEY}/walks`, { behaviour_id: behaviourId }, { Authorization: `Bearer ${TEST_BEARER}`, "Content-Type": "application/json" })).status, 401);
  assert.equal((await http2("POST", `/api/projects/tienda/world/${KEY}/walks`, { behaviour_id: "00000000-0000-4000-8000-000000000000" })).json.error, "BEHAVIOUR_NOT_FOUND");
  await writes.createTask(db, { project: "tienda", key: "TND-9", title: "Sin copia", scope: "s", checks: ["c"] }, webCtx);
  const off = await http2("POST", `/api/projects/tienda/world/TND-9/walks`, { behaviour_id: behaviourId });
  assert.equal(off.json.error, "WORLD_UNAVAILABLE");
  assert.equal(off.json.reason, "no_preview_running");
  const started = await http2("POST", `/api/projects/tienda/world/${KEY}/walks`, { behaviour_id: behaviourId });
  assert.equal(started.status, 200, started.text);
  walkId = started.json.walk.id;
  const proxyPort = walkProxyPort(walkId)!;
  assert.match(started.json.url, new RegExp(`^http://(localhost|127\\.0\\.0\\.1):${proxyPort}/$`));
  assert.equal((await fetchLocal(proxyPort, "/")).status, 401);
  const cookie = `${SESSION_COOKIE}=${createSession()}; app_session=abc`;
  const page = await fetchLocal(proxyPort, "/", { headers: { cookie } });
  assert.equal(page.status, 200);
  assert.ok(page.text.includes(`<script src="${WALK_RECORDER_PATH}"></script>`), page.text);
  assert.ok(page.text.includes("<button>Guardar</button>"));
  assert.equal(seenCookies.at(-1), "app_session=abc", "the preview never sees Plania's cookie");
  assert.equal((await fetchLocal(proxyPort, "/app.js", { headers: { cookie } })).text, "console.log(1)");
  assert.equal((await fetchLocal(proxyPort, WALK_RECORDER_PATH, { headers: { cookie } })).text, RECORDER_JS);

  const events = [
    { action: "open", path: `/clientes?token=${SECRET}` },
    { action: "type", role: "textbox", name: "Nombre", text: `Ana ${MARKER}`, x: 12, y: 40 },
    { action: "type", role: "textbox", name: "Clave", text: SECRET, field_type: "password" },
    { action: "type", role: "textbox", name: "Tarjeta", text: CARD, autocomplete: "cc-number" },
    { action: "click", role: "button", name: "Guardar", x: 311, y: 422, selector: "form > button" },
  ];
  assert.equal((await fetchLocal(proxyPort, WALK_EVENTS_PATH, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ events }) })).status, 401);
  const posted = await fetchLocal(proxyPort, WALK_EVENTS_PATH, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ events }) });
  assert.equal(posted.status, 200, posted.text);
  assert.equal(JSON.parse(posted.text).stripped, 2);
  const more = await http2("POST", `/api/projects/tienda/world/${KEY}/walks/${walkId}/events`, { events: [{ action: "see", role: "status", text: "Guardado" }] });
  assert.equal(more.status, 200, more.text);

  const row = (await q(`select * from walks where id = $1`, [walkId]))[0]!;
  assert.deepEqual(row.steps, [
    { action: "open", path: "/clientes" },
    { action: "type", role: "textbox", name: "Nombre", text: `Ana ${MARKER}` },
    { action: "type", role: "textbox", name: "Clave", secret: true },
    { action: "type", role: "textbox", name: "Tarjeta", secret: true },
    { action: "click", role: "button", name: "Guardar" },
    { action: "see", role: "status", text: "Guardado" },
  ]);
  assert.equal(row.stripped, 2);
  const stored = JSON.stringify(await q(`select * from walks where project_id = $1`, [pid]));
  for (const bad of [SECRET, CARD, '"x":', '"y":', "selector", "token="]) assert.ok(!stored.includes(bad), `the stored walk holds ${bad}`);
  // The card reads the walk while it records.
  const listed = (await http2("GET", `/api/projects/tienda/world/${KEY}/walks`)).json.walks.find((w: Json) => w.id === walkId);
  assert.equal(listed.state, "recording");
  assert.equal(listed.lines.length, 6);
  await assert.rejects(walks.appendWalkEvents(db, { project: "tienda", key: KEY, walk_id: walkId, events }, { actor: AGENT }), (e: Json) => e.code === "VERIFIER_ONLY");
  await assert.rejects(walks.startWalk(db, { project: "tienda", key: KEY, behaviour_id: behaviourId }, { actor: AGENT }), (e: Json) => e.code === "VERIFIER_ONLY");
});

// ---- Check 2: «Así está bien» creates or replaces the behaviour's scenario

let verifierScenario = "";
let walkScenario = "";

test("I84-3 #2: «Así está bien» makes the walk the behaviour's scenario, superseding the verifier's (kept, results kept); only the owner's screen can", async () => {
  const verifier = await mcpAs(verifierRun);
  const written = await call(verifier, "write_scenario", { project: "tienda", key: KEY, behaviour_id: behaviourId, steps: ["Guardar un cliente"], check: "node check.js", actor: AGENT });
  assert.equal(written.__error, undefined, written.__raw);
  verifierScenario = written.scenario.id;
  await call(verifier, "record_scenario_result", { project: "tienda", scenario_id: verifierScenario, version: "old", commit: OLD, passed: false, actor: AGENT });

  const worker = await mcpAs(workerRun);
  const names = (await worker.listTools()).tools.map((t) => t.name).filter((n) => /walk/.test(n));
  assert.deepEqual(names.sort(), ["record_walk_replay", "repair_walk_step"], "no MCP tool saves a walk");
  await assert.rejects(walks.approveWalk(db, { project: "tienda", key: KEY, walk_id: walkId }, { actor: AGENT }), (e: Json) => e.code === "VERIFIER_ONLY");

  const saved = await http2("POST", `/api/projects/tienda/world/${KEY}/walks/${walkId}/ok`);
  assert.equal(saved.status, 200, saved.text);
  walkScenario = saved.json.scenario.id;
  assert.deepEqual(saved.json.superseded, [verifierScenario]);
  assert.equal(saved.json.replaced, true);
  assert.equal(walkProxyPort(walkId), null, "the walk's proxy stops once saved");
  assert.equal((await http2("POST", `/api/projects/tienda/world/${KEY}/walks/${walkId}/ok`)).json.error, "WALK_CLOSED");
  const s = (await q(`select * from scenarios where id = $1`, [walkScenario]))[0]!;
  assert.equal(s.behaviour_id, behaviourId);
  assert.equal(s.check, `plania:replay-walk ${walkId}`);
  assert.equal(s.run_id, null);
  assert.deepEqual(s.steps.slice(0, 3), ["abre la página /clientes", `escribe "Ana ${MARKER}" en "Nombre"`, 'rellena "Clave" (lo escrito no se guarda)']);
  const w = (await q(`select saved_at, changed_at, created_at from walks where id = $1`, [walkId]))[0]!;
  assert.equal(w.saved_at.getTime(), w.changed_at.getTime(), "saved_at and changed_at are one reading");
  assert.equal(w.saved_at.getTime(), s.created_at.getTime());
  assert.ok(await q(`select id from scenarios where id = $1`, [verifierScenario]).then((r) => r.length === 1));
  assert.equal((await q(`select count(*)::int as n from scenario_results where scenario_id = $1`, [verifierScenario]))[0]!.n, 1);
  const ownerSees = (await http2("GET", `/api/projects/tienda/world/${KEY}`)).json;
  const b = ownerSees.behaviours.find((x: Json) => x.id === behaviourId);
  assert.equal(b.scenarios, 1);
  assert.equal(b.hidden.find((h: Json) => h.id === verifierScenario).superseded, true);
  assert.equal(b.hidden.find((h: Json) => h.id === verifierScenario).proof, "superseded");
  const mine = b.hidden.find((h: Json) => h.id === walkScenario);
  assert.equal(mine.walk.id, walkId);
  assert.equal(mine.walk.lines[4], 'pulsa el botón "Guardar"');

  // On a behaviour with no scenario yet, «Así está bien» creates its first one; an empty walk is refused.
  const second = (await http2("POST", `/api/projects/tienda/world/${KEY}/behaviours`, { text: "Cuando yo busco un cliente, lo veo en la lista" })).json.behaviour.id;
  const w2 = (await http2("POST", `/api/projects/tienda/world/${KEY}/walks`, { behaviour_id: second })).json.walk.id;
  assert.equal((await http2("POST", `/api/projects/tienda/world/${KEY}/walks/${w2}/ok`)).json.error, "WALK_EMPTY");
  await http2("POST", `/api/projects/tienda/world/${KEY}/walks/${w2}/events`, { events: [{ action: "type", name: "Buscar", text: "Ana" }, { action: "see", text: "Ana Pérez" }] });
  const created = await http2("POST", `/api/projects/tienda/world/${KEY}/walks/${w2}/ok`);
  assert.equal(created.status, 200, created.text);
  assert.deepEqual(created.json.superseded, []);
  assert.equal(created.json.replaced, false);
  // A third walk, discarded: nothing it recorded counts.
  const w3 = (await http2("POST", `/api/projects/tienda/world/${KEY}/walks`, { behaviour_id: second })).json.walk.id;
  assert.equal((await http2("POST", `/api/projects/tienda/world/${KEY}/walks/${w3}/discard`)).json.walk.state, "discarded");
  assert.equal((await http2("POST", `/api/projects/tienda/world/${KEY}/walks/${w3}/events`, { events: [{ action: "see", text: "x" }] })).json.error, "WALK_CLOSED");
  await http2("POST", `/api/projects/tienda/world/${KEY}/behaviours/${second}`, { state: "retired" });
});

// ---- Check 3: Plania replays the walk; one that no longer replays is «sin revisar», never passing

const toReview = async () => {
  const cur = (await q(`select version from tasks where project_id = $1 and key = $2`, [pid, KEY]))[0]!;
  return writes.setTask(db, { project: "tienda", key: KEY, version: cur.version, status: "In review" }, { actor: AGENT }).then(
    () => null,
    (e: Json) => e,
  );
};
const replays = () => q(`select version, "commit", outcome, step, source from walk_replays where walk_id = $1 order by at`, [walkId]);
const walkResults = () => q(`select version, "commit", outcome, "by", lane from scenario_results where scenario_id = $1 order by at`, [walkScenario]);
const status = async () => (await call(await mcpAs(workerRun), "list_behaviours", { project: "tienda", key: KEY })).behaviours.find((x: Json) => x.id === behaviourId).status as string;

test("I84-3 check 3: Plania's pass replays the walk itself (never the shell): old misses the button, a failure; new passes; the walk is proven", async () => {
  typed.length = 0;
  execs.length = 0;
  opens = [];
  const r = await pass();
  assert.deepEqual(opens, ["old", "new"]);
  assert.deepEqual(shellCalls, [], "a plania:replay-walk check never reaches the shell, and no wall probe runs for it");
  assert.deepEqual(r.versions.map((v) => [v.version, v.ran, v.passed, v.failed, v.errors]), [["old", 1, 0, 1, 0], ["new", 1, 1, 0, 0]]);
  assert.deepEqual((await replays()).map((x) => [x.version, x.outcome, x.step, x.source]), [["old", "target_not_found", 4, "plania"], ["new", "passed", null, "plania"]]);
  assert.deepEqual((await walkResults()).map((x) => [x.version, x.commit, x.outcome, x.by, x.lane]), [["old", OLD, "failed", "plania", "sandbox"], ["new", NEW, "passed", "plania", "entrega"]]);
  // Both secret steps were filled with the password just set on the test user; it is stored nowhere.
  assert.equal(execs.length, 2, "one fresh password per replay");
  assert.deepEqual(typed.filter((x) => x === PW).length, 4);
  for (const table of ["walks", "walk_replays", "scenario_results", "events", "domain_events"]) assert.ok(!JSON.stringify(await q(`select * from ${table} where project_id = $1`, [pid])).includes(PW), `the password is in ${table}`);
  const de = await q(`select type, payload from domain_events where project_id = $1 and payload->>'walk_id' = $2 order by seq`, [pid, walkId]);
  assert.deepEqual(de.map((e) => [e.type, e.payload.version]), [["scenario.failed", "old"], ["scenario.passed", "new"]]);
  assert.equal(await status(), "proven");
  // The next pass at the same versions replays nothing (cached).
  opens = [];
  const again = await pass();
  assert.deepEqual(again.versions.map((v) => v.skipped_cached), [1, 1]);
  assert.deepEqual(opens, []);
});

test("I84-3 check 3: a verifier's record_walk_replay is a note: no result, no review, never proof", async () => {
  const verifier = await mcpAs(verifierRun);
  const worker = await mcpAs(workerRun);
  const replay = (version: string, commit: string, outcome: string, extra: Json = {}) => ({ project: "tienda", scenario_id: walkScenario, version, commit, outcome, actor: AGENT, ...extra });
  assert.equal((await call(worker, "record_walk_replay", replay("new", NEW, "passed"))).__error, "VERIFIER_ONLY");
  assert.equal((await call(verifier, "record_walk_replay", { ...replay("new", NEW, "passed"), scenario_id: verifierScenario })).__error, "WALK_NOT_FOUND");
  assert.equal((await call(verifier, "record_walk_replay", replay("new", OLD, "passed"))).__error, "SCENARIO_WRONG_VERSION");
  assert.equal((await call(verifier, "record_walk_replay", { ...replay("new", NEW, "passed"), scenario_id: "00000000-0000-4000-8000-000000000000" })).__error, "SCENARIO_NOT_FOUND");
  assert.equal((await call(verifier, "record_walk_replay", replay("new", NEW, "target_not_found"))).__error, "WALK_STEP_INVALID");
  const before = (await walkResults()).length;
  const noted = await call(verifier, "record_walk_replay", replay("new", NEW, "target_not_found", { step: 4, note: `button gone ${MARKER}` }));
  assert.equal(noted.counted, false, noted.__raw);
  assert.equal((await walkResults()).length, before, "no result");
  assert.equal((await q(`select review from walks where id = $1`, [walkId]))[0]!.review, "ok", "no review change");
  assert.equal((await replays()).at(-1)!.source, "verifier");
  assert.equal(await status(), "proven", "a verifier cannot un-prove (or prove) a walk");
});

test("I84-3 check 3: after a redesign Plania's replay cannot find the button on the new version: «sin revisar», not passing, not proof, no In review", async () => {
  versions = { old: OLD, new: NEWER };
  newApp = { targets: ["nombre", "clave", "tarjeta", "guardar cliente"], texts: ["Clientes"], after: { "guardar cliente": "Guardado" } };
  const before = (await walkResults()).length;
  opens = [];
  const r = await pass();
  assert.deepEqual(opens, ["new"], "old is cached at the same merge base");
  assert.equal(r.versions[1]!.needs_review, 1);
  assert.equal((await walkResults()).length, before, "no result: it neither failed nor passed");
  assert.deepEqual((await replays()).at(-1), { version: "new", commit: NEWER, outcome: "target_not_found", step: 4, source: "plania" });
  const seen = await status();
  assert.equal(seen, "needs_review");
  assert.equal(walkWords.statusWords(seen as never, "es"), "sin revisar");
  const ownerWalk = (await http2("GET", `/api/projects/tienda/world/${KEY}`)).json.behaviours.find((x: Json) => x.id === behaviourId).hidden.find((h: Json) => h.id === walkScenario).walk;
  assert.deepEqual([ownerWalk.review, ownerWalk.review_step], ["needs_review", 4]);
  // The superseded verifier scenario does not rescue it, and the ticket cannot reach In review on it.
  const tid = (await q(`select id from tasks where project_id = $1 and key = $2`, [pid, KEY]))[0]!.id;
  await waiveCheck(db, { project: "tienda", key: KEY, n: 1, reason: "test" }, webCtx);
  await q(`update tasks set status = 'In progress', owner = $2, claimed_at = now() - interval '2 minutes', lease_until = now() + interval '1 hour' where id = $1`, [tid, JSON.stringify(AGENT)]);
  await q(`insert into results (task_id, kind, verdict, cite, actor) values ($1, 'test', 'pass', 'node --test: 3 pass', $2)`, [tid, JSON.stringify(AGENT)]);
  const refused = await toReview();
  assert.equal(refused?.code, "SCENARIO_NOT_PROOF", JSON.stringify(refused));
  assert.equal(refused.detail.behaviours.find((x: Json) => x.id === behaviourId).status, "needs_review");
  assert.ok(!JSON.stringify(refused.detail).includes(MARKER));
});

// ---- Check 4: a repair is recorded with before and after, shown on the owner's data, and queues Plania's pass

test("I84-3 #4: a verifier repairs the step; before, after, who and when are kept and on the owner's route; earlier results stop counting and Plania replays both versions", async () => {
  const verifier = await mcpAs(verifierRun);
  const worker = await mcpAs(workerRun);
  const afterStep = { action: "click", role: "button", name: "Guardar cliente" };
  const repair = (extra: Json) => ({ project: "tienda", scenario_id: walkScenario, step: 4, after: afterStep, actor: AGENT, ...extra });
  assert.equal((await call(worker, "repair_walk_step", repair({}))).__error, "VERIFIER_ONLY");
  assert.equal((await call(verifier, "repair_walk_step", repair({ step: 99 }))).__error, "WALK_STEP_INVALID");
  assert.equal((await call(verifier, "repair_walk_step", repair({ step: 2, after: { action: "type", role: "textbox", name: "Clave", text: SECRET } }))).__error, "WALK_STEP_INVALID");
  assert.equal((await call(verifier, "repair_walk_step", repair({ step: 2, after: { action: "type", role: "textbox", name: "Acceso", text: SECRET } }))).__error, "WALK_STEP_INVALID", "a secret step stays secret");
  assert.ok(!JSON.stringify(await q(`select * from walks where project_id = $1`, [pid])).includes(SECRET));

  setDeps(true);
  opens = [];
  const fixed = await call(verifier, "repair_walk_step", repair({ note: `the button was renamed ${MARKER}` }));
  assert.equal(fixed.repaired, true, fixed.__raw);
  const rows = await q(`select * from walk_repairs where walk_id = $1`, [walkId]);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0]!.before, { action: "click", role: "button", name: "Guardar" });
  assert.deepEqual(rows[0]!.after, afterStep);
  assert.equal(rows[0]!.run_id, verifierRun);
  const w = (await q(`select changed_at, review from walks where id = $1`, [walkId]))[0]!;
  assert.equal(w.changed_at.getTime(), rows[0]!.at.getTime(), "the repair and the walk's change are one reading");
  assert.equal((await q(`select text from behaviours where id = $1`, [behaviourId]))[0]!.text, BEHAVIOUR, "the behaviour's words never change");
  // The repair queued Plania's pass on old and new: earlier results no longer count, so both are replayed.
  await checks.checksSettled();
  setDeps(false);
  assert.deepEqual(opens, ["old", "new"]);
  const late = (await walkResults()).slice(-2);
  assert.deepEqual(late.map((x) => [x.version, x.outcome]), [["old", "failed"], ["new", "passed"]]);
  assert.equal(await status(), "proven");
  assert.notEqual((await toReview())?.code, "SCENARIO_NOT_PROOF");

  // The owner's screen data: the repair with before and after, as data and as lines.
  const ownerSees = (await http2("GET", `/api/projects/tienda/world/${KEY}`)).json;
  const ow = ownerSees.behaviours.find((x: Json) => x.id === behaviourId).hidden.find((h: Json) => h.id === walkScenario).walk;
  assert.equal(ow.repairs.length, 1);
  assert.equal(ow.repairs[0].step, 4);
  assert.equal(ow.repairs[0].before_line, 'pulsa el botón "Guardar"');
  assert.equal(ow.repairs[0].after_line, 'pulsa el botón "Guardar cliente"');
  assert.equal(ow.repairs[0].run_id, verifierRun);
  const list = (await http2("GET", `/api/projects/tienda/world/${KEY}/walks`)).json;
  const listed = list.walks.find((x: Json) => x.id === walkId);
  assert.equal(listed.repairs.length, 1);
  assert.deepEqual(
    listed.replays.map((r: Json) => [r.source, r.outcome]),
    [["plania", "target_not_found"], ["plania", "passed"], ["verifier", "target_not_found"], ["plania", "target_not_found"], ["plania", "target_not_found"], ["plania", "passed"]],
  );
});

test("I84-3 #4: results recorded before a repair stop counting until replayed (the walk's clock, not the transaction's)", async () => {
  const p = await project();
  const sRow = { id: walkScenario, behaviourId };
  // A repair moves changed_at past every result: unproven until Plania replays again.
  await q(`update walks set changed_at = now() + interval '1 second' where id = $1`, [walkId]);
  assert.equal(await status(), "unproven");
  await new Promise((r) => setTimeout(r, 1100));
  await walks.recordWalkReplay(db, { project: "tienda", scenario_id: sRow.id, version: "old", commit: OLD, outcome: "target_not_found", step: 4 }, { source: "plania", lane: "sandbox" }, checks.CHECKS_CTX);
  const out = await walks.recordWalkReplay(db, { project: "tienda", scenario_id: sRow.id, version: "new", commit: NEWER, outcome: "passed" }, { source: "plania", lane: "entrega" }, checks.CHECKS_CTX);
  assert.equal(out.proof, "proven");
  assert.equal(await status(), "proven");
  // A replay that could not run is kept and never counts.
  const err = await walks.recordWalkReplay(db, { project: "tienda", scenario_id: sRow.id, version: "new", commit: NEWER, outcome: "error", note: "secret_unreplayable" }, { source: "plania", lane: "entrega" }, checks.CHECKS_CTX);
  assert.equal(err.counted, false);
  assert.equal(await status(), "proven");
  assert.ok(p);
});

// ---- Hiding: walks, replays and repairs reach only the verifier and the owner

test("I84-3 hiding: nothing a worker token can read holds a walk's step, a replay's note or a repair", async () => {
  const worker = await mcpAs(workerRun);
  const anon = await mcpAs(null);
  const seen: string[] = [];
  const leaks: string[] = [];
  const look = (where: string, text: string) => {
    seen.push(where);
    if (text.includes(MARKER)) leaks.push(where);
  };
  const { tools } = await worker.listTools();
  const reads = tools.filter((t) => t.annotations?.readOnlyHint);
  const known: Json = { project: "tienda", key: KEY, keys: [KEY], query: "cliente", actor: AGENT, limit: 50 };
  for (const c of [worker, anon]) {
    for (const t of reads) {
      const schema = t.inputSchema as { properties?: Record<string, Json>; required?: string[] };
      const args: Json = {};
      for (const [name, prop] of Object.entries(schema.properties ?? {})) {
        if (name in known) args[name] = known[name];
        else if ((schema.required ?? []).includes(name)) args[name] = prop.type === "number" || prop.type === "integer" ? 1 : prop.type === "boolean" ? false : prop.type === "array" ? [] : prop.type === "object" ? {} : "x";
      }
      const r = await c.callTool({ name: t.name, arguments: args }).catch((e: unknown) => ({ content: [{ text: String(e) }] }));
      look(`tool ${t.name}`, JSON.stringify(r));
    }
    for (const [name, args] of [
      ["start", { project: "tienda", key: KEY, actor: AGENT }],
      ["get_context", { project: "tienda", key: KEY }],
      ["list_events", { project: "tienda", limit: 500 }],
      ["get_digest", {}],
      ["record_walk_replay", { project: "tienda", scenario_id: walkScenario, version: "new", commit: NEWER, outcome: "passed", actor: AGENT }],
      ["repair_walk_step", { project: "tienda", scenario_id: walkScenario, step: 0, after: { action: "see", text: "x" }, actor: AGENT }],
    ] as const) {
      look(`tool ${name} (again)`, JSON.stringify(await c.callTool({ name, arguments: args as Json }).catch((e: unknown) => String(e))));
    }
  }
  look("worker prompt block", String(await records.worldBlock(db, { project: await project(), taskKey: KEY, role: "taller" })));
  look("events", JSON.stringify(await q(`select * from events where project_id = $1`, [pid])));
  look("domain events", JSON.stringify(await q(`select * from domain_events where project_id = $1`, [pid])));
  const bearer = { Authorization: `Bearer ${TEST_BEARER}` };
  for (const url of ["/bot/v1/digest", "/bot/v1/projects", "/bot/v1/running", "/bot/v1/inbox", "/bot/v1/events?project=tienda", "/api/export/tienda.json", "/api/export-all", `/api/projects/tienda/world/${KEY}`, `/api/projects/tienda/world/${KEY}/walks`]) {
    const r = await http2("GET", url, undefined, bearer);
    look(`GET ${url} (${r.status})`, r.text);
  }
  assert.equal((await http2("GET", `/api/projects/tienda/world/${KEY}/walks`, undefined, bearer)).status, 401);
  assert.deepEqual(leaks, [], `leaked at: ${leaks.join(", ")}`);
  assert.ok(seen.length > 40, `places scanned: ${seen.length}`);
  // Sanity: the marker is in the walk, a replay's note and a repair, so the scan could have found it; the verifier sees it.
  assert.ok(JSON.stringify(await q(`select * from walks where project_id = $1`, [pid])).includes(MARKER));
  assert.ok(JSON.stringify(await q(`select * from walk_replays where project_id = $1`, [pid])).includes(MARKER));
  assert.ok(JSON.stringify(await q(`select * from walk_repairs where project_id = $1`, [pid])).includes(MARKER));
  assert.ok((await call(await mcpAs(verifierRun), "list_behaviours", { project: "tienda", key: KEY })).__raw.includes(MARKER));
  // The verifier's prompt says Plania replays, and how to repair.
  const vblock = await records.worldBlock(db, { project: await project(), taskKey: KEY, role: "qa" });
  assert.match(vblock!, /Plania replays its steps itself/);
  assert.match(vblock!, /repair_walk_step/);
});
