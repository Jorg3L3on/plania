// PLA-I108-3: before and after once per initiative.
//   1. a step of an initiative on one branch starts no photo pass of its own (the pass after finish, the sweep, the
//      card's wait), and the QA lane takes no captures for it;
//   2. its visual items close with the builder's own photos of the delivered commit, taken with a clean folder; a
//      look with no good photo for a view does not close them and the finish is refused;
//   3. at the close there is one pass: «antes» from the start branch, «después» at the final commit, with the views
//      of every step;
//   4. the «antes» copy pinned to a commit starts in a real git repository (no fake git);
//   5. a standalone ticket keeps its own before and after;
//   6. the read for the owner's final review gives that before and after, with the initiative's new pages.
// The database, the stills store and the rules are real; the browser and the app's processes are fakes.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { deflateSync } from "node:zlib";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const TMP = mkdtempSync(path.join(tmpdir(), "plania-i108-3-"));
process.env.PLANIA_CAPTURES_DIR = path.join(TMP, "captures");
process.env.PLANIA_PROJECTS_ROOT = TMP;
const WT_ROOT = path.join(TMP, "worktrees");
const ORIGIN = path.join(TMP, "origin.git");
const REPO = path.join(TMP, "repo");
const { app } = await import("../src/app.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth/session.js");
const { makeDb } = await import("../src/db/client.js");
const { createTask, claim } = await import("../src/mcp/writes.js");
const { finish } = await import("../src/mcp/agent-surface.js");
const probador = await import("../src/captures/probador.js");
const prueba = await import("../src/captures/prueba.js");
const store = await import("../src/captures/store.js");
const once = await import("../src/captures/once.js");
const ini = await import("../src/captures/initiative-pass.js");
const one = await import("../src/runner/one-branch.js");
const { runSession } = await import("../src/runner/run-session.js");
type Deps = import("../src/captures/prueba.js").PruebaDeps;
type Json = Record<string, any>;

const P = "tienda";
const BR = "plania/tnd-i1";
const PR = "https://github.com/acme/tienda/pull/4";
const COMMIT = "abc1234def5678900000000000000000000000aa";
const CAPTURE = { start_command: "start-app --port {port}", port: 4300, ready_path: "/", pages: [{ key: "inicio", path: "/", label: "Inicio" }] };
const MUESTRA = { frase: "La tienda muestra los pedidos del día.", vistas: [{ key: "pedidos", label: "Pedidos", path: "/pedidos" }], pasos: ["Abre pedidos", "Mira la lista", "Abre uno"] };

let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
let builder: { actor: { agent: string; session_id: string; machine: string } };
const human = { actor: { agent: "t", session_id: "s-i108-3", machine: "ci" } };

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" } }).trim();

// A tiny PNG writer (RGB, filter 0), so the stills are images the diff can read.
function crc(buf: Buffer): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
}
function png(w: number, h: number, dark = false): Buffer {
  const rows: Buffer[] = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * 3, 240);
    row[0] = 0;
    if (dark && y > 4 && y < 12) row.fill(20, 1 + 9, 1 + 30);
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
}

async function seatRun(slug: string): Promise<string> {
  const [{ id: pid }] = (await raw.query("select id from projects where slug = $1", [P])).rows;
  await raw.query("insert into agents (slug, name, role, kind, adapter, project_id, role_template) values ($1, $1, 'taller', 'bot', 'claude_code', $2, 'taller') on conflict (slug) do nothing", [slug, pid]);
  const [{ id }] = (await raw.query("insert into agent_runs (agent_id, project_id, role, status, summary) select id, project_id, role_template, 'running', '' from agents where slug = $1 returning id", [slug])).rows;
  return runSession(id);
}
const ev = (key: string, type: string, payload: Json) =>
  raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload) select project_id, id, key, $2, '{"agent":"t","session_id":"s"}'::jsonb, $3::jsonb from tasks where key = $1`, [key, type, JSON.stringify(payload)]);
const idOf = async (key: string) => (await raw.query("select id from tasks where key = $1", [key])).rows[0].id as string;
const taskRow = async (key: string) => (await raw.query("select * from tasks where key = $1", [key])).rows[0] as Json;
const projectRow = async () => (await raw.query("select * from projects where slug = $1", [P])).rows[0] as Json;
const eventsOf = async (key: string, like: string) => (await raw.query("select type, payload from events where task_key = $1 and type like $2 order by id", [key, like])).rows as { type: string; payload: Json }[];
const checksOf = async (key: string) => (await raw.query("select n, done, waiting_photos_at is not null as waiting, evidence_id is not null as proven from checks where task_id = (select id from tasks where key = $1) order by n", [key])).rows as { n: number; done: boolean; waiting: boolean; proven: boolean }[];

/** An initiative that builds on one branch, with the marker. */
async function initiative(title: string): Promise<string> {
  const i = (await createTask(db, { project: P, kind: "initiative", title, scope: "s" } as never, human as never)) as Json;
  await raw.query("update tasks set branch = $2 where key = $1", [i.key, BR]);
  await ev(i.key, one.ONE_BRANCH_EVENT, { branch: BR });
  return i.key;
}
/** A step of it (or a standalone ticket when parent is null), claimed by the builder's run. */
async function step(parent: string | null, title = "Pedidos del día"): Promise<string> {
  const t = (await createTask(db, { project: P, title, scope: "s", checks: ["La lista de pedidos se ve bien a 375px", "El endpoint guarda el pedido"], status: "Ready", ...(parent ? { parent_key: parent } : {}) } as never, builder as never)) as Json;
  await claim(db, { project: P, key: t.key, action: "claim" } as never, builder as never);
  return t.key;
}
/** A step already delivered (In review, with its muestra), as the photo pass finds it. */
async function delivered(parent: string | null, muestra: Json = MUESTRA, title = "Paso entregado"): Promise<string> {
  const t = (await createTask(db, { project: P, title, scope: "s", checks: ["ok"], ...(parent ? { parent_key: parent } : {}) } as never, human as never)) as Json;
  await raw.query("update tasks set muestra = $1::jsonb, branch = $2, status = 'In review' where key = $3", [JSON.stringify(muestra), parent ? BR : `plania/${t.key.toLowerCase()}`, t.key]);
  return t.key;
}
async function look(key: string, o: { ok?: boolean; dirty?: boolean; commit?: string; view?: { key: string; path: string } } = {}): Promise<string> {
  const p = await projectRow();
  const v = o.view ?? { key: "pedidos", path: "/pedidos" };
  const base = { projectId: p.id, taskId: await idOf(key), runId: randomUUID(), pageKey: v.key, pageLabel: v.key, path: v.path, viewport: "phone", width: 375, height: 812, commit: o.commit ?? COMMIT, branch: BR, actor: builder.actor, side: "mira" as const, dirty: o.dirty ?? false };
  const row = o.ok === false ? await store.recordStill(db, P, { ...base, ok: false, error: "respondió 500", url: null }) : await store.recordStill(db, P, { ...base, ok: true, png: png(40, 30), url: `http://localhost:4300${v.path}` });
  await ev(key, "look.taken", { ok: o.ok === false ? 0 : 1, failed: o.ok === false ? 1 : 0 });
  return row.id;
}
const deliver = (key: string, extra: Json = {}) =>
  finish(db, { project: P, key, result: { kind: "unit", verdict: "pass", cite: "pnpm test: 3 pass", commit: COMMIT, check_ns: [1, 2] }, pr_url: PR, muestra: MUESTRA, ...extra } as never, builder as never, { deliveryCopy: () => null }) as Promise<Json>;
async function refusal(p: Promise<unknown>): Promise<{ code: string; detail: Json } | null> {
  try {
    await p;
    return null;
  } catch (e) {
    return { code: (e as { code?: string }).code ?? String(e), detail: ((e as { detail?: Json }).detail ?? {}) as Json };
  }
}

// Fake processes for the copies; git is the real one unless a test says otherwise.
let spawned: { command: string; cwd: string }[] = [];
let nextPid = 9100;
const fakeSpawn: Deps["spawn"] = (command, { cwd }) => {
  spawned.push({ command, cwd });
  const stream = () => ({ on: () => undefined });
  return { pid: nextPid++, stdout: stream(), stderr: stream(), once: () => undefined } as never;
};
const SHA = "5a4db0c5a4db0c5a4db0c5a4db0c5a4db0c5a4db";
const fakeGit = async (args: string[]) => {
  if (args[0] === "worktree" && args[1] === "add") mkdirSync(args[3]!, { recursive: true });
  if (args[0] === "rev-parse" && args[1] === "--abbrev-ref") return { code: 0, stdout: "HEAD\n", stderr: "" };
  if (args[0] === "rev-parse") return { code: 0, stdout: `${SHA}\n`, stderr: "" };
  return { code: 0, stdout: "", stderr: "" };
};
const copyDeps = (over: Partial<Deps> = {}): Deps => ({
  spawn: fakeSpawn,
  kill: () => undefined,
  alive: () => false,
  exec: async () => ({ code: 0, stdout: "", stderr: "" }),
  // Only a copy Plania started answers: nothing else listens on the app's port.
  up: async (url) => spawned.some((x) => x.command.endsWith(`--port ${new URL(url).port}`)),
  portBusy: async () => false,
  footprints: false,
  env: { ...process.env, PLANIA_WORKTREES_ROOT: WT_ROOT },
  pollMs: 5,
  readyMs: 3_000,
  stopGraceMs: 10,
  sweep: false,
  signals: false,
  ...over,
});
const until = async (f: () => boolean, ms = 15_000) => {
  const end = Date.now() + ms;
  while (!f()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
};

/** A capture that writes real stills: «pedidos» is not on the start branch (a new page), «inicio» changes. */
const shots: Json[] = [];
const fakeCapture = async (d: typeof db, input: Json) => {
  shots.push(input);
  const p = await projectRow();
  const taskId = await idOf(input.task_key);
  const runId = randomUUID();
  const stills: Json[] = [];
  for (const vp of ["desktop", "phone"] as const) {
    // No views: the project's own pages (the regression set).
    for (const v of (input.views ?? [{ key: "inicio", label: "Inicio", path: "/" }]) as Json[]) {
      const base = { projectId: p.id, taskId, runId, pageKey: v.key, pageLabel: v.label, path: v.path, viewport: vp, width: vp === "desktop" ? 1280 : 390, height: 100, commit: input.commit ?? null, branch: input.branch ?? null, actor: input.actor, side: input.side };
      const row =
        input.side === "antes" && v.path === "/pedidos"
          ? await store.recordStill(d, P, { ...base, ok: false, error: "no existe todavía", url: null, missing: true })
          : await store.recordStill(d, P, { ...base, ok: true, png: png(40, 30, input.side === "despues" && v.path === "/"), url: null });
      stills.push({ page: v.key, viewport: vp, status: row.status, id: row.id, error: row.error ?? undefined, ...(row.missing ? { missing: true } : {}) });
    }
  }
  const ok = stills.filter((s) => s.status === "ok").length;
  return { run_id: runId, project: P, task_key: input.task_key, commit: input.commit ?? null, branch: input.branch ?? null, base_url: input.base_url, ok, failed: stills.length - ok, stills } as never;
};

let FIRST = "";
let TIP = "";

before(async () => {
  raw = await resetTestDb();
  ({ db, close: closeDb } = makeDb());
  // A real repository with an origin: the start branch (main) and the initiative's branch, two commits ahead.
  mkdirSync(ORIGIN, { recursive: true });
  git(ORIGIN, "init", "--bare", "-b", "main");
  mkdirSync(REPO, { recursive: true });
  git(REPO, "init", "-b", "main");
  git(REPO, "remote", "add", "origin", ORIGIN);
  writeFileSync(path.join(REPO, "app.txt"), "inicio\n");
  git(REPO, "add", ".");
  git(REPO, "commit", "-m", "start");
  git(REPO, "push", "origin", "main");
  git(REPO, "checkout", "-b", BR);
  writeFileSync(path.join(REPO, "app.txt"), "inicio\npaso uno\n");
  git(REPO, "commit", "-am", "TND-I1-1: first step");
  FIRST = git(REPO, "rev-parse", "HEAD");
  writeFileSync(path.join(REPO, "app.txt"), "inicio\npaso uno\npaso dos\n");
  git(REPO, "commit", "-am", "TND-I1-2: second step");
  TIP = git(REPO, "rev-parse", "HEAD");
  git(REPO, "push", "origin", BR);
  git(REPO, "checkout", "main");
  await raw.query(`insert into projects (slug, title, key_prefix, runs_paused, settings) values ('tienda', 'Tienda', 'TND', true, $1::jsonb)`, [JSON.stringify({ capture: CAPTURE, local: { repo_path: REPO } })]);
  builder = { actor: { agent: "taller-tnd", session_id: await seatRun("taller-tnd"), machine: "ci" } };
});
after(async () => {
  prueba.stopAll();
  await closeDb?.();
  await raw?.end();
  rmSync(TMP, { recursive: true, force: true });
});
beforeEach(() => {
  prueba.resetPrueba();
  prueba.setPruebaDeps(copyDeps({ git: fakeGit }));
  spawned = [];
  shots.length = 0;
});

describe("PLA-I108-3 #1: a step of a one-branch initiative gets no photo pass of its own", () => {
  test("the pass after finish starts no copy and takes no photo; the step is marked, and nothing waits for its photos", async () => {
    const i = await initiative("Pedidos");
    const key = await delivered(i);
    await ev(key, one.STEP_COMMITS_EVENT, { from: null, to: COMMIT, branch: BR });
    const p0 = await projectRow();
    assert.equal(probador.probadorGate(p0 as never, { ...(await taskRow(key)), probador: null } as never, COMMIT).pending, true, "an unmarked delivery would wait for its pass");
    const state = await probador.probar(db, P, key, { capture: fakeCapture as never, pollMs: 5, waitMs: 500 });
    assert.equal(state?.state, "lista");
    assert.equal(state?.initiative, true);
    assert.equal(state?.commit, COMMIT);
    assert.equal(shots.length, 0, "no photo was taken");
    assert.equal(spawned.length, 0, "no copy was started");
    assert.equal(prueba.entregaRead(P), null);
    assert.equal(prueba.antesRead(P), null);
    assert.deepEqual(await eventsOf(key, "probador.%"), [], "no pass was recorded");
    // The card, the automatic accept and the QA lane read this: not pending, no note, whatever the PR's head is.
    const row = await taskRow(key);
    assert.deepEqual(probador.probadorGate(p0 as never, row as never, "f".repeat(40)), { pending: false, hold: null });
  });

  test("the sweep starts no pass for such a step, delivered before or after the rule", async () => {
    const i = await initiative("Pedidos por la sweep");
    const key = await delivered(i);
    await raw.query("update tasks set status_changed_at = now() - interval '2 hours' where key = $1", [key]);
    const out = await probador.sweepProbador(db, new Date(), { force: true, capture: fakeCapture as never, settleMs: 0 });
    await probador.waitForProbador();
    assert.equal(out.restarted, 0);
    assert.equal(shots.length, 0);
    assert.equal((await taskRow(key)).probador?.initiative, true);
    assert.equal((await probador.sweepProbador(db, new Date(), { force: true, capture: fakeCapture as never, settleMs: 0 })).restarted, 0, "and not on the next sweep either");
  });

  test("the QA lane's own captures are skipped by the same rule", async () => {
    const i = await initiative("Pedidos para QA");
    const inside = await delivered(i);
    const alone = await delivered(null);
    assert.ok(await once.photosOnce(db, { id: await idOf(inside), parentId: await idOf(i) }));
    assert.equal(await once.photosOnce(db, { id: await idOf(alone), parentId: null }), null);
  });
});

describe("PLA-I108-3 #2: the step's visual items close with the builder's own photos", () => {
  test("a clean photo of every view at the delivered commit ticks them at finish; no item waits for a pass", async () => {
    const key = await step(await initiative("Fotos del constructor"));
    const id = await look(key);
    const r = await deliver(key);
    assert.equal(r.status ?? (await taskRow(key)).status, "In review");
    assert.deepEqual(await checksOf(key), [
      { n: 1, done: true, waiting: false, proven: true },
      { n: 2, done: true, waiting: false, proven: true },
    ]);
    const [res] = (await raw.query("select kind, verdict, attachments, commit from results where task_id = $1 and kind = 'visual'", [await idOf(key)])).rows;
    assert.equal(res.verdict, "pass");
    assert.ok((res.attachments as string[]).some((a) => a.includes(id)), "the result carries the builder's still");
    const row = await taskRow(key);
    assert.equal(row.probador.initiative, true);
    assert.equal(probador.probadorGate((await projectRow()) as never, row as never, COMMIT).pending, false, "the automatic accept does not wait for per-step photos");
  });

  test("a look whose photos all failed does not close them: the finish is refused and names the view", async () => {
    const key = await step(await initiative("Fotos que fallaron"));
    await look(key, { ok: false });
    const out = await refusal(deliver(key));
    assert.equal(out?.code, "VISUAL_NEEDS_PHOTO");
    assert.deepEqual(out?.detail.views, ["/pedidos"]);
    assert.equal((await taskRow(key)).status, "In progress");
    assert.equal((await checksOf(key))[0]!.done, false);
  });

  test("a photo over uncommitted changes, or of an earlier commit, is not the delivered commit's photo", async () => {
    const dirty = await step(await initiative("Foto sucia"));
    await look(dirty, { dirty: true });
    assert.equal((await refusal(deliver(dirty)))?.code, "VISUAL_NEEDS_PHOTO");
    const old = await step(await initiative("Foto vieja"));
    await look(old, { commit: "ffff111aaaa2222" });
    assert.equal((await refusal(deliver(old)))?.code, "VISUAL_NEEDS_PHOTO");
    // The same step, once it looks at the commit it delivers.
    await look(old);
    assert.equal(await refusal(deliver(old)), null);
    assert.equal((await checksOf(old))[0]!.done, true);
  });

  test("a builder that never looked is told to; one whose look failed on the machine delivers and the items wait for the initiative's pass", async () => {
    const never = await step(await initiative("Sin mirar"));
    assert.equal((await refusal(deliver(never)))?.code, "VISUAL_NEEDS_PHOTO");
    const broken = await step(await initiative("La máquina no pudo"));
    await ev(broken, "look.failed", { step: "database", error: "no se pudo crear la base" });
    assert.equal(await refusal(deliver(broken)), null);
    assert.deepEqual((await checksOf(broken))[0], { n: 1, done: false, waiting: true, proven: false });
  });

  test("stepLookProof says which views have a good photo", async () => {
    const key = await step(await initiative("Dos vistas"));
    await look(key);
    await look(key, { ok: false, view: { key: "detalle", path: "/pedidos/1" } });
    const proof = await once.stepLookProof(db, await idOf(key), { vistas: [...MUESTRA.vistas, { key: "detalle", label: "Detalle", path: "/pedidos/1" }] } as never, COMMIT);
    assert.deepEqual(proof.views.map((v) => [v.key, v.ok]), [["pedidos", 1], ["detalle", 0]]);
    assert.deepEqual(proof.missing.map((v) => v.path), ["/pedidos/1"]);
  });
});

describe("PLA-I108-3 #3 and #6: one pass at the close, read for the owner's final review", () => {
  const AFTER = { base_url: "http://localhost:4391", checkout: "/copies/cierre", branch: BR, commit: "c".repeat(40), env: {} };
  const BEFORE = { base_url: "http://localhost:4390", checkout: "/copies/prueba", branch: "main", commit: "d".repeat(40), env: {} };

  test("antes is the start branch, después the final commit, with the views of every step, each once", async () => {
    const i = await initiative("Pedidos y portada");
    const a = await delivered(i, MUESTRA, "Paso uno");
    const b = await delivered(i, { frase: "La portada anuncia los pedidos.", vistas: [{ key: "portada", label: "Portada", path: "/", acciones: [{ click: "Ver pedidos" }] }, { key: "pedidos", label: "Pedidos", path: "/pedidos" }], pasos: ["uno", "dos", "tres"] }, "Paso dos");
    await delivered(i, MUESTRA, "Paso descartado").then((k) => raw.query("update tasks set status = 'Won''t do' where key = $1", [k]));
    const p = await projectRow();
    const loaded: string[] = [];
    const pass = await ini.initiativePass(db, { ...p, settings: p.settings } as never, { initiative: { id: await idOf(i), key: i }, after: AFTER, start: "main" }, { capture: fakeCapture as never, before: async () => ({ ...BEFORE, load: async (sql: string) => void loaded.push(sql) }) });
    assert.ok(pass);
    assert.equal(shots.length, 2, "one antes run and one después run for the whole initiative");
    const [antes, despues] = shots;
    assert.equal(antes!.side, "antes");
    assert.equal(antes!.branch, "main");
    assert.equal(antes!.base_url, BEFORE.base_url);
    assert.equal(antes!.allow_missing, true);
    assert.equal(despues!.side, "despues");
    assert.equal(despues!.commit, AFTER.commit);
    assert.equal(despues!.base_url, AFTER.base_url);
    for (const run of [antes!, despues!]) {
      assert.equal(run.task_key, i, "the stills belong to the initiative");
      assert.deepEqual(run.views.map((v: Json) => v.path), ["/pedidos", "/"], "every step's views, the shared one once");
    }
    assert.deepEqual(despues!.views[1].acciones, [{ click: "Ver pedidos" }], "a view keeps its own photo script");
    assert.deepEqual(pass!.views.map((v) => [v.path, v.steps]), [["/pedidos", [a, b]], ["/", [b]]]);
    assert.deepEqual(pass!.before, { branch: "main", commit: BEFORE.commit });
    assert.equal(pass!.commit, AFTER.commit);
    assert.equal(pass!.ok, 4);
    assert.deepEqual(pass!.nuevas, ["pedidos"]);
    assert.equal((await eventsOf(i, "initiative.photos")).length, 1);

    // #6: the read, and its route.
    const read = await ini.initiativePhotosRead(db, P, i);
    assert.equal(read!.state, "lista");
    assert.equal(read!.commit, AFTER.commit);
    assert.deepEqual(read!.before, { branch: "main", commit: BEFORE.commit });
    assert.deepEqual(read!.vistas.map((v) => [v.path, v.kind]), [["/pedidos", "nueva"], ["/", "cambio"]]);
    assert.deepEqual(read!.nuevas.map((v) => v.key), ["pedidos"]);
    assert.ok(read!.vistas[1]!.desktop.antes.still && read!.vistas[1]!.desktop.despues.still, "both sides of a page that was already there");
    assert.equal(read!.vistas[0]!.desktop.antes.missing, true);
    assert.ok(read!.vistas[0]!.desktop.despues.still, "the new page's own photo");
    assert.equal(read!.stale, false);
    const res = await app.request(`/api/projects/${P}/iniciativa/${i}/fotos`, { headers: { Cookie: `${SESSION_COOKIE}=${createSession()}` } });
    assert.equal(res.status, 200);
    const body = (await res.json()) as Json;
    assert.equal(body.fotos.state, "lista");
    assert.equal(body.fotos.nuevas.length, 1);
  });

  test("every step's rows go into the before copy; a step's waiting visual items close with the pass", async () => {
    const i = await initiative("Pedidos con datos");
    const key = await delivered(i, { ...MUESTRA, datos: "insert into pedidos (id) values (1);" });
    await raw.query("insert into checks (task_id, n, position, text, waiting_photos_at) select id, 9, 9, 'La lista se ve bien a 375px', now() from tasks where key = $1", [key]);
    const loaded: string[] = [];
    const p = await projectRow();
    await ini.initiativePass(db, p as never, { initiative: { id: await idOf(i), key: i }, after: AFTER, start: "main" }, { capture: fakeCapture as never, before: async () => ({ ...BEFORE, load: async (sql: string) => void loaded.push(sql) }) });
    assert.deepEqual(loaded, ["insert into pedidos (id) values (1);"]);
    const c = (await checksOf(key)).find((x) => x.n === 9);
    assert.deepEqual(c, { n: 9, done: true, waiting: false, proven: true });
  });

  test("no before copy: después is still taken and the read says there is no antes; no step with a muestra: no pass", async () => {
    const i = await initiative("Sin copia de antes");
    await delivered(i);
    const p = await projectRow();
    const pass = await ini.initiativePass(db, p as never, { initiative: { id: await idOf(i), key: i }, after: AFTER, start: "main" }, { capture: fakeCapture as never, before: async () => null });
    assert.equal(pass!.before, null);
    assert.deepEqual(shots.map((s) => s.side), ["despues"]);
    assert.equal((await ini.initiativePhotosRead(db, P, i))!.vistas[0]!.kind, "sin_antes");
    const empty = await initiative("Sin muestras");
    assert.equal(await ini.initiativePass(db, p as never, { initiative: { id: await idOf(empty), key: empty }, after: AFTER, start: "main" }, { capture: fakeCapture as never, before: async () => null }), null);
    assert.equal((await ini.initiativePhotosRead(db, P, empty))!.state, "none");
  });
});

describe("PLA-I108-3 #3: the close takes that pass", () => {
  test("the close of a one-branch initiative photographs the project's pages once and then the steps' views, before and after, at its final commit", async (t) => {
    const { sweepCloses } = await import("../src/runner/close.js");
    const { worktreePathFor } = await import("../src/runner/worktree.js");
    const { supported } = await import("../src/lib/system-support.js");
    if (!supported("stills")) return t.skip("no browser on this system: the close takes no photos");
    const HEAD = "e".repeat(40);
    await raw.query("update tasks set status = 'Done' where kind = 'initiative' and project_id = (select id from projects where slug = $1)", [P]);
    await raw.query("update projects set runs_paused = false, settings = settings || $2::jsonb where slug = $1", [P, JSON.stringify({ qa: { enabled: false } })]);
    await raw.query("update runner_settings set company_paused = false");
    try {
      const i = await initiative("Cierre con fotos");
      await raw.query("update tasks set status = 'Active' where key = $1", [i]);
      const key = await delivered(i);
      await ev(key, "task.status", { from: "In progress", to: "In review" });
      mkdirSync(worktreePathFor(WT_ROOT, P, i), { recursive: true });
      const closeGit = async (args: string[]) => {
        if (args[0] === "rev-parse" && args[1] === "--abbrev-ref") return { code: 0, stdout: `${BR}\n`, stderr: "" };
        if (args[0] === "rev-parse") return { code: 0, stdout: `${HEAD}\n`, stderr: "" };
        return { code: 0, stdout: "", stderr: "" };
      };
      const out = await sweepCloses(db, new Date(), {
        git: closeGit,
        exec: async () => ({ code: 0, stdout: "", stderr: "" }),
        env: { HOME: TMP, PATH: "/usr/bin:/bin" },
        appEnv: () => new Map<string, string>(),
        load: () => 0,
        worktreeRoot: WT_ROOT,
        freePort: async () => 4477,
        probadorBusy: () => false,
        wait: true,
        startApp: async () => ({ ok: true, error: null, stop: async () => undefined }),
        capture: fakeCapture as never,
        before: async () => ({ base_url: "http://localhost:4300", checkout: "/copies/prueba", branch: "main", commit: "d".repeat(40), env: {} }),
      } as never);
      assert.equal(out.started, 1);
      assert.deepEqual(shots.map((s) => [s.side ?? "paginas", s.task_key, s.base_url]), [
        ["paginas", i, "http://localhost:4477"],
        ["antes", i, "http://localhost:4300"],
        ["despues", i, "http://localhost:4477"],
      ]);
      assert.equal(shots[2]!.commit, HEAD, "después is the initiative's final commit");
      assert.deepEqual(shots[2]!.views.map((v: Json) => v.path), ["/pedidos"]);
      const [passed] = await eventsOf(i, "close.passed");
      assert.deepEqual(passed!.payload.pairs, { views: 1, ok: 2, failed: 0, nuevas: 1, before: { branch: "main", commit: "d".repeat(40) }, error: null });
      assert.equal((await ini.initiativePhotosRead(db, P, i))!.state, "lista");
      assert.deepEqual(await eventsOf(key, "probador.%"), [], "the step itself was never photographed");
    } finally {
      await raw.query("update projects set runs_paused = true where slug = $1", [P]);
      await raw.query("update runner_settings set company_paused = true");
    }
  });
});

describe("PLA-I108-3 #4: the «antes» copy pinned to a commit starts in a real git repository", () => {
  test("pinned to the commit where a step began, on a branch that has moved on, it starts and is on that commit", async () => {
    prueba.setPruebaDeps(copyDeps()); // the real git
    assert.notEqual(FIRST, TIP);
    await prueba.encenderAntes(db, P, { key: "TND-1", branch: BR, at: FIRST });
    await until(() => ["live", "failed"].includes(prueba.antesRead(P)?.phase ?? ""));
    const copy = prueba.antesRead(P)!;
    assert.equal(copy.phase, "live", copy.error ?? "");
    assert.equal(copy.commit, FIRST);
    assert.equal(git(copy.worktree!, "rev-parse", "HEAD"), FIRST, "the copy's folder is at the pinned commit");
    assert.equal(git(copy.worktree!, "show", "HEAD:app.txt"), "inicio\npaso uno", "the code before the second step");
    assert.equal(spawned.length, 1, "the app was started in it");
    await prueba.apagarAntes(db, P);
  });

  test("an unpinned copy of the same branch is still held to the branch's tip", async () => {
    prueba.setPruebaDeps(copyDeps());
    await prueba.encenderEntrega(db, P, { key: "TND-1", branch: BR });
    await until(() => ["live", "failed"].includes(prueba.entregaRead(P)?.phase ?? ""));
    const copy = prueba.entregaRead(P)!;
    assert.equal(copy.phase, "live", copy.error ?? "");
    assert.equal(copy.commit, TIP);
    await prueba.apagarEntrega(db, P);
  });
});

describe("PLA-I108-3 #5: a standalone ticket keeps its own before and after", () => {
  test("its pass starts both copies and photographs both sides", async () => {
    const key = await delivered(null);
    const state = await probador.probar(db, P, key, { capture: fakeCapture as never, pollMs: 5, waitMs: 3000 });
    assert.equal(state?.state, "lista");
    assert.notEqual(state?.initiative, true);
    assert.deepEqual(shots.map((s) => s.side as string).sort((a, b) => a.localeCompare(b, "en")), ["antes", "despues"]);
    assert.ok(shots.every((s) => s.task_key === key));
    assert.equal(spawned.length, 2, "the test copy and the delivery's copy");
    assert.ok((await eventsOf(key, "probador.%")).some((e) => e.type === "probador.pass" && e.payload.ok === true));
    const read = await probador.probadorRead(db, P, key);
    assert.equal(read!.vistas[0]!.kind, "nueva");
  });
});
