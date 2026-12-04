// PLA-I84-2: Plania runs the hidden checks itself. A pass serves old then new (never together), runs each check inside
// the wall with its text on stdin only, and records Plania's own result with the commit the copy ran; only those count,
// only at the change's current merge base and head. A verifier's report is a note. No wall, no check. Injected shell,
// world and git; no real srt, no real copy. Test DB only.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const TMP = mkdtempSync(path.join(tmpdir(), "plania-world-checks-"));
const ROOT = path.join(TMP, "scenarios");
const CHECKOUT = path.join(TMP, "plania-checkout");
const { makeDb } = await import("../src/db/client.js");
const checks = await import("../src/world/checks.js");
const wall = await import("../src/world/wall.js");
const records = await import("../src/world/records.js");
const { webCtx } = await import("../src/mcp/tx.js");
type Json = Record<string, any>;
type OpenWorld = import("../src/world/world.js").OpenWorld;
type Walled = import("../src/world/wall.js").Walled;

let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let pid = "";
const KEY = "ZZ-301";
const OLD = "0a1b2c3d".repeat(5);
const NEW = "9f8e7d6c".repeat(5);
const NEWER = "5a5a5a5a".repeat(5);
const MARKER = "QQ-HIDDEN-4417";
const COPY_DB = "postgres://zz@localhost:5432/zz_dev_prueba";
let versions: { old: string; new: string } | null = { old: OLD, new: NEW };

// The world: which version is open, in what order.
let opens: string[] = [];
let closes = 0;
let live: string | null = null;
let maxLive = 0;
let openFails: string | null = null;
const fakeOpen = async (_db: unknown, input: { project: string; key: string; version?: "old" | "new" }): Promise<OpenWorld> => {
  const v = input.version ?? "new";
  if (openFails) {
    const { ToolError } = await import("../src/mcp/errors.js");
    throw new ToolError("WORLD_UNAVAILABLE", { reason: openFails });
  }
  opens.push(v);
  live = v; // opening one version turns the other off
  maxLive = Math.max(maxLive, 1);
  const lane = v === "old" ? "sandbox" : "entrega";
  const wt = path.join(TMP, "worktrees", `_${lane}`);
  mkdirSync(wt, { recursive: true });
  return {
    key: input.key,
    version: v,
    versions: versions!,
    copy: { lane, url: `http://127.0.0.1:${v === "old" ? 3301 : 3302}`, worktree: wt, commit: versions![v], database: v === "old" ? "zz_dev_prueba" : "zz_dev_entrega" },
    data: { database: "zz_dev_prueba", real_data: false, people: 12, env: { DATABASE_URL: COPY_DB } },
    warnings: [],
  };
};
const fakeClose = async () => {
  closes += 1;
  live = null;
  return { key: KEY, removed: [] };
};

// The walled shell: each call is kept (argv, env, stdin, cwd); the check's text picks its outcome per version.
type Call = { w: Walled; cwd: string; env: NodeJS.ProcessEnv; stdin: string };
let calls: Call[] = [];
// check text → outcome per version: an exit code, "timeout", or "nostart" (the wall refused to start it).
let outcomes = new Map<string, Record<"old" | "new", number | "timeout" | "nostart">>();
const checkOf = (stdin: string) => {
  const lines = stdin.split("\n");
  const at = lines.findIndex((l) => l.startsWith("sh -s <<'PLANIA_CHECK_"));
  return lines[at + 1]!;
};
const fakeRun = async (w: Walled, opts: { cwd: string; env: NodeJS.ProcessEnv; stdin: string; timeoutMs: number }) => {
  calls.push({ w, cwd: opts.cwd, env: opts.env, stdin: opts.stdin });
  assert.equal(live, opts.env.PLANIA_WORLD_VERSION, "a check runs only on the version that is open");
  const plan = outcomes.get(checkOf(opts.stdin)) ?? { old: 1, new: 0 };
  const o = plan[opts.env.PLANIA_WORLD_VERSION as "old" | "new"];
  if (o === "nostart") return { code: 1, stdout: "", stderr: "sandbox refused", timedOut: false };
  writeFileSync(path.join(opts.cwd, ".plania-started"), "");
  if (o === "timeout") return { code: null, stdout: `slow ${MARKER}`, stderr: "", timedOut: true };
  writeFileSync(path.join(opts.cwd, ".plania-exit"), String(o));
  return { code: o > 125 ? 1 : o, stdout: `printed ${MARKER} via ${COPY_DB}`, stderr: "", timedOut: false };
};

let probe: import("../src/world/wall.js").WallProbe = { ok: true };
const setDeps = () => {
  checks.setCheckDeps({ run: fakeRun, open: fakeOpen as never, close: fakeClose as never, versions: async () => versions, checkout: CHECKOUT, env: { ...process.env, PLANIA_SCENARIOS_DIR: ROOT, PLANIA_WORKTREES_ROOT: path.join(TMP, "worktrees") }, background: true });
  wall.setWallDeps({ srt: () => "/fake/srt/cli.js", platform: "darwin", probe: async () => probe });
};

const q = async (text: string, values: unknown[] = []) => (await raw.query(text, values)).rows as Json[];
const settings = (extra: Json = {}) => ({
  world: { on: true },
  sealed: { runs: "all" },
  capture: { start_command: "npm run dev -- --port {port}", port: 3300, pages: [{ key: "inicio", path: "/", label: "Inicio" }], database: { env_var: "DATABASE_URL", migrate_command: "npm run db:migrate" } },
  ...extra,
});
const project = async () => {
  const { projects } = await import("../src/db/schema.js");
  const { eq } = await import("drizzle-orm");
  return (await db.select().from(projects).where(eq(projects.id, pid)))[0]!;
};
let tid = "";
let bid = "";
const scenario = async (check: string, behaviour = bid) => (await q(`insert into scenarios (project_id, task_id, behaviour_id, steps, "check") values ($1, $2, $3, $4, $5) returning id`, [pid, tid, behaviour, JSON.stringify([`step ${MARKER}`]), check]))[0]!.id as string;
const rows = async () => q(`select scenario_id, version, "commit", passed, "by", outcome, exit_code, tail, lane, run_id from scenario_results where task_id = $1 order by at`, [tid]);
const proof = async () => (await records.listBehaviours(db, { project: "zigzag", key: KEY }, { kind: "worker" }, async () => versions)).behaviours.find((b: Json) => b.id === bid)!.status;
const assertProof = async () => {
  const p = await project();
  const t = (await q(`select id, key from tasks where id = $1`, [tid]))[0]!;
  return records.assertScenarioProof(db, p, { id: t.id, key: t.key }, { versions }).then(
    () => null,
    (e: Json) => e,
  );
};

before(async () => {
  raw = await resetTestDb();
  ({ db } = makeDb());
  mkdirSync(CHECKOUT, { recursive: true });
  pid = (await q(`select id from projects where slug = 'zigzag'`))[0]!.id;
  await q(`update projects set settings = settings || $1::jsonb where id = $2`, [JSON.stringify(settings()), pid]);
  tid = (await q(`insert into tasks (project_id, key, title, kind, status, scope, branch) values ($1, $2, 'Cambio', 'ticket', 'In progress', 's', 'jl/zz-carrito') returning id`, [pid, KEY]))[0]!.id;
});

after(async () => {
  checks.setCheckDeps(null);
  wall.setWallDeps(null);
  await raw.end();
  rmSync(TMP, { recursive: true, force: true });
});

beforeEach(async () => {
  setDeps();
  probe = { ok: true };
  versions = { old: OLD, new: NEW };
  openFails = null;
  await q(`update projects set settings = settings || $1::jsonb where id = $2`, [JSON.stringify(settings()), pid]);
  await q(`delete from behaviours where task_id = $1`, [tid]);
  await q(`delete from events where task_id = $1 and type in ('world.checks', 'scenario.result')`, [tid]);
  await q(`delete from domain_events where project_id = $1`, [pid]);
  bid = (await q(`insert into behaviours (project_id, task_id, text, state, recorded_by, approved_at) values ($1, $2, 'Cuando yo pago, veo el recibo', 'approved', '{}'::jsonb, now()) returning id`, [pid, tid]))[0]!.id;
  opens = [];
  closes = 0;
  live = null;
  maxLive = 0;
  calls = [];
  outcomes = new Map();
});

const pass = (v: ("old" | "new")[] = ["old", "new"]) => checks.runScenarioChecks(db, { project: "zigzag", key: KEY, versions: v });

test("I84-2 check 7: a pass runs old at the merge base then new at the head, and records Plania's own result with each commit", async () => {
  const sid = await scenario(`curl -sf "$PLANIA_WORLD_URL/recibo" | grep -q ${MARKER}`);
  const r = await pass();
  assert.deepEqual(opens, ["old", "new"]);
  assert.equal(closes, 1);
  assert.equal(maxLive, 1);
  assert.deepEqual(r.versions.map((v) => [v.version, v.commit, v.ran, v.passed, v.failed]), [["old", OLD, 1, 0, 1], ["new", NEW, 1, 1, 0]]);
  const got = await rows();
  assert.deepEqual(got.map((x) => [x.scenario_id, x.version, x.commit, x.by, x.outcome, x.exit_code, x.lane, x.run_id]), [
    [sid, "old", OLD, "plania", "failed", 1, "sandbox", null],
    [sid, "new", NEW, "plania", "passed", 0, "entrega", null],
  ]);
  // The tail is kept (hidden like the scenario) with the copy's database address scrubbed.
  assert.ok(got[0]!.tail.includes(MARKER));
  assert.ok(!got[0]!.tail.includes(COPY_DB));
  const de = await q(`select type, run_id, payload from domain_events where project_id = $1 order by seq`, [pid]);
  assert.deepEqual(de.map((e) => [e.type, e.payload.version, e.payload.commit, e.run_id]), [["scenario.failed", "old", OLD, null], ["scenario.passed", "new", NEW, null]]);
  assert.ok(!JSON.stringify(de).includes(MARKER));
  const ev = await q(`select payload from events where task_id = $1 and type = 'world.checks' order by id`, [tid]);
  assert.deepEqual(ev.map((e) => [e.payload.version, e.payload.ran, e.payload.passed, e.payload.failed]), [["old", 1, 0, 1], ["new", 1, 1, 0]]);
  assert.ok(!JSON.stringify(ev).includes(MARKER));
  assert.equal(await proof(), "proven");
  assert.equal(await assertProof(), null, "Plania's old-fails-new-passes opens In review");
});

test("I84-2 check 8: the check text goes in on stdin only, never in argv or env; it runs walled from its own scratch folder with the copy's variables and nothing of Plania's", async () => {
  const check = `node check-receipt.js --marker ${MARKER}`;
  await scenario(check);
  process.env.PLANIA_SECRET_PROBE = "plania-own-value-123";
  try {
    await pass(["old"]);
  } finally {
    delete process.env.PLANIA_SECRET_PROBE;
  }
  assert.equal(calls.length, 1);
  const c = calls[0]!;
  assert.ok(c.stdin.includes(check), "the check is on stdin");
  assert.ok(!c.w.args.join(" ").includes(MARKER) && !c.w.file.includes(MARKER), "never in argv");
  assert.ok(!Object.values(c.env).some((v) => String(v).includes(MARKER)), "never in env");
  assert.deepEqual(c.w.args.slice(0, 2), ["/fake/srt/cli.js", "--settings"]);
  assert.deepEqual(c.w.args.slice(-3), ["--", "sh", "-s"]);
  assert.equal(c.env.DATABASE_URL, COPY_DB);
  assert.equal(c.env.PLANIA_WORLD_URL, "http://127.0.0.1:3301");
  assert.equal(c.env.PLANIA_WORLD_VERSION, "old");
  assert.equal(c.env.PORT, "3301");
  assert.ok(c.env.PLANIA_WORLD_CHECKOUT!.endsWith("_sandbox"));
  assert.equal(c.env.PLANIA_SECRET_PROBE, undefined, "Plania's own variables never reach a check");
  assert.ok(c.cwd.startsWith(path.join(ROOT, "zigzag", "runs") + path.sep));
  assert.ok(!existsSync(c.cwd), "the scratch folder is removed after the run");
});

test("I84-2 check 6: the wall is the verifier's sealed rules narrowed to the copy and the scratch folder; with no wall no check runs", async () => {
  const s = wall.wallSettings({ slug: "zigzag", root: ROOT, checkout: CHECKOUT, worktree: "/w/_entrega", scratch: path.join(ROOT, "zigzag", "runs", "x"), worktreesRoot: "/w" });
  assert.deepEqual(s.filesystem.denyRead, [ROOT, CHECKOUT]);
  assert.deepEqual(s.filesystem.allowRead, [path.join(ROOT, "zigzag"), "/w/_entrega"]);
  assert.deepEqual(s.filesystem.allowWrite, [path.join(ROOT, "zigzag", "runs", "x")]);
  assert.deepEqual(s.network.allowedDomains, [], "no internet");
  assert.equal(s.network.allowLocalBinding, true, "the copy on this machine");
  await scenario("true");
  probe = { ok: false, reason: "the wall let a check read Plania's checkout" };
  wall.setWallDeps({ srt: () => "/fake/srt/cli.js", platform: "darwin", probe: async () => probe });
  const r = await pass();
  assert.equal(r.reason, "no_wall");
  assert.deepEqual(opens, [], "no copy is started");
  assert.equal(calls.length, 0, "no check runs");
  // Without srt there is no walled command at all.
  wall.setWallDeps({ srt: () => null, platform: "darwin" });
  assert.equal(wall.wallCommand({ slug: "zigzag", root: ROOT, checkout: CHECKOUT, worktree: null, scratch: path.join(TMP, "s"), worktreesRoot: "/w" }), null);
  wall.setWallDeps({ srt: () => "/fake/srt/cli.js", platform: "linux" });
  assert.equal(wall.wallCommand({ slug: "zigzag", root: ROOT, checkout: CHECKOUT, worktree: null, scratch: path.join(TMP, "s"), worktreesRoot: "/w" }), null);
  assert.equal((await rows()).length, 0);
});

test("I84-2 check 10: a verifier's report is a note that never satisfies In review; a check Plania finds passing on old is rejected", async () => {
  const sid = await scenario("exit 0");
  const verifier = { kind: "verifier" as const, runId: "00000000-0000-4000-8000-0000000000aa", projectId: pid, taskKey: KEY };
  const ctx = { actor: { agent: "qa-zigzag", session_id: "run-qa" } };
  const report = (version: "old" | "new", passed: boolean) => records.recordScenarioResult(db, { project: "zigzag", scenario_id: sid, version, commit: versions![version], passed, note: `saw ${MARKER}` }, verifier, ctx, async () => versions);
  const a = await report("old", false);
  const b = await report("new", true);
  assert.equal(a.counted, false);
  assert.equal(b.proof, "unproven");
  assert.deepEqual((await rows()).map((x) => [x.by, x.outcome]), [["verifier", "failed"], ["verifier", "passed"]]);
  assert.equal((await q(`select count(*)::int as n from domain_events where project_id = $1`, [pid]))[0]!.n, 0, "a note writes no domain event");
  assert.equal((await assertProof())?.code, "SCENARIO_NOT_PROOF");
  // Plania runs it: it passes on old too.
  outcomes.set("exit 0", { old: 0, new: 0 });
  await pass();
  assert.equal(await proof(), "not_proof");
  const c = await report("old", false);
  assert.equal((c as { rejected?: string }).rejected, "passes_on_old");
  const refused = await assertProof();
  assert.equal(refused?.code, "SCENARIO_NOT_PROOF");
  assert.equal(refused.detail.behaviours[0].status, "not_proof");
  assert.ok(!JSON.stringify(refused.detail).includes(MARKER));
});

test("I84-2 check 9: a result counts only at the current merge base and head; a push un-proves until the next pass", async () => {
  await scenario("exit 3");
  outcomes.set("exit 3", { old: 3, new: 0 });
  await pass();
  assert.equal(await proof(), "proven");
  assert.equal(await assertProof(), null);
  versions = { old: OLD, new: NEWER };
  assert.equal(await proof(), "unproven");
  const refused = await assertProof();
  assert.equal(refused?.code, "SCENARIO_NOT_PROOF");
  assert.equal(refused.detail.behaviours[0].status, "unproven");
  // Unreadable versions are no proof either.
  versions = null;
  const unknown = await assertProof();
  assert.equal(unknown?.detail.reason, "versions_unknown");
  // The next pass: old is cached for the same merge base, new runs at the new head.
  versions = { old: OLD, new: NEWER };
  opens = [];
  const r = await pass();
  assert.deepEqual(opens, ["new"], "old is not served again");
  assert.equal(r.versions[0]!.skipped_cached, 1);
  assert.equal(r.versions[1]!.commit, NEWER);
  assert.equal(await proof(), "proven");
  assert.equal(await assertProof(), null);
});

test("I84-2: an error never counts: a timeout or a check the wall did not start is error, and old is not taken as failing", async () => {
  const sid = await scenario("sleep 999");
  outcomes.set("sleep 999", { old: "timeout", new: 0 });
  const other = await scenario("exit 127");
  outcomes.set("exit 127", { old: 127, new: "nostart" });
  const r = await pass();
  assert.equal(r.versions[0]!.errors, 2);
  const got = await rows();
  assert.deepEqual(got.filter((x) => x.scenario_id === sid).map((x) => [x.version, x.outcome]), [["old", "error"], ["new", "passed"]]);
  assert.match(got.find((x) => x.scenario_id === sid && x.version === "old")!.tail, /timed out/);
  assert.deepEqual(got.filter((x) => x.scenario_id === other).map((x) => [x.version, x.outcome]), [["old", "error"], ["new", "error"]]);
  assert.match(got.find((x) => x.scenario_id === other && x.version === "new")!.tail, /wall did not start/);
  assert.equal(await proof(), "unproven", "an error on old is no failure on old");
  // An error is not cached: the next pass runs it again.
  opens = [];
  await pass(["old"]);
  assert.deepEqual(opens, ["old"]);
  assert.equal((await q(`select count(*)::int as n from domain_events where project_id = $1 and payload->>'scenario_id' = $2`, [pid, sid]))[0]!.n, 1, "only the new pass is a measured fact");
});

test("I84-2: a pass that cannot run says why and records nothing: the machine short, no database of its own, no scenarios", async () => {
  await scenario("true");
  openFails = "machine_short";
  const short = await pass();
  assert.equal(short.reason, "machine_short");
  assert.equal(calls.length, 0);
  openFails = null;
  await q(`update projects set settings = jsonb_set(settings, '{capture}', (settings->'capture') - 'database') where id = $1`, [pid]);
  assert.equal((await pass()).reason, "no_database");
  await q(`update projects set settings = settings || $1::jsonb where id = $2`, [JSON.stringify(settings()), pid]);
  await q(`delete from scenarios where task_id = $1`, [tid]);
  await scenario("plania:replay-walk 00000000-0000-4000-8000-000000000001");
  assert.equal((await pass()).reason, "no_scenarios", "a walk check with no saved walk has nothing to replay: skipped, nothing recorded");
  assert.equal((await rows()).length, 0);
});

test("I84-2 check 7: right after a scenario is written the old version is checked in the background", async () => {
  const p = await project();
  await scenario("exit 1");
  checks.checkOldInBackground(db, p, { key: KEY, branch: "jl/zz-carrito" });
  await checks.checksSettled();
  assert.deepEqual(opens, ["old"]);
  assert.deepEqual((await rows()).map((x) => [x.version, x.outcome]), [["old", "failed"]]);
  // No branch, or background passes off: nothing starts.
  opens = [];
  checks.checkOldInBackground(db, p, { key: KEY, branch: null });
  checks.setCheckDeps({ run: fakeRun, open: fakeOpen as never, close: fakeClose as never, versions: async () => versions, checkout: CHECKOUT, background: false });
  checks.checkOldInBackground(db, p, { key: KEY, branch: "jl/zz-carrito" });
  await checks.checksSettled();
  assert.deepEqual(opens, []);
});

test("I84-2 check 7: finish's part runs old and new before the move; the world off, no approved behaviour, or the owner: no pass at all", async () => {
  await scenario("exit 2");
  outcomes.set("exit 2", { old: 2, new: 0 });
  const p = await project();
  const agent = { actor: { agent: "taller-zigzag", session_id: "run-taller" } };
  const w = await checks.worldCheck(db, p, KEY, agent);
  assert.deepEqual(opens, ["old", "new"]);
  assert.deepEqual(w?.versions, versions);
  assert.deepEqual(w?.checks, { ran: 2, passed: 1, failed: 1, errors: 0 });
  opens = [];
  assert.equal(await checks.worldCheck(db, p, KEY, webCtx), undefined, "the owner's moves are not gated");
  await q(`update behaviours set state = 'retired' where id = $1`, [bid]);
  assert.equal(await checks.worldCheck(db, await project(), KEY, agent), undefined);
  await q(`update projects set settings = settings || $1::jsonb where id = $2`, [JSON.stringify({ world: { on: false } }), pid]);
  assert.equal(await checks.worldCheck(db, await project(), KEY, agent), undefined);
  assert.equal((await pass()).reason, "world_off");
  assert.deepEqual(opens, [], "no copy started");
});
