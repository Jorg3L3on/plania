// PLA-I126-3: «Limpiar tu Mac» (/machine/limpiar). Which working copies are no longer used, which need a look first and
// which stay; deletes one copy, or stops one server, at the owner's click. The screen's cookie only (src/api/routes.ts).
//
// What it promises, and where each promise is kept:
//   - a copy in use, one of Plania's own, or one with unsaved changes is never deleted: classify() gives it no stamp,
//     and deleteCopy() refuses a copy without one;
//   - what the owner read is what gets deleted: the stamp is the reason shown and the commit the copy was at, and
//     deleteCopy() asks git and the process list again right before, and refuses when the stamp is another one;
//   - nothing is forced: `git worktree remove` with no --force, so git itself refuses a copy that changed meanwhile;
//   - the branch stays: only the folder goes. Commits are lost only from a copy with no branch, and `lost` says so.
import { readdirSync, readFileSync, readlinkSync, realpathSync, statSync, statfsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { and, eq, gt, inArray, isNotNull, isNull } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { agentRuns, agents, branches, footprints, projects, tasks } from "../db/schema.js";
import { sameMachine } from "../lib/machine-name.js";
import { processCommand } from "../lib/proc-command.js";
import { linkedWorktrees, worktreeFacts, type WorktreeFacts } from "../jobs/machine/collect.js";
import { thisMachine } from "../jobs/machine/index.js";
import { isClaudeSession } from "../jobs/machine/infer.js";
import { redact } from "../jobs/machine/parse.js";
import { execRun, okOut, partialOut, type Run } from "../jobs/machine/run.js";
import { ownerReleaseFootprint } from "../mcp/footprint.js";
import { isInside, isPlaniaCopy, worktreeRoot } from "../runner/worktree.js";
import { CLOSED, isIn } from "../state/status.js";
import type { Copia, Limpieza, PorQue, Servidor } from "../../ui/src/lib/limpieza.js";

const HOUR = 3600_000;
/** A copy this new, or where Claude Code wrote this lately, is somebody's until the owner says otherwise. */
export const NEW_MS = 24 * HOUR;
export const RECENT_MS = 48 * HOUR;
const OPEN_MS = 60_000;

/** A program and the folder it is working in. */
export type Open = { command: string; cwd: string };
export type LimpiezaDeps = {
  run: Run;
  /** Every program's folder. null: it could not be read, and then nothing is deleted. */
  open: () => Promise<Open[] | null>;
  /** When Claude Code last wrote in a session of that folder. */
  sessionAt: (folder: string) => Date | null;
  freeBytes: (dir: string) => number | null;
  root: () => string;
  machine: () => string;
  now: () => Date;
  commandOf: (pid: number) => Promise<string | null>;
  kill: (pid: number) => void;
  sleep: (ms: number) => Promise<void>;
};

/**
 * Every program's folder, but Plania's own commands: its machine job and this file run git inside the copies, and that is
 * nobody working there. @internal
 */
export async function openFolders(run: Run, self = process.pid): Promise<Open[] | null> {
  if (process.platform === "linux") {
    try {
      return readdirSync("/proc").filter((d) => /^\d+$/.test(d)).flatMap((d) => {
        try {
          // «pid (name) state ppid …»: the name may hold spaces and brackets.
          if (Number(readFileSync(`/proc/${d}/stat`, "utf8").split(") ").at(-1)!.split(" ")[1]) === self) return [];
          return [{ cwd: readlinkSync(`/proc/${d}/cwd`), command: readFileSync(`/proc/${d}/comm`, "utf8").trim() }];
        } catch {
          return []; // another user's process, or one that just ended
        }
      });
    } catch {
      return null;
    }
  }
  const out = partialOut(await run("lsof", ["-a", "-d", "cwd", "-R", "-FcRn"], { timeoutMs: 15_000 }));
  if (out === null) return null;
  const list: Open[] = [];
  let command = "";
  let parent = 0;
  for (const line of out.split("\n")) {
    if (line[0] === "R") parent = Number(line.slice(1));
    else if (line[0] === "c") command = line.slice(1);
    else if (line[0] === "n" && parent !== self) list.push({ command, cwd: line.slice(1) });
  }
  return list;
}

// Claude Code keeps each folder's sessions in ~/.claude/projects/<the path, every other character a dash>. Only the
// files' dates are read.
function lastSession(folder: string): Date | null {
  const dir = path.join(homedir(), ".claude", "projects", folder.replace(/[^a-zA-Z0-9]/g, "-"));
  try {
    const times = readdirSync(dir).filter((f) => f.endsWith(".jsonl")).map((f) => statSync(path.join(dir, f)).mtimeMs);
    return times.length ? new Date(Math.max(...times)) : null;
  } catch {
    return null;
  }
}

const defaults: LimpiezaDeps = {
  run: execRun,
  open: () => openFolders(deps.run),
  sessionAt: lastSession,
  freeBytes: (dir) => {
    try {
      const s = statfsSync(dir);
      return s.bavail * s.bsize;
    } catch {
      return null;
    }
  },
  root: () => worktreeRoot(),
  machine: thisMachine,
  now: () => new Date(),
  commandOf: (pid) => processCommand(pid),
  kill: (pid) => void process.kill(pid, "SIGTERM"),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};
let deps: LimpiezaDeps = defaults;
let seenOpen: { at: number; list: Open[] | null } | null = null;
/** Tests only. @internal */
export function setLimpiezaDeps(d: Partial<LimpiezaDeps> | null): void {
  deps = { ...defaults, ...d };
  seenOpen = null;
}
// Plomería asks every twenty seconds; the list of open folders is read at most once a minute for it.
async function openLately(): Promise<Open[] | null> {
  const at = deps.now().getTime();
  if (!seenOpen || at - seenOpen.at > OPEN_MS) seenOpen = { at, list: await deps.open() };
  return seenOpen.list;
}

const real = (p: string): string => {
  try {
    return realpathSync(p);
  } catch {
    return path.resolve(p);
  }
};
const within = (child: string, parent: string) => child === parent || isInside(child, parent);
const programName = (command: string) => (/^claude/i.test(command) || /^\d+\.\d+\.\d+$/.test(command) ? "Claude Code" : command);

// ---- the rules, pure

export type CopyFacts = Pick<WorktreeFacts, "dirty_count" | "merged" | "ahead" | "pushed"> & {
  head: string | null;
  branch: string | null;
  locked: boolean;
  plania: boolean;
  nested: boolean;
  /** Who works in it now: a session that holds a step, a run, a program. */
  worker: { why: "claim" | "run" | "program"; who: string } | null;
  /** A copy Plania made for a step that is still open: the step goes on in it. */
  openStep: boolean;
  recent: boolean;
  isNew: boolean;
};
export type Verdict = { group: Copia["group"]; why: PorQue; who: string | null; n: number; deletable: boolean; lost: boolean };

export function classify(f: CopyFacts): Verdict {
  const v = (group: Copia["group"], why: PorQue, over: Partial<Verdict> = {}): Verdict => ({ group, why, who: null, n: 0, deletable: false, lost: false, ...over });
  if (f.plania) return v("plania", "plania");
  if (f.nested) return v("use", "nested");
  if (f.locked) return v("use", "locked");
  if (f.worker) return v("use", f.worker.why, { who: f.worker.who });
  if (f.dirty_count === null || !f.head) return v("look", "unread");
  if (f.dirty_count > 0) return v("look", "dirty", { n: f.dirty_count });
  if (f.openStep) return v("use", "step");
  if (f.merged !== true && f.pushed !== true) {
    // Neither in the project nor on GitHub, and git answered both: these commits are only on this Mac.
    if (f.merged === null || f.pushed === null) return v("look", "unread");
    return v("look", f.branch ? "local" : "lost", { n: f.ahead ?? 0, deletable: true, lost: !f.branch });
  }
  if (f.recent) return v("look", "recent", { deletable: true });
  if (f.isNew) return v("look", "new", { deletable: true });
  return v("free", f.merged === true ? "joined" : "github", { deletable: true });
}

/** What the owner saw: the reason and the commit. Deleting asks for the same one. */
export const stampOf = (v: Verdict, head: string | null): string | null => (v.deletable && head ? `${v.why}:${v.n}:${head}` : null);

// ---- reading

type Row = { f: typeof footprints.$inferSelect; slug: string | null; title: string | null; task: { kind: string; status: string; title: string } | null };

async function rowsOf(db: Db, kind: "worktree" | "server" | "database"): Promise<Row[]> {
  const rows = await db
    .select({ f: footprints, slug: projects.slug, title: projects.title, task: { kind: tasks.kind, status: tasks.status, title: tasks.title } })
    .from(footprints)
    .leftJoin(projects, eq(projects.id, footprints.projectId))
    .leftJoin(tasks, eq(tasks.id, footprints.taskId))
    .where(and(isNull(footprints.releasedAt), eq(footprints.kind, kind)))
    .orderBy(footprints.locator);
  return rows.filter((r) => sameMachine(r.f.machine, deps.machine()) && r.f.state !== "gone" && r.f.state !== "ghost");
}

type Working = { path: string; why: "claim" | "run"; who: string }[];
async function workingIn(db: Db): Promise<Working> {
  const [claims, runs] = await Promise.all([
    db.select({ owner: tasks.owner, ws: tasks.workspace }).from(tasks).where(and(isNotNull(tasks.owner), gt(tasks.leaseUntil, deps.now()))),
    db
      .select({ name: agents.name, wt: agentRuns.worktreePath, cwd: agentRuns.cwd })
      .from(agentRuns)
      .innerJoin(agents, eq(agents.id, agentRuns.agentId))
      .where(inArray(agentRuns.status, ["queued", "starting", "running"])),
  ]);
  return [
    ...runs.flatMap((r) => [r.wt, r.cwd].filter((p): p is string => !!p).map((p) => ({ path: real(p), why: "run" as const, who: r.name }))),
    ...claims.flatMap((c) => (c.ws?.worktree_path ? [{ path: real(c.ws.worktree_path), why: "claim" as const, who: c.owner?.agent ?? "" }] : [])),
  ];
}

type Around = { working: Working; open: Open[]; paths: string[]; landed: Set<string> };

function copyOf(row: Row, facts: Pick<WorktreeFacts, "dirty_count" | "merged" | "ahead" | "pushed"> & { head: string | null; branch: string | null; locked: boolean }, around: Around): Copia {
  const at = String((row.f.details as { path?: string }).path ?? row.f.locator);
  const place = real(at);
  const now = deps.now().getTime();
  const working = around.working.find((w) => within(w.path, place));
  const program = around.open.find((o) => within(o.cwd, place));
  const session = deps.sessionAt(at);
  const v = classify({
    ...facts,
    plania: isPlaniaCopy(at, deps.root()),
    nested: around.paths.some((p) => p !== place && isInside(p, place)),
    worker: working ? { why: working.why, who: working.who } : program ? { why: "program", who: programName(program.command) } : null,
    openStep: isInside(at, deps.root()) && row.task?.kind === "ticket" && !isIn(CLOSED, row.task.status),
    recent: !!session && now - session.getTime() < RECENT_MS,
    isNew: !row.f.firstSeenAt || now - row.f.firstSeenAt.getTime() < NEW_MS,
  });
  return {
    id: row.f.id,
    project: row.slug,
    title: row.title ?? String((row.f.details as { repo?: string }).repo ?? path.basename(at)),
    name: path.basename(at),
    path: at,
    branch: facts.branch,
    step: row.task?.title ?? null,
    size_kb: Number((row.f.details as { size_kb?: number }).size_kb) || 0,
    group: v.group,
    why: v.why,
    who: v.who,
    n: v.n,
    lost: v.lost,
    // Its work already joined the project another way (a squash merge): what is only here is its first version.
    landed: !!row.f.projectId && !!facts.branch && around.landed.has(`${row.f.projectId}\0${facts.branch}`),
    stamp: stampOf(v, facts.head),
  };
}

async function landedBranches(db: Db): Promise<Set<string>> {
  const rows = await db.select({ p: branches.projectId, n: branches.name }).from(branches).where(isNotNull(branches.mergedAt));
  return new Set(rows.map((b) => `${b.p}\0${b.n}`));
}

const stored = (row: Row) => {
  const d = row.f.details as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" ? v : null);
  const bool = (v: unknown) => (typeof v === "boolean" ? v : null);
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  return { dirty_count: num(d.dirty_count), merged: bool(d.merged), ahead: num(d.ahead), pushed: bool(d.pushed), head: str(d.head), branch: str(d.branch), locked: !!d.locked };
};
const present = (r: Row) => (r.f.details as { missing?: boolean }).missing !== true;
const placeOf = (r: Row) => real(String((r.f.details as { path?: string }).path ?? r.f.locator));

/** Every working copy on this machine, from what the machine job last read, with who is in each one now. */
async function copies(db: Db, open: () => Promise<Open[] | null>): Promise<Copia[]> {
  const [all, working, landed] = await Promise.all([rowsOf(db, "worktree"), workingIn(db), landedBranches(db)]);
  const rows = all.filter(present);
  const paths = rows.map(placeOf);
  const before = rows.map((r) => copyOf(r, stored(r), { working, open: [], paths, landed }));
  // The process list is only worth reading when something could be deleted.
  if (!before.some((c) => c.stamp)) return before;
  const list = await open();
  // Nobody could say which folders are open: nothing is offered.
  if (!list) return before.map((c) => (c.stamp ? { ...c, group: "look", why: "unread", stamp: null, lost: false } : c));
  return rows.map((r) => copyOf(r, stored(r), { working, open: list, paths, landed }));
}

/** Plomería's line: how much space is free to take back, and from how many copies. */
export async function freeable(db: Db): Promise<{ kb: number; copies: number }> {
  const free = (await copies(db, openLately)).filter((c) => c.group === "free");
  return { kb: free.reduce((n, c) => n + c.size_kb, 0), copies: free.length };
}

/** PLA-412: a Claude Code session recorded as a server before the machine job left them out. */
const isSession = (r: Row): boolean => {
  const d = r.f.details as { command?: string; process?: string };
  return isClaudeSession(d.command ?? "", d.process);
};

export function serversOf(rows: Row[]): Servidor[] {
  const by = new Map<string, Row[]>();
  for (const r of rows) {
    const pid = (r.f.details as { pid?: number }).pid;
    const key = pid ? `pid:${pid}` : r.f.id;
    by.set(key, [...(by.get(key) ?? []), r]);
  }
  return [...by.values()].map((list) => {
    const r = list[0]!;
    const d = r.f.details as { pid?: number; port?: number; command?: string; repo?: string; lane?: string };
    const mine = list.some((x) => x.f.state === "self") || d.pid === process.pid;
    // One of the app copies Plania runs itself: it is turned off from its project, or Plania would take it for a crash.
    const lane = list.some((x) => {
      const y = x.f.details as { lane?: string; cwd?: string | null };
      return !!y.lane || (!!y.cwd && isInside(y.cwd, deps.root()) && path.relative(deps.root(), y.cwd).split(path.sep)[1]?.startsWith("_"));
    });
    return {
      id: r.f.id,
      project: r.slug,
      title: r.title ?? d.repo ?? null,
      ports: [...new Set(list.map((x) => Number((x.f.details as { port?: number }).port) || Number(x.f.locator.replace(/^port:/, ""))).filter(Boolean))].sort((a, b) => a - b),
      command: d.command ?? null,
      purpose: list.map((x) => x.f.purpose).find(Boolean) ?? null,
      step: r.task?.title ?? null,
      kind: mine ? "plania" : lane ? "app" : "other",
      stoppable: !mine && !lane && !!d.pid && !!d.command && r.f.state !== "system",
    };
  });
}

export async function limpiezaRead(db: Db): Promise<Limpieza> {
  const [list, servers, bases] = await Promise.all([copies(db, () => deps.open()), rowsOf(db, "server"), rowsOf(db, "database")]);
  return {
    copies: list.sort((a, b) => b.size_kb - a.size_kb),
    servers: serversOf(servers.filter((r) => !isSession(r))),
    databases: { n: bases.length, kb: Math.round(bases.reduce((n, r) => n + (Number((r.f.details as { size_bytes?: number }).size_bytes) || 0), 0) / 1024) },
  };
}

// ---- deleting one copy

export type Borrado = { deleted: true; free_before: number | null; free_after: number | null } | { deleted: false; reason: "gone" | "busy" | "changed" | "failed"; copy?: Copia };
const deleting = new Set<string>();

export async function deleteCopy(db: Db, id: string, stamp: string): Promise<Borrado> {
  if (deleting.has(id)) return { deleted: false, reason: "busy" };
  deleting.add(id);
  try {
    const rows = (await rowsOf(db, "worktree")).filter(present);
    const row = rows.find((r) => r.f.id === id);
    if (!row) return { deleted: false, reason: "gone" };
    const at = String((row.f.details as { path?: string }).path ?? row.f.locator);
    // Asked again now, never from what was stored: git, who works where, and which programs are in it.
    const dir = okOut(await deps.run("git", ["-C", at, "rev-parse", "--path-format=absolute", "--git-common-dir"]))?.trim();
    const repo = dir && path.basename(dir) === ".git" ? path.dirname(dir) : null;
    const found = repo ? await linkedWorktrees(deps.run, repo) : null;
    const linked = found?.linked.find((w) => real(w.path) === real(at));
    if (!repo || !found || !linked) return { deleted: false, reason: "changed" };
    const [facts, landed] = await Promise.all([worktreeFacts(deps.run, repo, found.base, linked), landedBranches(db)]);
    // Who is in it is asked last, closest to the deletion.
    const [working, open] = await Promise.all([workingIn(db), deps.open()]);
    if (facts.missing || !open) return { deleted: false, reason: "changed" };
    const paths = [...rows.map(placeOf), ...found.linked.map((w) => real(w.path))];
    const copy = copyOf(row, { ...facts, head: linked.head, branch: linked.branch, locked: linked.locked }, { working, open, paths, landed });
    if (!copy.stamp || copy.stamp !== stamp) return { deleted: false, reason: "changed", copy };
    const before = deps.freeBytes(repo);
    const out = await deps.run("git", ["-C", repo, "worktree", "remove", linked.path], { timeoutMs: 5 * 60_000 });
    if (!out.ok) return { deleted: false, reason: "failed", copy };
    await ownerReleaseFootprint(db, id);
    return { deleted: true, free_before: before, free_after: deps.freeBytes(repo) };
  } finally {
    deleting.delete(id);
  }
}

// ---- stopping one server

export type Detenido = { stopped: true } | { stopped: false; reason: "gone" | "changed" | "protected" | "failed" };

export async function stopServer(db: Db, id: string): Promise<Detenido> {
  const rows = await rowsOf(db, "server");
  const row = rows.find((r) => r.f.id === id);
  const pidOf = (r: Row) => (r.f.details as { pid?: number }).pid;
  const server = row && serversOf(rows.filter((r) => r === row || (!!pidOf(row) && pidOf(r) === pidOf(row))))[0];
  if (!row || !server) return { stopped: false, reason: "gone" };
  if (!server.stoppable || isSession(row)) return { stopped: false, reason: "protected" };
  const { pid, command } = row.f.details as { pid: number; command: string };
  const now = await deps.commandOf(pid);
  if (now === null) return { stopped: false, reason: "gone" };
  if (isClaudeSession(now)) return { stopped: false, reason: "protected" };
  // A pid is reused: only the very program the list showed is stopped.
  if (redact(now) !== command) return { stopped: false, reason: "changed" };
  try {
    deps.kill(pid);
  } catch {
    return { stopped: false, reason: "failed" };
  }
  for (let i = 0; i < 20; i++) {
    await deps.sleep(250);
    if ((await deps.commandOf(pid)) === null) {
      for (const r of rows) if (pidOf(r) === pid) await ownerReleaseFootprint(db, r.f.id);
      return { stopped: true };
    }
  }
  return { stopped: false, reason: "failed" };
}
