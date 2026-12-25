// PLA-I74-2 / PLA-I74-3: the canary's setup and the path the owner walks, shared by the four canary files
// (test/canary.test.ts and test/canary-*.test.ts). Importing it builds the test database and the scratch folder and
// registers the hooks that clean them, in the importing file's own process: each file has a world of its own, so the four
// run side by side. Throwaway test database only; no network, no real claude.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before } from "node:test";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "../helpers.js";

useTestEnv();
process.env.PLANIA_EVENT_WAKES = "1";
process.env.PLANIA_HOME_PROJECT = "micasa";
process.env.PLANIA_PROMPTS_PROJECT = "micasa";
process.env.PLANIA_TZ = "America/Mexico_City";
const scratch = mkdtempSync(path.join(tmpdir(), "plania-canary-"));
// The stills runCapture records (PNG files) go to the scratch folder, never ~/plania-captures.
process.env.PLANIA_CAPTURES_DIR = path.join(scratch, "captures");
export const { loadMods, makeWorld } = await import("./harness.js");
export const m = await loadMods();

export type World = Awaited<ReturnType<typeof makeWorld>>;
export let raw: pg.Client;
export let db: any;
let closeDb: (() => Promise<void>) | undefined;
// The screen's own words for the check-up warning next to «Constrúyelo» (ui/src/lib/revision.ts).
const revisionUi = (await import(new URL("../../ui/src/lib/revision.ts", import.meta.url).href)) as { buildWarning: (r: unknown, now: number) => string | null };

before(async () => {
  raw = await resetTestDb();
  ({ db, close: closeDb } = m.client.makeDb() as never);
  await m.seedOrg(db);
  const home = (await raw.query(`select id from projects where slug = 'micasa'`)).rows[0].id;
  for (const title of new Set(Object.values(m.limits.PROMPT_DOCS))) {
    await raw.query(`insert into docs (project_id, title, markdown, actor) values ($1, $2, $3, '{"agent":"canary","session_id":"s"}'::jsonb)`, [home, title, `# ${title}\nPlania first. Never main.`]);
  }
  // The company runs: one slot, no rest between runs, plan use low.
  await raw.query(`update runner_settings set company_paused = false, max_concurrent = 1, cooldown_minutes = 0, plan_guard_pct = 90`);
  await raw.query(`update projects set runs_paused = true`);
  await raw.query(`insert into plan_readings (at, source, status, five_hour_pct, five_hour_resets_at) values (now(), 'stream', 'allowed', 5, now() + interval '4 hours')`);
});

after(async () => {
  await m.runner.waitForAllRuns();
  await m.qa.waitForQa();
  m.prueba.resetPrueba();
  await closeDb?.();
  await raw.end();
  rmSync(scratch, { recursive: true, force: true });
});

export async function world(locker: "npm" | "pnpm", opts: Parameters<typeof makeWorld>[4] extends infer O ? Partial<O> : never = {}): Promise<World> {
  m.runner.resetRunnerForTests();
  m.qa.resetQaForTests();
  m.prueba.resetPrueba();
  m.turns.resetTurnWatchForTests();
  m.revision.resetRevision();
  // Only this world's project runs: the others stay paused, so a tick never wakes an earlier world's agents. An
  // earlier row's project is removed (its agents, runs and events with it): the floor reads stay one project wide.
  await raw.query(`update projects set runs_paused = true`);
  await raw.query(`delete from agents where project_id in (select id from projects where slug like 'canary-%')`);
  await raw.query(`delete from projects where slug like 'canary-%'`);
  const w = await makeWorld(m, raw, db, scratch, { locker, ...opts });
  m.prueba.setPruebaDeps(w.pruebaDeps as never);
  m.revision.setRevisionDeps(w.revisionDeps as never);
  return w;
}

// ---- The path, as the owner walks it. Each owner step waits (ticking) until the screen offers it.

export const DECISIONS = ["pedir", "asi_es", "me_gusta", "construir", "aceptar", "publicar"];

export async function pedir(w: World, text = "Quiero ver a mis clientes en una lista") {
  const r = await w.click("pedir", `/api/company/projects/${w.slug}/ask`, { text, mode: "forma" });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.mode, "forma");
  w.ideaKey = r.json.key;
  return r.json;
}
const stopDelivered = (w: World, title: string) => async () => !!(await w.one(`select 1 as x from docs d join tasks t on t.id = d.task_id where t.key = $1 and t.project_id = $2 and d.title = $3`, [w.ideaKey, w.pid, title]));
export async function asiEs(w: World) {
  await w.until("the PO's «Entendí» (Idea doc)", stopDelivered(w, "Idea"));
  const r = await w.click("asi_es", `/api/company/projects/${w.slug}/ideas/${w.ideaKey}/respuesta`, { stop: "entendido", verdict: "ok" });
  assert.equal(r.status, 200, JSON.stringify(r.json));
}
export async function meGusta(w: World) {
  await w.until("Artist's design (Design doc)", stopDelivered(w, "Design"));
  const r = await w.click("me_gusta", `/api/company/projects/${w.slug}/ideas/${w.ideaKey}/respuesta`, { stop: "diseno", verdict: "ok" });
  assert.equal(r.status, 200, JSON.stringify(r.json));
}
/** The line the screen shows next to «Constrúyelo» about the check-up (null: rehearsed and green). */
export async function buildWarning(w: World): Promise<string | null> {
  const r = await w.read(`/api/projects/${w.slug}/revision`);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return revisionUi.buildWarning(r.json.revision, Date.now());
}
export const warnings = new Map<World, string | null>();
export async function construir(w: World) {
  await w.until("the plan at Lista", async () => (await w.task(w.ideaKey!))?.stage === "ready");
  warnings.set(w, await buildWarning(w));
  const r = await w.click("construir", `/api/company/projects/${w.slug}/pedidos/${w.ideaKey}/construir`);
  assert.equal(r.status, 200, JSON.stringify(r.json));
}
export async function deliveryCard(w: World) {
  return (await w.cards()).find((d) => (d.kind === "pr" || d.kind === "deliverable") && JSON.stringify(d).includes(w.stepKey ?? "\u0000"));
}
export async function aceptar(w: World) {
  await w.until("the delivery's Aceptar card", async () => !!(await deliveryCard(w)), 30);
  const card = (await deliveryCard(w))!;
  const action = (card.actions as string[]).includes("fusionar") ? "fusionar" : "aceptar";
  const r = await w.click("aceptar", `/api/company/decisions/${card.id}`, { action });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json;
}
export async function publicar(w: World) {
  // The sheet's own read (releasePlan) says when Publicar may ship.
  const { releasePlan } = await import("../../src/mcp/release-plan.js");
  await w.until("Publicar ready", async () => (await releasePlan(db, await m.queries.findProject(db, w.slug)))?.ship.ready === true, 40);
  const r = await w.click("publicar", `/api/projects/${w.slug}/release/ship`);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  // The host builds what was merged into main.
  w.host.deploy((await import("./fixture.js")).head(w.fx.origin, "main"));
  return r.json;
}
export async function enProduccion(w: World) {
  await w.until("the step in production", async () => ["Released", "Done"].includes((await w.task(w.stepKey!))?.status));
}

/** The whole happy path; a scenario hooks in between with `at`. */
export async function walk(w: World, at: Record<string, () => Promise<void>> = {}) {
  await pedir(w);
  await at.pedir?.();
  await asiEs(w);
  await meGusta(w);
  await construir(w);
  await at.construir?.();
  await aceptar(w);
  await at.aceptar?.();
  await publicar(w);
  await at.publicar?.();
  await enProduccion(w);
  await at.end?.();
}

/** What every row asserts once the path settled. healed: the watchdog heals the row expects (0 on a path that works). */
export async function settled(w: World, decisions = DECISIONS, opts: { healed?: number } = {}) {
  assert.deepEqual(w.fakeErrors, []);
  assert.deepEqual(w.clicks.map((c) => c.what), decisions, "the owner made only the decision clicks");
  const healedNow = Number((await w.one(`select count(*)::int n from events where project_id = $1 and type = 'turn.healed'`, [w.pid]))!.n);
  // Nobody's turn never lasts past one tick (the next tick must find someone). Where the row expects a heal, a gap may
  // last the watchdog's two minutes and its heal: three ticks of the fast clock, never more.
  const longest = (opts.healed ?? 0) > 0 ? 3 : 1;
  let streak = 0;
  for (let i = 0; i < w.turns.length; i += 1) {
    streak = w.turns[i]!.who === "nobody" ? streak + 1 : 0;
    assert.ok(streak <= longest, `nobody's turn for ${streak} ticks: ${JSON.stringify(w.turns.slice(Math.max(0, i - 4), i + 1))}`);
  }
  // Plania's own turnOf agrees: no step is nobody's for longer than that either.
  const streaks = new Map<string, number>();
  for (const t of w.turns) {
    const now = new Set((t.plania ?? []).filter((x) => x.turn === "nobody").map((x) => x.key));
    for (const k of streaks.keys()) if (!now.has(k)) streaks.delete(k);
    for (const k of now) {
      streaks.set(k, (streaks.get(k) ?? 0) + 1);
      assert.ok(streaks.get(k)! <= longest, `turnOf says ${k} is nobody's for ${streaks.get(k)} ticks: ${JSON.stringify(t.plania)}`);
    }
  }
  assert.equal(healedNow, opts.healed ?? 0, `watchdog heals (turn.healed): ${healedNow}`);
  const step = (await w.task(w.stepKey!))!;
  assert.ok(["Released", "Done"].includes(step.status), `step ${step.key} is ${step.status}`);
  const env = await w.one(`select commit from env_states where project_id = $1 and env = 'prod'`, [w.pid]);
  assert.ok(env?.commit, "prod records the deployed commit");
  assert.deepEqual(w.github.unknown, [], "every GitHub call Plania made is one the fake knows");

}

/** The key events, in order (each appears, and after the one before it). */
export async function inOrder(w: World, types: string[]) {
  const rows = await w.all(`select id, type, task_key from events where project_id = $1 order by id`, [w.pid]);
  let at = -1;
  for (const type of types) {
    const i = rows.findIndex((r, idx) => idx > at && r.type === type);
    assert.ok(i >= 0, `event ${type} after ${types[types.indexOf(type) - 1] ?? "the start"}; seen: ${[...new Set(rows.map((r) => r.type))].join(", ")}`);
    at = i;
  }
}

// PLA-I109-4: no photo pass at all: the builder's own photos, taken before finish, are the step's (no
// initiative.photos, no probador.pass).
export const KEY_EVENTS = ["task.created", "wake.queued", "stage.delivered", "idea.respuesta", "stage.delivered", "stage.delivered", "idea.respuesta", "stage.delivered", "pedido.construir", "claim.acquired", "task.status", "pr.opened", "verify.started", "pr.merged", "release.merged", "release.recorded"];
export const SCRIPTS = (await import("./harness.js")).SCRIPTS;

// ---- PLA-I74-3: one row per plumbing finding from guided tests 3 and 4. Each walks the same path and asserts the
// same things as the happy path, plus what its finding broke. A row a lane's fix turns green is { todo: "PLA-I74-<n>" }.

export type Run = import("./harness.js").Run;
export const liveRuns = async (w: World) => Number((await w.one(`select count(*)::int n from agent_runs where project_id = $1 and status in ('queued', 'starting', 'running')`, [w.pid]))!.n);
export const runsOn = async (w: World, key: string) => Number((await w.one(`select count(*)::int n from agent_runs where project_id = $1 and task_key = $2`, [w.pid, key]))!.n);
export const healed = async (w: World) => Number((await w.one(`select count(*)::int n from events where project_id = $1 and type = 'turn.healed'`, [w.pid]))!.n);
/** A row its lane's fix turns green. CANARY_STRICT=1 runs it as a plain test, to see where it stands. */
export const todo = (ticket: string) => (process.env.CANARY_STRICT === "1" ? {} : { todo: ticket });
export const ctx = (agent: string) => ({ actor: { agent, session_id: "canary-setup" } });

/** Runs a row: a fresh world, the walk, and the shared asserts; always restores the seams. */
export async function row(locker: "npm" | "pnpm", opts: Parameters<typeof world>[1], body: (w: World) => Promise<void>) {
  const w = await world(locker, opts);
  try {
    await body(w);
  } finally {
    w.restore();
  }
}
