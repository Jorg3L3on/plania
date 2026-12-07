// PLA-I60-8 (T8): the worker side, on another machine. It holds no database connection and decides nothing: it asks
// the Plania server to admit runs for the projects it hosts (POST /api/runner/admit), makes each run's copy with its own
// git, writes the run's files, starts `claude` through wrapper.mjs (detached, as the server's own runner does), and
// tells the server what runs (heartbeat every HEARTBEAT_MS) and how each ended (finish, with the run's stream).
//
// Its configuration (scripts/worker.ts reads it from the environment):
//   server     the Plania address, e.g. https://plania.local:8443 (PLANIA_SERVER_URL)
//   token      the worker's own token (PLANIA_WORKER_TOKEN), from `pnpm worker:token` on the server
//   id         the worker id the token was issued for (PLANIA_WORKER_ID)
//   repos      slug=path pairs of the projects this machine hosts (PLANIA_WORKER_REPOS)
//   root       where its copies and scratch folders go (PLANIA_WORKTREES_ROOT, default ~/plania-worktrees)
//   capacity   runs at once (PLANIA_WORKER_MAX_RUNS, default 2)
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { freemem, homedir } from "node:os";
import path from "node:path";
import { statfs } from "node:fs/promises";
import { childEnv, superviseDetached, supervise, type DetachedSpawn, type KillFn, type SpawnFn, type Supervised } from "./process.js";
import type { CheckoutPlan } from "./runner.js";
import { TMP_MARK, type RemoteLaunch } from "./remote.js";
import { carefulGit, defaultGit, ensureReadCopy, ensureWorktree, type GitFn } from "./worktree.js";

export const ADMIT_EVERY_MS = 3_000;
export const HEARTBEAT_MS = 30_000;
const GRACE_MS = 30_000;

export type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ status: number; json(): Promise<unknown> }>;

export type WorkerConfig = {
  server: string;
  token: string;
  id: string;
  capacity: number;
  repos: Record<string, string>;
  root: string;
  home?: string;
  logDir?: string;
  tmpDir?: string;
  env?: NodeJS.ProcessEnv;
  fetch?: FetchFn;
  git?: GitFn;
  /** Tests: a piped child instead of the detached wrapper. */
  spawn?: SpawnFn;
  spawnDetached?: DetachedSpawn;
  kill?: KillFn;
  /** Tests: where the command is resolved (default: the launch's command name on PATH, or CLAUDE_CODE_BIN). */
  command?: (name: string) => string;
  machine?: () => Promise<{ freeMb: number | null; freeDiskGb: number | null }>;
  log?: (line: string) => void;
};

type Running = { launch: RemoteLaunch; proc: Supervised; logPath: string; tmp: string; done: Promise<void> };

export function parseRepos(text: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (text ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
    const i = part.indexOf("=");
    if (i <= 0) throw new Error(`PLANIA_WORKER_REPOS: "${part}" is not slug=/path`);
    out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

export class RemoteWorker {
  readonly live = new Map<string, Running>();
  private stopped = false;
  private readonly fetchFn: FetchFn;
  private readonly git: GitFn;
  private readonly log: (line: string) => void;

  constructor(private readonly cfg: WorkerConfig) {
    this.fetchFn = cfg.fetch ?? ((url, init) => fetch(url, init));
    this.git = carefulGit(cfg.git ?? defaultGit);
    this.log = cfg.log ?? ((line) => console.log(`[worker ${cfg.id}] ${line}`));
  }

  private async post(route: string, body: Record<string, unknown>): Promise<{ status: number; data: Record<string, unknown> }> {
    const res = await this.fetchFn(`${this.cfg.server.replace(/\/+$/, "")}/api/runner/${route}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.cfg.token}` },
      body: JSON.stringify({ worker: this.cfg.id, ...body }),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, data };
  }

  private async machine(): Promise<{ freeMb: number | null; freeDiskGb: number | null }> {
    if (this.cfg.machine) return this.cfg.machine();
    let disk: number | null = null;
    try {
      mkdirSync(this.cfg.root, { recursive: true });
      const s = await statfs(this.cfg.root);
      disk = (s.bavail * s.bsize) / 1024 ** 3;
    } catch {
      disk = null;
    }
    return { freeMb: freemem() / 1024 ** 2, freeDiskGb: disk };
  }

  /** One admission round: asks for as many runs as there is room for and starts each. Returns how many started. */
  async admitOnce(): Promise<number> {
    const room = this.cfg.capacity - this.live.size;
    if (room <= 0 || this.stopped) return 0;
    const m = await this.machine();
    const { status, data } = await this.post("admit", {
      capacity: this.cfg.capacity,
      projects: Object.keys(this.cfg.repos),
      free_mb: m.freeMb,
      free_disk_gb: m.freeDiskGb,
      root: this.cfg.root,
      home: this.cfg.home ?? homedir(),
    });
    if (status !== 200) {
      this.log(`admit: ${status} ${String(data.error ?? "")}`);
      return 0;
    }
    const launches = (data.launches ?? []) as RemoteLaunch[];
    let n = 0;
    for (const launch of launches) if (await this.launch(launch)) n += 1;
    return n;
  }

  private async checkout(launch: RemoteLaunch): Promise<string | null> {
    const plan: CheckoutPlan = launch.checkout;
    const repo = this.cfg.repos[launch.project];
    if (plan.op === "scratch") {
      mkdirSync(launch.cwd, { recursive: true });
      return null;
    }
    if (!repo) return "fail: this worker has no copy of the project";
    if (plan.op === "worktree") {
      const made = await ensureWorktree({ repo, root: this.cfg.root, project: launch.project, key: plan.key, branch: plan.branch, base: plan.base, ...(plan.from ? { from: plan.from } : {}) }, this.git);
      if (!made.ok) return made.summary;
      if (path.resolve(made.path) !== path.resolve(launch.cwd)) return "fail: worktree on another path";
      return null;
    }
    const copy = await ensureReadCopy({ repo, root: this.cfg.root, project: launch.project, base: plan.base }, this.git);
    if (!copy.ok) return copy.summary;
    return path.resolve(copy.path) === path.resolve(launch.cwd) ? null : "fail: read copy on another path";
  }

  private async launch(launch: RemoteLaunch): Promise<boolean> {
    const failed = await this.checkout(launch).catch((e: unknown) => `fail: copy (${String((e as Error)?.message ?? e).slice(0, 80)})`);
    if (failed) {
      this.log(`${launch.run_id}: ${failed}`);
      await this.post("finish", { run_id: launch.run_id, failed }).catch(() => undefined);
      return false;
    }
    const tmp = path.join(this.cfg.tmpDir ?? path.join(this.cfg.root, ".runs"), launch.run_id);
    mkdirSync(tmp, { recursive: true, mode: 0o700 });
    for (const f of launch.files) {
      const target = path.resolve(tmp, f.path);
      if (!target.startsWith(tmp + path.sep)) continue;
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, f.content.split(TMP_MARK).join(tmp), { mode: 0o600 });
      if (f.mode & 0o100) chmodSync(target, 0o700);
    }
    const args = launch.args.map((a) => a.split(TMP_MARK).join(tmp));
    const env = this.cfg.env ?? process.env;
    const command = this.cfg.command ? this.cfg.command(launch.command) : env.CLAUDE_CODE_BIN?.trim() || launch.command;
    const logDir = this.cfg.logDir ?? path.join(this.cfg.root, ".logs");
    const logPath = path.join(logDir, `${new Date().toISOString().replace(/[:.]/g, "-")}-${launch.agent}-${launch.run_id.slice(0, 8)}.jsonl`);
    mkdirSync(logDir, { recursive: true });
    const opts = { command, args, cwd: launch.cwd, env: childEnv(env, launch.env, launch.env_names ?? []), logPath, timeoutMs: launch.timeout_ms, graceMs: GRACE_MS, kill: this.cfg.kill };
    const proc = this.cfg.spawn ? supervise({ ...opts, spawn: this.cfg.spawn }) : superviseDetached({ ...opts, runId: launch.run_id, spawnDetached: this.cfg.spawnDetached });
    const entry: Running = { launch, proc, logPath, tmp, done: Promise.resolve() };
    entry.done = proc.done.then(async (exit) => {
      const log = existsSync(logPath) ? readFileSync(logPath, "utf8") : "";
      await this.post("finish", { run_id: launch.run_id, exit: { code: exit.code, signal: exit.signal, timed_out: exit.timedOut, stopped_by: exit.stoppedBy }, log }).catch((e: unknown) => this.log(`${launch.run_id}: finish not sent (${String(e)})`));
      this.live.delete(launch.run_id);
      rmSync(tmp, { recursive: true, force: true });
    });
    this.live.set(launch.run_id, entry);
    this.log(`${launch.run_id}: started ${launch.agent} on ${launch.project}${launch.task_key ? ` ${launch.task_key}` : ""}`);
    // The server moves it to running once it knows the process.
    await this.heartbeat().catch(() => undefined);
    return true;
  }

  /** Leases, stops asked on the server, and runs the server no longer counts as live. */
  async heartbeat(): Promise<void> {
    const live = [...this.live.values()].map((r) => ({ run_id: r.launch.run_id, pid: r.proc.pid, log_path: r.logPath }));
    const { status, data } = await this.post("heartbeat", { live });
    if (status !== 200) {
      this.log(`heartbeat: ${status} ${String(data.error ?? "")}`);
      return;
    }
    for (const s of (data.stop ?? []) as { run_id: string; reason: string }[]) this.live.get(s.run_id)?.proc.stop(s.reason);
    for (const id of (data.gone ?? []) as string[]) this.live.get(id)?.proc.stop("gone on the server");
  }

  /** Runs until stop(): admission every ADMIT_EVERY_MS, a heartbeat every HEARTBEAT_MS. */
  async run(): Promise<void> {
    let last = 0;
    while (!this.stopped) {
      await this.admitOnce().catch((e: unknown) => this.log(`admit failed: ${String(e)}`));
      if (Date.now() - last >= HEARTBEAT_MS) {
        last = Date.now();
        await this.heartbeat().catch((e: unknown) => this.log(`heartbeat failed: ${String(e)}`));
      }
      await new Promise((r) => setTimeout(r, ADMIT_EVERY_MS));
    }
  }

  /** Stops asking for work. Live runs keep going (they are detached); waitForAll() waits for their finish calls. */
  stop(): void {
    this.stopped = true;
  }

  async waitForAll(): Promise<void> {
    await Promise.all([...this.live.values()].map((r) => r.done));
  }
}
