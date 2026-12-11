import { and, desc, eq, gt, inArray, sql, type SQL } from "drizzle-orm";
import type { NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import { loadavg } from "node:os";
import { PgTransaction, type PgDatabase } from "drizzle-orm/pg-core";
import type { Db } from "../db/client.js";
import type * as schema from "../db/schema.js";
import { events, tasks, writeRequests, type Actor, type Project } from "../db/schema.js";
import { bus, type PlaniaEvent } from "../events.js";
import { LOOP_CHANNEL, LOOP_PROCESS, loopWaits, nudgeLoop, nudges } from "../runner/loop/act.js";
import { ToolError } from "./errors.js";

// A Db or an open transaction. Reads that run inside writeTx must use the transaction.
export type Q = PgDatabase<NodePgQueryResultHKT, typeof schema>;

// Who is writing and through which channel. human is true only for the owner's screen (cookie),
// never inferred from the actor value. requestId + tool make a retry replay the first response.
// verbose: writes return the full task besides the compact {key, status, version, changed} reply.
// system: a poller acting on GitHub or deploy data (moves In review → Merged → Released).
// An app-repo code ticket still needs a scan pass before Merged.
// noNudge (PLA-I85-1): the first write of a two-write step (src/runner/failed.ts, the screen's Seguir) does not nudge the
// loop, so no pass acts on its middle state; the second write nudges.
// clock (PLA-I98-8): the time leases are measured against. Unset (production) it is the server's own: Postgres now() in
// SQL, new Date() in code, exactly as before. A test sets it to move time forward and watch leases expire.
export type Ctx = { actor: Actor; human?: boolean; system?: boolean; requestId?: string; tool?: string; verbose?: boolean; tokenId?: string; runSession?: string; noNudge?: boolean; clock?: () => Date };

// PLA-I98-8: "now" for lease expiry. With no clock: Postgres now() in SQL and new Date() in code (the behaviour before).
// oxlint-disable-next-line plania/server-dates -- the one place a test clock stands in for this process's clock
export const leaseNow = (ctx: Pick<Ctx, "clock">): Date => ctx.clock?.() ?? new Date();
export const leaseNowSql = (at: Date | undefined): SQL => (at ? sql`${at.toISOString()}::timestamptz` : sql`now()`);

const REQUEST_TTL = "30 days";
// arbitrary constant: the one advisory lock every writeTx takes. PLA-I83-5: exported, so goals and the shadow loop take
// the same one instead of copying the number.
export const WRITE_LOCK = 7_264_201;

export const WEB_ACTOR: Actor = { agent: "owner", session_id: "web", machine: "screen" };

// A screen-session answer counts only when this actor stored it. The screen route sets it from the session
// cookie. human on the context is never inferred from an actor a caller sent.
export function isScreenActor(actor: { agent?: string; session_id?: string; machine?: string } | null | undefined): boolean {
  return !!actor && actor.agent === WEB_ACTOR.agent && actor.session_id === WEB_ACTOR.session_id && actor.machine === WEB_ACTOR.machine;
}
// Writes made by Plania itself, e.g. releasing expired leases.
export const SYSTEM_ACTOR: Actor = { agent: "plania", session_id: "system" };
export const webCtx: Ctx = { actor: WEB_ACTOR, human: true };

// actor: the system actor for moves the server makes inside an agent's write (a blocker satisfied).
export type Emit = (
  type: string,
  task: { id: string; key: string } | null,
  payload?: Record<string, unknown>,
  actor?: Actor,
) => Promise<void>;

// Every write runs here: one transaction per call, serialized across the whole server, with its
// events committed or rolled back together with the change. Once it commits, live screens hear about it
// (one change per task touched), whether the write came from an agent, CI or the screen.
export async function writeTx<T>(
  db: Db,
  project: Pick<Project, "id" | "slug">,
  ctx: Ctx,
  fn: (tx: Q, emit: Emit) => Promise<T>,
): Promise<T> {
  const changes = new Map<string, PlaniaEvent>();
  const touched = (type: string, taskKey: string | null) => {
    const change: PlaniaEvent = taskKey
      ? { type: "task", project: project.slug, key: taskKey }
      : { type: type.startsWith("decision.") ? "decision" : "project", project: project.slug };
    changes.set(JSON.stringify(change), change);
  };
  // PLA-I85-1: every event type this write emitted (claim.expired for each lease it reaped), for the loop's nudge.
  const emitted = new Set<string>();
  let lockedAt = 0;
  let waitMs = 0;
  let bodyDoneAt = 0;
  watchLoopLag();
  const result = await db.transaction(async (tx) => {
    // One global lock serializes every writer, so event ids commit in order across projects and a
    // single list_events / get_digest cursor over "all" never skips one. Plania is one Mac with a
    // handful of agents; the concurrency given up is nil. (Until 2.7 the lock was per project.)
    const asked = performance.now();
    await tx.execute(sql`select pg_advisory_xact_lock(${WRITE_LOCK})`);
    lockedAt = performance.now();
    waitMs = lockedAt - asked;
    if (ctx.requestId) {
      const [seen] = await tx
        .select()
        .from(writeRequests)
        .where(and(eq(writeRequests.projectId, project.id), eq(writeRequests.requestId, ctx.requestId)));
      if (seen && seen.tool !== ctx.tool) throw new ToolError("REQUEST_ID_REUSED", { tool: seen.tool });
      if (seen) return ((seen.response as { __void?: boolean })?.__void ? undefined : seen.response) as T;
    }
    // PLA-I98-8: the caller's clock, read once, is the time leases expire against in this write (Postgres now() without one).
    const leaseAt = ctx.clock?.();
    for (const key of await reapExpiredLeases(tx, project.id, leaseAt)) {
      touched("claim.expired", key);
      emitted.add("claim.expired");
    }
    // PLA-I83-6: tickets whose fence this write already passed (only passes are kept: a refusal aborts the write).
    const fenced = new Set<string>();
    const emit: Emit = async (type, task, payload = {}, actor = ctx.actor) => {
      // PLA-I83-6 (fork PLA-I3-5): fencing. A session that lost its lease on this ticket to another session is
      // refused (CLAIM_FENCED); the throw rolls back the whole write.
      if (task && actor === ctx.actor && !ctx.human && !ctx.system && !fenced.has(task.id)) {
        await assertFence(tx, task.id, ctx.actor.session_id, leaseAt);
        fenced.add(task.id);
      }
      touched(type, task?.key ?? null);
      emitted.add(type);
      await tx.insert(events).values({
        projectId: project.id,
        taskId: task?.id ?? null,
        taskKey: task?.key ?? null,
        type,
        actor,
        tokenId: actor === ctx.actor ? (ctx.tokenId ?? null) : null,
        payload,
      });
    };
    const result = await fn(tx, emit);
    // PLA-I87-1: old request ids are trimmed by the leases job (trimWriteRequests), not here: the delete scanned every
    // row the project had kept for 30 days, inside the one write lock, on every write that carried a request id.
    if (ctx.requestId) {
      await tx.insert(writeRequests).values({
        projectId: project.id,
        requestId: ctx.requestId,
        tool: ctx.tool ?? "",
        // A write with nothing to return (a poller's event) still replays as "done".
        response: result === undefined ? { __void: true } : JSON.parse(JSON.stringify(result)),
      });
    }
    // PLA-I85-1: other processes' loops hear this write once it commits (Postgres delivers a NOTIFY at commit, drops it
    // on rollback, and folds the same one sent twice in a transaction). The payload names this process, whose own
    // listener skips it: the in-process nudge below already asked for the pass.
    if (!ctx.noNudge && nudges(emitted)) await tx.execute(sql`select pg_notify(${LOOP_CHANNEL}, ${LOOP_PROCESS})`).catch(() => undefined);
    bodyDoneAt = performance.now();
    return result;
  });
  if (lockedAt) {
    const doneAt = performance.now();
    const holdMs = doneAt - lockedAt;
    noteWriteLock(waitMs, holdMs, ctx.tool ?? "write");
    noteWriteStall(Math.max(waitMs, holdMs));
    // PLA-I73-1: in guided test 3 two release_footprint calls took 90 s each, yet the tool does a few rows of work:
    // they waited on the one write lock behind something else. A slow wait or hold now names its tool in the log,
    // so the next one points at the writer that held everyone up.
    // PLA-I87-1: and says when (ISO time, to match an agent's reported timeout) and where the hold went: the write's
    // own work, the commit, how long this process's event loop was stalled meanwhile (another job's synchronous work
    // stretches every open transaction), and the machine's load. On 2026-12-04 empty writes held 7 s at load 20.
    if (waitMs > SLOW_WRITE_MS || holdMs > SLOW_WRITE_MS) console.log(slowWriteLine(new Date(), ctx.tool ?? "write", project.slug, { waitMs, holdMs, bodyMs: (bodyDoneAt || doneAt) - lockedAt, commitMs: bodyDoneAt ? doneAt - bodyDoneAt : 0, lagMs: loopLagSince(lockedAt), load: loadavg()[0] ?? 0 }));
  }
  for (const change of changes.values()) bus.publish(change);
  // PLA-I85-1 (fork PLA-I3-5, PLA-I3-20): the loop takes the wakes. After the outermost commit a write that changed what
  // the plan wants nudges one shared pass; the write does not wait for it unless PLANIA_LOOP_WAIT=1 (tests). A writeTx
  // handed an open transaction runs as a savepoint: the outer write nudges once it commits.
  if (emitted.size && !ctx.noNudge && !(db instanceof PgTransaction)) {
    const pass = nudgeLoop(db, emitted);
    if (loopWaits()) await pass;
  }
  return result;
}

// PLA-I98-6: one event written on its own, outside any other write (a refused finish's record, a screen mark, a job's
// marker). It used to be a bare insert, so live screens and the loop never heard it until some other write came by.
// It goes through writeTx: the write lock, the bus once it commits, the loop's nudge. ctx is a fresh one (no request id,
// so nothing replays); pass system or human so a fenced session's record is still kept.
export async function recordEvent(
  db: Db,
  project: Pick<Project, "id" | "slug">,
  ctx: Ctx,
  type: string,
  task: { id: string; key: string } | null,
  payload: Record<string, unknown> = {},
): Promise<void> {
  await writeTx(db, project, ctx, (_tx, emit) => emit(type, task, payload));
}

// PLA-I83-6 (fork PLA-I3-5): fencing. Every claim that gives a ticket to a holder bumps tasks.fence and records the
// value in its claim.acquired event. A write by a session that held the ticket, never gave it up itself (no release,
// no handoff, no status move of its own since), and lost it to another session that now holds a live lease, is
// refused. It lost the ticket when its claim's number is below the ticket's, or when its claim is not the newest one:
// claims written by code without fencing carry no number and do not bump it, so both are read (a mixed history still
// fences). A session that holds its live claim writes exactly as before; so does any session that never claimed the
// ticket, or that let it go itself.
export async function assertFence(tx: Q, taskId: string, sessionId: string | undefined, at?: Date): Promise<void> {
  if (!sessionId) return;
  const [t] = await tx
    .select({ owner: tasks.owner, leaseUntil: tasks.leaseUntil, fence: tasks.fence, live: sql<boolean>`${tasks.leaseUntil} > ${leaseNowSql(at)}` })
    .from(tasks)
    .where(eq(tasks.id, taskId));
  if (!t || !t.owner || !t.leaseUntil || !t.live) return;
  if (t.owner.session_id === sessionId) return;
  const claimOf = (s?: string) =>
    tx
      .select({ id: events.id, payload: events.payload })
      .from(events)
      .where(and(eq(events.taskId, taskId), eq(events.type, "claim.acquired"), s ? sql`${events.actor}->>'session_id' = ${s}` : undefined))
      .orderBy(desc(events.id))
      .limit(1);
  const [mine] = await claimOf(sessionId);
  if (!mine) return;
  const [gaveUp] = await tx
    .select({ id: events.id })
    .from(events)
    .where(
      and(
        eq(events.taskId, taskId),
        gt(events.id, mine.id),
        inArray(events.type, ["claim.released", "claim.handoff", "task.status"]),
        sql`${events.actor}->>'session_id' = ${sessionId}`,
      ),
    )
    .limit(1);
  if (gaveUp) return;
  const [newest] = await claimOf();
  const yours = typeof mine.payload?.fence === "number" ? mine.payload.fence : null;
  const lost = (yours !== null && yours < t.fence) || newest!.id !== mine.id;
  if (lost) throw new ToolError("CLAIM_FENCED", { owner: t.owner, lease_until: iso(t.leaseUntil), fence: t.fence, your_fence: yours });
}

// PLA-I60-6: how long writes wait for the global write lock and hold it, over the last 2 000 writes. The load test
// reads it; the heartbeat job keeps it in machine_state (runner.writelock) for Máquina's diagnostics line.
const WINDOW = 2000;
const waits: number[] = [];
const holds: number[] = [];
// PLA-I87-1: the same writes with their tool, so a test can say which writer held the lock and for how long.
const recent: { tool: string; wait_ms: number; hold_ms: number }[] = [];
const SLOW_WRITE_MS = 5_000;
function noteWriteLock(wait: number, hold: number, tool: string): void {
  waits.push(wait);
  holds.push(hold);
  recent.push({ tool, wait_ms: wait, hold_ms: hold });
  if (waits.length > WINDOW) waits.shift();
  if (holds.length > WINDOW) holds.shift();
  if (recent.length > WINDOW) recent.shift();
}
export const recentWriteLocks = (): { tool: string; wait_ms: number; hold_ms: number }[] => [...recent];

const secs = (ms: number) => `${Math.round(ms / 100) / 10}s`;
export function slowWriteLine(at: Date, tool: string, slug: string, m: { waitMs: number; holdMs: number; bodyMs: number; commitMs: number; lagMs: number; load: number }): string {
  return `[write] ${at.toISOString()} ${tool} on ${slug}: waited ${secs(m.waitMs)}, held ${secs(m.holdMs)} (work ${secs(m.bodyMs)}, commit ${secs(m.commitMs)}, loop stalled ${secs(m.lagMs)}, load ${Math.round(m.load * 10) / 10})`;
}

// PLA-I87-1: a timer that should fire every LAG_TICK_MS; whatever it fires late is time this process's event loop spent
// stuck in synchronous work. The worst stall per tick is kept for a minute, so a slow write can say how much of its hold
// was the loop and not its own queries. Started by the first write; unref'd, so it never keeps the process alive.
const LAG_TICK_MS = 100;
const lags: { at: number; ms: number }[] = [];
let lagTimer: NodeJS.Timeout | null = null;
function watchLoopLag(): void {
  if (lagTimer) return;
  let expected = performance.now() + LAG_TICK_MS;
  lagTimer = setInterval(() => {
    const now = performance.now();
    const late = now - expected;
    expected = now + LAG_TICK_MS;
    if (late > 50) lags.push({ at: now, ms: late });
    while (lags.length && lags[0]!.at < now - 60_000) lags.shift();
  }, LAG_TICK_MS);
  lagTimer.unref();
}
function loopLagSince(t0: number): number {
  return lags.reduce((n, l) => (l.at >= t0 ? n + l.ms : n), 0);
}

// PLA-I92-6 (guided test 7): on an 8 GB Mac deep in swap every write held 5-9 s and the idea page sat on «Leyendo la
// ficha» for 25 minutes with no word of why. The slowest write (wait or hold) of the last STALL_WINDOW_MS and the worst
// event-loop stall of the last minute go out with the reads the screen polls (the idea's ficha, Plomería), so the screen
// can say «La máquina va lenta». Raw numbers here; the threshold is the screen's (ui/src/lib/maquina-lenta.ts).
export const STALL_WINDOW_MS = 120_000;
const STALL_NOTED_MS = 1_000;
const stalls: { at: number; ms: number }[] = [];
export function noteWriteStall(ms: number, at = Date.now()): void {
  if (ms < STALL_NOTED_MS) return;
  stalls.push({ at, ms });
  while (stalls.length && (stalls[0]!.at < at - STALL_WINDOW_MS || stalls.length > 200)) stalls.shift();
}
export type WriteStall = { write_ms: number; lag_ms: number; at: string | null };
/** The slowest write and the worst loop stall lately, null when both were under a second. */
export function recentStall(now = Date.now()): WriteStall | null {
  const recent = stalls.filter((x) => x.at >= now - STALL_WINDOW_MS);
  const worst = recent.reduce<{ at: number; ms: number } | null>((m, x) => (!m || x.ms >= m.ms ? x : m), null);
  const lag = lags.reduce((m, l) => Math.max(m, l.ms), 0);
  if (!worst && lag < STALL_NOTED_MS) return null;
  return { write_ms: Math.round(worst?.ms ?? 0), lag_ms: Math.round(lag), at: worst ? new Date(worst.at).toISOString() : null };
}
export const resetStalls = (): void => {
  stalls.length = 0;
};

// PLA-I87-1: request ids are kept REQUEST_TTL so a retry replays its first answer. Trimming them ran inside every
// writeTx that carried one; the leases job now trims once a minute, outside the write lock (index: migration 0095).
export async function trimWriteRequests(db: Q): Promise<number> {
  const gone = await db.delete(writeRequests).where(sql`${writeRequests.createdAt} < now() - ${REQUEST_TTL}::interval`);
  return gone.rowCount ?? 0;
}
const pct = (xs: number[], p: number): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]! * 10) / 10;
};
export function writeLockStats(): { n: number; wait_p50_ms: number; wait_p95_ms: number; hold_p50_ms: number; hold_p95_ms: number } {
  return { n: waits.length, wait_p50_ms: pct(waits, 50), wait_p95_ms: pct(waits, 95), hold_p50_ms: pct(holds, 50), hold_p95_ms: pct(holds, 95) };
}
export const resetWriteLockStats = (): void => {
  waits.length = 0;
  holds.length = 0;
  recent.length = 0;
};

// Leases expire lazily: reads treat lease_until < now() as free, and the first write in the project
// afterwards clears the owner (In progress goes back to Ready) and logs claim.expired. The leases
// job runs an empty writeTx on projects with an expired lease, so this fires within a minute even
// when nobody writes. The workspace stays, so whoever claims next knows where the code is.
// PLA-16, PLA-I85-1: a runner run's ticket that falls back to Ready wakes its role again through the loop: writeTx
// nudges it with claim.expired.
// PLA-I98-8: at is the time leases expire against; without it Postgres now(), as before.
export async function reapExpiredLeases(tx: Q, projectId: string, at?: Date): Promise<string[]> {
  const expired = await tx.execute<{ id: string; key: string; owner: Actor; from: string; to: string; lease_until: Date }>(sql`
    with expired as (
      select id, owner, status, lease_until from tasks
      where project_id = ${projectId} and lease_until < ${leaseNowSql(at)}
      for update
    )
    update tasks t set
      owner = null, claimed_at = null, lease_until = null,
      status = case when t.status = 'In progress' then 'Ready' else t.status end,
      status_changed_at = case when t.status = 'In progress' then now() else t.status_changed_at end,
      expiring_warned_at = null,
      version = t.version + 1, updated_at = now()
    from expired e where t.id = e.id
    returning t.id, t.key, e.owner, e.status as "from", t.status as "to", e.lease_until`);
  for (const r of expired.rows) {
    const payload = { owner: r.owner, from: r.from, to: r.to, lease_until: iso(new Date(r.lease_until)) };
    await tx.insert(events).values({ projectId, taskId: r.id, taskKey: r.key, type: "claim.expired", actor: SYSTEM_ACTOR, payload });
  }
  return expired.rows.map((r) => r.key);
}

// Every timestamp leaves the server as ISO-8601 UTC.
export function iso(d: Date): string;
export function iso(d: Date | null): string | null;
export function iso(d: Date | null): string | null {
  return d ? d.toISOString() : null;
}
