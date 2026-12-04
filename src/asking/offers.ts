// PLA-I86-10 (fork PLA-I3-15): the offer of a lighter level. Read only: an offer is data on the owner's screen, never a
// change. A level changes only when the owner switches it there (PUT /api/projects/:slug/asking/:kind, cookie only):
// not with time, not from an agent, not from a tool, and not from this module, which writes nothing.
//
// A kind is offered the next lighter level (nextLighter) once OFFER_AFTER of its deliveries in a row were accepted by
// the owner on the screen (change.accepted with by "screen") without his asking for changes on them, counted from the
// later of the kind's last send-back (an owner_changes note on a ticket of that kind) and its last level switch. A
// send-back of the kind therefore withdraws the offer and counts from zero. The fixed kinds are never offered.
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { events, tasks, type Project } from "../db/schema.js";
import { readDomainEvents } from "../store/domain-events.js";
import { worldOn } from "../world/settings.js";
import { classifyTask } from "./facts.js";
import type { Classification } from "./kinds.js";
import { OFFER_AFTER, WORK_KINDS, isFixed, nextLighter, storedLevel, type AskLevel, type AskingSettings, type WorkKind } from "./levels.js";

export type KindOffer = { kind: WorkKind; streak: number; needed: number; offer: AskLevel | null };

export type OfferFacts = { accepted: { key: string; at: Date }[]; sentBack: { key: string; at: Date }[]; switched: Map<WorkKind, Date>; kindOf: Map<string, Classification> };

/** The owner's send-backs: the notes Aceptar's «cambios» writes with owner_changes (src/api/thread-actions.ts). */
export async function sendBacks(db: Db, projectId: string): Promise<{ key: string; at: Date }[]> {
  const notes = await db.select({ taskKey: events.taskKey, payload: events.payload, createdAt: events.createdAt }).from(events).where(and(eq(events.projectId, projectId), eq(events.type, "note")));
  return notes.filter((e) => e.taskKey && typeof e.payload.owner_changes === "string").map((e) => ({ key: e.taskKey!, at: e.createdAt }));
}

/** When each kind's stored level last changed, from project.updated's settings before and after. */
export async function levelSwitches(db: Db, projectId: string): Promise<Map<WorkKind, Date>> {
  const out = new Map<WorkKind, Date>();
  const rows = await db
    .select({ payload: events.payload, createdAt: events.createdAt })
    .from(events)
    .where(and(eq(events.projectId, projectId), eq(events.type, "project.updated")))
    .orderBy(asc(events.id));
  for (const e of rows) {
    const s = (e.payload.changes as { settings?: [unknown, unknown] } | undefined)?.settings;
    if (!s) continue;
    const [before, after] = s as [{ asking?: AskingSettings } | null, { asking?: AskingSettings } | null];
    for (const k of WORK_KINDS) if (storedLevel(before, k) !== storedLevel(after, k)) out.set(k, e.createdAt);
  }
  return out;
}

async function factsOf(db: Db, p: Project): Promise<OfferFacts> {
  const accepted = (await readDomainEvents(db, { projectId: p.id, types: ["change.accepted"] }))
    .filter((e) => e.taskKey && e.payload.by === "screen")
    .map((e) => ({ key: e.taskKey!, at: e.at }));
  const sentBack = await sendBacks(db, p.id);
  const switched = await levelSwitches(db, p.id);
  const kindOf = new Map<string, Classification>();
  const keys = [...new Set([...accepted, ...sentBack].map((x) => x.key))];
  const rows = keys.length ? await db.select().from(tasks).where(and(eq(tasks.projectId, p.id), inArray(tasks.key, keys))) : [];
  for (const t of rows) kindOf.set(t.key, await classifyTask(db, p, t));
  return { accepted, sentBack, switched, kindOf };
}

/** Pure: the streak and the offer of each kind from the facts. */
export function offersFrom(f: OfferFacts, settings: Project["settings"], world: boolean): KindOffer[] {
  const sentKeys = new Set(f.sentBack.map((x) => x.key));
  return WORK_KINDS.map((kind) => {
    if (isFixed(kind)) return { kind, streak: 0, needed: OFFER_AFTER, offer: null };
    const lastSent = Math.max(0, ...f.sentBack.filter((x) => f.kindOf.get(x.key)?.kind === kind).map((x) => x.at.getTime()));
    const start = Math.max(lastSent, f.switched.get(kind)?.getTime() ?? 0);
    const clean = new Set(f.accepted.filter((a) => a.at.getTime() > start && !sentKeys.has(a.key) && f.kindOf.get(a.key)?.kind === kind).map((a) => a.key));
    const streak = clean.size;
    const to = nextLighter(storedLevel(settings, kind), world);
    return { kind, streak, needed: OFFER_AFTER, offer: streak >= OFFER_AFTER ? to : null };
  });
}

export async function offersOf(db: Db, p: Project): Promise<KindOffer[]> {
  return offersFrom(await factsOf(db, p), p.settings, worldOn(p.settings));
}
