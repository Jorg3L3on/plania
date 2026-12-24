// PLA-I125-6: which proof the owner's final review stands on, best first: the live app, photos of the final version,
// photos taken while it was being built (each with its moment), or none. The card always says which one it shows, and
// what is missing says why and whose turn it is. Only the one reader (src/captures/proof.ts) calls this; its words are in
// ui/src/lib/escalera.ts.
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { captureRooms, events, projects, tasks } from "../db/schema.js";
import { supported } from "../lib/system-support.js";
import type { Q } from "../mcp/tx.js";
import { CLOSE_EV } from "../runner/close-ready.js";
import { ownerOf, type FailureOwner, type FailureReason } from "./reasons.js";
import type { Verdict } from "./veredicto/tipos.js";
import { sameCommit } from "./version.js";

/** not_yet: Plania has not finished testing this version. no_settings: nobody said how the app starts. no_system: this
 *  machine cannot take photos. busy: Plania is using the copy right now. The rest are failures, from the closed list. */
export type ProofReason = FailureReason | "not_yet" | "no_settings" | "no_system" | "busy";
export type ProofOwner = FailureOwner | "plania";
export type Why = { reason: ProofReason; owner: ProofOwner };
export type Rung = "live" | "final" | "work" | "none";
export type Escalera = {
  /** The best proof there is. */
  rung: Rung;
  /** What the card's photos are of. */
  photos: Exclude<Rung, "live">;
  /** Why the live app cannot be offered; null when it can. */
  live: Why | null;
  /** Why the photos are not of the final version; null when they are. */
  why: Why | null;
};

/** The live app's last state for this version, when something about it is known (src/captures/sala-viva.ts). */
export type SalaState = { phase: string; reason: FailureReason | null; stopped: string | null; commit: string | null };
let salaOf: (initiativeId: string) => SalaState | null = () => null;
/** The live app says how it is; it reads this file's callers, so it registers itself instead of being imported. */
export function knowSala(read: typeof salaOf): void {
  salaOf = read;
}

const why = (reason: ProofReason): Why => ({ reason, owner: reason === "not_yet" || reason === "busy" ? "plania" : reason === "no_settings" || reason === "no_system" ? "setup" : ownerOf(reason) });

export async function escaleraOf(db: Q, initiativeId: string, commit: string | null, verdict: Verdict | null, photos: Escalera["photos"]): Promise<Escalera> {
  const [p] = await db.select({ capture: sql<boolean>`${projects.settings} -> 'capture' is not null` }).from(projects).innerJoin(tasks, eq(tasks.projectId, projects.id)).where(eq(tasks.id, initiativeId)).limit(1);
  const cannot = !p?.capture ? why("no_settings") : !supported("stills") ? why("no_system") : !commit ? why("not_yet") : null;
  const rooms = commit ? await db.select({ commit: captureRooms.commit, state: captureRooms.state, reason: captureRooms.reason }).from(captureRooms).where(eq(captureRooms.taskId, initiativeId)).orderBy(desc(captureRooms.createdAt)).limit(10) : [];
  const room = rooms.find((r) => sameCommit(r.commit, commit));
  const broken = room?.state === "failed" && room.reason ? why(room.reason) : null;

  const s = salaOf(initiativeId);
  const now = s && sameCommit(s.commit, commit) ? s : null;
  const live = cannot ?? (now?.phase === "failed" && now.reason ? why(now.reason) : now?.phase === "stopped" && now.stopped === "needed" ? why("busy") : now?.phase === "running" ? null : broken);

  const tested = photos === "final" && !!verdict && !verdict.error;
  return { rung: live ? photos : "live", photos, live, why: tested || photos === "final" ? null : (cannot ?? broken ?? (await closeWhy(db, initiativeId, commit, verdict)) ?? why("not_yet")) };
}

/** Why this version has no photos, from its test or from a close that gave up on it. */
async function closeWhy(db: Q, initiativeId: string, commit: string | null, verdict: Verdict | null): Promise<Why | null> {
  // A verdict stored before it named its reason: the machine's, which is where a round without one stops.
  if (verdict?.error) return why(verdict.reason ?? "setup_failed");
  const rows = await db
    .select({ type: events.type, payload: events.payload })
    .from(events)
    .where(and(eq(events.taskId, initiativeId), inArray(events.type, [CLOSE_EV.started, CLOSE_EV.error])))
    .orderBy(desc(events.id))
    .limit(1);
  const last = rows[0];
  return last?.type === CLOSE_EV.error && sameCommit((last.payload as { commit?: string }).commit, commit) ? why("setup_failed") : null;
}
