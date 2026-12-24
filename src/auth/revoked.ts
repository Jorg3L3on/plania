// PLA-394: sessions that ended before their 30 days. There is no table of sessions: this is the short list of the ones
// that no longer count, in machine_state (key "sessions", no migration), read into memory at start.
//   from    a session made at this moment or before is over (he signed out everywhere)
//   ended   ids he signed out of one by one, each kept until it would have ended anyway
// PLA-399: until it is read, nobody is in: the server listens only after it (scripts/dev.ts). An end the database does not
// take is over at once all the same, is kept in a file beside the server's own, and is written when the database answers.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { machineState } from "../db/schema.js";
import type { Q } from "../mcp/tx.js";
import { lastGoodFile } from "../ops/last-good.js";

const KEY = "sessions";
const KEEP_MS = 30 * 86_400_000;
const RETRY_MS = 5_000;
type Revoked = { from: number; ended: Record<string, number> };
let now: Revoked | null = null;
let again: NodeJS.Timeout | null = null;
let writing: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();

export const isRevoked = (s: { issued: number; id: string }): boolean => !now || s.issued <= now.from || Object.hasOwn(now.ended, s.id);

/** Called each time a session ends: what it left open closes (the live stream). */
export function onSessionEnd(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Where an end waits for the database. One per database: a dev server beside the service has its own. */
export const pendingFile = (env: NodeJS.ProcessEnv = process.env): string =>
  path.join(path.dirname(lastGoodFile(env)), `sessions-ended-${createHash("sha256").update(env.DATABASE_URL ?? "").digest("hex").slice(0, 12)}.json`);

const shaped = (v: Partial<Revoked> | null | undefined): Revoked => ({ from: Number(v?.from) || 0, ended: { ...v?.ended } });
const joined = (a: Revoked, b: Revoked): Revoked => ({ from: Math.max(a.from, b.from), ended: { ...a.ended, ...b.ended } });
function pending(): Revoked | null {
  let text: string;
  try {
    text = readFileSync(pendingFile(), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
  return shaped(JSON.parse(text) as Partial<Revoked>);
}

/** Reads the list into memory. Throws when it cannot, and then nobody is in. */
export async function loadRevoked(db: Q): Promise<void> {
  const [row] = await db.select({ value: machineState.value }).from(machineState).where(eq(machineState.key, KEY)).limit(1);
  const waiting = pending();
  now = [shaped(row?.value as Partial<Revoked>), ...(waiting ? [waiting] : []), ...(now ? [now] : [])].reduce(joined);
  if (waiting) await write(db);
}

/** Writes what memory holds, one at a time: two that end together never undo each other. */
function write(db: Q): Promise<void> {
  const one = writing.then(async () => {
    if (!now) return;
    const value = now;
    try {
      const updatedAt = new Date();
      // oxlint-disable-next-line plania/write-through-writetx -- no task or project changes: a machine setting, like the language
      await db.insert(machineState).values({ key: KEY, value, updatedAt }).onConflictDoUpdate({ target: machineState.key, set: { value, updatedAt } });
      rmSync(pendingFile(), { force: true });
    } catch (e) {
      console.error(`[sessions] the end of a session is not in the database yet: ${e instanceof Error ? e.message : String(e)}`);
      if (again) clearTimeout(again);
      again = setTimeout(() => void write(db).catch(() => undefined), RETRY_MS);
      again.unref();
      mkdirSync(path.dirname(pendingFile()), { recursive: true });
      writeFileSync(pendingFile(), JSON.stringify(value), { mode: 0o600 });
    }
  });
  writing = one.catch(() => undefined);
  return one;
}

// In memory first: it is over at once, even if the database does not answer.
function end(db: Q, next: Revoked): Promise<void> {
  now = next;
  for (const fn of listeners) fn();
  return write(db);
}
export function endOne(db: Q, s: { issued: number; id: string }, at = Date.now()): Promise<void> {
  const { from, ended } = now ?? shaped(null);
  return end(db, { from, ended: { ...Object.fromEntries(Object.entries(ended).filter(([, issued]) => issued + KEEP_MS > at && issued > from)), [s.id]: s.issued } });
}
export const endAll = (db: Q, at = Date.now()): Promise<void> => end(db, { from: at, ended: {} });

/** Tests only: as a server that has just started. @internal */
export function forgetRevoked(): void {
  now = null;
  if (again) clearTimeout(again);
  again = null;
}
/** Tests only: as a server that read an empty list. @internal */
export function noneRevoked(): void {
  now = shaped(null);
}
