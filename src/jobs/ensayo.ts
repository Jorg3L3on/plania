// PLA-I125-2: the camera's rehearsal, once a night. It runs test/ensayo/ensayo.ts as a program of its own (a small app
// with one page per kind of photo that has gone wrong, in a real browser) and keeps the result in machine_state (key
// "camera_rehearsal"), where the Brief reads it (src/brief/facts.ts): a case that fails is a camera that broke, found
// before a photo misleads anyone. It opens no project, no copy and no database. A release package has no test/ folder,
// so there it does nothing.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { machineState } from "../db/schema.js";
import { killTree } from "../lib/proc-tree.js";
import { supported } from "../lib/system-support.js";
import { screenTz } from "../locale.js";
import type { Q } from "../mcp/tx.js";
import { serverRoot } from "../self/plania-self.js";
import { localParts } from "./backup.js";
import type { Job } from "./index.js";

const KEY = "camera_rehearsal";
// Before the check-ups (02:00) and the backup (03:00), so nothing else has a browser open.
const AFTER_HOUR = 1;
const LIMIT_MS = 5 * 60_000;
const GRACE_MS = 10_000;
const SCRIPT = path.join("test", "ensayo", "ensayo.ts");

export type RehearsalCase = { key: string; name: string; ok: boolean; ms: number; reason: string | null; detail: string | null };
/** The last night's rehearsal. error: it did not run to the end, so nothing is known about the camera. */
export type Rehearsal = { at: string; day: string; ok: boolean; cases: RehearsalCase[]; error: string | null };

export async function lastRehearsal(db: Q): Promise<Rehearsal | null> {
  const [row] = await db.select({ value: machineState.value }).from(machineState).where(eq(machineState.key, KEY)).limit(1);
  return (row?.value as Rehearsal | undefined) ?? null;
}

/** Runs the program and returns what it printed. It gets no secret: only where its tools and its browser are. */
function runScript(root: string): Promise<string> {
  const env = Object.fromEntries(["PATH", "HOME", "TMPDIR", "TEMP", "LANG", "SystemRoot", "LOCALAPPDATA", "USERPROFILE", "ProgramFiles", "ProgramFiles(x86)", "XDG_CACHE_HOME", "PLANIA_CHROME_PATH", "PLAYWRIGHT_BROWSERS_PATH"].flatMap((k) => (process.env[k] ? [[k, process.env[k]]] : [])));
  return runProgram(["--import", "tsx", path.join(root, SCRIPT), "--json"], { cwd: root, env: env as NodeJS.ProcessEnv, limitMs: LIMIT_MS, graceMs: GRACE_MS });
}

/** Runs a Node program and returns what it printed. At the limit it is asked to stop, and takes its browsers down with it
 *  (test/ensayo/ensayo.ts); one that does not is killed with everything it started, so this always ends (PLA-I125-7). */
export function runProgram(args: string[], o: { cwd: string; env: NodeJS.ProcessEnv; limitMs: number; graceMs: number }): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: o.cwd, env: o.env, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32", windowsHide: true });
    const stop = (signal: NodeJS.Signals) => child.pid && killTree(child.pid, signal);
    const withUs = () => stop("SIGKILL");
    process.once("exit", withUs);
    let late = false;
    let grace: NodeJS.Timeout | undefined;
    const limit = setTimeout(() => {
      late = true;
      stop("SIGTERM");
      grace = setTimeout(() => {
        stop("SIGKILL");
        end(() => reject(new Error(tooLong)));
      }, o.graceMs);
    }, o.limitMs);
    const tooLong = `stopped after ${Math.round(o.limitMs / 1000)} s`;
    const end = (f: () => void) => {
      clearTimeout(limit);
      clearTimeout(grace);
      process.off("exit", withUs);
      f();
    };
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += String(d)));
    child.stderr.on("data", (d) => (err = (err + String(d)).slice(-2_000)));
    child.on("error", (e) => end(() => reject(e)));
    // Exit 1 is a case that failed: its result is still on stdout.
    child.on("close", (code, signal) => {
      // What it left running goes too.
      if (late) stop("SIGKILL");
      end(() => (!late && (code === 0 || code === 1) && out.trim() ? resolve(out) : reject(new Error(late ? tooLong : signal ? `stopped by ${signal}` : (err.trim().split("\n").pop() ?? "") || `exit ${code}`))));
    });
  });
}

export type RehearsalDeps = { run?: (root: string) => Promise<string>; root?: string; exists?: (p: string) => boolean; tz?: string };

export async function runRehearsal(db: Db, now: Date, deps: RehearsalDeps = {}): Promise<Record<string, number>> {
  const root = deps.root ?? serverRoot();
  const { day, hour } = localParts(now, deps.tz ?? screenTz());
  if (hour < AFTER_HOUR || !supported("stills") || !(deps.exists ?? existsSync)(path.join(root, SCRIPT))) return {};
  if ((await lastRehearsal(db))?.day === day) return {};
  let value: Rehearsal;
  try {
    const cases = JSON.parse(await (deps.run ?? runScript)(root)) as RehearsalCase[];
    if (!Array.isArray(cases) || !cases.length) throw new Error("no cases in the result");
    value = { at: now.toISOString(), day, ok: cases.every((c) => c.ok), cases, error: null };
  } catch (e) {
    value = { at: now.toISOString(), day, ok: false, cases: [], error: (e instanceof Error ? e.message : String(e)).slice(0, 300) };
  }
  // oxlint-disable-next-line plania/write-through-writetx -- the machine's own state, like the backup's: no task, no event
  await db.insert(machineState).values({ key: KEY, value }).onConflictDoUpdate({ target: machineState.key, set: { value, updatedAt: now } });
  return { rehearsed: value.cases.length, failed: value.error ? 1 : value.cases.filter((c) => !c.ok).length };
}

export const ensayoJob: Job = { name: "ensayo", intervalMs: 10 * 60_000, runOnce: (db, now) => runRehearsal(db, now) };
