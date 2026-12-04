// PLA-I83-4 (fork PLA-I3-3): domain events, the one list of facts Plania 2's loop reads, and how they are written and
// read.
//
// A domain event is a row of domain_events (src/db/schema.ts, migration 0080). It is inserted in the same Postgres
// transaction as the rows it explains, so both commit or neither does.
//
// Two ways in:
//   - the row triggers in drizzle/migrations/0080_domain_events.sql, for facts a row change already says (a run's
//     started_at was set, a ticket moved to In review). They fire for every writer of agent_runs and tasks, in or out
//     of writeTx, so no writer has to remember. They are invisible from src/: the migration is their only home;
//   - emitDomainEvent(tx, ...) inside a write, for a fact only the writer knows (the owner's Aceptar).
// The types with no writer yet (change.approved, run.wanted, scenario.*) are in the list so readers can be written
// against it; nothing emits them until the step that owns them does.
//
// Readers: readDomainEventsSince for anything that resumes from a cursor (it stops at the safe horizon), and
// readDomainEvents only for reads by type or project.
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { domainEvents, type DomainEventRow } from "../db/schema.js";
import type { Q } from "../mcp/tx.js";

export const DOMAIN_EVENT_TYPES = [
  // The owner approved a change to be built (a plan, a request). No writer yet.
  "change.approved",
  // Something decided an agent run should exist. No writer yet: the loop's step.
  "run.wanted",
  // A run was started: its started_at was set. payload {role, agent_id, trigger}.
  "run.started",
  // A run that existed ended (ok, fail, skipped, stopped). payload {status, started, stop_reason}.
  "run.ended",
  // A hidden scenario passed or failed against a change. No writer yet.
  "scenario.passed",
  "scenario.failed",
  // A ticket moved to In review: its work was delivered. payload {from, pr_url, branch}.
  "change.delivered",
  // The owner's Aceptar (or the automatic accept) merged a delivery. payload {by, pr, url, merge_sha}.
  "change.accepted",
  // A ticket moved to Merged: its change landed on the project's start branch. payload {from, pr_url}.
  "change.landed",
] as const;
export type DomainEventType = (typeof DOMAIN_EVENT_TYPES)[number];

export type DomainEvent = {
  type: DomainEventType;
  // The project the fact belongs to; null for one that belongs to none.
  projectId: string | null;
  taskKey?: string | null;
  runId?: string | null;
  payload?: Record<string, unknown>;
};

export async function emitDomainEvent(tx: Q, event: DomainEvent): Promise<DomainEventRow> {
  if (!(DOMAIN_EVENT_TYPES as readonly string[]).includes(event.type)) throw new Error(`store: unknown domain event ${event.type}`);
  const [row] = await tx
    .insert(domainEvents)
    .values({ projectId: event.projectId, type: event.type, taskKey: event.taskKey ?? null, runId: event.runId ?? null, payload: event.payload ?? {} })
    .returning();
  return row!;
}

/**
 * Events by seq, oldest first, filtered by type or project. **Not safe as a resume cursor**: seq comes from an
 * identity, handed out in statement order, not commit order, and the triggers write from transactions that do not
 * take writeTx's lock, so a lower seq can commit after a higher one was read. Anything that resumes uses
 * readDomainEventsSince.
 */
export async function readDomainEvents(q: Q, opts: { after?: number; projectId?: string; types?: DomainEventType[]; limit?: number } = {}): Promise<DomainEventRow[]> {
  const query = q
    .select()
    .from(domainEvents)
    .where(
      and(
        opts.after !== undefined ? gt(domainEvents.seq, opts.after) : undefined,
        opts.projectId ? eq(domainEvents.projectId, opts.projectId) : undefined,
        opts.types ? inArray(domainEvents.type, opts.types) : undefined,
      ),
    )
    .orderBy(asc(domainEvents.seq));
  return opts.limit !== undefined ? query.limit(opts.limit) : query;
}

// Where a reader stopped: the last event's writing transaction and seq. null: from the start.
export type DomainCursor = { xid: string; seq: number } | null;

/**
 * Events after a cursor, in (xid, seq) order, up to the safe horizon: only rows whose writing transaction is older
 * than every transaction still open (xid < pg_snapshot_xmin(pg_current_snapshot())). Every such row has committed or
 * rolled back, and every row read later has an xid at or above this horizon, so ordering and resuming by (xid, seq)
 * never skips one. A seq cursor would: an old transaction's late seq can be read while a newer one's lower seq is
 * still open. A long-open transaction holds the horizon back: the reader lags, it never skips.
 */
export async function readDomainEventsSince(
  q: Q,
  opts: { cursor: DomainCursor; projectId?: string; types?: DomainEventType[]; limit?: number },
): Promise<{ events: DomainEventRow[]; cursor: DomainCursor }> {
  const c = opts.cursor;
  const query = q
    .select()
    .from(domainEvents)
    .where(
      and(
        sql`${domainEvents.xid} < pg_snapshot_xmin(pg_current_snapshot())`,
        c ? sql`(${domainEvents.xid}, ${domainEvents.seq}) > (${c.xid}::xid8, ${c.seq}::bigint)` : undefined,
        opts.projectId ? eq(domainEvents.projectId, opts.projectId) : undefined,
        opts.types ? inArray(domainEvents.type, opts.types) : undefined,
      ),
    )
    .orderBy(asc(domainEvents.xid), asc(domainEvents.seq));
  const events = opts.limit !== undefined ? await query.limit(opts.limit) : await query;
  const last = events.at(-1);
  return { events, cursor: last ? { xid: last.xid, seq: last.seq } : c };
}
