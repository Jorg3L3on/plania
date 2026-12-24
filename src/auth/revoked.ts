// PLA-394: sessions that ended before their 30 days. There is no table of sessions: this is the short list of the ones
// that no longer count, in machine_state (key "sessions", no migration), read into memory at start like the language.
//   from    a session made at this moment or before is over (he signed out everywhere)
//   ended   ids he signed out of one by one, each kept until it would have ended anyway
import { eq } from "drizzle-orm";
import { machineState } from "../db/schema.js";
import type { Q } from "../mcp/tx.js";

const KEY = "sessions";
const KEEP_MS = 30 * 86_400_000;
type Revoked = { from: number; ended: Record<string, number> };
let now: Revoked = { from: 0, ended: {} };

export const isRevoked = (s: { issued: number; id: string }): boolean => s.issued <= now.from || Object.hasOwn(now.ended, s.id);

/** Reads the list into memory. The server calls it at start (through loadInstallState). */
export async function loadRevoked(db: Q): Promise<void> {
  const [row] = await db.select({ value: machineState.value }).from(machineState).where(eq(machineState.key, KEY)).limit(1);
  const v = row?.value as Partial<Revoked> | undefined;
  now = { from: Number(v?.from) || 0, ended: { ...v?.ended } };
}

// In memory first: it is over at once, even if the database does not answer.
async function save(db: Q, next: Revoked): Promise<void> {
  now = next;
  const updatedAt = new Date();
  // oxlint-disable-next-line plania/write-through-writetx -- no task or project changes: a machine setting, like the language
  await db.insert(machineState).values({ key: KEY, value: next, updatedAt }).onConflictDoUpdate({ target: machineState.key, set: { value: next, updatedAt } });
}
export const endOne = (db: Q, s: { issued: number; id: string }, at = Date.now()): Promise<void> =>
  save(db, { from: now.from, ended: { ...Object.fromEntries(Object.entries(now.ended).filter(([, issued]) => issued + KEEP_MS > at && issued > now.from)), [s.id]: s.issued } });
export const endAll = (db: Q, at = Date.now()): Promise<void> => save(db, { from: at, ended: {} });
