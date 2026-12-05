// PLA-I84-2 (El mundo): Plania runs every hidden scenario's check itself. A pass serves the change's old version
// (the start copy at the merge base), runs each scenario's fixed command against it inside the wall
// (src/world/wall.ts), then the new version (the delivery or initiative copy at the branch head), one after the other
// and never together (openWorld's slot). Each run is recorded as soon as it is known, `by: plania`, with the commit the
// copy ran on (recordPlaniaResult): only these rows count as proof. A verifier writes scenarios; what it reports is a
// note.
//
// When a pass runs:
//   - after write_scenario, in the background, on old only (a scenario that passes on old is known before any build);
//   - inside finish of a world-on ticket with approved behaviours, on old and new (old is usually cached);
//   - from the owner's screen (POST /api/projects/:slug/world/:key/checks).
// Passes share the verify heavy lane (src/runner/verify.ts), so a pass and a verify list never run together.
//
// A check's outcome: exit 0 passed; exit 1-125 failed; anything else error (a timeout, a signal, 126/127 not
// runnable, the wall refusing to start it, a copy that went off). An error never counts, on either version, so a check
// that cannot run on old is never taken for "fails on old".
//
// The check runs from a scratch folder of its own (~/.plania/scenarios/<slug>/runs/<id>, mode 700, deleted after),
// with the copy's database variable, PLANIA_WORLD_URL, PLANIA_WORLD_CHECKOUT, PLANIA_WORLD_VERSION and PORT, and
// nothing of Plania's (checkoutEnv is the allow-list). Its text goes in on stdin, never argv or env.
//
// PLA-I84-3: a scenario made from the owner's walk carries "plania:replay-walk <walk id>" instead of a command. It never
// reaches the shell: the pass hands it to the walk replayer (src/world/replay.ts), one Chrome tab on the same copy,
// and records the replay through recordWalkReplay with source plania (the result, or «sin revisar» on new). A walk's
// result counts, and is cached, only from its steps' last change (a repair), so a repair is always replayed again.
//
// PLA-I84-4 (Video de prueba): a pass on both versions also takes the proof clip's frames (src/world/clip-frames.ts).
// After each scenario is measured on a version, and while that version's copy is still the live one, the pass calls
// the clip hook (onVersionMeasured). A scenario whose results are cached but whose clip is still to take is
// photographed on the copy without running its check again. At the end, the frames of a scenario Plania's own results
// prove become its clip (recordPlaniaClip).
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { and, eq, inArray, ne } from "drizzle-orm";
import { checkoutEnv } from "../captures/run.js";
import type { Db } from "../db/client.js";
import { behaviours, scenarioResults, scenarios, walks, type Project, type ScenarioRow, type ScenarioVersion, type Task, type WalkRow } from "../db/schema.js";
import { killTree } from "../lib/proc-tree.js";
import { ToolError } from "../mcp/errors.js";
import { findProject, requireTask } from "../mcp/queries.js";
import { writeTx, type Ctx } from "../mcp/tx.js";
import { ensureScenariosDir, planiaPlaces, scenariosRoot } from "../runner/sealed.js";
import { inHeavyLane, tailOf } from "../runner/verify.js";
import { worktreeRoot } from "../runner/worktree.js";
import { serverRoot } from "../self/plania-self.js";
import { recordPlaniaResult, sameCommit, type WorldProof } from "./records.js";
import { replayWalk, type ReplayDeps, type ReplayInput, type ReplayResult } from "./replay.js";
import { isWalkCheck } from "./walk-rules.js";
import { startClipPass, type ClipFrameDeps, type ClipPass, type Measured } from "./clip-frames.js";
import { recordWalkReplay } from "./walks.js";
import { worldOn } from "./settings.js";
import { wallCommand, wallProbe, type Walled } from "./wall.js";
import { changeVersions, closeWorld, openWorld, type OpenWorld } from "./world.js";

export const CHECK_TIMEOUT_MS = 120_000;
export const PASS_BUDGET_MS = 20 * 60_000;
// PLA-I84-3: step 9's walk-made scenarios name a recorded walk, not a shell command: the replayer runs them.
export const REPLAY_PREFIX = "plania:replay-walk";
export const CHECKS_CTX: Ctx = { actor: { agent: "plania", session_id: "plania-world" }, system: true };

export type CheckRunResult = { code: number | null; stdout: string; stderr: string; timedOut: boolean };
export type CheckRun = (w: Walled, opts: { cwd: string; env: NodeJS.ProcessEnv; stdin: string; timeoutMs: number }) => Promise<CheckRunResult>;

export type CheckDeps = {
  run?: CheckRun;
  open?: typeof openWorld;
  close?: typeof closeWorld;
  versions?: (p: Project, t: Task) => Promise<{ old: string; new: string } | null>;
  env?: NodeJS.ProcessEnv;
  checkout?: string;
  /** PLA-257: the other Plania places the wall denies (tests); planiaPlaces otherwise. */
  others?: readonly string[];
  timeoutMs?: number;
  budgetMs?: number;
  /** Background passes (after write_scenario): off when PLANIA_JOBS=0 unless a test turns them on. */
  background?: boolean;
  /** PLA-I84-3: the walk replayer (a fake page in tests) and the copy's lane (El Probador's, one pass at a time). */
  replay?: (input: ReplayInput, deps?: ReplayDeps) => Promise<ReplayResult>;
  lane?: <T>(slug: string, work: () => Promise<T>) => Promise<T>;
  /** PLA-I84-4: the proof clip's frame takers (fakes in tests); false takes no frames. */
  clips?: ClipFrameDeps | false;
};
let deps: CheckDeps = {};
/** Tests inject the shell, the world and git; null puts the real ones back. */
export const setCheckDeps = (d: CheckDeps | null): void => {
  deps = d ?? {};
};
const env = () => deps.env ?? process.env;

/** Runs the walled `sh -s` with the check on stdin; on timeout the whole process tree goes. */
export const defaultCheckRun: CheckRun = (w, { cwd, env: e, stdin, timeoutMs }) =>
  new Promise((resolve) => {
    const child = spawn(w.file, w.args, { cwd, env: e, stdio: ["pipe", "pipe", "pipe"], detached: process.platform !== "win32" });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid) killTree(child.pid, "SIGKILL");
    }, timeoutMs);
    child.stdout.on("data", (d) => (stdout = (stdout + String(d)).slice(-64_000)));
    child.stderr.on("data", (d) => (stderr = (stderr + String(d)).slice(-64_000)));
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ code: null, stdout, stderr: stderr + err.message, timedOut });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(stdin);
  });

export type VersionSummary = { version: ScenarioVersion; commit: string; ran: number; passed: number; failed: number; errors: number; skipped_cached: number; needs_review?: number; reason?: string };
export type PassSummary = { key: string; versions: VersionSummary[]; reason?: string };

type Checkable = { s: ScenarioRow; walk: WalkRow | null };

/** The scenarios Plania checks: those of the ticket's approved behaviours whose check is a shell command, and
 * (PLA-I84-3) those made from a saved walk of the owner's, which it replays. A walk check whose walk is not saved is
 * left out: there is nothing to replay. */
async function checkable(db: Db, taskId: string): Promise<Checkable[]> {
  const rows = await db
    .select({ s: scenarios })
    .from(scenarios)
    .innerJoin(behaviours, eq(behaviours.id, scenarios.behaviourId))
    .where(and(eq(scenarios.taskId, taskId), eq(behaviours.state, "approved")));
  const saved = await db.select().from(walks).where(and(eq(walks.taskId, taskId), eq(walks.state, "saved")));
  const superseded = new Set(saved.flatMap((w) => w.supersedes ?? []));
  const out: Checkable[] = [];
  for (const { s } of rows) {
    if (superseded.has(s.id)) continue; // replaced by the owner's walk: history only
    if (!isWalkCheck(s.check)) out.push({ s, walk: null });
    else {
      const walk = saved.find((w) => w.scenarioId === s.id);
      if (walk) out.push({ s, walk });
    }
  }
  return out;
}

/** Scenario ids that already have a counting Plania result for this version at this commit (the cache), with how the
 * latest one ended (PLA-I84-4: the clip hook needs it). A walk's counts only from its steps' last change. */
async function measured(db: Db, list: Checkable[], version: ScenarioVersion, commit: string): Promise<Map<string, "passed" | "failed">> {
  if (!list.length) return new Map();
  const rows = await db
    .select({ id: scenarioResults.scenarioId, commit: scenarioResults.commit, at: scenarioResults.at, passed: scenarioResults.passed })
    .from(scenarioResults)
    .where(and(inArray(scenarioResults.scenarioId, list.map((c) => c.s.id)), eq(scenarioResults.by, "plania"), eq(scenarioResults.version, version), ne(scenarioResults.outcome, "error")));
  const since = new Map(list.filter((c) => c.walk).map((c) => [c.s.id, c.walk!.changedAt.getTime()]));
  const out = new Map<string, "passed" | "failed">();
  for (const r of rows.filter((x) => sameCommit(x.commit, commit) && x.at.getTime() >= (since.get(x.id) ?? 0)).sort((a, b) => a.at.getTime() - b.at.getTime())) out.set(r.id, r.passed ? "passed" : "failed");
  return out;
}

/** The check's script for `sh -s`: it marks that the wall let it start, runs the check in a shell of its own (a
 * heredoc whose end word nobody can guess, so the check cannot end it early), and writes the check's own exit status
 * beside it (srt turns a signal into 1; the inner shell's 128+n is the truth). */
export function checkScript(check: string): string {
  const end = `PLANIA_CHECK_${randomUUID().replace(/-/g, "")}`;
  return [": > .plania-started", `sh -s <<'${end}'`, check, end, "s=$?", "printf '%s' \"$s\" > .plania-exit", "exit $s", ""].join("\n");
}

type One = { outcome: "passed" | "failed" | "error"; exitCode: number | null; durationMs: number; tail: string };

async function runOne(p: Project, s: ScenarioRow, version: ScenarioVersion, w: OpenWorld): Promise<One> {
  const root = scenariosRoot(env());
  const runs = path.join(ensureScenariosDir(root, p.slug), "runs");
  mkdirSync(runs, { recursive: true, mode: 0o700 });
  const scratch = path.join(runs, randomUUID());
  mkdirSync(scratch, { mode: 0o700 });
  const t0 = Date.now();
  try {
    const checkout = deps.checkout ?? serverRoot();
    const wall = wallCommand({ slug: p.slug, root, checkout, worktree: w.copy.worktree, scratch, worktreesRoot: worktreeRoot(env()), others: deps.others ?? planiaPlaces({ checkout, worktreesRoot: worktreeRoot(env()), env: env() }) });
    if (!wall) return { outcome: "error", exitCode: null, durationMs: 0, tail: "no wall on this machine: the check was not run" };
    const known = [...Object.values(w.data?.env ?? {}), w.copy.url];
    const e = checkoutEnv({ ...(w.data?.env ?? {}), PLANIA_WORLD_URL: w.copy.url, PLANIA_WORLD_CHECKOUT: w.copy.worktree ?? "", PLANIA_WORLD_VERSION: version, PORT: new URL(w.copy.url).port });
    const r = await (deps.run ?? defaultCheckRun)(wall, { cwd: scratch, env: e, stdin: checkScript(s.check), timeoutMs: deps.timeoutMs ?? CHECK_TIMEOUT_MS });
    const durationMs = Date.now() - t0;
    const out = tailOf(`${r.stdout}\n${r.stderr}`, known);
    const said = existsSync(path.join(scratch, ".plania-exit")) ? Number(readFileSync(path.join(scratch, ".plania-exit"), "utf8").trim()) : null;
    const error = (why: string): One => ({ outcome: "error", exitCode: said ?? r.code, durationMs, tail: `${why}${out ? `\n${out}` : ""}`.slice(-4000) });
    if (r.timedOut) return error(`timed out after ${Math.round((deps.timeoutMs ?? CHECK_TIMEOUT_MS) / 1000)} s`);
    if (!existsSync(path.join(scratch, ".plania-started"))) return error(`the wall did not start the check (exit ${r.code})`);
    if (said === null || !Number.isInteger(said)) return error(`the check ended without an exit status (exit ${r.code})`);
    if (said === 0) return { outcome: "passed", exitCode: 0, durationMs, tail: out };
    if (said >= 1 && said <= 125) return { outcome: "failed", exitCode: said, durationMs, tail: out };
    return error(said === 126 || said === 127 ? `the check could not run (exit ${said})` : `the check was stopped (exit ${said})`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
    rmSync(`${scratch}.wall.json`, { force: true });
  }
}

/** One walk replayed on the open copy, on El Probador's lane so it never meets a photo pass on the same copy. */
async function replayOne(p: Project, walk: WalkRow, w: OpenWorld, hooks?: ReplayDeps): Promise<ReplayResult> {
  const input: ReplayInput = { steps: walk.steps, base: w.copy.url, checkout: w.copy.worktree, env: w.data?.env ?? {}, session: p.settings.capture?.session };
  // PLA-I84-4: the clip's hooks ride along only when there are any (a replay with none is the replay it was).
  const go = () => (hooks?.onStep || hooks?.onStop ? (deps.replay ?? replayWalk)(input, hooks) : (deps.replay ?? replayWalk)(input));
  const lane = deps.lane ?? (await import("../captures/probador.js")).onLane;
  return lane(p.slug, go);
}

async function logPass(db: Db, p: Project, t: Task, sum: VersionSummary): Promise<void> {
  await writeTx(db, p, CHECKS_CTX, async (_tx, emit) => {
    await emit("world.checks", { id: t.id, key: t.key }, { ...sum });
  }).catch(() => undefined);
}

/** One pass of a ticket's hidden checks on the versions asked, in order. Never throws for a pass that could not run:
 * the summary's reason says why (versions_unknown, no_scenarios, no_wall, no_database, incomplete, or the world's own
 * reasons: world_busy, machine_short, copy_failed...). */
// PLA-I88-9: muestra, the delivery's views finish is about to record (it writes them after the pass): the clip's frames
// are taken through them, not through the views the step had before (none, on a first delivery).
export async function runScenarioChecks(db: Db, input: { project: string; key: string; versions: ScenarioVersion[]; muestra?: Task["muestra"] }): Promise<PassSummary> {
  const p = await findProject(db, input.project);
  const stored = await requireTask(db, p.id, input.key);
  const t = input.muestra ? { ...stored, muestra: input.muestra } : stored;
  if (!worldOn(p.settings)) return { key: t.key, versions: [], reason: "world_off" };
  return inHeavyLane(async () => {
    const vers = await (deps.versions ?? changeVersions)(p, t);
    if (!vers) return { key: t.key, versions: [], reason: "versions_unknown" };
    const list = await checkable(db, t.id);
    if (!list.length) return { key: t.key, versions: [], reason: "no_scenarios" };
    if (!p.settings.capture?.database) return { key: t.key, versions: [], reason: "no_database" };
    const run = deps.run ?? defaultCheckRun;
    // The wall is for shell checks; a walk is replayed by Plania's own browser, not by a command the builder could read.
    if (list.some((c) => !c.walk)) {
      const probe = await wallProbe({
        root: scenariosRoot(env()),
        checkout: deps.checkout ?? serverRoot(),
        worktreesRoot: worktreeRoot(env()),
        others: deps.others ?? planiaPlaces({ checkout: deps.checkout ?? serverRoot(), worktreesRoot: worktreeRoot(env()), env: env() }),
        run: (w, stdin, cwd) => run(w, { cwd, env: checkoutEnv(), stdin, timeoutMs: 30_000 }),
      });
      if (!probe.ok) return { key: t.key, versions: [], reason: "no_wall" };
    }
    const started = Date.now();
    const budget = deps.budgetMs ?? PASS_BUDGET_MS;
    const out: VersionSummary[] = [];
    let reason: string | undefined;
    let opened = false;
    // PLA-I84-4: the clip's work, on a pass over both versions only (old then new, so both sides are taken).
    let clip: ClipPass | null = null;
    if (deps.clips !== false && input.versions.includes("old") && input.versions.includes("new")) {
      const cached = { old: await measured(db, list, "old", vers.old), new: await measured(db, list, "new", vers.new) };
      clip = await startClipPass(db, p, t, list, vers, cached, { replay: deps.replay, lane: deps.lane, ...(deps.clips ?? {}) }).catch(() => null);
    }
    try {
      for (const version of input.versions) {
        const commit = vers[version];
        const done = await measured(db, list, version, commit);
        const todo = list.filter((c) => !done.has(c.s.id));
        // PLA-I84-4: cached here, but its clip is still to take: photographed on the copy, its check not run again.
        const photo = clip ? list.filter((c) => done.has(c.s.id) && clip!.wants(c.s.id)) : [];
        const sum: VersionSummary = { version, commit, ran: 0, passed: 0, failed: 0, errors: 0, skipped_cached: list.length - todo.length };
        if (todo.length || photo.length) {
          let w: OpenWorld | null = null;
          try {
            w = await (deps.open ?? openWorld)(db, { project: p.slug, key: t.key, version });
            opened = true;
          } catch (e) {
            if (!(e instanceof ToolError) || e.code !== "WORLD_UNAVAILABLE") throw e;
            reason = String((e.detail as { reason?: unknown }).reason ?? "world_unavailable");
          }
          if (w && !w.data) reason = "no_database";
          if (w && w.data) {
            const ran = w.copy.commit ?? w.versions[version];
            for (const { s, walk } of todo) {
              if (Date.now() - started > budget) {
                reason = "incomplete";
                break;
              }
              if (walk) {
                // PLA-I84-3: the dispatcher. A walk check never reaches the shell.
                const r = await replayOne(p, walk, w, clip?.replayDeps(s.id, version));
                const out = await recordWalkReplay(db, { project: p.slug, scenario_id: s.id, version, commit: ran, outcome: r.outcome, step: r.step, note: r.note }, { source: "plania", lane: w.copy.lane, durationMs: r.durationMs }, CHECKS_CTX);
                sum.ran += 1;
                if (r.outcome === "error") sum.errors += 1;
                else if (r.outcome === "passed") sum.passed += 1;
                else if (out.review === "needs_review") sum.needs_review = (sum.needs_review ?? 0) + 1;
                else sum.failed += 1;
                await clip?.onVersionMeasured({ version, world: w, scenario: s, walk, outcome: out.review === "needs_review" ? "needs_review" : r.outcome });
                continue;
              }
              const r = await runOne(p, s, version, w);
              await recordPlaniaResult(db, p, t, s, { version, commit: ran, ...r, lane: w.copy.lane }, CHECKS_CTX);
              sum.ran += 1;
              if (r.outcome === "passed") sum.passed += 1;
              else if (r.outcome === "failed") sum.failed += 1;
              else sum.errors += 1;
              // PLA-I84-4: the hook, while this version's copy is still the live one.
              await clip?.onVersionMeasured({ version, world: w, scenario: s, walk: null, outcome: r.outcome });
            }
            for (const { s, walk } of photo) {
              if (Date.now() - started > budget) {
                reason = "incomplete";
                break;
              }
              await clip!.onVersionMeasured({ version, world: w, scenario: s, walk, outcome: done.get(s.id) as Measured["outcome"] });
            }
          }
        }
        if (reason) sum.reason = reason;
        out.push(sum);
        await logPass(db, p, t, sum);
        if (reason) break;
      }
    } finally {
      if (opened) await (deps.close ?? closeWorld)(db, { project: p.slug, key: t.key }).catch(() => undefined);
    }
    // PLA-I84-4: the clips, once the copies are off: only scenarios Plania's own results prove get one.
    if (clip) await clip.finish(CHECKS_CTX).catch(() => undefined);
    return { key: t.key, versions: out, ...(reason ? { reason } : {}) };
  });
}

// ---- Background passes (after write_scenario)

const pending = new Set<Promise<unknown>>();
/** Tests: wait for every background pass started so far. */
export async function checksSettled(): Promise<void> {
  while (pending.size) await Promise.allSettled([...pending]);
}

/** The old version's pass right after a scenario is written: a scenario that passes on old is known before any build. */
export function checkOldInBackground(db: Db, project: Pick<Project, "slug" | "settings">, t: Pick<Task, "key" | "branch">): void {
  checkInBackground(db, project, t, ["old"]);
}

/** A pass in the background on the versions asked. PLA-I84-3: a walk's repair queues old and new (results from before
 * it no longer count). */
export function checkInBackground(db: Db, project: Pick<Project, "slug" | "settings">, t: Pick<Task, "key" | "branch">, versions: ScenarioVersion[]): void {
  const on = deps.background ?? env().PLANIA_JOBS !== "0";
  if (!on || !worldOn(project.settings) || !t.branch?.trim()) return;
  const job = runScenarioChecks(db, { project: project.slug, key: t.key, versions }).catch(() => undefined);
  pending.add(job);
  void job.finally(() => pending.delete(job));
}

// ---- finish

/** finish's part (src/mcp/agent-surface.ts): with the world on and approved behaviours, an agent's finish runs the
 * pass on old and new before its write, then reads the versions the proof is held to. Undefined when nothing applies
 * (the owner's moves, the world off, no approved behaviour): finish is then exactly what it was. */
export async function worldCheck(db: Db, p: Project, key: string, ctx: Ctx, muestra?: Task["muestra"]): Promise<WorldProof | undefined> {
  if (ctx.human || ctx.system || !worldOn(p.settings)) return undefined;
  const t = await requireTask(db, p.id, key);
  const [approved] = await db.select({ id: behaviours.id }).from(behaviours).where(and(eq(behaviours.taskId, t.id), eq(behaviours.state, "approved"))).limit(1);
  if (!approved) return undefined;
  const pass = await runScenarioChecks(db, { project: p.slug, key: t.key, versions: ["old", "new"], ...(muestra ? { muestra } : {}) });
  const versions = await (deps.versions ?? changeVersions)(p, t).catch(() => null);
  const totals = pass.versions.reduce((a, v) => ({ ran: a.ran + v.ran, passed: a.passed + v.passed, failed: a.failed + v.failed, errors: a.errors + v.errors }), { ran: 0, passed: 0, failed: 0, errors: 0 });
  return { versions, checks: { ...totals, ...(pass.reason ? { reason: pass.reason } : {}) } };
}
