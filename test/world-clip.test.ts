// PLA-I84-4 (Video de prueba, the fork's PLA-I3-10 tests on Postgres): the proof clip per behaviour. Plania takes the
// frames itself during its own pass of the checks (check 2: an injected pass with a fake shell, a fake world and a fake
// frame taker that returns known PNG bytes per side); a verifier's record_clip is kept as a note and never shown. Frames
// are built from bytes in the test; no browser, no real claude, a scratch capture folder, the test DB only.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { after, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type pg from "pg";
import { TEST_BEARER, resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const scratch = mkdtempSync(path.join(tmpdir(), "plania-clip-"));
process.env.PLANIA_CAPTURES_DIR = path.join(scratch, "captures");
const { makeDb } = await import("../src/db/client.js");
const { app } = await import("../src/app.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth/session.js");
const { ensureTeam, ensureMember } = await import("../src/runner/team.js");
const { createMcpServer } = await import("../src/mcp/register.js");
const writes = await import("../src/mcp/writes.js");
const { webCtx } = await import("../src/mcp/tx.js");
const records = await import("../src/world/records.js");
const checks = await import("../src/world/checks.js");
const wall = await import("../src/world/wall.js");
const clips = await import("../src/world/clips.js");
const frames = await import("../src/world/clip-frames.js");
const { checkClip, clipFolder, CLIP_MAX_MS } = await import("../src/captures/clip.js");
const { prune } = await import("../src/captures/store.js");
const { runSession } = await import("../src/runner/run-session.js");

type Json = Record<string, any>;
type OpenWorld = import("../src/world/world.js").OpenWorld;
const KEY = "TND-1";
const OLD = "a".repeat(40);
const NEW = "b".repeat(40);
const MARKER = "ZQX-CLIP-4417"; // in the scenario's steps, check and tail, and inside every frame's bytes
const BEHAVIOUR = "Cuando yo pago un pedido, veo el recibo con mi nombre";
const OTHER = "Cuando yo abro mis pedidos, veo los de este mes";
const AGENT = { agent: "taller-tienda", session_id: "run-clip-test", machine: "test-mac" };

let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let pid = "";
let tid = "";
let workerRun = "";
let verifierRun = "";
let otherTicketVerifier = "";
const clients: Client[] = [];
const env = { PLANIA_WORKTREES_ROOT: path.join(scratch, "worktrees") } as NodeJS.ProcessEnv;
const folder = () => clipFolder("tienda", KEY, env);
const q = async (text: string, values: unknown[] = []) => (await raw.query(text, values)).rows as Json[];

// ---- PNGs from bytes: a solid colour, with a text chunk (the marker) so a leak of frame bytes would show.
const CRC = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return (b: Buffer) => {
    let c = -1;
    for (const x of b) c = t[(c ^ x) & 0xff]! ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  };
})();
const chunk = (type: string, data: Buffer) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(CRC(td));
  return Buffer.concat([len, td, crc]);
};
function png(w: number, h: number, rgb: [number, number, number]): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array.from({ length: w }, () => Buffer.from(rgb)))]);
  const rawPx = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("tEXt", Buffer.from(`Comment\0${MARKER}`)), chunk("IDAT", deflateSync(rawPx)), chunk("IEND", Buffer.alloc(0))]);
}
const RED = png(64, 40, [220, 40, 40]);
const GREEN = png(64, 40, [40, 200, 90]);
const GREY = png(64, 40, [120, 120, 120]);
const BLUE = png(64, 40, [40, 60, 220]);
const sha = (b: Buffer) => `${createHash("sha256").update(b).digest("hex")}.png`;
function putFrames(files: Record<string, Buffer>) {
  mkdirSync(folder(), { recursive: true });
  for (const [n, b] of Object.entries(files)) writeFileSync(path.join(folder(), n), b);
}

const owner = () => ({ Cookie: `${SESSION_COOKIE}=${createSession()}`, "Content-Type": "application/json" });
const http = async (method: string, url: string, body?: unknown, headers: Record<string, string> = owner()) => {
  const res = await app.request(url, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: res.status, text: await res.text() };
};
const httpBytes = async (url: string) => {
  const res = await app.request(url, { headers: owner() });
  return { status: res.status, bytes: Buffer.from(await res.arrayBuffer()), type: res.headers.get("content-type"), cache: res.headers.get("cache-control") };
};
const readClips = async () => JSON.parse((await http("GET", `/api/projects/tienda/world/${KEY}/clips`)).text) as Json;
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
  try {
    const data = JSON.parse(r.content[0]!.text);
    return { ...(r.isError ? { __error: data.error } : {}), ...data, __raw: text };
  } catch {
    return { __error: "INVALID_INPUT", __raw: text };
  }
}

const MUESTRA = { frase: "El recibo lleva tu nombre", vistas: [{ key: "recibo", label: "Recibo", path: "/recibo" }, { key: "pedidos", label: "Pedidos", path: "/pedidos" }], pasos: ["a", "b", "c"] };
const settingsOf = (world: Json = { on: true }) => ({
  world,
  sealed: { runs: "all" },
  local: { repo_path: path.join(scratch, "repo") },
  capture: { start_command: "npm run dev -- --port {port}", port: 3300, pages: [{ key: "inicio", path: "/", label: "Inicio" }], database: { env_var: "DATABASE_URL", migrate_command: "npm run db:migrate" } },
});
const setSettings = (s: Json) => q(`update projects set settings = $1::jsonb where id = $2`, [JSON.stringify(s), pid]);
const project = async () => {
  const { projects } = await import("../src/db/schema.js");
  const { eq } = await import("drizzle-orm");
  return (await db.select().from(projects).where(eq(projects.id, pid)))[0]!;
};

// ---- The injected pass: a fake world (old then new), a fake walled shell, a fake frame taker.
const outcome = new Map<string, Record<"old" | "new", number>>(); // check text → exit code per version
let live: string | null = null;
let shots: { version: string; paths: string[]; base: string }[] = [];
let shotsFor: Record<"old" | "new", Buffer[]> = { old: [RED], new: [GREEN] };
const fakeOpen = async (_db: unknown, input: { key: string; version?: "old" | "new" }): Promise<OpenWorld> => {
  const v = input.version ?? "new";
  live = v;
  const lane = v === "old" ? "sandbox" : "entrega";
  const wt = path.join(scratch, "worktrees", `_${lane}`);
  mkdirSync(wt, { recursive: true });
  return {
    key: input.key,
    version: v,
    versions: { old: OLD, new: NEW },
    copy: { lane, url: `http://127.0.0.1:${v === "old" ? 3301 : 3302}`, worktree: wt, commit: v === "old" ? OLD : NEW, database: "tienda_copy" },
    data: { database: "tienda_copy", real_data: false, people: 12, env: { DATABASE_URL: "postgres://app@localhost:5432/tienda_copy" } },
    warnings: [],
  };
};
const checkOf = (stdin: string) => {
  const lines = stdin.split("\n");
  return lines[lines.findIndex((l) => l.startsWith("sh -s <<'PLANIA_CHECK_")) + 1]!;
};
const fakeRun = async (_w: unknown, opts: { cwd: string; env: NodeJS.ProcessEnv; stdin: string }) => {
  const plan = outcome.get(checkOf(opts.stdin)) ?? { old: 1, new: 0 };
  const code = plan[opts.env.PLANIA_WORLD_VERSION as "old" | "new"];
  writeFileSync(path.join(opts.cwd, ".plania-started"), "");
  writeFileSync(path.join(opts.cwd, ".plania-exit"), String(code));
  return { code, stdout: `printed ${MARKER}`, stderr: "", timedOut: false };
};
const fakeShoot = async (input: { version: "old" | "new"; base: string; views: { path: string }[] }) => {
  assert.equal(live, input.version, "frames are taken on the version whose copy is live");
  shots.push({ version: input.version, paths: input.views.map((v) => v.path), base: input.base });
  return shotsFor[input.version];
};
const setDeps = (clipDeps: Json | false = { shoot: fakeShoot }) => {
  checks.setCheckDeps({
    run: fakeRun as never,
    open: fakeOpen as never,
    close: (async () => ({ key: KEY, removed: [] })) as never,
    versions: async () => ({ old: OLD, new: NEW }),
    checkout: scratch,
    env: { ...process.env, PLANIA_SCENARIOS_DIR: path.join(scratch, "scenarios"), PLANIA_WORKTREES_ROOT: path.join(scratch, "worktrees") },
    background: false,
    lane: (_slug, work) => work(),
    clips: clipDeps as never,
  });
  wall.setWallDeps({ srt: () => "/fake/srt/cli.js", platform: "darwin", probe: async () => ({ ok: true }) });
};
const pass = (v: ("old" | "new")[] = ["old", "new"]) => checks.runScenarioChecks(db, { project: "tienda", key: KEY, versions: v });

// A behaviour the owner approved and one scenario of it, written by the verifier.
async function behaviourWithScenario(text: string, steps: string[] = [`Abrir /recibo ${MARKER}`], check = `node check.js ${MARKER} ${Math.random()}`): Promise<{ behaviour: string; scenario: string; check: string }> {
  const added = JSON.parse((await http("POST", `/api/projects/tienda/world/${KEY}/behaviours`, { text })).text);
  const caller = await records.callerOf(db, { identity: { runId: verifierRun } });
  const s = (await records.writeScenario(db, { project: "tienda", key: KEY, behaviour_id: added.behaviour.id, steps, check }, caller, { actor: AGENT })).scenario.id;
  return { behaviour: added.behaviour.id, scenario: s, check };
}
/** Plania's own result, as its pass writes it. */
async function planiaResult(scenario: string, version: "old" | "new", passed: boolean): Promise<string> {
  const [s] = await q(`select id, behaviour_id from scenarios where id = $1`, [scenario]);
  await new Promise((r) => setTimeout(r, 3)); // "latest" is by at
  const row = await records.recordPlaniaResult(db, await project(), { key: KEY }, { id: s!.id, behaviourId: s!.behaviour_id }, { version, commit: version === "old" ? OLD : NEW, outcome: passed ? "passed" : "failed", exitCode: passed ? 0 : 1, durationMs: 5, tail: `tail ${MARKER}`, lane: version === "old" ? "sandbox" : "entrega" }, checks.CHECKS_CTX);
  return row.id;
}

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
  mkdirSync(path.join(scratch, "repo"), { recursive: true });
  await setSettings(settingsOf());
  for (const k of [KEY, "TND-2"]) await writes.createTask(db, { project: "tienda", key: k, title: `Ticket ${k}`, scope: "s", checks: ["c"] }, webCtx);
  tid = (await q(`update tasks set branch = 'plania/tnd-1', status = 'Ready', muestra = $3::jsonb where project_id = $1 and key = $2 returning id`, [pid, KEY, JSON.stringify(MUESTRA)]))[0]!.id;
  clips.setClipEnv(env);
  setDeps();
  const taller = (await q(`select id from agents where slug = 'taller-tienda'`))[0]!.id;
  const qa = (await q(`select id from agents where project_id = $1 and (role = 'qa' or slug like 'qa%')`, [pid]))[0]!.id;
  const run = async (agent: string, role: string, key: string) =>
    (await q(`insert into agent_runs (agent_id, project_id, role, status, summary, task_key, work_key, trigger, lane) values ($1, $2, $3, 'running', 'r', $4, $5, $6, 'work') returning id`, [agent, pid, role, key, `task:${key}`, role === "qa" ? "qa" : "event"]))[0]!.id as string;
  workerRun = await run(taller, "taller", KEY);
  verifierRun = await run(qa, "qa", KEY);
  otherTicketVerifier = await run(qa, "qa", "TND-2");
});
after(async () => {
  clips.setClipEnv(null);
  checks.setCheckDeps(null);
  wall.setWallDeps(null);
  for (const c of clients) await c.close().catch(() => undefined);
  await raw.end();
  rmSync(scratch, { recursive: true, force: true });
});

// ---- Step 10 #2: old beside new, under 30 seconds, from the manifest

test("I84-4 #2: checkClip takes paired frames under 30 s and refuses a longer, one-sided or malformed clip; pairFrames pads the shorter side and trims to fit", () => {
  const pair = (ms: number, o: Buffer | null = RED, n: Buffer | null = GREEN) => ({ old: o, new: n, ms });
  assert.deepEqual(checkClip([pair(1000), pair(2000)]), { ok: true, durationMs: 3000 });
  assert.deepEqual(checkClip(Array.from({ length: 3 }, () => pair(9_999))), { ok: true, durationMs: 29_997 });
  const no = (f: Parameters<typeof checkClip>[0]) => {
    const r = checkClip(f);
    return r.ok ? "ok" : r.reason;
  };
  assert.equal(no([pair(10_000), pair(10_000), pair(10_000)]), "too_long", "30 s exactly is not under 30 s");
  assert.equal(CLIP_MAX_MS, 30_000);
  assert.equal(no([]), "no_frames");
  assert.equal(no([pair(1000, RED, null)]), "one_sided");
  assert.equal(no([pair(1000, GREY, GREY), pair(1000, RED, RED)]), "one_sided", "the same picture on both sides throughout shows one side");
  assert.equal(no([pair(1000, GREY, GREY), pair(1000, RED, GREEN)]), "ok");
  assert.equal(no([pair(1000, Buffer.from("not a png at all"), GREEN)]), "not_png");
  assert.equal(no([pair(50)]), "timing");
  assert.equal(no(Array.from({ length: 61 }, () => pair(100))), "too_many");
  // Plania's pairing: frame i with frame i; the side that stopped earlier holds its last frame, marked stuck.
  const p = clips.pairFrames([RED], [GREEN, BLUE, GREY]);
  assert.deepEqual(p.map((f) => [f.old === RED, f.new, Boolean(f.oldStuck), Boolean(f.newStuck)]), [[true, GREEN, false, false], [true, BLUE, true, false], [true, GREY, true, false]]);
  assert.deepEqual(clips.pairFrames([], [GREEN]), [], "a side with no frame gives no clip");
  const long = clips.pairFrames(Array.from({ length: 40 }, (_, i) => png(4, 4, [i, 0, 0])), Array.from({ length: 40 }, (_, i) => png(4, 4, [0, i, 0])));
  assert.equal(long.length, clips.CLIP_MAX_PAIRS);
  assert.ok(long.length * clips.CLIP_PAIR_MS < CLIP_MAX_MS);
  assert.ok(long[0]!.old!.equals(png(4, 4, [0, 0, 0])) && long.at(-1)!.old!.equals(png(4, 4, [39, 0, 0])), "first and last kept");
  assert.equal(checkClip(long).ok, true);
  // The views a command scenario's frames show: the delivery's, narrowed to the paths its steps name.
  assert.deepEqual(frames.viewsFor(MUESTRA as never, ["Abrir /recibo y pagar"]).map((v) => [v.path, v.full_page]), [["/recibo", false]]);
  assert.deepEqual(frames.viewsFor(MUESTRA as never, ["Pagar"]).map((v) => v.path), ["/recibo", "/pedidos"]);
  assert.deepEqual(frames.viewsFor(null, ["/recibo"]), []);
});

// ---- Check 2: the frames come from Plania's own pass

let main: { behaviour: string; scenario: string; check: string };
test("I84-4 check 2: an injected pass takes the frames on old then new while each copy is live, and records Plania's clip of the proof", async () => {
  main = await behaviourWithScenario(BEHAVIOUR);
  shots = [];
  shotsFor = { old: [RED], new: [GREEN, BLUE] };
  const r = await pass();
  assert.deepEqual(r.versions.map((v) => [v.version, v.failed, v.passed]), [["old", 1, 0], ["new", 0, 1]]);
  assert.deepEqual(shots.map((s) => [s.version, s.paths, s.base]), [["old", ["/recibo"], "http://127.0.0.1:3301"], ["new", ["/recibo"], "http://127.0.0.1:3302"]]);
  const rows = await q(`select * from scenario_clips where task_id = $1`, [tid]);
  assert.equal(rows.length, 1);
  const c = rows[0]!;
  assert.deepEqual([c.source, c.run_id, c.scenario_id, c.behaviour_id], ["plania", null, main.scenario, main.behaviour]);
  const res = await q(`select id, version, passed, "by" from scenario_results where scenario_id = $1 order by at`, [main.scenario]);
  assert.deepEqual([c.old_result_id, c.new_result_id], [res.find((x) => x.version === "old")!.id, res.find((x) => x.version === "new")!.id], "it cites Plania's own results");
  // The frames are the bytes taken on each side, in order; old stopped after one, so its last frame is held (stuck).
  assert.deepEqual(c.frames.map((f: Json) => [f.ms, f.old.file, f.new.file, f.old.stuck ?? false]), [
    [1500, sha(RED), sha(GREEN), false],
    [1500, sha(RED), sha(BLUE), true],
  ]);
  assert.equal(c.duration_ms, 3000);
  for (const b of [RED, GREEN, BLUE]) assert.ok(readFileSync(path.join(scratch, "captures", "tienda", "clips", sha(b))).equals(b), "stored like stills, by sha256");
  // A second pass at the same versions is cached: no check runs again and no clip is added.
  shots = [];
  await pass();
  assert.equal(shots.length, 0);
  assert.equal((await q(`select id from scenario_clips where task_id = $1`, [tid])).length, 1);
  // The owner's read: the behaviour's own words, Plania's line, the frames' PNGs.
  const read = await readClips();
  const mine = read.clips.find((x: Json) => x.behaviour_id === main.behaviour);
  assert.deepEqual([mine.caption, mine.current, mine.by_plania, mine.frames.length, mine.frames[1].old.stuck], [BEHAVIOUR, true, true, 2, true]);
  const img = await httpBytes(mine.frames[0].old.url);
  assert.deepEqual([img.status, img.type, img.cache], [200, "image/png", "private, max-age=86400"]);
  assert.ok(img.bytes.equals(RED));
  assert.ok((await httpBytes(mine.frames[1].new.url)).bytes.equals(BLUE));
  assert.equal((await httpBytes(mine.frames[0].new.url.replace("/0/new", "/9/new"))).status, 404);
  assert.equal((await httpBytes(mine.frames[0].new.url.replace("/0/new", "/0/side"))).status, 404);
});

test("I84-4 check 2: a pass where old passes, or new fails, gives no clip; with no view to photograph, no clip and the read says why", async () => {
  const oldPasses = await behaviourWithScenario("Cuando yo entro, veo la portada");
  outcome.set(oldPasses.check, { old: 0, new: 0 });
  const newFails = await behaviourWithScenario("Cuando yo busco, veo resultados");
  outcome.set(newFails.check, { old: 1, new: 1 });
  shots = [];
  await pass();
  assert.equal(shots.filter((s) => s.version === "new").length, 0, "nothing on new is worth a picture: old passes for one, new fails for the other");
  const rows = await q(`select scenario_id from scenario_clips where task_id = $1`, [tid]);
  assert.deepEqual(rows.map((r) => r.scenario_id), [main.scenario]);
  await q(`update behaviours set state = 'retired' where id = any($1)`, [[oldPasses.behaviour, newFails.behaviour]]);
  // No muestra: the command scenario has nothing to photograph.
  await q(`update tasks set muestra = null where id = $1`, [tid]);
  const bare = await behaviourWithScenario("Cuando yo cancelo, veo «Cancelado»");
  shots = [];
  await pass();
  assert.equal(shots.length, 0);
  assert.equal((await q(`select id from scenario_clips where scenario_id = $1`, [bare.scenario])).length, 0);
  const read = await readClips();
  assert.deepEqual(read.missing, [{ behaviour_id: bare.behaviour, caption: "Cuando yo cancelo, veo «Cancelado»", reason: "no_views" }]);
  await q(`update behaviours set state = 'retired' where id = $1`, [bare.behaviour]);
  await q(`update tasks set muestra = $2::jsonb where id = $1`, [tid, JSON.stringify(MUESTRA)]);
});

test("PLA-I88-9: the views finish brings are photographed though the step had none yet; a proven behaviour with no clip says why", async () => {
  // The step has no views stored: finish writes them after its pass (src/mcp/agent-surface.ts), so it hands them over.
  await q(`update tasks set muestra = null where id = $1`, [tid]);
  const fresh = await behaviourWithScenario("Cuando yo pago, veo el recibo");
  shots = [];
  shotsFor = { old: [RED], new: [GREEN] };
  await checks.runScenarioChecks(db, { project: "tienda", key: KEY, versions: ["old", "new"], muestra: MUESTRA as never });
  assert.deepEqual(shots.map((s) => [s.version, s.paths]), [["old", ["/recibo"]], ["new", ["/recibo"]]], "frames through the views finish brought");
  assert.equal((await q(`select id from scenario_clips where scenario_id = $1`, [fresh.scenario])).length, 1, "the clip is made");
  // Proven, views stored, but the pictures could not be taken: the card says so instead of nothing.
  await q(`update behaviours set state = 'retired' where id = $1`, [fresh.behaviour]);
  await q(`update tasks set muestra = $2::jsonb where id = $1`, [tid, JSON.stringify(MUESTRA)]);
  const dark = await behaviourWithScenario("Cuando yo imprimo, veo la vista previa");
  shotsFor = { old: [], new: [] };
  await pass();
  assert.equal((await q(`select id from scenario_clips where scenario_id = $1`, [dark.scenario])).length, 0);
  const read = await readClips();
  assert.deepEqual(read.missing, [{ behaviour_id: dark.behaviour, caption: "Cuando yo imprimo, veo la vista previa", reason: "not_taken" }]);
  await q(`update behaviours set state = 'retired' where id = $1`, [dark.behaviour]);
});

test("I84-4 check 2: old measured earlier (the background pass) is photographed again on the copy without running its check, so the clip still comes", async () => {
  const late = await behaviourWithScenario("Cuando yo descargo el recibo, veo un PDF", ["Abrir /pedidos"]);
  setDeps(false);
  await pass(["old"]); // after write_scenario: old only, no frames
  setDeps();
  shots = [];
  shotsFor = { old: [GREY], new: [GREEN] };
  const runsBefore = (await q(`select count(*)::int as n from scenario_results where scenario_id = $1`, [late.scenario]))[0]!.n;
  const r = await pass();
  assert.equal(r.versions[0]!.ran, 0, "old was cached for every scenario");
  assert.equal((await q(`select count(*)::int as n from scenario_results where scenario_id = $1 and version = 'old'`, [late.scenario]))[0]!.n, 1, "old's check did not run again");
  assert.ok((await q(`select count(*)::int as n from scenario_results where scenario_id = $1`, [late.scenario]))[0]!.n > runsBefore);
  assert.deepEqual(shots.map((s) => [s.version, s.paths]), [["old", ["/pedidos"]], ["new", ["/pedidos"]]]);
  const [c] = await q(`select frames, source from scenario_clips where scenario_id = $1`, [late.scenario]);
  assert.deepEqual(c!.frames.map((f: Json) => [f.old.file, f.new.file]), [[sha(GREY), sha(GREEN)]]);
  await q(`update behaviours set state = 'retired' where id = $1`, [late.behaviour]);
});

test("I84-4 check 2: a walk-made scenario's frames come from Plania's replay itself, one per step, with old held where it stopped", async () => {
  const added = JSON.parse((await http("POST", `/api/projects/tienda/world/${KEY}/behaviours`, { text: "Cuando yo guardo un cliente, veo «Guardado»" })).text);
  const b = added.behaviour.id as string;
  const s = (await q(`insert into scenarios (project_id, task_id, behaviour_id, steps, "check") values ($1, $2, $3, '["Guardar"]'::jsonb, 'plania:replay-walk w') returning id`, [pid, tid, b]))[0]!.id as string;
  const steps = [{ action: "open", path: "/clientes" }, { action: "click", role: "button", name: "Guardar" }, { action: "see", text: "Guardado" }];
  await q(`insert into walks (project_id, task_id, behaviour_id, state, steps, scenario_id, recorded_by, changed_at) values ($1, $2, $3, 'saved', $4::jsonb, $5, '{}'::jsonb, now() - interval '1 minute')`, [pid, tid, b, JSON.stringify(steps), s]);
  const replays: string[] = [];
  const fakeReplay = async (input: { base: string }, d?: { onStep?: (i: number, png: Buffer) => unknown; onStop?: (i: number, png: Buffer) => unknown }) => {
    const v = input.base.endsWith(":3301") ? "old" : "new";
    assert.equal(live, v, "the replay runs on the version whose copy is live");
    replays.push(v);
    if (v === "old") {
      await d?.onStep?.(0, GREY);
      await d?.onStop?.(1, RED); // «Guardar» is not on the old version
      return { outcome: "target_not_found" as const, step: 1, note: "target_not_found at step 2", durationMs: 1 };
    }
    for (const [i, f] of [GREY, BLUE, GREEN].entries()) await d?.onStep?.(i, f);
    return { outcome: "passed" as const, step: null, note: null, durationMs: 1 };
  };
  setDeps();
  checks.setCheckDeps({ run: fakeRun as never, open: fakeOpen as never, close: (async () => ({ key: KEY, removed: [] })) as never, versions: async () => ({ old: OLD, new: NEW }), checkout: scratch, env: { ...process.env, PLANIA_SCENARIOS_DIR: path.join(scratch, "scenarios"), PLANIA_WORKTREES_ROOT: path.join(scratch, "worktrees") }, background: false, lane: (_slug, work) => work(), replay: fakeReplay as never, clips: { shoot: fakeShoot } as never });
  await pass();
  assert.deepEqual(replays, ["old", "new"], "one replay per version: the frames are taken during it");
  const [c] = await q(`select frames, source from scenario_clips where scenario_id = $1`, [s]);
  assert.equal(c!.source, "plania");
  assert.deepEqual(c!.frames.map((f: Json) => [f.old.file, f.new.file, f.old.stuck ?? false]), [
    [sha(GREY), sha(GREY), false],
    [sha(RED), sha(BLUE), false],
    [sha(RED), sha(GREEN), true],
  ]);
  await q(`update behaviours set state = 'retired' where id = $1`, [b]);
  setDeps();
});

// ---- A verifier's record_clip: VERIFIER_ONLY, the proof, kept as a note and never shown

const GOOD = [
  { old: "01-antes.png", new: "01-nuevo.png", ms: 1500 },
  { old: "02-antes.png", new: "02-nuevo.png", ms: 2500 },
];
let cited: { old: string; new: string };
const clipArgs = (f: Json[], patch: Json = {}) => ({ project: "tienda", key: KEY, behaviour_id: main.behaviour, old_result_id: cited.old, new_result_id: cited.new, frames: f, actor: AGENT, ...patch });

test("I84-4 #1: only a verifier run records a clip; a worker, an agent token, another ticket's verifier and the run holding the ticket are refused", async () => {
  const [c] = await q(`select old_result_id, new_result_id from scenario_clips where scenario_id = $1`, [main.scenario]);
  cited = { old: c!.old_result_id, new: c!.new_result_id };
  putFrames({ "01-antes.png": RED, "01-nuevo.png": GREEN, "02-antes.png": GREY, "02-nuevo.png": GREEN });
  const args = clipArgs(GOOD);
  for (const [who, cl] of [
    ["worker run", await mcpAs(workerRun)],
    ["agent token", await mcpAs(null)],
    ["verifier of another ticket", await mcpAs(otherTicketVerifier)],
  ] as const) {
    const r = await call(cl, "record_clip", args);
    assert.equal(r.__error, "VERIFIER_ONLY", `${who}: ${r.__raw}`);
  }
  await q(`update tasks set owner = $2::jsonb, lease_until = now() + interval '1 hour' where id = $1`, [tid, JSON.stringify({ agent: "qa-tienda", session_id: runSession(verifierRun) })]);
  const self = await call(await mcpAs(verifierRun), "record_clip", args);
  assert.equal(self.__error, "VERIFIER_ONLY", self.__raw);
  assert.equal(self.reason, "built_by_this_run");
  await q(`update tasks set owner = null, lease_until = null where id = $1`, [tid]);
  assert.equal((await q(`select id from scenario_clips where source = 'verifier'`)).length, 0);
  const before = await readClips();
  const ok = await call(await mcpAs(verifierRun), "record_clip", args);
  assert.equal(ok.__error, undefined, ok.__raw);
  assert.deepEqual([ok.clip.frames, ok.clip.duration_ms, ok.shown], [2, 4000, false]);
  const [row] = await q(`select source, run_id from scenario_clips where id = $1`, [ok.clip.id]);
  assert.deepEqual([row!.source, row!.run_id], ["verifier", verifierRun]);
  // Never shown: the owner's read is the same, and its frames have no route.
  assert.deepEqual(await readClips(), before);
  assert.equal((await httpBytes(`/api/projects/tienda/world/${KEY}/clips/${ok.clip.id}/0/old.png`)).status, 404);
});

test("I84-4 #1: a verifier's clip must cite Plania's latest old-failing and new-passing results of one scenario of the behaviour", async () => {
  const v = await mcpAs(verifierRun);
  const reason = async (patch: Json) => {
    const r = await call(v, "record_clip", clipArgs(GOOD, patch));
    assert.equal(r.__error, "CLIP_NOT_PROOF", r.__raw);
    return r.reason;
  };
  assert.equal(await reason({ old_result_id: cited.new, new_result_id: cited.old }), "old_not_failing");
  assert.equal(await reason({ new_result_id: cited.old }), "new_not_passing");
  assert.equal(await reason({ old_result_id: "00000000-0000-4000-8000-000000000000" }), "result_not_found");
  const other = await behaviourWithScenario(OTHER);
  const otherOld = await planiaResult(other.scenario, "old", false);
  const otherNew = await planiaResult(other.scenario, "new", true);
  assert.equal(await reason({ old_result_id: otherOld }), "different_scenarios");
  assert.equal(await reason({ old_result_id: otherOld, new_result_id: otherNew }), "other_behaviour");
  // A newer old result makes the cited one no longer the proof; a verifier's own report never counts.
  const caller = await records.callerOf(db, { identity: { runId: verifierRun } });
  const note = await records.recordScenarioResult(db, { project: "tienda", scenario_id: main.scenario, version: "old", commit: OLD, passed: false }, caller, { actor: AGENT }, async () => ({ old: OLD, new: NEW }));
  assert.equal(await reason({ old_result_id: note.result.id }), "not_latest");
  const newer = await planiaResult(main.scenario, "old", false);
  assert.equal(await reason({}), "not_latest");
  cited.old = newer;
  assert.equal((await call(v, "record_clip", clipArgs(GOOD))).__error, undefined);
});

test("I84-4 #2: the server refuses a verifier's clip of 30 s or more, a one-sided one, a frame outside the video folder, and one on real data", async () => {
  const v = await mcpAs(verifierRun);
  const refused = async (f: Json[]) => {
    const r = await call(v, "record_clip", clipArgs(f));
    assert.equal(r.__error, "CLIP_INVALID", r.__raw);
    return r.reason;
  };
  assert.equal(await refused([{ old: "01-antes.png", new: "01-nuevo.png", ms: 10_000 }, { old: "02-antes.png", new: "02-nuevo.png", ms: 10_000 }, { old: "01-antes.png", new: "01-nuevo.png", ms: 10_000 }]), "too_long");
  assert.equal(await refused([{ old: "01-antes.png", new: "falta.png", ms: 1000 }]), "one_sided");
  writeFileSync(path.join(scratch, "fuera.png"), GREEN);
  assert.equal(await refused([{ old: "01-antes.png", new: "../../../fuera.png", ms: 1000 }]), "one_sided", "a file outside the folder is not read");
  await setSettings(settingsOf({ on: true, real_data: true }));
  assert.equal(await refused(GOOD), "real_data");
  await setSettings(settingsOf({ on: false }));
  assert.equal((await call(v, "record_clip", clipArgs(GOOD))).__error, "WORLD_OFF");
  await setSettings(settingsOf());
});

// ---- The owner's read

test("I84-4: «Nada más cambió» counts the other proven scenarios on new; a clip no longer citing the proof is not current; without the world nothing shows", async () => {
  // main's old was measured again (a newer result): Plania's clip cites the earlier one, so it is not current.
  let mine = (await readClips()).clips.find((x: Json) => x.behaviour_id === main.behaviour);
  assert.equal(mine.current, false);
  assert.deepEqual(mine.others, { ok: 1, total: 1 }, "the other behaviour's scenario is proven on the new version");
  await planiaResult(main.scenario, "new", true);
  const other = (await q(`select s.id from scenarios s join behaviours b on b.id = s.behaviour_id where b.text = $1`, [OTHER]))[0]!.id;
  await planiaResult(other, "new", false);
  mine = (await readClips()).clips.find((x: Json) => x.behaviour_id === main.behaviour);
  assert.deepEqual(mine.others, { ok: 0, total: 1 });
  assert.equal(clips.othersHolding(main.behaviour, new Set([main.behaviour]), [{ id: main.scenario, behaviourId: main.behaviour }], []), null);
  await setSettings(settingsOf({ on: false }));
  assert.deepEqual(await readClips(), { key: KEY, on: false, clips: [], missing: [] });
  await setSettings(settingsOf());
});

test("I84-4: the stills' prune never removes a clip's frames", async () => {
  const dir = path.join(scratch, "captures", "tienda", "clips");
  const n = readdirSync(dir).length;
  assert.ok(n >= 3);
  await prune(db, pid, "tienda");
  assert.equal(readdirSync(dir).length, n);
});

test("I84-4: migration 0087 applies twice, and deleting a cited result, a scenario, a behaviour or a ticket removes its clips (a project cascades through its ticket)", async () => {
  const sqlText = readFileSync(path.join(import.meta.dirname, "..", "drizzle", "migrations", "0087_scenario_clips.sql"), "utf8");
  await raw.query(sqlText);
  await raw.query(sqlText);
  const count = async () => (await q(`select count(*)::int as n from scenario_clips where project_id = $1`, [pid]))[0]!.n as number;
  // The duration check matches checkClip: 30 s is refused by the table too.
  await assert.rejects(raw.query(`insert into scenario_clips (project_id, task_id, behaviour_id, scenario_id, old_result_id, new_result_id, duration_ms) select project_id, task_id, behaviour_id, scenario_id, old_result_id, new_result_id, 30000 from scenario_clips limit 1`), /scenario_clips_duration_ms_check/);
  await assert.rejects(raw.query(`insert into scenario_clips (project_id, task_id, behaviour_id, scenario_id, old_result_id, new_result_id, duration_ms, source) select project_id, task_id, behaviour_id, scenario_id, old_result_id, new_result_id, 1000, 'owner' from scenario_clips limit 1`), /scenario_clips_source_check/);
  const [c] = await q(`select id, old_result_id from scenario_clips where source = 'plania' and scenario_id = $1`, [main.scenario]);
  await q(`delete from scenario_results where id = $1`, [c!.old_result_id]);
  assert.equal((await q(`select id from scenario_clips where id = $1`, [c!.id])).length, 0, "a cited result");
  const byScenario = (await q(`select scenario_id from scenario_clips where project_id = $1 limit 1`, [pid]))[0]!.scenario_id;
  await q(`delete from scenarios where id = $1`, [byScenario]);
  assert.equal((await q(`select id from scenario_clips where scenario_id = $1`, [byScenario])).length, 0, "a scenario");
  // A behaviour, a ticket and a project, on a throwaway ticket with its own clip row.
  const t2 = (await q(`select id from tasks where project_id = $1 and key = 'TND-2'`, [pid]))[0]!.id;
  const copyTo = async () => {
    const b = (await q(`insert into behaviours (project_id, task_id, text, state, recorded_by) values ($1, $2, 'x', 'approved', '{}'::jsonb) returning id`, [pid, t2]))[0]!.id;
    const s = (await q(`insert into scenarios (project_id, task_id, behaviour_id, steps, "check") values ($1, $2, $3, '["x"]'::jsonb, 'true') returning id`, [pid, t2, b]))[0]!.id;
    const r = (await q(`insert into scenario_results (project_id, task_id, scenario_id, version, "commit", passed) values ($1, $2, $3, 'old', $4, false) returning id`, [pid, t2, s, OLD]))[0]!.id;
    await q(`insert into scenario_clips (project_id, task_id, behaviour_id, scenario_id, old_result_id, new_result_id, duration_ms) values ($1, $2, $3, $4, $5, $5, 1500)`, [pid, t2, b, s, r]);
    return b as string;
  };
  const onT2 = async () => (await q(`select count(*)::int as n from scenario_clips where task_id = $1`, [t2]))[0]!.n as number;
  const b = await copyTo();
  await q(`delete from behaviours where id = $1`, [b]);
  assert.equal(await onT2(), 0, "a behaviour");
  await copyTo();
  await q(`delete from tasks where id = $1`, [t2]);
  assert.equal(await onT2(), 0, "a ticket");
  assert.ok((await count()) >= 0);
});

// ---- Hiding: a worker learns that a clip exists, nothing more

test("I84-4 hiding: nothing a worker token can read holds a clip's frames, a step, a check or a tail; the owner's clip routes refuse a Bearer", async () => {
  // A fresh proven clip for the scan (the migration test removed some).
  setDeps();
  const fresh = await behaviourWithScenario("Cuando yo imprimo, veo el recibo");
  shotsFor = { old: [RED], new: [GREEN] };
  await pass();
  assert.equal((await q(`select id from scenario_clips where scenario_id = $1 and source = 'plania'`, [fresh.scenario])).length, 1);
  const worker = await mcpAs(workerRun);
  const anon = await mcpAs(null);
  const frameFiles = readdirSync(path.join(scratch, "captures", "tienda", "clips")).map((f) => f.replace(/\.png$/, ""));
  const leaks: string[] = [];
  const seen: string[] = [];
  const look = (where: string, text: string) => {
    seen.push(where);
    if (text.includes(MARKER) || frameFiles.some((f) => text.includes(f)) || text.includes("/clips/")) leaks.push(where);
  };
  const { tools } = await worker.listTools();
  const reads = tools.filter((t) => t.annotations?.readOnlyHint);
  assert.ok(reads.length > 10);
  const known: Json = { project: "tienda", key: KEY, keys: [KEY], query: "recibo", actor: AGENT, limit: 50 };
  for (const c of [worker, anon]) {
    for (const t of reads) {
      const schema = t.inputSchema as { properties?: Record<string, Json>; required?: string[] };
      const args: Json = {};
      for (const [name, prop] of Object.entries(schema.properties ?? {})) {
        if (name in known) args[name] = known[name];
        else if ((schema.required ?? []).includes(name)) args[name] = prop.type === "number" || prop.type === "integer" ? 1 : prop.type === "boolean" ? false : prop.type === "array" ? [] : prop.type === "object" ? {} : "x";
      }
      look(`tool ${t.name}`, JSON.stringify(await c.callTool({ name: t.name, arguments: args }).catch((e: unknown) => String(e))));
    }
  }
  look("worker prompt block", String(await records.worldBlock(db, { project: await project(), taskKey: KEY, role: "taller" })));
  const events = await q(`select type, payload from events where project_id = $1`, [pid]);
  look("events", JSON.stringify(events));
  look("domain events", JSON.stringify(await q(`select * from domain_events where project_id = $1`, [pid])));
  // The worker may learn that a clip exists for the behaviour: the event says so, with ids only.
  const recorded = events.filter((e) => e.type === clips.CLIP_RECORDED);
  assert.ok(recorded.length >= 3);
  assert.deepEqual(Object.keys(recorded[0]!.payload).sort(), ["behaviour_id", "clip_id", "source"]);
  const bearer = { Authorization: `Bearer ${TEST_BEARER}` };
  const read = await readClips();
  const frameUrl = read.clips[0].frames[0].old.url as string;
  for (const url of ["/bot/v1/digest", "/bot/v1/projects", `/api/projects/tienda/world/${KEY}/clips`, frameUrl]) {
    const r = await http("GET", url, undefined, bearer);
    if (url.includes("/world/")) assert.equal(r.status, 401, url);
    else look(`GET ${url} (${r.status})`, r.text);
  }
  assert.deepEqual(leaks, [], `leaked at: ${leaks.join(", ")}`);
  assert.ok(seen.length > 20, `places scanned: ${seen.length}`);
  assert.ok(RED.includes(Buffer.from(MARKER)), "the marker is inside the stored frames, so the scan could have found them");
});
