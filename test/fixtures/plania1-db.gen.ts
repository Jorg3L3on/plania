// PLA-I83-8 (fork PLA-I3-20, plania1-store.gen.ts): writes test/fixtures/plania1-db.sql, the rows a Plania 1 database
// holds after main's code worked a project, for test/plania1-db.test.ts (Cimientos starts on a database main filled).
//
// The committed fixture was made by running this file on main's code, from a detached worktree of main, against that
// worktree's own throwaway plania_test_<hash> database (never the plania database):
//   git worktree add --detach ~/Developer/Projects/plania-wt-p1 origin/main
//   cp test/fixtures/plania1-db.gen.ts ~/Developer/Projects/plania-wt-p1/test/fixtures/
//   cd ~/Developer/Projects/plania-wt-p1 && pnpm install --frozen-lockfile
//   node --import tsx test/fixtures/plania1-db.gen.ts <this checkout>/test/fixtures
//   cd - && git worktree remove --force ~/Developer/Projects/plania-wt-p1
// It writes plania1-db.sql (pg_dump --data-only --inserts of the database it filled) and plania1-db.files.json (main's
// migration file names and commit) into the folder named on its command line. It drives Plania 1 the way its users do:
// MCP tools for the plan, and rows for what the runner and the pollers write (a run, a merge). Run it again when main's
// schema moves before the Cimientos PR merges.
import { execFileSync } from "node:child_process";
import { readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { resetTestDb, TEST_DATABASE_URL, TEST_DB, useTestEnv } from "../helpers.js";

const out = process.argv[2];
if (!out) throw new Error("usage: node --import tsx test/fixtures/plania1-db.gen.ts <folder to write the fixture into>");
if (!/^plania_test_[0-9a-f]{6}$/.test(TEST_DB)) throw new Error(`refused: ${TEST_DB} is not a throwaway test database`);

useTestEnv();
const { makeDb } = await import("../../src/db/client.js");
const { createMcpServer } = await import("../../src/mcp/register.js");

type Json = Record<string, any>;
const A = { agent: "Claude Code", session_id: "p1-session", machine: "mac", model: "fixture" };
const PO = { agent: "Claude Code", session_id: "p1-po", machine: "mac", model: "fixture" };

const raw = await resetTestDb();
const { db, close } = makeDb();
const server = createMcpServer(db);
const [ct, st] = InMemoryTransport.createLinkedPair();
await server.connect(st);
const client = new Client({ name: "fixture", version: "1" });
await client.connect(ct);
async function call(name: string, args: Json, actor: Json = A): Promise<Json> {
  const r = (await client.callTool({ name, arguments: { actor, ...args } })) as { isError?: boolean; content: { text: string }[] };
  if (r.isError) throw new Error(`${name}: ${r.content[0]!.text}`);
  return JSON.parse(r.content[0]!.text) as Json;
}

const P = "workia";
const pid = (await raw.query(`select id from projects where slug = $1`, [P])).rows[0].id as string;
await call("set_project", { project: P, version: (await call("get_project", { project: P })).version, body: "Workia: the fixture's product.", rules: "Spanish on screen.", settings: { github: { repo: "example/workia" }, branch_pattern: "^plania/[a-z0-9-]+$" } });

// An idea, an initiative with tickets in several statuses, and a standalone ticket.
const idea = await call("create_task", { project: P, kind: "idea", title: "Una idea del dueño", scope: "Que el cliente vea su pedido." }, PO);
const ini = await call("create_task", { project: P, kind: "initiative", title: "Pedidos visibles", scope: "The order page.", integration_branch: "plania/pedidos" }, PO);
const tk = async (title: string, extra: Json = {}) =>
  (await call("create_task", { project: P, parent_key: ini.key, title, work_type: "code", scope: `Do ${title}.`, checks: ["It works", "It is tested"], ...extra }, PO)).key as string;
const backlog = await tk("Backlog ticket");
const ready = await tk("Ready ticket", { phase: 1 });
await call("set_task", { project: P, key: ready, status: "Ready", version: (await call("get_task", { project: P, key: ready })).version }, PO);
const working = await tk("Ticket in progress", { phase: 2 });
const review = await tk("Ticket in review", { phase: 3 });
const merged = await tk("Merged ticket", { phase: 4 });
const asking = await tk("Ticket waiting on the owner", { phase: 5 });
const blocked = await tk("Blocked ticket", { phase: 6, blocked_by: [ready] });
const standalone = (await call("create_task", { project: P, title: "Standalone research", work_type: "research", scope: "Look around.", checks: ["A doc"] }, PO)).key as string;

// A claim that is still held, with a note and a comment.
for (const key of [working, review, merged, asking]) await call("set_task", { project: P, key, status: "Ready", version: (await call("get_task", { project: P, key })).version }, PO);
await call("start", { project: P, key: working, workspace: { branch: "plania/pedidos", worktree_path: "/Users/owner/wt/pedidos" }, ttl_minutes: 240 });
await call("set_task", { project: P, key: working, note: "Half done: the list renders, the detail does not yet (ñ, «comillas»)." });
await call("comment", { project: P, key: working, body: "Una nota para el equipo." });

// A delivery: claimed, evidence, finish → In review.
await call("start", { project: P, key: review, workspace: { branch: "plania/pedidos", worktree_path: "/Users/owner/wt/pedidos-2" } }, { ...A, session_id: "p1-review" });
await call("finish", { project: P, key: review, branch: "plania/pedidos", no_pr_reason: "fixture", result: { kind: "test", verdict: "pass", cite: "pnpm test: 12 pass", commit: "abcdef1", check_ns: [1, 2], counts: { pass: 12, fail: 0 } } }, { ...A, session_id: "p1-review" });

// Another delivery that the pollers then see merged (written as rows, as they do).
await call("start", { project: P, key: merged, workspace: { branch: "plania/pedidos", worktree_path: "/Users/owner/wt/pedidos-3" } }, { ...A, session_id: "p1-merged" });
await call("finish", { project: P, key: merged, branch: "plania/pedidos", no_pr_reason: "fixture", result: { kind: "test", verdict: "pass", cite: "pnpm test: 9 pass", commit: "abcdef0", check_ns: [1, 2] } }, { ...A, session_id: "p1-merged" });
const m = (await raw.query(`select id from tasks where project_id = $1 and key = $2`, [pid, merged])).rows[0].id as string;
await raw.query(`update tasks set status = 'Merged', status_changed_at = now(), version = version + 1, updated_at = now() where id = $1`, [m]);
await raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload) values ($1, $2, $3, 'task.status', '{"agent":"plania","session_id":"system"}', '{"from":"In review","to":"Merged","reason":"pr merged"}')`, [pid, m, merged]);

// A question the owner has not answered (the ticket waits in Needs owner), a pinned decision, a doc, tokens.
await call("ask", { project: P, key: asking, question: "¿Mostramos el total con impuestos?", options: ["Sí", "No"] }, PO);
await call("add_decision", { project: P, text: "Orders are read from the shop's API, never scraped.", pin: true, task_key: ini.key }, PO);
await call("attach_doc", { project: P, key: ini.key, title: "Plan de pedidos", markdown: "# Plan\n\n- Lista\n- Detalle\n" }, PO);

// What the runner writes for a run: queued, running, ended (ok), on the ticket in review.
const agent = (await raw.query(`insert into agents (slug, name, role, kind, adapter, project_id, role_template) values ('taller-workia', 'Taller Workia', 'taller', 'bot', 'claude_code', $1, 'taller') returning id`, [pid])).rows[0].id as string;
const run = (await raw.query(`insert into agent_runs (agent_id, project_id, task_key, role, status, work_key) values ($1, $2, $3, 'taller', 'queued', $4) returning id`, [agent, pid, review, `task:${review}`])).rows[0].id as string;
await raw.query(`update agent_runs set status = 'running', started_at = now(), pid = 4242 where id = $1`, [run]);
await raw.query(`update agent_runs set status = 'ok', ended_at = now(), input_tokens = 1200, output_tokens = 340, summary = 'Delivered the list.' where id = $1`, [run]);
await call("report_tokens", { project: P, agent: "taller-workia", run_id: run, task_key: review, model: "claude-opus", input: 1200, output: 340, cache_read: 50000, cache_create: 800 });
// A setting the screen keeps (the owner's display name) and a machine_state value.
await raw.query(`insert into owner_profile (id, display_name) values (1, 'Dueño') on conflict (id) do update set display_name = excluded.display_name`);
await raw.query(`insert into machine_state (key, value) values ('fixture.plania1', '{"written_by":"main"}') on conflict (key) do nothing`);

const keys = { idea: idea.key, initiative: ini.key, backlog, ready, working, review, merged, asking, blocked, standalone };
await client.close();
await close();
await raw.end();

const dump = execFileSync("pg_dump", ["--data-only", "--inserts", "--no-owner", "--exclude-table=plania_migrations", TEST_DATABASE_URL], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  .split("\n")
  // A newer pg_dump writes \restrict lines psql needs and pg cannot run; 14 writes none.
  .filter((l) => !l.startsWith("\\restrict") && !l.startsWith("\\unrestrict"))
  .join("\n");
writeFileSync(path.join(out, "plania1-db.sql"), dump);
const sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const files = readdirSync(path.resolve(import.meta.dirname, "../../drizzle/migrations")).filter((f) => f.endsWith(".sql")).sort();
writeFileSync(path.join(out, "plania1-db.files.json"), JSON.stringify({ main: sha, keys, files }, null, 1) + "\n");
console.log(`wrote plania1-db.sql (${dump.length} bytes) and plania1-db.files.json (${files.length} migrations, main ${sha.slice(0, 8)})`);
