import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { homedir, hostname, userInfo } from "node:os";
import path from "node:path";
import type { Db } from "../../db/client.js";
import { alias } from "drizzle-orm/pg-core";
import { branches, events, footprints, projects, resources, taskAliases, tasks } from "../../db/schema.js";
import { sameMachine } from "../../mcp/footprint-read.js";
import { liveOwner } from "../../mcp/queries.js";
import { SYSTEM_ACTOR, iso, writeTx } from "../../mcp/tx.js";
import type { Job, JobSummary } from "../index.js";
import {
  collectBrew,
  collectDatabases,
  collectDocker,
  collectProcesses,
  collectWorktrees,
  discoverRepos,
  pgListDatabases,
  collectSystemd,
  readLaunchAgents,
  serviceItems,
  systemdItems,
  type Collected,
  type ListDatabases,
} from "./collect.js";
import { isPrimary, ownerOfDatabase, ownerOfPath, type Directory, type Observed, type Owner, type TaskLite } from "./infer.js";
import { reconcile, type Inferred } from "./reconcile.js";
import { execRun, type Run } from "./run.js";
import { defaultFolders } from "../../folders.js";

// PLA-I1-2: the machine job. Every minute it reads the machine (listening ports, helper processes,
// containers), every 5 minutes the slow things (databases, brew services, LaunchAgents, worktrees)
// and every 30 minutes the disk size of each worktree, then reconciles the result with the
// `footprints` table. Read-only on the machine: lsof, ps, git, du, brew, docker and SELECTs on Postgres.

export const SLOW_MS = 5 * 60_000;
export const DU_MS = 30 * 60_000;

// Last run of each slow collector. Module state: a restart simply collects everything again.
export type MachineState = { lastRun: Record<string, number>; brewNames: string[] };
const defaultState: MachineState = { lastRun: {}, brewNames: [] };

export type MachineDeps = {
  run: Run;
  listDatabases: ListDatabases;
  machine: string;
  projectsRoot: string;
  launchAgentsDir: string;
  // PLA-I2-19: Linux reads systemd user units instead of LaunchAgents.
  platform: NodeJS.Platform;
  systemdUserDir: string;
  selfPid: number;
  selfPorts: number[]; // Plania's own port(s): 3737 is the launchd service
  state: MachineState;
};

function defaultDeps(): MachineDeps {
  const home = homedir();
  const root = process.env.PLANIA_PROJECTS_ROOT?.replace(/^~(?=$|\/)/, home) ?? defaultFolders(home).projects;
  return {
    run: execRun,
    listDatabases: pgListDatabases(userInfo().username),
    machine: hostname(),
    projectsRoot: root,
    launchAgentsDir: path.join(home, "Library", "LaunchAgents"),
    platform: process.platform,
    systemdUserDir: systemdUserDir(process.env, home),
    selfPid: process.pid,
    selfPorts: [Number(process.env.PLANIA_PORT) || 3737],
    state: defaultState,
  };
}

// $XDG_CONFIG_HOME/systemd/user, default ~/.config/systemd/user.
export function systemdUserDir(env: NodeJS.ProcessEnv, home: string): string {
  const xdg = env.XDG_CONFIG_HOME?.trim();
  return path.join(xdg && path.isAbsolute(xdg) ? xdg : path.join(home, ".config"), "systemd", "user");
}

const due = (s: MachineState, name: string, every: number, now: Date) => now.getTime() - (s.lastRun[name] ?? -Infinity) >= every;

// Everything the inference needs, loaded once per tick.
export async function loadDirectory(db: Db, deps: Pick<MachineDeps, "projectsRoot" | "machine">): Promise<Directory> {
  const projs = await db.select({ id: projects.id, slug: projects.slug, keyPrefix: projects.keyPrefix, settings: projects.settings }).from(projects);
  const taskRows = await db
    .select({
      id: tasks.id,
      key: tasks.key,
      projectId: tasks.projectId,
      status: tasks.status,
      owner: tasks.owner,
      leaseUntil: tasks.leaseUntil,
      workspace: tasks.workspace,
      kind: tasks.kind,
      parentId: tasks.parentId,
      statusChangedAt: tasks.statusChangedAt,
      lastSeenAt: tasks.lastSeenAt,
    })
    .from(tasks);
  const aliasRows = await db.select({ projectId: taskAliases.projectId, alias: taskAliases.alias, taskId: taskAliases.taskId }).from(taskAliases);
  const branchRows = await db.select({ projectId: branches.projectId, name: branches.name, ownerTaskId: branches.ownerTaskId, mergedAt: branches.mergedAt }).from(branches);
  const known = await db
    .select({ details: footprints.details })
    .from(footprints)
    .where(and(eq(footprints.machine, deps.machine), eq(footprints.kind, "worktree"), isNull(footprints.releasedAt)));

  const tasksById = new Map<string, TaskLite>(taskRows.map((t) => [t.id, t]));
  const tasksByKey = new Map<string, Map<string, TaskLite>>();
  const keys = (projectId: string) => tasksByKey.get(projectId) ?? tasksByKey.set(projectId, new Map()).get(projectId)!;
  for (const t of taskRows) keys(t.projectId).set(t.key.toUpperCase(), t);
  for (const a of aliasRows) {
    const t = tasksById.get(a.taskId);
    if (t) keys(a.projectId).set(a.alias.toUpperCase(), t);
  }
  const now = new Date();
  const worktrees = new Map<string, { path: string; repo: string; branch: string | null }>();
  for (const k of known) {
    const d = k.details as { path?: string; repo?: string; branch?: string | null };
    if (d.path && d.repo) worktrees.set(d.path, { path: d.path, repo: d.repo, branch: d.branch ?? null });
  }
  return {
    projects: projs.map((p) => ({ id: p.id, slug: p.slug, keyPrefix: p.keyPrefix })),
    repos: discoverRepos(deps.projectsRoot, projs),
    worktrees,
    tasksById,
    tasksByKey,
    branchOwner: new Map(branchRows.filter((b) => b.ownerTaskId).map((b) => [`${b.projectId}\0${b.name}`, b.ownerTaskId!])),
    branchMergedAt: new Map(branchRows.filter((b) => b.mergedAt).map((b) => [`${b.projectId}\0${b.name}`, b.mergedAt!])),
    claimed: taskRows.filter((t) => t.workspace && liveOwner(t, now)),
  };
}

// brew-started servers: the data dir or binary path names the formula (…/postgresql@17/…).
function linkBrew(items: Observed[], brewNames: string[]): void {
  for (const it of items) {
    if (it.kind !== "db_server") continue;
    const hay = `${it.details.command ?? ""} ${it.details.data_dir ?? ""}`;
    const name = brewNames.find((n) => hay.includes(`/${n}/`) || hay.includes(`/${n} `) || hay.trimEnd().endsWith(`/${n}`));
    if (name) it.details.brew_service = name;
  }
}

// PLA-I2-19: a Postgres a systemd user unit starts: the unit's ExecStart names the server's data directory.
export function linkSystemd(items: Observed[]): void {
  const units = items.filter((i) => i.kind === "service" && i.details.manager === "systemd" && typeof i.details.exec === "string");
  for (const it of items) {
    const dataDir = it.kind === "db_server" ? it.details.data_dir : null;
    if (typeof dataDir !== "string" || !dataDir) continue;
    const unit = units.find((u) => String(u.details.exec).split(/\s+/).some((w) => w.replace(/^-D/, "") === dataDir || w === `--pgdata=${dataDir}`));
    if (unit) it.details.systemd_unit = String(unit.details.name);
  }
}

function infer(dir: Directory, item: Observed, now: Date): Inferred {
  let owner: Owner = { projectId: null, taskId: null, sessionId: null, repo: null, via: "none" };
  if (item.worktree) owner = ownerOfPath(dir, item.worktree.path, now);
  else if (item.database) owner = ownerOfDatabase(dir, item.database.name, now);
  else if (item.cwd) owner = ownerOfPath(dir, item.cwd, now);
  const repo = owner.repo ?? item.repoHint ?? (item.worktree?.repo ?? null);
  const repoPath = dir.repos.find((r) => r.name === repo)?.path ?? null;
  return { item, owner, repoPath, primary: isPrimary(item, dir) };
}

export async function runMachineTick(db: Db, now: Date, over: Partial<MachineDeps> = {}): Promise<JobSummary> {
  const deps = { ...defaultDeps(), ...over };
  const { run, state } = deps;
  const dir = await loadDirectory(db, deps);

  const collected: Collected[] = [];
  const slow = due(state, "slow", SLOW_MS, now);
  const sizes = due(state, "du", DU_MS, now);

  // Worktrees first: processes and databases are matched to them.
  let wt: Collected = { ran: [], items: [] };
  if (slow || sizes) {
    const previous = new Map(
      (await db.select({ details: footprints.details }).from(footprints).where(and(eq(footprints.machine, deps.machine), eq(footprints.kind, "worktree"), isNull(footprints.releasedAt)))).map(
        (r) => [String((r.details as { path?: string }).path), r.details as { size_kb?: number; size_at?: string }],
      ),
    );
    wt = await collectWorktrees(run, dir.repos, { sizes, previous, now });
    state.lastRun.slow = now.getTime();
    if (sizes) state.lastRun.du = now.getTime();
    // Fresh worktrees replace what the table knew for the repos that answered.
    const answered = new Set(wt.ran.map((g) => g.slice("worktrees:".length)));
    for (const [p, w] of dir.worktrees) if (answered.has(w.repo)) dir.worktrees.delete(p);
    for (const it of wt.items) dir.worktrees.set(it.worktree!.path, it.worktree!);
    collected.push(wt);
  }

  const procs = await collectProcesses(run, dir, { selfPid: deps.selfPid, selfPorts: deps.selfPorts, platform: deps.platform });
  collected.push(procs, await collectDocker(run));

  if (slow) {
    const dbs = await collectDatabases(deps.listDatabases, procs.items);
    for (const it of procs.items) {
      const v = it.kind === "db_server" ? dbs.versions.get(Number(it.details.port)) : undefined;
      if (v) it.details.version = v;
    }
    collected.push(dbs);
    const brew = await collectBrew(run);
    if (brew.ran) state.brewNames = brew.services.map((s) => s.name);
    if (deps.platform === "linux") {
      // PLA-I2-19: no LaunchAgents on Linux; brew (Linuxbrew) still counts when it is there.
      collected.push(serviceItems(brew, null, deps.launchAgentsDir, dir.repos.map((r) => r.name)));
      collected.push(systemdItems(await collectSystemd(run), readLaunchAgents(deps.systemdUserDir), deps.systemdUserDir, dir.repos.map((r) => r.name)));
    } else collected.push(serviceItems(brew, readLaunchAgents(deps.launchAgentsDir), deps.launchAgentsDir, dir.repos.map((r) => r.name)));
  }

  const items = collected.flatMap((c) => c.items);
  linkBrew(items, state.brewNames);
  linkSystemd(items);
  const ran = new Set(collected.flatMap((c) => c.ran));
  const result = await reconcile(db, { machine: deps.machine, now, dir, inferred: items.map((i) => infer(dir, i, now)), ran });
  return { ...result, stale_claims: await markStaleClaims(db, deps.machine, dir, ran) };
}

// 2.8 (machine ↔ claim reconciliation): a live claim whose workspace worktree on this machine is no
// longer among the worktrees git lists gets one claim.stale event per lease, so get_running and the
// digest say the session is gone before the lease runs out. The lease itself is left alone (expiry
// clears it); a repo whose worktree collector did not run this tick is skipped. Idempotent by request id.
export async function markStaleClaims(db: Db, machine: string, dir: Directory, ran: Set<string>): Promise<number> {
  let n = 0;
  const repoOfPath = (p: string) => dir.repos.find((r) => p === r.path || p.startsWith(`${r.path}/`))?.name ?? null;
  for (const t of dir.claimed) {
    const ws = t.workspace;
    if (!ws?.worktree_path || !ws.machine || !sameMachine(ws.machine, machine) || !t.leaseUntil || !t.owner) continue;
    const repo = repoOfPath(ws.worktree_path) ?? dir.worktrees.get(ws.worktree_path)?.repo ?? null;
    const main = dir.repos.find((r) => r.path === ws.worktree_path);
    if (main || !repo || !ran.has(`worktrees:${repo}`) || dir.worktrees.has(ws.worktree_path)) continue;
    const project = dir.projects.find((p) => p.id === t.projectId);
    if (!project) continue;
    const leaseUntil = iso(t.leaseUntil);
    const [already] = await db
      .select({ id: events.id })
      .from(events)
      .where(and(eq(events.taskId, t.id), eq(events.type, "claim.stale"), sql`${events.payload}->>'lease_until' = ${leaseUntil}`))
      .limit(1);
    if (already) continue;
    await writeTx(db, project, { actor: SYSTEM_ACTOR, requestId: `claim-stale:${t.key}:${leaseUntil}`, tool: "jobs.machine" }, async (_tx, emit) => {
      await emit("claim.stale", t, { owner: t.owner, worktree_path: ws.worktree_path, lease_until: leaseUntil, machine });
    });
    n++;
  }
  return n;
}

export const machineJob: Job = {
  name: "machine",
  intervalMs: 60 * 1000,
  runOnce: (db, now) => runMachineTick(db, now),
};

// What is on the machine now: every unreleased row (gone ones for a day, so a stopped server is still
// visible) with its project slug, ticket key and the initiative above it. For the Machine page and
// `GET /api/machine`. A server on a port someone leased (lease_resource port:N) carries `lease`,
// joined at read time so it cannot go stale: the lease's holder, purpose and expiry.
// machine: only that machine's rows, however its name is spelled (PLA-410: a Mac no longer in use keeps its rows).
export async function machineInventory(db: Db, machine?: string) {
  const parent = alias(tasks, "parent");
  const rows = await db
    .select({ f: footprints, projectSlug: projects.slug, t: { key: tasks.key, title: tasks.title, kind: tasks.kind }, init: { key: parent.key, title: parent.title } })
    .from(footprints)
    .leftJoin(projects, eq(projects.id, footprints.projectId))
    .leftJoin(tasks, eq(tasks.id, footprints.taskId))
    .leftJoin(parent, eq(parent.id, tasks.parentId))
    .where(isNull(footprints.releasedAt))
    .orderBy(footprints.kind, footprints.locator)
    .then((all) => (machine ? all.filter((r) => sameMachine(r.f.machine, machine)) : all));
  const leases = rows.some((r) => r.f.kind === "server")
    ? await db
        .select({ name: resources.name, holder: resources.holder, purpose: resources.purpose, leaseUntil: resources.leaseUntil, project: projects.slug })
        .from(resources)
        .innerJoin(projects, eq(projects.id, resources.projectId))
        .where(and(gt(resources.leaseUntil, sql`now()`), sql`${resources.name} like 'port:%'`))
    : [];
  const leaseOf = (kind: string, locator: string, host: string) => {
    if (kind !== "server") return null;
    const l = leases.find((x) => {
      const [name, at] = x.name.split("@");
      return name === locator && (!at || sameMachine(at, host));
    });
    return l ? { name: l.name, project: l.project, holder: l.holder, purpose: l.purpose, lease_until: iso(l.leaseUntil) } : null;
  };
  return rows.map(({ f, projectSlug, t, init }) => ({
    id: f.id,
    machine: f.machine,
    kind: f.kind,
    locator: f.locator,
    project: projectSlug,
    repo: (f.details.repo as string | undefined) ?? null,
    task_key: t?.key ?? null,
    task_title: t?.title ?? null,
    // The initiative above the ticket (or the task itself when it is an initiative).
    initiative_key: t?.kind === "initiative" ? t.key : (init?.key ?? null),
    initiative_title: t?.kind === "initiative" ? t.title : (init?.title ?? null),
    session_id: f.sessionId,
    holder: f.holder,
    source: f.source,
    purpose: f.purpose,
    teardown: f.teardown,
    details: f.details,
    state: f.state,
    lease: leaseOf(f.kind, f.locator, f.machine),
    first_seen_at: iso(f.firstSeenAt),
    last_seen_at: iso(f.lastSeenAt),
    declared_at: iso(f.declaredAt),
    released_at: iso(f.releasedAt),
  }));
}

// The Machine page's header numbers. Gone rows (stopped, not yet released) and ghosts (declared, never
// seen) are not "running".
export function machineTotals(items: { kind: string; state: string; details: Record<string, unknown> }[]) {
  const live = items.filter((i) => i.state !== "gone" && i.state !== "ghost");
  return {
    // PLA-I126-1: one program that opens twelve ports is one server.
    servers: new Set(live.filter((i) => i.kind === "server").map((i, n) => (i.details.pid ? `pid:${Number(i.details.pid)}` : `row:${n}`))).size,
    databases: live.filter((i) => i.kind === "database").length,
    worktree_kb: live.filter((i) => i.kind === "worktree").reduce((n, i) => n + (Number(i.details.size_kb) || 0), 0),
    orphan: items.filter((i) => i.state === "orphan").length,
    stale: items.filter((i) => i.state === "stale").length,
  };
}

export const thisMachine = () => hostname();
