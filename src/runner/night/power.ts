// PLA-I86-4 (El turno de noche on the MacBook, 00-macbook M6): the Mac's power and sleep, as the night shift needs them.
//   readPower   `pmset -g ps` (read-only): AC, battery, or unknown. Unknown counts as not on power: nothing starts.
//   lastSleep   `sysctl -n kern.sleeptime kern.waketime`: when the Mac last slept and woke, or null.
//   holdAwake   one `caffeinate -i -s -w <plania pid>` while a mission works; releaseAwake ends it. -w ends it if
//               Plania dies, so a crash never leaves the Mac awake; -s only holds on AC; -i stops idle sleep. A closed
//               lid with no external display still sleeps the MacBook: that is why the screen says to keep it open.
// Every outside call is injected (setPowerDeps), so tests never run pmset, sysctl or caffeinate.
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { sql } from "drizzle-orm";
import type { Q } from "../../mcp/tx.js";
import { machineState } from "../../db/schema.js";

export type Power = "ac" | "battery" | "unknown";
export type Exec = (cmd: string, args: string[]) => Promise<string>;
export type Spawn = (cmd: string, args: string[]) => Pick<ChildProcess, "pid" | "kill"> & { exited?: () => boolean };
export type PowerDeps = { exec?: Exec; spawn?: Spawn; pid?: number };

const realExec: Exec = (cmd, args) =>
  new Promise((resolve, reject) => execFile(cmd, args, { timeout: 5_000 }, (e, out) => (e ? reject(e) : resolve(String(out)))));
const realSpawn: Spawn = (cmd, args) => {
  const child = spawn(cmd, args, { stdio: "ignore", detached: false });
  child.on("error", () => undefined);
  return Object.assign(child, { exited: () => child.exitCode !== null || child.signalCode !== null });
};

let deps: PowerDeps = {};
/** Tests replace pmset/sysctl (exec), caffeinate (spawn) and the pid; null puts the real ones back. */
export const setPowerDeps = (d: PowerDeps | null): void => {
  deps = d ?? {};
};
const exec = (): Exec => deps.exec ?? realExec;

/** Pure: the power source from `pmset -g ps` output. Anything else is unknown. */
export function parsePower(out: string): Power {
  const first = out.split("\n")[0] ?? "";
  if (/'AC Power'/.test(first)) return "ac";
  if (/'Battery Power'/.test(first)) return "battery";
  return "unknown";
}

export async function readPower(): Promise<Power> {
  try {
    return parsePower(await exec()("pmset", ["-g", "ps"]));
  } catch {
    return "unknown";
  }
}

/** Pure: `{ sec = 1764820800, usec = 0 } Thu Dec  4 ...` lines, sleep then wake; null when either is unreadable. */
export function parseSleep(out: string): { slept: Date; woke: Date } | null {
  // \b: "usec = …" is not a second; without it the wake time read the sleep's microseconds.
  const secs = [...out.matchAll(/\bsec\s*=\s*(\d+)/g)].map((m) => Number(m[1]));
  if (secs.length < 2 || !secs[0] || !secs[1]) return null;
  return { slept: new Date(secs[0] * 1000), woke: new Date(secs[1] * 1000) };
}

export async function lastSleep(): Promise<{ slept: Date; woke: Date } | null> {
  try {
    return parseSleep(await exec()("sysctl", ["-n", "kern.sleeptime", "kern.waketime"]));
  } catch {
    return null;
  }
}

// ---- The power assertion. One child per Plania process, kept in memory; its pid is written to machine_state
// night.awake so the screen and the audit can see it.

let child: ReturnType<Spawn> | null = null;
const alive = (c: ReturnType<Spawn> | null) => !!c && !(c.exited?.() ?? false);

export const awakeHeld = (): boolean => alive(child);

const AWAKE_KEY = "night.awake";
async function record(db: Q | null, value: Record<string, unknown>): Promise<void> {
  if (!db) return;
  await db
    .insert(machineState)
    .values({ key: AWAKE_KEY, value })
    .onConflictDoUpdate({ target: machineState.key, set: { value, updatedAt: sql`now()` } });
}

/** Holds the Mac awake while a mission works: spawns caffeinate once; a second call with a live child spawns nothing. */
export async function holdAwake(db: Q | null, now = new Date()): Promise<boolean> {
  if (alive(child)) return false;
  const pid = deps.pid ?? process.pid;
  child = (deps.spawn ?? realSpawn)("caffeinate", ["-i", "-s", "-w", String(pid)]);
  await record(db, { pid: child.pid ?? null, since: now.toISOString() });
  return true;
}

/** Lets the Mac sleep again. Safe to call with nothing held. */
export async function releaseAwake(db: Q | null): Promise<boolean> {
  const c = child;
  child = null;
  if (!c) return false;
  if (alive(c)) c.kill("SIGTERM");
  await record(db, { pid: null, since: null });
  return true;
}
