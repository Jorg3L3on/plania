// PLA-I125-1: one room per version. A room is where one exact commit of an initiative is tried and photographed: a fresh
// detached checkout of that commit (<worktrees>/<project>/_sala_<id>) and a database of its own (<db>_sala_<id>), cloned
// from the app's template, shared with no other room, no builder and no other copy. Before, the final review's photos came
// from the folder and the database the builders had been using, so what a photo showed depended on who used them last.
//
//   prepareRoom(db, {project, initiative, commit})   the room of that commit: the live one, or a new one
//   holdRoom(id, work)                               keeps a room while something runs in it
//   sweepRooms(db)                                   ends the rooms of a version that is no longer the branch's head
//
// A room holds no server and no port: whoever uses it starts the app in it (the close's photos, src/runner/close.ts).
// It fails with a reason from the closed list and whose failure that is (src/captures/reasons.ts), and it expires when the
// branch moves on or the initiative closes: its folder and its database go, its row and its photos stay.
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { hostname } from "node:os";
import path from "node:path";
import { and, desc, eq, inArray, isNotNull, ne, or } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { captureRooms, projects, tasks, type CaptureRoom, type Project, type RoomTimings } from "../db/schema.js";
import { registerFootprint, releaseFootprint } from "../mcp/footprint.js";
import { writeTx, type Ctx } from "../mcp/tx.js";
import { defaultGit, isInside, pruneStaleAt, repoPathOf, worktreeRoot, type GitFn } from "../runner/worktree.js";
import { copyDatabaseUrl, isSelfProject, selfCopyEnv, serverRoot } from "../self/plania-self.js";
import { defaultSelfDbBuild, livePort, selfCopyDatabase, selfCopyEnvFile, type SelfDbBuild } from "../self/self-copy.js";
import { OPEN_INITIATIVE } from "../state/status.js";
import { dropIniBase, entregaUrl, envValue, makeCopyDatabase, prepareModules, syncEnvFile } from "./prueba.js";
import { ownerOf, type FailureOwner, type FailureReason } from "./reasons.js";
import type { Exec } from "./run.js";
import { initiativeHead } from "./version.js";

export type RoomDeps = {
  git?: GitFn;
  exec?: Exec; // the install
  env?: NodeJS.ProcessEnv;
  worktreeRoot?: string;
  copyDatabase?: typeof makeCopyDatabase;
  selfDb?: SelfDbBuild;
  serverRoot?: string;
  footprints?: boolean;
  now?: () => number;
};
export type RoomInput = {
  project: Project;
  initiative: { id: string; key: string };
  commit: string;
  /** Checkouts that may lend their installed modules when their lockfile is the same, tried before the repo's own. */
  lend?: string[];
};
export type ReadyRoom = CaptureRoom & { path: string };
/** env: what the app runs with in this room (its own database); port is the one it will listen on. */
export type RoomResult =
  | { ok: true; room: ReadyRoom; reused: boolean; env: (port: number) => Record<string, string> }
  | { ok: false; room: CaptureRoom | null; reason: FailureReason; owner: FailureOwner; error: string };

const SESSION = "plania-rooms";
const ctx = (): Ctx => ({ actor: { agent: "plania", session_id: SESSION, machine: hostname() }, system: true, tool: "rooms" });
/** A database name holds 63 characters and an app's up to 50 of them: the room's part is 13. */
export const roomSuffix = (id: string): `_sala_${string}` => `_sala_${id.replace(/-/g, "").slice(0, 7)}`;
const ROOM_NAME = /_sala_[0-9a-f]{7}$/;
const FULL = /^[0-9a-f]{40}$/;
const short = (e: unknown) => (e instanceof Error ? e.message : String(e)).trim().split("\n")[0]!.slice(0, 300);

class RoomError extends Error {
  constructor(
    readonly reason: FailureReason,
    message: string,
    readonly tail: string[] = [],
  ) {
    super(message);
  }
}

// The initiatives with a room being made (one at a time each), and the rooms something is running in.
const making = new Map<string, Promise<unknown>>();
const held = new Map<string, number>();
// PLA-I125-5: the owner's live app in a room (src/captures/sala-viva.ts): it holds the room, and leaves it when Plania
// has work to do there, since two servers cannot run in one folder.
const guests = new Map<string, () => Promise<void>>();

/** Keeps a room while work runs in it: a branch that moves on meanwhile does not take its folder away. */
export async function holdRoom<T>(id: string, work: () => Promise<T>): Promise<T> {
  held.set(id, (held.get(id) ?? 0) + 1);
  try {
    await guests.get(id)?.();
    return await work();
  } finally {
    letGo(id);
  }
}
const letGo = (id: string) => {
  const n = held.get(id)! - 1;
  if (n) held.set(id, n);
  else held.delete(id);
};

/** Holds a room for the owner's live app, until the returned function is called. Null while something else runs there.
 *  leave: stops the app; called when Plania needs the room. */
export function stayInRoom(id: string, leave: () => Promise<void>): (() => void) | null {
  if (held.has(id)) return null;
  held.set(id, 1);
  guests.set(id, leave);
  return () => {
    if (guests.get(id) !== leave) return;
    guests.delete(id);
    letGo(id);
  };
}

/** The room of one exact commit of an initiative. A live one is handed back; a second call for the same initiative waits
 *  for the first. Never throws for a room that could not be made: the result says why and whose failure it is. */
export async function prepareRoom(db: Db, input: RoomInput, deps: RoomDeps = {}): Promise<RoomResult> {
  const id = input.initiative.id;
  const before = making.get(id) ?? Promise.resolve();
  const mine = before.catch(() => undefined).then(() => prepare(db, input, deps));
  making.set(id, mine);
  try {
    return await mine;
  } finally {
    if (making.get(id) === mine) making.delete(id);
  }
}

const save = async (db: Db, p: Pick<Project, "id" | "slug">, id: string, set: Partial<typeof captureRooms.$inferInsert>): Promise<CaptureRoom> =>
  writeTx(db, p, ctx(), async (tx) => (await tx.update(captureRooms).set(set).where(eq(captureRooms.id, id)).returning())[0]!);

async function prepare(db: Db, { project: p, initiative, commit: asked, lend = [] }: RoomInput, deps: RoomDeps): Promise<RoomResult> {
  const env = deps.env ?? process.env;
  const git = deps.git ?? defaultGit;
  const now = deps.now ?? Date.now;
  const refuse = (error: string): RoomResult => ({ ok: false, room: null, reason: "setup_failed", owner: ownerOf("setup_failed"), error });
  const s = p.settings.capture;
  if (!s) return refuse("the project has no capture settings (how its app starts)");
  const repo = repoPathOf(p.slug, p.settings, env);
  const root = deps.worktreeRoot ?? worktreeRoot(env);
  let commit = asked.trim().toLowerCase();
  if (!FULL.test(commit)) {
    // A short name is resolved once, here: a room is never of a branch, nor of a name that could mean another commit.
    const full = /^[0-9a-f]{7,39}$/.test(commit) ? await git(["rev-parse", "--verify", `${commit}^{commit}`], repo).catch(() => null) : null;
    commit = full?.code === 0 ? full.stdout.trim().toLowerCase() : "";
    if (!FULL.test(commit)) return refuse(`${asked} is not a commit of this project`);
  }

  const live = await db
    .select()
    .from(captureRooms)
    .where(and(eq(captureRooms.taskId, initiative.id), inArray(captureRooms.state, ["preparing", "ready"])));
  for (const r of live) {
    // Nobody else is making one (this call holds the initiative): the server that was preparing it stopped halfway.
    if (r.state === "preparing") await fail(db, p, r, new RoomError("setup_failed", "Plania stopped while this room was being prepared"), deps);
    else if (r.commit === commit && r.path && existsSync(r.path)) return { ok: true, room: r as ReadyRoom, reused: true, env: (port) => roomEnv(p, r, port, deps) };
    else if (!held.has(r.id)) await expire(db, p, r, deps);
    else if (r.commit === commit) return refuse("the room of this version lost its folder while it was in use");
  }

  const id = randomUUID();
  const suffix = roomSuffix(id);
  const wt = path.join(root, p.slug, suffix);
  // The row names the folder before it exists, so a room that stops halfway can always be cleaned.
  const [row] = await writeTx(db, p, ctx(), (tx) => tx.insert(captureRooms).values({ id, projectId: p.id, taskId: initiative.id, commit, path: wt }).returning());
  let room = row!;
  const timings: RoomTimings = {};
  const t0 = now();
  let at = t0;
  const lap = (what: keyof RoomTimings) => {
    timings[what] = now() - at;
    at = now();
  };
  try {
    if (isInside(wt, repo)) throw new RoomError("setup_failed", "the folder for copies is inside the project's own checkout");
    // 1. The commit, alone in its folder.
    mkdirSync(path.dirname(wt), { recursive: true });
    await pruneStaleAt(repo, wt, git);
    const added = await git(["worktree", "add", "--detach", wt, commit], repo);
    if (added.code !== 0) throw new RoomError("setup_failed", `git could not check the version out: ${short(added.stderr || added.stdout)}`);
    const head = (await git(["rev-parse", "HEAD"], wt)).stdout.trim();
    if (head !== commit) throw new RoomError("setup_failed", `the checkout is at ${head.slice(0, 12) || "no commit"}, not at ${commit.slice(0, 12)}`);
    if (deps.footprints !== false)
      await registerFootprint(db, { project: p.slug, kind: "worktree", locator: wt, purpose: `Room of ${initiative.key} at ${commit.slice(0, 12)}`, teardown: `git -C ${repo} worktree remove --force ${wt}` }, ctx()).catch(() => undefined);
    const envFile = syncEnvFile(repo, wt, p.settings.maquinas);
    lap("checkout");

    // 2. Its dependencies.
    const modules = await prepareModules(p.slug, [...lend, repo], wt, s, deps.exec);
    if (!modules.ok) throw new RoomError("setup_failed", `${modules.command} failed`, modules.tail);
    lap("modules");

    // 3. Its own database.
    let database: string | null = null;
    let data: string | null = null;
    if (isSelfProject(repo, deps.serverRoot ?? serverRoot())) {
      // PLA-I2-9: a copy of Plania never reads the live database, not even to copy it: it is built by the migrations.
      const made = await selfCopyDatabase(env.DATABASE_URL, suffix, wt, deps.selfDb ?? defaultSelfDbBuild);
      if (!made.ok) throw new RoomError("data_failed", made.error);
      room = await save(db, p, id, { database: made.name });
      // The env file came with the live address in it: it never stays that way, whoever starts the app later.
      const safe = selfCopyEnvFile(wt, envFile, made.env, s.port === livePort(env) ? s.port + 1 : s.port, env);
      if (!safe.ok) throw new RoomError("setup_failed", safe.error);
      database = made.name;
      data = fingerprint("migrations", commit);
    } else if (s.database) {
      const made = await (deps.copyDatabase ?? makeCopyDatabase)(db, { slug: p.slug, wt, envFile, cfg: s.database, suffix, purpose: `Database of the room of ${initiative.key} at ${commit.slice(0, 12)}`, ...(deps.footprints === false ? { footprints: false } : {}) });
      if (!made.ok) throw new RoomError("data_failed", made.error, made.tail);
      database = made.name;
      data = fingerprint(made.from ?? "", s.database.migrate_command, s.database.seed_command ?? "");
    }
    lap("database");
    timings.total = now() - t0;
    room = await save(db, p, id, { state: "ready", database, data, timings, readyAt: new Date(now()) });
    console.log(`[rooms] ${initiative.key} ready at ${commit.slice(0, 7)} in ${Math.round(timings.total / 100) / 10}s`);
    return { ok: true, room: room as ReadyRoom, reused: false, env: (port) => roomEnv(p, room, port, deps) };
  } catch (e) {
    const err = e instanceof RoomError ? e : new RoomError("setup_failed", short(e));
    const failed = await fail(db, p, { ...room, timings: { ...timings, total: now() - t0 } }, err, deps);
    console.log(`[rooms] ${initiative.key} not ready at ${commit.slice(0, 7)} (${err.reason}): ${short(err)}`);
    return { ok: false, room: failed, reason: err.reason, owner: ownerOf(err.reason), error: err.message };
  }
}

/** What the data in a room was made from: two rooms with the same one started from the same rows. */
const fingerprint = (...from: string[]): string => createHash("sha256").update(from.join("\n")).digest("hex").slice(0, 16);

/** What the app runs with in a room: the variable that points at the room's own database. */
function roomEnv(p: Project, r: CaptureRoom, port: number, deps: RoomDeps): Record<string, string> {
  if (!r.database || !r.path) return {};
  const env = deps.env ?? process.env;
  if (isSelfProject(repoPathOf(p.slug, p.settings, env), deps.serverRoot ?? serverRoot())) return selfCopyEnv(copyDatabaseUrl(env.DATABASE_URL, roomSuffix(r.id))!.url, port);
  const cfg = p.settings.capture!.database!;
  // The file is the room's own copy, made when the room was: the address its database was cloned from.
  const file = syncEnvFile(repoPathOf(p.slug, p.settings, env), r.path, p.settings.maquinas);
  const base = file ? envValue(readFileSync(path.join(r.path, file), "utf8"), cfg.env_var) : null;
  const url = base ? entregaUrl(base, roomSuffix(r.id)) : null;
  // Never the app's own database by default: an app started without the variable would read it from the env file.
  if (!url || url.name !== r.database) throw new Error(`the address of the room's database (${r.database}) could not be read`);
  return { [cfg.env_var]: url.url };
}

async function fail(db: Db, p: Project, r: CaptureRoom, e: RoomError, deps: RoomDeps): Promise<CaptureRoom> {
  const row = await save(db, p, r.id, { state: "failed", reason: e.reason, owner: ownerOf(e.reason), detail: [e.message, ...e.tail].join("\n").slice(0, 4000), timings: r.timings, endedAt: new Date((deps.now ?? Date.now)()) });
  return (await clean(db, p, row, deps)) ?? row;
}

async function expire(db: Db, p: Project, r: CaptureRoom, deps: RoomDeps): Promise<void> {
  const row = await save(db, p, r.id, { state: "expired", endedAt: new Date((deps.now ?? Date.now)()) });
  await clean(db, p, row, deps);
}

/** Takes a room's folder and database away. What could not be removed stays on the row, and the next sweep tries again. */
async function clean(db: Db, p: Project, r: CaptureRoom, deps: RoomDeps): Promise<CaptureRoom | null> {
  const env = deps.env ?? process.env;
  const git = deps.git ?? defaultGit;
  const repo = repoPathOf(p.slug, p.settings, env);
  const root = deps.worktreeRoot ?? worktreeRoot(env);
  let { path: wt, database } = r;
  // Only ever a room's own: the names are checked again here, whatever the row says.
  if (database && ROOM_NAME.test(database) && (await dropIniBase(db, p.slug, database).catch(() => false))) database = null;
  if (wt && isInside(wt, root) && ROOM_NAME.test(path.basename(wt))) {
    if (existsSync(wt) && existsSync(repo)) await git(["worktree", "remove", "--force", wt], repo).catch(() => null);
    if (existsSync(wt)) rmSync(wt, { recursive: true, force: true });
    if (existsSync(repo)) await pruneStaleAt(repo, wt, git);
    if (!existsSync(wt)) {
      if (deps.footprints !== false) await releaseFootprint(db, { project: p.slug, kind: "worktree", locator: wt }, ctx()).catch(() => undefined);
      wt = null;
    }
  }
  return wt === r.path && database === r.database ? null : save(db, p, r.id, { path: wt, database });
}

/** Ends the rooms nobody should look at any more: the branch moved on, the initiative closed, or the server stopped while
 *  it was making them. Cleans again what an earlier pass could not. Returns how many rooms ended. */
export async function sweepRooms(db: Db, deps: RoomDeps = {}): Promise<number> {
  const rows = await db
    .select({ room: captureRooms, project: projects, status: tasks.status })
    .from(captureRooms)
    .innerJoin(projects, eq(projects.id, captureRooms.projectId))
    .innerJoin(tasks, eq(tasks.id, captureRooms.taskId))
    .where(or(inArray(captureRooms.state, ["preparing", "ready"]), and(ne(captureRooms.state, "ready"), or(isNotNull(captureRooms.path), isNotNull(captureRooms.database)))))
    .orderBy(desc(captureRooms.createdAt));
  let ended = 0;
  for (const { room: r, project: p, status } of rows) {
    if (making.has(r.taskId) || held.has(r.id)) continue;
    try {
      if (r.state === "failed" || r.state === "expired") {
        await clean(db, p, r, deps);
        continue;
      }
      if (r.state === "preparing") await fail(db, p, r, new RoomError("setup_failed", "Plania stopped while this room was being prepared"), deps);
      else if (!(OPEN_INITIATIVE as readonly string[]).includes(status) || (await initiativeHead(db, r.taskId)) !== r.commit) await expire(db, p, r, deps);
      else continue;
      ended += 1;
    } catch (e) {
      console.log(`[rooms] ${r.id.slice(0, 8)} could not be ended: ${short(e)}`);
    }
  }
  return ended;
}
