// PLA-I60-8 (T8): runner workers on other machines.
//
// A worker on another machine has no database connection. It calls three routes on this server (src/api/runner-remote.ts),
// each with its own token (runner_workers.token_hash, a sha256; the owner issues it with `pnpm worker:token`):
//   admit      {worker, capacity, projects, free_mb, free_disk_gb, root, home}: admission runs here, in the same one
//              transaction under ADMIT_LOCK as every other admitter (runner.ts admit with opts.remote), for the
//              projects that worker hosts. Each admitted run comes back as a launch package: what to check out, the
//              files of the run's temp folder, the command and its arguments, and the variables Plania adds.
//   heartbeat  {worker, live: [{run_id, pid?, log_path?}]}: renews the worker and its runs' leases, moves a run that
//              has its process to running, keeps the tickets its runs hold, and answers which runs to stop (a stop
//              asked from the screen) and which are gone here (reaped as worker lost while the worker was away).
//   finish     {worker, run_id, exit, log} or {worker, run_id, failed}: the run's end, written once (finishRun's
//              guarded update), from the stream the worker read; or a start that failed there.
// Runs reach MCP at PLANIA_REMOTE_MCP_URL (the LAN HTTPS address) with their own run token. Because every decision is
// still the server's, I1-I9 do not change: run_locks, the caps and the unique active-work index hold the same way. A
// worker that stops calling is reaped by any admitter after its leases run out (worker lost), as a local one is.
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { agentRuns, agents, projects, runnerWorkers, type AgentRun } from "../db/schema.js";
import { keepRunClaims, admit, endRunWithoutProcess, finishRun, startRemote, type CheckoutPlan, type RemotePlace, type RunnerDeps, type WakeContext } from "./runner.js";
import { parseStream } from "./stream.js";
import type { GitFn } from "./worktree.js";

export const WORKER_TOKEN_PREFIX = "plw_";
const LEASE_MS = 2 * 60_000;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_LOG_BYTES = 32 * 1024 * 1024;

export const hashWorkerToken = (token: string): string => createHash("sha256").update(token).digest("hex");

export type RemoteWorkerRow = typeof runnerWorkers.$inferSelect;

/** The owner's step: a token for a worker on another machine that hosts these projects. Shown once. */
export async function issueWorkerToken(db: Db, input: { id: string; machine: string; projects: string[]; capacity?: number }): Promise<{ token: string; projects: string[] }> {
  const id = input.id.trim();
  if (!/^[A-Za-z0-9._:-]{1,80}$/.test(id)) throw new Error("worker id: letters, digits, . _ : - (at most 80)");
  const rows = input.projects.length ? await db.select({ id: projects.id, slug: projects.slug }).from(projects).where(inArray(projects.slug, input.projects)) : [];
  const missing = input.projects.filter((s) => !rows.some((r) => r.slug === s));
  if (missing.length) throw new Error(`no such project: ${missing.join(", ")}`);
  const token = `${WORKER_TOKEN_PREFIX}${randomBytes(24).toString("base64url")}`;
  const values = { machine: input.machine, capacity: Math.max(1, Math.min(64, input.capacity ?? 1)), remote: true, projects: rows.map((r) => r.id), serving: rows.map((r) => r.id), draining: false, tokenHash: hashWorkerToken(token) };
  await db.insert(runnerWorkers).values({ id, ...values }).onConflictDoUpdate({ target: runnerWorkers.id, set: values });
  return { token, projects: rows.map((r) => r.slug) };
}

/** Revoking a worker: its token stops working and it hosts nothing; runs it holds are reaped as worker lost. */
export async function revokeWorkerToken(db: Db, id: string): Promise<boolean> {
  const rows = await db.update(runnerWorkers).set({ tokenHash: null, projects: null, serving: null, draining: true }).where(and(eq(runnerWorkers.id, id), eq(runnerWorkers.remote, true))).returning({ id: runnerWorkers.id });
  return rows.length > 0;
}

export async function workerOfToken(db: Db, bearer: string | null | undefined): Promise<RemoteWorkerRow | null> {
  const token = bearer?.replace(/^Bearer\s+/i, "").trim();
  if (!token || !token.startsWith(WORKER_TOKEN_PREFIX)) return null;
  const [row] = await db.select().from(runnerWorkers).where(and(eq(runnerWorkers.tokenHash, hashWorkerToken(token)), eq(runnerWorkers.remote, true))).limit(1);
  return row ?? null;
}

// A text file carries content (with the marks below); any other file carries base64 and is written as is.
export type LaunchFile = { path: string; content?: string; base64?: string; mode: number };
export type RemoteLaunch = {
  run_id: string;
  project: string;
  task_key: string | null;
  agent: string;
  role: string;
  lane: string;
  command: string;
  args: string[];
  cwd: string;
  checkout: CheckoutPlan;
  env: Record<string, string>;
  env_names: string[];
  // Every path in args and in the files that pointed at the server's staging folder reads TMP_MARK; the worker puts its
  // own temp folder there.
  files: LaunchFile[];
  timeout_ms: number;
  read_only: boolean;
};
export const TMP_MARK = "{{PLANIA_RUN_TMP}}";
// Hook scripts (the delivery scan, the commit rules, the connection allow-list) live in this Plania checkout; on the
// worker they run from its own Plania checkout, which it puts where ROOT_MARK is.
export const ROOT_MARK = "{{PLANIA_ROOT}}";
export const PLANIA_ROOT = path.resolve(import.meta.dirname, "../..");

function readTree(dir: string, base = dir): LaunchFile[] {
  const out: LaunchFile[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...readTree(full, base));
    else if (st.isFile() && st.size <= MAX_FILE_BYTES) {
      const bytes = readFileSync(full);
      const text = bytes.includes(0) ? null : bytes.toString("utf8");
      const asText = text !== null && Buffer.from(text, "utf8").equals(bytes);
      out.push({ path: path.relative(base, full), ...(asText ? { content: text! } : { base64: bytes.toString("base64") }), mode: st.mode & 0o777 });
    }
  }
  return out;
}

const swap = (text: string, tmp: string): string => text.split(tmp).join(TMP_MARK).split(PLANIA_ROOT + path.sep).join(ROOT_MARK + "/");

export type RemoteAdmitInput = { capacity: number; projects: string[]; freeMb: number | null; freeDiskGb: number | null; root: string; home: string };

export async function admitRemote(db: Db, worker: RemoteWorkerRow, input: RemoteAdmitInput, deps: RunnerDeps = {}, now = new Date()): Promise<{ launches: RemoteLaunch[]; ended: { run_id: string; summary: string }[]; error?: string }> {
  const env = deps.env ?? process.env;
  const mcpUrl = env.PLANIA_REMOTE_MCP_URL?.trim();
  // Without the LAN address a remote run could not reach Plania: nothing is admitted (the runs stay queued here).
  if (!mcpUrl) return { launches: [], ended: [], error: "REMOTE_MCP_URL_MISSING" };
  const capacity = Math.max(0, Math.min(worker.capacity, Math.floor(input.capacity)));
  // The projects the worker says it has now, within those its token was issued for. They are what it serves: a project
  // the token allows but this machine has no copy of stays the server's (hostedProjects reads serving). The capacity
  // stays the owner's (set with the token); the worker can ask for less, never more.
  const allowed = new Set(worker.projects ?? []);
  const asked = input.projects.length ? await db.select({ id: projects.id }).from(projects).where(inArray(projects.slug, input.projects)) : [];
  const projectIds = asked.map((p) => p.id).filter((id) => allowed.has(id));
  await db.update(runnerWorkers).set({ seenAt: now, root: input.root, serving: projectIds }).where(eq(runnerWorkers.id, worker.id));
  if (worker.draining || capacity <= 0) return { launches: [], ended: [] };
  const machine = { freeMb: input.freeMb ?? Number.POSITIVE_INFINITY, freeDiskGb: input.freeDiskGb ?? Number.POSITIVE_INFINITY };
  const result = await admit(db, now, deps, { remote: { id: worker.id, capacity, projectIds, machine } });
  const launches: RemoteLaunch[] = [];
  const ended: { run_id: string; summary: string }[] = [];
  for (const { run, ctx } of result.admitted ?? []) {
    const staging = mkdtempSync(path.join(tmpdir(), "plania-remote-"));
    const place: RemotePlace = { kind: "remote", root: input.root, home: input.home, mcpUrl };
    try {
      const outcome = await startRemote(db, run, ctx, { ...deps, tmpDir: staging }, place);
      if (outcome.kind !== "started" || !place.out) {
        ended.push({ run_id: run.id, summary: outcome.summary });
        continue;
      }
      launches.push(packageOf(run, ctx, place.out));
    } catch (e) {
      const summary = `fail: start (${String((e as Error)?.message ?? e).slice(0, 80)})`;
      await endRunWithoutProcess(db, run, "fail", summary, new Date());
      ended.push({ run_id: run.id, summary });
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  }
  return { launches, ended };
}

function packageOf(run: AgentRun, ctx: WakeContext, out: NonNullable<RemotePlace["out"]>): RemoteLaunch {
  const files = readTree(out.tmp).map((f) => (f.content === undefined ? f : { ...f, content: swap(f.content, out.tmp) }));
  return {
    run_id: run.id,
    project: ctx.project!.slug,
    task_key: run.taskKey,
    agent: ctx.agent.slug,
    role: run.role,
    lane: run.lane,
    command: out.command,
    args: out.args.map((a) => swap(a, out.tmp)),
    cwd: out.cwd,
    checkout: out.checkout,
    env: out.env,
    env_names: out.names,
    files,
    timeout_ms: out.timeoutMs,
    read_only: out.readOnly,
  };
}

export type HeartbeatLive = { run_id: string; pid?: number | null; log_path?: string | null };

export async function heartbeatRemote(db: Db, worker: RemoteWorkerRow, live: HeartbeatLive[], now = new Date()): Promise<{ stop: { run_id: string; reason: string }[]; gone: string[] }> {
  await db.update(runnerWorkers).set({ seenAt: now }).where(eq(runnerWorkers.id, worker.id));
  const ids = live.map((l) => l.run_id);
  if (!ids.length) return { stop: [], gone: [] };
  const rows = await db.select().from(agentRuns).where(and(inArray(agentRuns.id, ids), eq(agentRuns.workerId, worker.id)));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const until = new Date(now.getTime() + LEASE_MS);
  const alive = rows.filter((r) => r.status === "starting" || r.status === "running").map((r) => r.id);
  if (alive.length) await db.update(agentRuns).set({ leaseUntil: until }).where(and(inArray(agentRuns.id, alive), inArray(agentRuns.status, ["starting", "running"]), eq(agentRuns.workerId, worker.id)));
  // A run whose process the worker now names is running.
  for (const l of live) {
    const r = byId.get(l.run_id);
    if (r?.status !== "starting" || !l.pid) continue;
    await db
      .update(agentRuns)
      .set({ status: "running", summary: "running", pid: l.pid, logPath: l.log_path?.slice(0, 500) ?? null, startedAt: r.startedAt ?? now })
      .where(and(eq(agentRuns.id, r.id), eq(agentRuns.status, "starting")));
  }
  await keepRunClaims(db, alive, now).catch(() => []);
  const stop = rows.filter((r) => alive.includes(r.id) && r.stopRequested).map((r) => ({ run_id: r.id, reason: r.stopRequested! }));
  const gone = ids.filter((id) => !alive.includes(id));
  return { stop, gone };
}

// A remote run's copy is not on this machine: finish reads no git here.
const noGit: GitFn = async () => ({ code: 128, stdout: "", stderr: "remote worker copy" });

export type RemoteExit = { code: number | null; signal: NodeJS.Signals | null; timed_out?: boolean; stopped_by?: string | null };

export async function finishRemote(
  db: Db,
  worker: RemoteWorkerRow,
  input: { runId: string; exit?: RemoteExit; log?: string; failed?: string },
  deps: RunnerDeps = {},
): Promise<{ finished: boolean }> {
  const [run] = await db.select().from(agentRuns).where(and(eq(agentRuns.id, input.runId), eq(agentRuns.workerId, worker.id))).limit(1);
  if (!run || (run.status !== "starting" && run.status !== "running")) return { finished: false };
  if (input.failed) {
    // Written only while the run is still live; a second call or a reaped run finds nothing to end.
    const [still] = await db.select({ status: agentRuns.status }).from(agentRuns).where(and(eq(agentRuns.id, run.id), inArray(agentRuns.status, ["starting", "running"]))).limit(1);
    if (!still) return { finished: false };
    await endRunWithoutProcess(db, run, "fail", input.failed.startsWith("fail:") ? input.failed : `fail: ${input.failed}`, new Date());
    return { finished: true };
  }
  const [agent] = await db.select().from(agents).where(eq(agents.id, run.agentId)).limit(1);
  const [project] = await db.select().from(projects).where(eq(projects.id, run.projectId)).limit(1);
  if (!agent || !project) return { finished: false };
  const log = (input.log ?? "").slice(-MAX_LOG_BYTES);
  const reader = parseStream(log);
  const exit = { code: input.exit?.code ?? null, signal: input.exit?.signal ?? null, timedOut: !!input.exit?.timed_out, stoppedBy: input.exit?.stopped_by ?? null };
  const stopReason = run.stopRequested ?? exit.stoppedBy ?? null;
  await finishRun(db, { run, agent, project, reader, exit, stopReason, cwd: run.cwd ?? "" }, { ...deps, git: noGit });
  const [after] = await db.select({ status: agentRuns.status }).from(agentRuns).where(eq(agentRuns.id, run.id)).limit(1);
  return { finished: after?.status !== "starting" && after?.status !== "running" };
}
