// PLA-I84-1 (El mundo on the copies Plania already has; the fork's PLA-I3-8 built its own, this does not).
//
// A change has two versions (changeVersions): old, the merge base of its branch with the start branch; new, the head
// of its branch. Each is served by a copy the copy system already runs (src/captures/prueba.ts):
//
//   old  the start copy (lane sandbox, <worktrees>/<slug>/_prueba, <db>_prueba), pinned to the merge base instead of
//        its branch's head. Against the head, old and new would also differ by everything merged since the branch was
//        cut; the merge base makes the difference exactly the change, and it is the commit record_scenario_result
//        checks. When the owner's start copy was live at the head, close_world turns it on there again.
//   new  the delivery copy (lane entrega, _entrega, <db>_entrega) at the branch head; for a ticket that builds on its
//        initiative's integration branch (one PR per initiative), that initiative's copy (lane iniciativa).
//
// No other worktree and no other database is made. Old and new are served one after the other, never together, and
// one world copy runs on the whole machine (the slot below): on an 8 GB Mac a change costs one app server at most.
// Before a start the machine's free memory is checked the way admission does (memoryRoom), and while the slot is held
// a runner_reservations row makes admission count it against the ceiling, like the Morning brief's slot.
//
// Data. With settings.world.real_data off (the default) a copy the world starts gets an empty database built by the
// version's own migrations (never a dump of the app's), and the invented people are loaded into it once by hash
// (cargarGente, the PLA-78 way). With real_data on the copies keep today's copy of the app's local database.
//
// Everything outside (git, the machine reading, the wait) is injected; tests use setPruebaDeps for the copies.
import { existsSync } from "node:fs";
import { and, eq, like, not } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { runnerReservations, runnerSettings, tasks, type Project, type Task } from "../db/schema.js";
import { apagar, apagarEntrega, apagarIni, cargarGente, copyWorldInfo, encender, encenderEntrega, encenderIni, entregaRead, onCopyStop, setKeep, type CopyWorldInfo, type Lane } from "../captures/prueba.js";
import { measuredWaits } from "../captures/waits.js";
import { ToolError } from "../mcp/errors.js";
import { findProject, requireTask } from "../mcp/queries.js";
import { livePidsOn, memoryRoom, readMachine, workerId, type MachineFacts } from "../runner/admission.js";
import { startBranchOf } from "../runner/start-branch.js";
import { changeRefs } from "../runner/trial.js";
import { defaultGit, repoPathOf, worktreeRoot, type GitFn } from "../runner/worktree.js";
import { realDataOn, worldOn, WORLD_PEOPLE_DEFAULT } from "./settings.js";
import { DEFAULT_TEMPLATE, fillTemplate } from "./template.js";

export type WorldVersion = "old" | "new";
export type WorldDeps = {
  git?: GitFn;
  env?: NodeJS.ProcessEnv;
  exists?: (p: string) => boolean;
  // The machine's free memory now (null: the reading is off, as with PLANIA_MACHINE_CHECK=0).
  machine?: () => Promise<MachineFacts | null>;
  // How long to wait for a copy to answer, and how often to look.
  waitMs?: number;
  pollMs?: number;
  // The reservation's life and renewal (tests shorten them).
  reserveMs?: number;
  renewMs?: number;
};
let deps: WorldDeps = {};
/** Tests inject git, the machine and the waits; null puts the real ones back. */
export const setWorldDeps = (d: WorldDeps | null): void => {
  deps = d ?? {};
};

const env = () => deps.env ?? process.env;
const gitOf = () => deps.git ?? defaultGit;
const exists = (p: string) => (deps.exists ?? existsSync)(p);
const RESERVE_MS = 30 * 60_000;
const RENEW_MS = 10 * 60_000;
const POLL_MS = 1_000;
// Past the copy's own answer wait: a first start may install dependencies (prueba.ts allows 10 minutes for it).
const INSTALL_MS = 11 * 60_000;

/** The change's branch, as the ticket knows it. */
const branchOf = (t: Task): string | null => t.branch?.trim() || t.workspace?.branch?.trim() || null;

/** The change's two versions: old, the commit it branched from (the merge base); new, the head of its branch. Null
 * when they cannot be read on this machine. */
export async function changeVersions(p: Project, t: Task): Promise<{ old: string; new: string } | null> {
  const branch = branchOf(t);
  if (!branch) return null;
  const repo = repoPathOf(p.slug, p.settings, env());
  if (!exists(repo)) return null;
  const refs = await changeRefs(gitOf(), repo, branch, startBranchOf(p.settings)).catch(() => null);
  return refs ? { old: refs.base, new: refs.ref } : null;
}

// ---- The machine's one world slot

type Slot = {
  slug: string;
  key: string;
  version: WorldVersion;
  lane: Lane;
  iniKey: string | null;
  copyId: string;
  startedByWorld: boolean;
  holder: string;
  db: Db;
  renew: NodeJS.Timeout | null;
};
let slot: Slot | null = null;
// The start copy as the owner had it before the world pinned it, per change: live at the head, kept or not.
const before = new Map<string, { keep: boolean }>();
let lock: Promise<unknown> = Promise.resolve();
const serial = <T>(fn: () => Promise<T>): Promise<T> => {
  const run = lock.then(fn);
  lock = run.catch(() => undefined);
  return run;
};
let listening = false;
let swept = false;

const holderOf = (slug: string, key: string) => `world:${slug}:${key}`;

async function writeReservation(db: Db, s: Slot): Promise<void> {
  const expiresAt = new Date(Date.now() + (deps.reserveMs ?? RESERVE_MS));
  await db.delete(runnerReservations).where(eq(runnerReservations.holder, s.holder));
  await db.insert(runnerReservations).values({ label: `Copia del mundo ${s.key}`, slots: 1, holder: s.holder, expiresAt });
  s.renew = setInterval(() => {
    void db
      .update(runnerReservations)
      .set({ expiresAt: new Date(Date.now() + (deps.reserveMs ?? RESERVE_MS)) })
      .where(eq(runnerReservations.holder, s.holder))
      .catch(() => undefined);
  }, deps.renewMs ?? RENEW_MS);
  s.renew.unref?.();
}

async function release(s: Slot): Promise<void> {
  if (s.renew) clearInterval(s.renew);
  s.renew = null;
  if (slot === s) slot = null;
  await s.db.delete(runnerReservations).where(eq(runnerReservations.holder, s.holder)).catch(() => undefined);
}

// A world copy that goes off for any reason (the idle sweep, the owner's Apagar, a failure, Plania stopping) gives the
// slot and its reservation back.
function listen(): void {
  if (listening) return;
  listening = true;
  onCopyStop((id) => {
    if (slot && slot.copyId === id) void release(slot);
  });
}

/** What the world holds now (tests and the screen). */
export const worldSlot = (): { project: string; key: string; version: WorldVersion; lane: Lane } | null => (slot ? { project: slot.slug, key: slot.key, version: slot.version, lane: slot.lane } : null);

/** Tests: forget the slot (its copies are gone with resetPrueba). */
export function resetWorld(): void {
  if (slot?.renew) clearInterval(slot.renew);
  slot = null;
  before.clear();
  swept = false;
}

async function minFreeMbOf(db: Db): Promise<number> {
  if (env().PLANIA_MIN_FREE_MB !== undefined) return Number(env().PLANIA_MIN_FREE_MB);
  const [row] = await db.select({ minFreeMb: runnerSettings.minFreeMb }).from(runnerSettings).limit(1);
  return row?.minFreeMb ?? 1500;
}

async function machineNow(db: Db): Promise<MachineFacts | null> {
  if (deps.machine) return deps.machine();
  return readMachine(worktreeRoot(env()), env(), await livePidsOn(db, workerId(env())));
}

const unavailable = (reason: string, extra: Record<string, unknown> = {}) => new ToolError("WORLD_UNAVAILABLE", { reason, ...extra });

const sameCommit = (a: string | null | undefined, b: string) => !!a && a.length >= 7 && (a.startsWith(b.slice(0, 7)) && b.startsWith(a.slice(0, 7)));

/** Where the change's new version runs: its initiative's copy when it builds on the initiative's integration branch,
 * else the delivery copy. */
async function newHome(db: Db, t: Task, branch: string): Promise<{ lane: Lane; iniKey: string | null }> {
  if (t.parentId) {
    const [parent] = await db.select({ key: tasks.key, branch: tasks.branch }).from(tasks).where(eq(tasks.id, t.parentId)).limit(1);
    if (parent?.branch && parent.branch.trim() === branch) return { lane: "iniciativa", iniKey: parent.key };
  }
  return { lane: "entrega", iniKey: null };
}

async function stopCopy(db: Db, slug: string, lane: Lane, iniKey: string | null): Promise<void> {
  if (lane === "sandbox") await apagar(db, slug);
  else if (lane === "entrega") await apagarEntrega(db, slug);
  else await apagarIni(db, slug, iniKey ?? "");
}

async function waitLive(db: Db, slug: string, lane: Lane, iniKey: string | null): Promise<CopyWorldInfo | null> {
  const budget = deps.waitMs ?? (await measuredWaits(db, slug)).ready_ms + INSTALL_MS;
  const until = Date.now() + budget;
  for (;;) {
    const info = copyWorldInfo(slug, lane, iniKey);
    if (!info || info.phase === "live" || info.phase === "failed") return info;
    if (Date.now() > until) return info;
    await new Promise((r) => setTimeout(r, deps.pollMs ?? POLL_MS));
  }
}

/** PLA-I84-3: the port of the change's new copy when it is live now: the delivery copy of this very ticket, else its
 * initiative's copy when it builds on the initiative's branch. Null when none is live; it starts nothing (the owner
 * opens the delivery's live copy first, as with «Ver en vivo»). */
export async function newCopyPort(db: Db, p: Pick<Project, "slug">, t: Task): Promise<number | null> {
  const e = entregaRead(p.slug);
  if (e && e.phase === "live" && e.port && e.key === t.key) return e.port;
  const branch = branchOf(t);
  if (!branch) return null;
  const home = await newHome(db, t, branch);
  if (home.lane !== "iniciativa") return null;
  const ini = copyWorldInfo(p.slug, "iniciativa", home.iniKey);
  return ini && ini.phase === "live" && ini.port ? ini.port : null;
}

export type OpenWorld = {
  key: string;
  version: WorldVersion;
  versions: { old: string; new: string };
  copy: { lane: Lane; url: string; worktree: string | null; commit: string | null; database: string | null };
  data: { database: string | null; real_data: boolean; people: number; env: Record<string, string> } | null;
  warnings: string[];
};

/** open_world: serve one version of the change on its copy, with its data. One at a time on the whole machine. */
export async function openWorld(db: Db, input: { project: string; key: string; version?: WorldVersion }): Promise<OpenWorld> {
  const version: WorldVersion = input.version ?? "new";
  if (version !== "old" && version !== "new") throw new ToolError("INVALID_FILTER", { field: "version", allowed: ["old", "new"] });
  const p = await findProject(db, input.project);
  if (!worldOn(p.settings)) throw new ToolError("WORLD_OFF", { project: p.slug });
  const t = await requireTask(db, p.id, input.key);
  const branch = branchOf(t);
  if (!branch) throw unavailable("no_branch", { hint: "the ticket has no branch yet; the world serves a change once it has one" });
  const capture = p.settings.capture;
  if (!capture) throw unavailable("no_capture", { hint: "the project has no settings.capture: Plania does not know how to start the app" });
  if (!exists(repoPathOf(p.slug, p.settings, env()))) throw unavailable("no_repo", { hint: "the product's repo is not on this machine" });
  const versions = await changeVersions(p, t);
  if (!versions) throw unavailable("versions_unknown", { hint: "the ticket's branch or the start branch could not be read on this machine" });
  const real = realDataOn(p.settings);
  const w = p.settings.world ?? {};
  const people = w.people ?? WORLD_PEOPLE_DEFAULT;
  const custom = !!w.template;
  const filled = fillTemplate(w.template ?? DEFAULT_TEMPLATE, w.seed ?? t.key, people);
  if (!filled.ok) throw unavailable("template_invalid", { hint: filled.error });
  const home = version === "old" ? { lane: "sandbox" as Lane, iniKey: null } : await newHome(db, t, branch);
  const commit = versions[version];

  return serial(async () => {
    listen();
    // One Plania server per Mac: a world reservation this process does not hold is left from an earlier server.
    if (!swept) {
      swept = true;
      await db.delete(runnerReservations).where(and(like(runnerReservations.holder, "world:%"), slot ? not(eq(runnerReservations.holder, slot.holder)) : undefined)).catch(() => undefined);
    }
    if (slot && (slot.slug !== p.slug || slot.key !== t.key)) throw unavailable("world_busy", { held_by: { project: slot.slug, key: slot.key }, hint: "one world copy runs on this machine at a time; try again when that change's checks end" });
    const warnings: string[] = [];
    let mine = slot && slot.version === version ? slot : null;
    if (slot && !mine) {
      // This change's other version holds the machine: it goes off first (old and new never run together).
      const other = slot;
      if (other.startedByWorld) await stopCopy(db, other.slug, other.lane, other.iniKey);
      await release(other);
    }
    if (!mine) {
      const facts = await machineNow(db);
      const minFreeMb = await minFreeMbOf(db);
      if (facts && !memoryRoom(facts, minFreeMb)) throw unavailable("machine_short", { free_mb: Math.round(facts.freeMb), min_free_mb: minFreeMb, hint: "the machine is short on memory; the copy starts once some frees up" });
      const pre = copyWorldInfo(p.slug, home.lane, home.iniKey);
      // The owner's start copy, live at its head, is turned on there again by close_world.
      if (version === "old" && pre && pre.phase === "live" && !pre.at && !pre.world && !before.has(`${p.slug}:${t.key}`)) before.set(`${p.slug}:${t.key}`, { keep: pre.keep });
      const world = { key: t.key, version };
      if (home.lane === "sandbox") await encender(db, p.slug, { at: commit, blank: !real, world, stills: false });
      else if (home.lane === "entrega") await encenderEntrega(db, p.slug, { key: t.key, branch, head: versions.new, blank: !real, world });
      else await encenderIni(db, p.slug, { key: home.iniKey!, branch, blank: !real, world });
      const now = copyWorldInfo(p.slug, home.lane, home.iniKey);
      if (!now) throw unavailable("copy_failed", { error: "the copy did not start" });
      mine = { slug: p.slug, key: t.key, version, lane: home.lane, iniKey: home.iniKey, copyId: now.id, startedByWorld: !pre || pre.startedAt !== now.startedAt, holder: holderOf(p.slug, t.key), db, renew: null };
      slot = mine;
      await writeReservation(db, mine);
    }
    const info = await waitLive(db, p.slug, home.lane, home.iniKey);
    const giveUp = async (detail: Record<string, unknown>) => {
      const s = slot === mine ? mine : null;
      if (s?.startedByWorld) await stopCopy(db, p.slug, home.lane, home.iniKey);
      if (s) await release(s);
      return unavailable("copy_failed", detail);
    };
    if (!info || info.phase !== "live") throw await giveUp({ error: info?.error ?? (info ? "the copy did not answer in time" : "the copy went off") });
    if (!sameCommit(info.commit, commit)) throw await giveUp({ error: "wrong_commit", expected: commit, running: info.commit });
    let data: OpenWorld["data"] = null;
    if (!capture.database) {
      warnings.push("the project has no database of its own for copies (settings.capture.database): the copy runs on the app's own database and no invented people are loaded");
    } else {
      if (!real) {
        const loaded = await cargarGente(p.slug, home.lane, filled.sql, { key: home.iniKey, bestEffort: version === "old" && custom });
        if (!loaded.ok) throw await giveUp({ error: loaded.error });
        if ("partial" in loaded && loaded.partial) warnings.push(`some invented people did not fit this version's tables: ${loaded.partial}`);
      }
      data = { database: info.database, real_data: real, people: real ? 0 : people, env: info.dbEnv ?? {} };
    }
    if (home.lane === "iniciativa" && !real) warnings.push("the initiative's copy keeps what was tried in it between starts; the invented people were added to it");
    return {
      key: t.key,
      version,
      versions,
      copy: { lane: home.lane, url: `http://127.0.0.1:${info.port}`, worktree: info.worktree, commit: info.commit, database: info.database },
      data,
      warnings,
    };
  });
}

/** close_world: the change's world copy goes off (when the world started it) and the machine's slot is free again.
 * Worktrees and databases stay: they belong to the copy system, which rebuilds them on its next start. */
export async function closeWorld(db: Db, input: { project: string; key: string }): Promise<{ key: string; removed: string[] }> {
  const p = await findProject(db, input.project);
  if (!worldOn(p.settings)) throw new ToolError("WORLD_OFF", { project: p.slug });
  const t = await requireTask(db, p.id, input.key);
  return serial(async () => {
    const removed: string[] = [];
    const s = slot;
    if (s && s.slug === p.slug && s.key === t.key) {
      if (s.startedByWorld) {
        await stopCopy(db, s.slug, s.lane, s.iniKey);
        removed.push(s.copyId);
      }
      await release(s);
    }
    // The owner's start copy was live at its head before the world pinned it: on again, there.
    const was = before.get(`${p.slug}:${t.key}`);
    if (was) {
      before.delete(`${p.slug}:${t.key}`);
      const r = await encender(db, p.slug).catch(() => null);
      if (r && was.keep) setKeep(p.slug, "sandbox", null, true);
    }
    return { key: t.key, removed };
  });
}
