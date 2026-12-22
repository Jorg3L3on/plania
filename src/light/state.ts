// Plania Light: what light-sync remembers, in machine_state (no migration). Three rows:
//   light.sync   the last attempt, the last send that Light accepted, how many projects went out, the last error and,
//                when the fail-closed check stopped a send, which fields (never the values). Plomería and the limits
//                page read it.
//   light.ideas  the ideas the owner left on Light, by Light's id: each one is a card in Te toca («Llegó de Plania
//                Light») until he taps «Darle forma» (accepted, with the new idea's key) or «Descartar» (discarded).
//                `reported` is what Light has been told; a status Light has not been told yet goes out in idea_updates.
//   light.answers  PLA-I122: the owner's answers and comments from Light, by Light's id (src/light/answers.ts).
// machine_state is the machine's plumbing, not the plan: these rows are written in a transaction of their own, with the
// row locked, and no event (an event would wake light-sync itself).
import { eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { machineState } from "../db/schema.js";
import type { AnswerRefusal } from "./answers.js";
import type { PendingAnswer } from "../lib/light-contract.js";

export const SYNC_KEY = "light.sync";
export const IDEAS_KEY = "light.ideas";
export const ANSWERS_KEY = "light.answers";

export type LightSyncState = {
  last_attempt_at: string | null;
  /** The last send Light answered with ok. */
  last_ok_at: string | null;
  /** How many projects went out in that send. */
  projects: number;
  heartbeat: boolean;
  /** Why the last attempt did not go through (a code and a few words), null when it did. */
  error: string | null;
  /** When the fail-closed check stopped the last attempt: the fields and rules, never the values. */
  blocked: { field: string; rule: string }[];
};

export const EMPTY_SYNC: LightSyncState = { last_attempt_at: null, last_ok_at: null, projects: 0, heartbeat: false, error: null, blocked: [] };

export type LightIdeaStatus = "pending" | "accepted" | "discarded";
export type LightIdea = {
  id: string;
  project_slug: string;
  text: string;
  source: "screen" | "mcp";
  created_at: string;
  received_at: string;
  status: LightIdeaStatus;
  plania_key: string | null;
  decided_at: string | null;
  /** What Light has been told: received, then accepted or discarded. */
  reported: "received" | LightIdeaStatus | null;
};
export type LightIdeas = Record<string, LightIdea>;

async function read<T>(db: Db, key: string): Promise<T | null> {
  const [row] = await db.select({ value: machineState.value }).from(machineState).where(eq(machineState.key, key)).limit(1);
  return (row?.value as T | undefined) ?? null;
}

/** Reads the row under a lock, lets `change` produce the next value, and writes it, in one transaction. */
async function update<T>(db: Db, key: string, empty: T, change: (current: T) => T): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`insert into machine_state (key, value) values (${key}, ${JSON.stringify(empty)}::jsonb) on conflict (key) do nothing`);
    const [row] = await tx.execute<{ value: T }>(sql`select value from machine_state where key = ${key} for update`).then((r) => r.rows);
    const next = change((row?.value as T | undefined) ?? empty);
    await tx.execute(sql`update machine_state set value = ${JSON.stringify(next)}::jsonb, updated_at = now() where key = ${key}`);
    return next;
  });
}

export const readSync = async (db: Db): Promise<LightSyncState> => ({ ...EMPTY_SYNC, ...(await read<LightSyncState>(db, SYNC_KEY)) });
export const writeSync = (db: Db, change: Partial<LightSyncState>): Promise<LightSyncState> => update(db, SYNC_KEY, EMPTY_SYNC, (s) => ({ ...EMPTY_SYNC, ...s, ...change }));

export const readIdeas = async (db: Db): Promise<LightIdeas> => (await read<LightIdeas>(db, IDEAS_KEY)) ?? {};
export const updateIdeas = (db: Db, change: (ideas: LightIdeas) => LightIdeas): Promise<LightIdeas> => update<LightIdeas>(db, IDEAS_KEY, {}, change);

/** The keys of Plania ideas that came from Light (accepted ones), for `from_light` in the snapshot. */
export const lightKeys = (ideas: LightIdeas): Set<string> => new Set(Object.values(ideas).flatMap((i) => (i.status === "accepted" && i.plania_key ? [i.plania_key] : [])));

/** Discarded ideas Light already knows about are forgotten after this long; accepted ones stay (from_light). */
export const FORGET_DISCARDED_MS = 30 * 24 * 3_600_000;

export type LightAnswer = {
  id: string;
  answer: PendingAnswer;
  received_at: string;
  status: "received" | "applying" | "applied" | "refused";
  reason: AnswerRefusal | null;
  decided_at: string | null;
  /** What Light has been told. */
  reported: "received" | "applied" | "refused" | null;
};
export type LightAnswers = Record<string, LightAnswer>;

export const readAnswers = async (db: Db): Promise<LightAnswers> => (await read<LightAnswers>(db, ANSWERS_KEY)) ?? {};
export const updateAnswers = (db: Db, change: (answers: LightAnswers) => LightAnswers): Promise<LightAnswers> => update<LightAnswers>(db, ANSWERS_KEY, {}, change);

/** Ended answers Light already knows about are forgotten after this long. */
export const FORGET_ANSWERS_MS = 30 * 24 * 3_600_000;
