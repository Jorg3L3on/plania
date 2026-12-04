// PLA-I86-10 (fork PLA-I3-15) «Cuándo me pregunta», on a throwaway database: who may set a level, the four fixed kinds
// on every path, the offer that needs the owner's switch, Plania's own landing under «Solo si falla» with its proof,
// the sample and the day's reel, the plan used per accepted change per check layer, and the routes' auth. gh is faked
// through releaseGh.run; git, the change's versions and the random source through setAskingDeps; El Probador's clips
// (not on this branch, so production has none) through setClipsSource. No real gh, git or claude runs.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { and, eq } from "drizzle-orm";
import type pg from "pg";
import { TEST_BEARER, resetTestDb, useOwnerCode, useTestEnv } from "./helpers.js";

useTestEnv();
await useOwnerCode();
process.env.PLANIA_HOME_PROJECT = "zigzag";
process.env.PLANIA_PROMPTS_PROJECT = "micasa";
const { makeDb } = await import("../src/db/client.js");
const { app } = await import("../src/app.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth/session.js");
const { seedOrg } = await import("../scripts/seed-org.js");
const schema = await import("../src/db/schema.js");
const writes = await import("../src/mcp/writes.js");
const { setProject } = await import("../src/mcp/project.js");
const { createMcpServer } = await import("../src/mcp/register.js");
const { releaseGh } = await import("../src/mcp/release-ship.js");
const { threadAction } = await import("../src/api/thread-actions.js");
const { resolveThread } = await import("../src/runner/threads.js");
const { emitDomainEvent } = await import("../src/store/domain-events.js");
const { setAskingDeps } = await import("../src/asking/facts.js");
const { setClipsSource } = await import("../src/asking/clips.js");
const { sweepLevels, LEVEL_IGNORED, LEVEL_LANDED } = await import("../src/asking/land.js");
const { landingCheck } = await import("../src/asking/landing-check.js");
const { offersOf } = await import("../src/asking/offers.js");
const { priceOf } = await import("../src/asking/price.js");
const { askingRead, reelRead } = await import("../src/asking/read.js");
const { FIXED_KINDS, OFFER_AFTER } = await import("../src/asking/levels.js");
const { SCENARIOS_REASON } = await import("../src/world/admission.js");
const { behaviours, scenarios, scenarioResults, pullRequests, results, threadMessages, events, agentRuns, tokenUsage, projects, tasks } = schema;

type Json = Record<string, any>;
type Actor = import("../src/db/schema.js").Actor;
let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
let pid: string;
let threadId: string;
const realGh = releaseGh.run;
const HEAD = "f".repeat(40);
const OLD = "a".repeat(40);
let n = 500;
let merges: string[][] = [];
let draws: number[] = [];
// PLA-I84-4's clips are real here: a delivery's clip is a scenario_clips row citing the proof results, and the asking
// levels read them through src/asking/clips.ts (Plania's own read, src/world/clips.ts). No frames are needed to hold
// or land: only whose behaviour a clip is and whether it still cites the latest proof.
const clipRow = (taskId: string, behaviourId: string, scenarioId: string, oldResultId: string, newResultId: string, source: "plania" | "verifier" = "plania") =>
  db.insert(schema.scenarioClips).values({ projectId: pid, taskId, behaviourId, scenarioId, oldResultId, newResultId, source, durationMs: 1500, frames: [] } as never);
const WORLD = { world: { on: true }, sealed: { runs: "all" } };
const SYSTEM = { agent: "plania", session_id: "system" };

const jorge = () => ({ Cookie: `${SESSION_COOKIE}=${createSession()}`, "Content-Type": "application/json" });
const http = async (method: string, url: string, body?: unknown, headers: Record<string, string> = jorge()) => {
  const res = await app.request(url, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await res.text();
  let json: Json = {};
  try {
    json = JSON.parse(text);
  } catch {
    json = { text };
  }
  return { status: res.status, json };
};
const project = async () => (await db.select().from(projects).where(eq(projects.slug, "micasa")))[0]!;
const task = async (key: string) => (await db.select().from(tasks).where(eq(tasks.key, key)))[0]!;
// Written straight into the row, past every parser, as the fork's store.fix did.
const setSettings = (patch: Json) => raw.query(`update projects set settings = settings || $1::jsonb where slug = 'micasa'`, [JSON.stringify(patch)]);
const agentCtx = { actor: { agent: "taller-micasa", session_id: "s", machine: "m" }, tool: "set_project" } as never;
const screenCtx = { actor: { agent: "owner", session_id: "web", machine: "screen" }, human: true, tool: "screen.settings" } as never;
const status = async (key: string) => (await task(key)).status;
const touched = (taskId: string, key: string, files: string[]) => db.insert(events).values({ projectId: pid, taskId, taskKey: key, type: "task.areas_touched", actor: SYSTEM as Actor, payload: { files } });
const newTask = async (title: string) => (await writes.createTask(db, { project: "micasa", title, scope: "s", checks: ["c"], work_type: "code" } as never, { actor: { agent: "po-micasa", session_id: "s" } })) as Json;

// A code ticket In review: its check done, a passing result on the PR's head, an open PR into the start branch, the
// files it touched, and Taller's delivery message in the project thread. proven adds an approved behaviour with a
// scenario Plania ran failing on old and passing on new; clip adds Plania's clip of it (stale: a newer pass on new came
// after it, so it no longer cites the latest proof; verifier: only a verifier's clip, which is never read).
async function delivery(title: string, opt: { files?: string[]; cambio?: string; proven?: boolean; clip?: boolean | "stale" | "verifier" } = {}) {
  const num = ++n;
  const url = `https://github.com/example/micasa/pull/${num}`;
  const t = await newTask(title);
  const [row] = await db.update(tasks).set({ status: "In review", prUrl: url, branch: `jl/b-${num}`, cambio: opt.cambio ?? "se_ve" }).where(eq(tasks.key, t.key)).returning();
  const taskId = row!.id;
  await raw.query(`update checks set done = true, done_at = now() where task_id = $1`, [taskId]);
  await db.insert(results).values({ taskId, kind: "test", verdict: "pass", cite: "pnpm test", counts: { pass: 42, fail: 0 }, commit: HEAD, branch: `jl/b-${num}`, actor: { agent: "taller-micasa" } as Actor } as never);
  await db.insert(pullRequests).values({ projectId: pid, repo: "example/micasa", number: num, url, title: "pr", taskId, state: "open", ciState: "none", headSha: HEAD, headBranch: `jl/b-${num}`, baseBranch: "sandbox", changedFiles: 3 } as never);
  await touched(taskId, t.key, opt.files ?? ["src/components/HouseList.tsx"]);
  if (opt.proven !== false) {
    const [b] = await db.insert(behaviours).values({ projectId: pid, taskId, text: `Veo ${title}`, state: "approved", recordedBy: { agent: "owner", session_id: "web" } as Actor, approvedAt: new Date() }).returning();
    const [s] = await db.insert(scenarios).values({ projectId: pid, taskId, behaviourId: b!.id, steps: ["abrir"], check: "node check.js" }).returning();
    const [o] = await db.insert(scenarioResults).values({ projectId: pid, taskId, scenarioId: s!.id, version: "old", commit: OLD, passed: false, by: "plania", outcome: "failed" }).returning();
    const [nw] = await db.insert(scenarioResults).values({ projectId: pid, taskId, scenarioId: s!.id, version: "new", commit: HEAD, passed: true, by: "plania", outcome: "passed" }).returning();
    if (opt.clip !== false) await clipRow(taskId, b!.id, s!.id, o!.id, nw!.id, opt.clip === "verifier" ? "verifier" : "plania");
    if (opt.clip === "stale") await db.insert(scenarioResults).values({ projectId: pid, taskId, scenarioId: s!.id, version: "new", commit: HEAD, passed: true, by: "plania", outcome: "passed", at: new Date(Date.now() + 60_000) } as never);
  }
  const [msg] = await db
    .insert(threadMessages)
    .values({
      threadId,
      authorAgent: "taller-micasa",
      authorRole: "taller",
      body: "Listo para revisar.",
      links: [
        { kind: "ticket", ref: t.key, title },
        { kind: "pr", ref: url, title: "PR" },
      ],
    } as never)
    .returning();
  return { key: t.key as string, num, url, taskId, msgId: msg!.id };
}

const settleEarlier = async () => {
  await raw.query(`update tasks set status = 'Done' where kind = 'ticket' and status = 'In review'`);
  await raw.query(`update thread_messages set action_state = '{"action":"aceptar","at":"2026-01-01T00:00:00Z","result":{}}'::jsonb where action_state is null`);
};

async function mcpAs(runId: string | null): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const identity = { tokenId: "00000000-0000-4000-8000-00000000000c", agent: "taller-micasa", machine: "test-mac", scopes: ["read", "write"] as never, ...(runId ? { runId } : {}) };
  await createMcpServer(db, { identity, scopes: ["read", "write"] as never }).connect(serverSide);
  const c = new Client({ name: "test", version: "0" });
  await c.connect(clientSide);
  return c;
}

before(async () => {
  raw = await resetTestDb();
  ({ db, close: closeDb } = makeDb());
  await seedOrg(db);
  await app.request("/api/company", { headers: jorge() }); // the first read makes each project's thread
  pid = (await project()).id;
  threadId = (await raw.query(`select id from threads where kind = 'project' and project_id = $1`, [pid])).rows[0].id;
  releaseGh.run = async (args) => {
    const num = args[2]!;
    if (args[1] === "view" && args.includes("baseRefName,state,headRefOid,url")) return { ok: true, stdout: JSON.stringify({ baseRefName: "sandbox", state: "OPEN", headRefOid: HEAD, url: `https://github.com/example/micasa/pull/${num}` }), stderr: "" };
    if (args[1] === "merge") {
      merges.push(args);
      return { ok: true, stdout: "", stderr: "" };
    }
    if (args[1] === "view") return { ok: true, stdout: JSON.stringify({ mergeCommit: { oid: "c".repeat(40) }, url: `https://github.com/example/micasa/pull/${num}` }), stderr: "" };
    return { ok: false, stdout: "", stderr: "unexpected" };
  };
  // git show of a SQL file answers nothing (unread); the change's versions are the test's old and head; the random
  // source is the test's.
  setAskingDeps({ git: async () => ({ code: 1, stdout: "", stderr: "no git here" }), versions: async () => ({ old: OLD, new: HEAD }), random: () => draws.shift() ?? 0.99 });
  setClipsSource(null);
});

beforeEach(async () => {
  merges = [];
  draws = [];
  setClipsSource(null);
  // The existing automatic accept is not what these tests are about: one review per step, switches off.
  await raw.query(
    `update projects set runs_paused = (slug <> 'micasa'), settings = (settings - 'asking' - 'world' - 'sealed') || '{"auto_accept": false, "velocidad": {"revision": "por_paso"}}'::jsonb`,
  );
  await raw.query(`update runner_settings set company_paused = false`);
  await settleEarlier();
});

after(async () => {
  releaseGh.run = realGh;
  setAskingDeps(null);
  setClipsSource(null);
  await closeDb?.();
  await raw?.end();
});

// ---- Defaults

test("I86-10: with nothing set every kind is «Siempre», the sweep lands nothing and the data says so", async () => {
  const d = await delivery("Lista de casas");
  assert.deepEqual(await sweepLevels(db), { landed: [], sampled: [], held: [], ignored: [] });
  assert.equal(merges.length, 0);
  assert.equal(await status(d.key), "In review");
  const r = await http("GET", "/api/projects/micasa/asking");
  assert.equal(r.status, 200);
  assert.ok((r.json.kinds as Json[]).every((k) => k.level === "always" && k.stored === "always" && k.ignored === null));
  assert.equal(r.json.world_on, false);
  assert.deepEqual((r.json.kinds as Json[]).find((k) => k.kind === "screen")!.choices, ["always", "at_end"], "on_failure is not offered without the world");
});

// ---- Check 1: an agent cannot set a level

test("I86-10 #1: an agent's attempt to set a level is refused with the owner-only error, from set_project and the MCP tool", async () => {
  const before = await project();
  await assert.rejects(setProject(db, { project: "micasa", version: before.version, settings: { asking: { levels: { screen: "at_end" } } } }, agentCtx), (e: Json) => e.code === "INVALID_FILTER" && e.detail.field === "settings.asking");
  await assert.rejects(setProject(db, { project: "micasa", version: before.version, settings: { asking: null } }, agentCtx), /INVALID_FILTER/, "clearing it is refused too");
  for (const runId of [null, "00000000-0000-4000-8000-0000000000aa"]) {
    const c = await mcpAs(runId);
    const res = (await c.callTool({ name: "set_project", arguments: { project: "micasa", version: before.version, settings: { asking: { levels: { screen: "on_failure" } } }, actor: { agent: "taller-micasa", session_id: "s" } } })) as { isError?: boolean; content: { text: string }[] };
    assert.equal(res.isError, true);
    const body = JSON.parse(res.content[0]!.text);
    assert.equal(body.error, "INVALID_FILTER", runId ? "run token" : "agent token");
    assert.equal(body.field, "settings.asking");
    await c.close();
  }
  const after = await project();
  assert.equal(after.version, before.version, "nothing written");
  assert.equal(after.settings.asking, undefined);
  // The owner's screen may.
  const out = await setProject(db, { project: "micasa", version: after.version, settings: { asking: { levels: { screen: "at_end" } } } }, screenCtx);
  assert.deepEqual((out.settings as Json).asking, { levels: { screen: "at_end" } });
});

// ---- Check 2: the four fixed kinds stay «Siempre» from every path

test("I86-10 #2: the four fixed kinds cannot be set below «Siempre»: set_project from the screen or an agent, the route, «Avanzado»", async () => {
  await setSettings(WORLD);
  for (const k of FIXED_KINDS) {
    for (const level of ["at_end", "on_failure"]) {
      const p0 = await project();
      await assert.rejects(setProject(db, { project: "micasa", version: p0.version, settings: { asking: { levels: { [k]: level } } } }, screenCtx), (e: Json) => e.code === "INVALID_FILTER" && e.detail.field === `settings.asking.levels.${k}`, `screen ${k} ${level}`);
      await assert.rejects(setProject(db, { project: "micasa", version: p0.version, settings: { asking: { levels: { [k]: level } } } }, agentCtx), /INVALID_FILTER/, `agent ${k} ${level}`);
      const r = await http("PUT", `/api/projects/micasa/asking/${k}`, { level });
      assert.equal(r.status, 409, `route ${k} ${level}`);
      assert.equal(r.json.error, "FIXED_KIND");
    }
    // «Siempre» itself is fine.
    const ok = await http("PUT", `/api/projects/micasa/asking/${k}`, { level: "always" });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
  }
  const s = (await (await app.request("/api/company/projects/micasa/settings", { headers: jorge() })).json()) as Json;
  assert.equal((await http("PUT", "/api/company/projects/micasa/settings/advanced", { version: s.version, field: "asking", value: { levels: { payments: "on_failure" } } })).status, 400, "«Avanzado» has no such field");
  for (const k of FIXED_KINDS) assert.equal((await project()).settings.asking?.levels?.[k] ?? "always", "always");
});

test("I86-10 #2: a fixed kind stored below «Siempre» past every parser is ignored at the moment of landing, and reported once", async () => {
  // Written straight into the row, as no path allows: payments and the screen at on_failure.
  await setSettings({ ...WORLD, asking: { levels: { payments: "on_failure", screen: "on_failure" } } });
  const d = await delivery("Cobro con tarjeta en la lista", { files: ["src/components/HouseList.tsx", "src/checkout/PaymentForm.tsx"] });
  const check = await landingCheck(db, await project(), await task(d.key));
  assert.equal(check.ok, false);
  assert.deepEqual([!check.ok && check.hold, check.c?.kind, check.effective], ["level", "payments", { level: "always", stored: "on_failure", ignored: "fixed_kind" }]);
  const out = await sweepLevels(db);
  assert.deepEqual(out.landed, []);
  assert.deepEqual(out.ignored, [d.key]);
  assert.equal((await sweepLevels(db)).ignored.length, 0, "reported once per ticket and stored value");
  const evs = await db.select().from(events).where(and(eq(events.taskKey, d.key), eq(events.type, LEVEL_IGNORED)));
  assert.equal(evs.length, 1);
  assert.deepEqual(evs[0]!.payload, { kind: "payments", stored: "on_failure", why: "fixed_kind" });
  // Aceptar's own path with by "level" checks the check again and refuses.
  const res = (await threadAction(db, await resolveThread(db, "micasa"), { message_id: d.msgId, action: "fusionar" }, "level")) as Json;
  assert.equal(res.error, "LEVEL_HOLDS");
  assert.equal(res.ignored, "fixed_kind");
  assert.equal(merges.length, 0);
  assert.equal(await status(d.key), "In review");
  const read = await askingRead(db, "micasa");
  const pay = read.kinds.find((k) => k.kind === "payments")!;
  assert.deepEqual([pay.level, pay.stored, pay.ignored, pay.choices], ["always", "on_failure", "fixed_kind", []]);
  // The owner's own Aceptar still merges it.
  const mine = (await threadAction(db, await resolveThread(db, "micasa"), { message_id: d.msgId, action: "fusionar" })) as Json;
  assert.equal(mine.ok, true, JSON.stringify(mine));
  assert.equal(merges.length, 1);
});

// ---- Check 3: a level never changes by itself

async function acceptedOnScreen(count: number, title: string, files = ["src/components/HouseList.tsx"]): Promise<string[]> {
  const keys: string[] = [];
  for (let i = 0; i < count; i++) {
    const t = await newTask(`${title} ${i}`);
    const [row] = await db.update(tasks).set({ status: "Merged", cambio: "se_ve" }).where(eq(tasks.key, t.key)).returning();
    await touched(row!.id, t.key, files);
    await emitDomainEvent(db, { type: "change.accepted", projectId: pid, taskKey: t.key, payload: { by: "screen", pr: 1, url: "u", merge_sha: "x" } });
    keys.push(t.key as string);
  }
  return keys;
}
const screenOffer = async () => (await offersOf(db, await project())).find((o) => o.kind === "screen")!;

test("I86-10 #3: the offer comes after N clean accepts and needs the owner's switch; nothing else changes the level; a send-back withdraws it", async () => {
  await setSettings(WORLD);
  const first = await acceptedOnScreen(OFFER_AFTER - 1, "Pantalla");
  assert.equal((await screenOffer()).offer, null, "N-1 is not enough");
  // Accepts by the automatic switch or by a level are not the owner watching: they do not count.
  await emitDomainEvent(db, { type: "change.accepted", projectId: pid, taskKey: first[0]!, payload: { by: "auto" } });
  await acceptedOnScreen(1, "Pantalla final");
  const offer = await screenOffer();
  assert.equal(offer.offer, "at_end");
  assert.equal(offer.streak, OFFER_AFTER);
  const r = await http("GET", "/api/projects/micasa/asking");
  assert.equal((r.json.kinds as Json[]).find((k) => k.kind === "screen")!.offer, "at_end", "the screen's data carries the offer");
  // Nothing but the owner's switch changes the level: not reading, not the sweeps, not time, not an agent.
  const version = (await project()).version;
  await sweepLevels(db);
  await sweepLevels(db, new Date(Date.now() + 90 * 24 * 3600_000));
  await assert.rejects(setProject(db, { project: "micasa", version, settings: { asking: { levels: { screen: "at_end" } } } }, agentCtx), /INVALID_FILTER/);
  // The route without the cookie, or with an MCP Bearer, is refused before anything is read.
  assert.equal((await http("PUT", "/api/projects/micasa/asking/screen", { level: "at_end" }, { "Content-Type": "application/json" })).status, 401);
  assert.equal((await http("PUT", "/api/projects/micasa/asking/screen", { level: "at_end" }, { Authorization: `Bearer ${TEST_BEARER}`, "Content-Type": "application/json" })).status, 401);
  assert.equal((await project()).version, version, "nothing was written");
  assert.equal((await project()).settings.asking, undefined);
  // A send-back of a screen delivery withdraws the offer and counts from zero.
  const sent = await newTask("Pantalla devuelta");
  const [srow] = await db.update(tasks).set({ cambio: "se_ve" }).where(eq(tasks.key, sent.key)).returning();
  await touched(srow!.id, sent.key, ["src/components/Menu.tsx"]);
  await db.insert(events).values({ projectId: pid, taskId: srow!.id, taskKey: sent.key, type: "note", actor: { agent: "owner", session_id: "web" } as Actor, payload: { text: "cambios", owner_changes: "más grande" } });
  assert.deepEqual([(await screenOffer()).offer, (await screenOffer()).streak], [null, 0]);
  // N more clean ones bring it back; the owner accepts it on the screen, and only then does the level change.
  await acceptedOnScreen(OFFER_AFTER, "Otra vez");
  assert.equal((await screenOffer()).offer, "at_end");
  const ok = await http("PUT", "/api/projects/micasa/asking/screen", { level: "at_end" });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal((await project()).settings.asking?.levels?.screen, "at_end");
  const after = (ok.json.kinds as Json[]).find((k) => k.kind === "screen")!;
  assert.deepEqual([after.level, after.offer, after.streak], ["at_end", null, 0], "a switch counts from zero again");
  assert.equal((await http("PUT", "/api/projects/micasa/asking/screen", { level: "nunca" })).json.error, "INVALID_LEVEL");
  assert.equal((await http("PUT", "/api/projects/micasa/asking/recetas", { level: "always" })).json.error, "UNKNOWN_KIND");
});

test("I86-10: «Solo si falla» is not offered without the world, and a stored one behaves as «Al final»", async () => {
  const r = await http("PUT", "/api/projects/micasa/asking/screen", { level: "on_failure" });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "NEEDS_WORLD");
  await setSettings({ asking: { levels: { screen: "on_failure" } } });
  const d = await delivery("Lista sin mundo");
  const read = await askingRead(db, "micasa");
  assert.deepEqual(read.kinds.find((k) => k.kind === "screen")!.level, "at_end");
  assert.equal(read.kinds.find((k) => k.kind === "screen")!.ignored, "world_off");
  const out = await sweepLevels(db);
  assert.deepEqual(out.landed, []);
  assert.deepEqual(out.held, [{ ref: d.key, hold: "world_off" }]);
  assert.equal(merges.length, 0);
});

// ---- Landing under «Solo si falla»

test("I86-10: a proven delivery with no Plania clip (none, or only a verifier's) holds with no_clip and nothing lands", async () => {
  await setSettings({ ...WORLD, asking: { levels: { screen: "on_failure", internal: "on_failure" } } });
  const good = await delivery("Lista con fotos sin video", { clip: false });
  const internal = await delivery("Formato de horas", { cambio: "no_se_ve", files: ["src/lib/horas.ts"], clip: "verifier" });
  const out = await sweepLevels(db);
  assert.deepEqual(out.landed, []);
  const held = Object.fromEntries(out.held.map((h) => [h.ref, h.hold]));
  assert.deepEqual([held[good.key], held[internal.key]], ["no_clip", "no_clip"]);
  assert.equal(merges.length, 0);
  for (const k of [good.key, internal.key]) assert.equal(await status(k), "In review");
  assert.equal((await db.select().from(schema.levelLandings).where(eq(schema.levelLandings.projectId, pid))).length, 0);
});

test("I86-10: under «Solo si falla» with the world on, Plania lands only a proven delivery with its clip, as the system, and draws the sample", async () => {
  await setSettings({ ...WORLD, asking: { levels: { screen: "on_failure", internal: "on_failure" } } });
  const good = await delivery("Lista de casas con fotos");
  const noClip = await delivery("Lista sin video", { clip: false });
  const stale = await delivery("Lista con video viejo", { clip: "stale" });
  const unproven = await delivery("Lista sin pruebas", { proven: false });
  const unsure = await delivery("Lista sin archivos", { files: [] });
  const internal = await delivery("Formato de fechas", { cambio: "no_se_ve", files: ["src/lib/fechas.ts"] });
  draws = [0.1, 0.9]; // the first landing is drawn for the sample, the second goes to the reel
  const out = await sweepLevels(db);
  assert.deepEqual(out.landed.sort(), [good.key, internal.key].sort(), JSON.stringify(out));
  assert.equal(out.sampled.length, 1);
  const held = Object.fromEntries(out.held.map((h) => [h.ref, h.hold]));
  assert.equal(held[noClip.key], "no_clip");
  assert.equal(held[stale.key], "clip_stale");
  assert.equal(held[unproven.key], "no_behaviours");
  assert.equal(held[unsure.key], undefined, "an unsure change keeps «Siempre»: it waits as always");
  assert.equal(merges.length, 2);
  for (const k of [good.key, internal.key]) {
    assert.equal(await status(k), "Merged");
    const [ev] = await db.select().from(events).where(and(eq(events.taskKey, k), eq(events.type, "pr.merged")));
    assert.equal(ev!.payload.by, "level");
    assert.deepEqual(ev!.actor, SYSTEM, "the server's write, not a run's");
    const acc = (await raw.query(`select payload from domain_events where task_key = $1 and type = 'change.accepted'`, [k])).rows;
    assert.equal(acc[0]!.payload.by, "level");
    assert.equal((await db.select().from(events).where(and(eq(events.taskKey, k), eq(events.type, LEVEL_LANDED)))).length, 1);
  }
  for (const k of [noClip.key, stale.key, unproven.key, unsure.key]) assert.equal(await status(k), "In review");
  const rows = await db.select().from(schema.levelLandings).where(eq(schema.levelLandings.projectId, pid));
  assert.equal(rows.length, 2);
  const sampledKey = out.sampled[0]!;
  // The sample reaches the owner one by one; the rest are in today's reel with their clips.
  const sample = await http("GET", "/api/projects/micasa/asking/sample");
  assert.deepEqual((sample.json.changes as Json[]).map((c) => c.key), [sampledKey]);
  const reel = await http("GET", "/api/projects/micasa/asking/reel");
  const reelKeys = (reel.json.changes as Json[]).map((c) => c.key);
  assert.deepEqual(reelKeys, [[good.key, internal.key].find((k) => k !== sampledKey)]);
  assert.equal((reel.json.changes as Json[])[0]!.clips.length, 1, "the reel carries the change's clip");
  assert.equal((await reelRead(db, "micasa", "2001-01-01"))!.changes.length, 0);
  assert.equal((await http("GET", "/api/projects/micasa/asking/reel?day=ayer")).status, 400);
  const id = (sample.json.changes as Json[])[0]!.id;
  assert.equal((await http("POST", `/api/projects/micasa/asking/sample/${id}/seen`)).status, 200);
  assert.deepEqual((await http("GET", "/api/projects/micasa/asking/sample")).json.changes, []);
  assert.equal((await http("POST", `/api/projects/micasa/asking/sample/00000000-0000-4000-8000-000000000000/seen`)).status, 404);
  // A second sweep lands nothing more.
  assert.deepEqual((await sweepLevels(db)).landed, []);
});

test("I86-10: a failing result, CI running or a waived check keeps a proven delivery for the owner", async () => {
  await setSettings({ ...WORLD, asking: { levels: { screen: "on_failure" } } });
  const failing = await delivery("Falla al final");
  const ci = await delivery("CI corriendo");
  const waived = await delivery("Con exento");
  await db.insert(results).values({ taskId: failing.taskId, kind: "test", verdict: "fail", cite: "pnpm test", counts: { pass: 40, fail: 2 }, commit: HEAD, branch: (await task(failing.key)).branch, actor: { agent: "qa" } as Actor } as never);
  await db.update(pullRequests).set({ ciState: "pending" }).where(eq(pullRequests.url, ci.url));
  await raw.query(`update checks set waived_at = now() where task_id = $1`, [waived.taskId]);
  const out = await sweepLevels(db);
  assert.deepEqual(out.landed, []);
  assert.equal(merges.length, 0);
  const all = [failing.key, ci.key, waived.key];
  for (const k of all) assert.equal(await status(k), "In review");
});

// ---- Check 5: plan used per accepted change, per check layer

test("I86-10 #5: plan used per accepted change is recorded per check layer, from the runs; unknown is counted, never guessed", async () => {
  const t = await newTask("Mapa de casas");
  const taller = (await raw.query(`select id from agents where slug = 'taller-micasa'`)).rows[0].id as string;
  const qa = ((await raw.query(`select id from agents where slug like 'qa%micasa%' order by slug limit 1`)).rows[0]?.id as string | undefined) ?? taller;
  const t0 = Date.now() - 3600_000;
  const run = (agentId: string, role: string, at: number, tokens: number, patch: Json = {}) =>
    db.insert(agentRuns).values({ agentId, projectId: pid, role, status: "ok", startedAt: new Date(at), endedAt: new Date(at + 1000), queuedAt: new Date(at), summary: "r", taskKey: t.key, workKey: `task:${t.key}:${role}:${at}`, trigger: role === "qa" ? "qa" : "event", lane: "work", tokensTotal: tokens, ...patch } as never);
  const [row] = await db.update(tasks).set({ cambio: "se_ve" }).where(eq(tasks.key, t.key)).returning();
  await touched(row!.id, t.key, ["src/components/Map.tsx"]);
  await run(qa, "qa", t0, 200, { reason: SCENARIOS_REASON });
  await run(taller, "taller", t0 + 1000, 1000);
  await run(taller, "taller", t0 + 2000, 0, { usageKnown: false });
  // The first delivery (change.delivered, now), then a redo and the verifier's replays and clip.
  await emitDomainEvent(db, { type: "change.delivered", projectId: pid, taskKey: t.key, payload: {} });
  const later = Date.now() + 5;
  await new Promise((r) => setTimeout(r, 20));
  await run(taller, "taller", later, 400);
  await run(qa, "qa", later + 1, 300, { reason: "review" });
  await db.insert(tokenUsage).values({ projectId: pid, agent: "claude-code", taskKey: t.key, runId: "outside-1", model: "m", input: 10, output: 20, cacheRead: 0, cacheCreate: 0, at: new Date(t0) });
  await new Promise((r) => setTimeout(r, 20));
  await emitDomainEvent(db, { type: "change.accepted", projectId: pid, taskKey: t.key, payload: { by: "screen" } });
  // A run after the accept is not this change's price.
  await run(taller, "taller", Date.now() + 60_000, 9999);
  const price = await priceOf(db, await project());
  const mine = price.changes.find((c) => c.key === t.key)!;
  assert.deepEqual(mine.layers, {
    build: { tokens: 1030, runs: 3, unknown: 1 },
    scenarios: { tokens: 200, runs: 1, unknown: 0 },
    verify: { tokens: 300, runs: 1, unknown: 0 },
    redo: { tokens: 400, runs: 1, unknown: 0 },
  });
  assert.equal(mine.kind, "screen");
  const screen = price.kinds.find((k) => k.kind === "screen")!;
  assert.ok(screen.accepted >= 1);
  assert.ok(screen.unknown_runs >= 1);
  const r = await http("GET", "/api/projects/micasa/asking");
  const k = (r.json.kinds as Json[]).find((x) => x.kind === "screen")!;
  assert.deepEqual(Object.keys(k.price.per_accepted), ["build", "scenarios", "verify", "redo"]);
  assert.ok(r.json.unknown_runs >= 1, "the unknown runs are counted for the screen");
});

// ---- The routes: the cookie's only, the writes refuse any Bearer, and every refusal is a code

test("I86-10: the routes are the screen's: a Bearer alone is 401, a Bearer beside the cookie on a write is 403, and the refusals are codes", async () => {
  const bearerOnly = { Authorization: `Bearer ${TEST_BEARER}`, "Content-Type": "application/json" };
  const both = { ...jorge(), Authorization: `Bearer ${TEST_BEARER}` };
  assert.equal((await http("GET", "/api/projects/micasa/asking", undefined, bearerOnly)).status, 401);
  assert.equal((await http("GET", "/api/projects/micasa/asking/sample", undefined, bearerOnly)).status, 401);
  assert.equal((await http("GET", "/api/projects/micasa/asking/reel", undefined, bearerOnly)).status, 401);
  const v0 = (await project()).version;
  const put = await http("PUT", "/api/projects/micasa/asking/screen", { level: "at_end" }, both);
  assert.deepEqual([put.status, put.json.error], [403, "HUMAN_ONLY"]);
  const seen = await http("POST", "/api/projects/micasa/asking/sample/00000000-0000-4000-8000-000000000000/seen", undefined, both);
  assert.deepEqual([seen.status, seen.json.error], [403, "HUMAN_ONLY"]);
  assert.equal((await project()).version, v0, "nothing written");
  // The refusals.
  const code = async (method: string, url: string, body?: unknown) => {
    const r = await http(method, url, body);
    return [r.status, r.json.error];
  };
  assert.deepEqual(await code("PUT", "/api/projects/micasa/asking/recetas", { level: "always" }), [400, "UNKNOWN_KIND"]);
  assert.deepEqual(await code("PUT", "/api/projects/micasa/asking/screen", { level: "nunca" }), [400, "INVALID_LEVEL"]);
  assert.deepEqual(await code("PUT", "/api/projects/micasa/asking/payments", { level: "at_end" }), [409, "FIXED_KIND"]);
  assert.deepEqual(await code("PUT", "/api/projects/micasa/asking/screen", { level: "on_failure" }), [409, "NEEDS_WORLD"]);
  for (const body of [{}, { level: 1 }, { level: "always", extra: true }, "no es json"]) assert.deepEqual(await code("PUT", "/api/projects/micasa/asking/screen", body), [400, "INVALID_BODY"], JSON.stringify(body));
  assert.deepEqual(await code("POST", "/api/projects/micasa/asking/sample/not-a-uuid/seen"), [404, "NOT_FOUND"]);
  assert.deepEqual(await code("POST", "/api/projects/micasa/asking/sample/00000000-0000-4000-8000-000000000001/seen"), [404, "NOT_FOUND"]);
  assert.deepEqual(await code("GET", "/api/projects/micasa/asking/reel?day=2026-02-30"), [400, "INVALID_BODY"]);
  assert.deepEqual(await code("GET", "/api/projects/micasa/asking/reel?day=ayer"), [400, "INVALID_BODY"]);
  assert.equal((await project()).version, v0, "no refusal wrote anything");
});
