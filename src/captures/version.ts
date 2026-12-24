// PLA-I125-1: which exact version a proof is of, and which version is the one to look at now.
//
//   sameCommit(a, b)          two names of one commit; an unknown one matches nothing
//   initiativeHead(db, ini)   the commit an initiative's branch ends at, as Plania's own records last saw it
//   stepHead(db, t)           the commit a step delivered
import { and, desc, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { branches, captureRooms, events, projects, pullRequests, results, tasks, type Task } from "../db/schema.js";
import type { Q } from "../mcp/tx.js";
import { CLOSE_EV } from "../runner/close-events.js";
import { STEP_COMMITS_EVENT, STEP_INTEGRATED_EVENT, stepRangeOf } from "../runner/one-branch.js";
import { startBranchOf } from "../runner/start-branch.js";

/** Two names of the same commit: equal, or the shorter (7 characters or more) is the start of the longer. Unknown on
 *  either side is not a match: a photo nobody can date is never proof of a version. */
export function sameCommit(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = (a ?? "").trim().toLowerCase();
  const y = (b ?? "").trim().toLowerCase();
  if (x.length < 7 || y.length < 7) return false;
  return x.length <= y.length ? y.startsWith(x) : x.startsWith(y);
}

/** The commit an initiative's branch ends at. Several records see it, each at its moment (the poller's branch and pull
 *  request, a step's delivery or join, the close, a room): the newest sighting wins. A close, and the room it makes, read
 *  the branch when the close started and say so minutes later: their sighting is as old as that start (PLA-I125-7). No git and no network, so a page
 *  read never waits. Null: nobody has seen it, and then no photo is current. */
export const initiativeHead = async (db: Q, initiativeId: string): Promise<string | null> => (await initiativeHeadSeen(db, initiativeId))?.sha ?? null;

/** The same, with the first time anything saw that commit there. */
export async function initiativeHeadSeen(db: Q, initiativeId: string): Promise<Seen | null> {
  const [i] = await db
    .select({ id: tasks.id, branch: tasks.branch, projectId: tasks.projectId, settings: projects.settings })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(eq(tasks.id, initiativeId))
    .limit(1);
  if (!i) return null;
  // An initiative that names the start branch has none of its own: that branch moves with everybody's work.
  const own = i.branch?.trim() || null;
  const branch = own && own !== startBranchOf(i.settings) ? own : null;
  const seen: { sha: string; at: Date }[] = [];
  const add = (sha: unknown, at: Date | null | undefined) => {
    if (typeof sha === "string" && sha.trim() && at) seen.push({ sha: sha.trim().toLowerCase(), at: new Date(at) });
  };
  if (branch) {
    const [b] = await db.select({ sha: branches.headSha, at: branches.headAt }).from(branches).where(and(eq(branches.projectId, i.projectId), eq(branches.name, branch))).limit(1);
    add(b?.sha, b?.at);
    const prs = await db.select({ sha: pullRequests.headSha, gh: pullRequests.ghUpdatedAt, at: pullRequests.updatedAt }).from(pullRequests).where(and(eq(pullRequests.projectId, i.projectId), eq(pullRequests.headBranch, branch)));
    for (const p of prs) add(p.sha, p.gh ?? p.at);
  }
  const [step] = await db
    .select({ payload: events.payload, at: events.createdAt })
    .from(events)
    .innerJoin(tasks, eq(tasks.id, events.taskId))
    .where(and(eq(tasks.parentId, i.id), inArray(events.type, [STEP_COMMITS_EVENT, STEP_INTEGRATED_EVENT])))
    .orderBy(desc(events.id))
    .limit(1);
  const sp = step?.payload as { to?: string; commit?: string } | undefined;
  add(sp?.to ?? sp?.commit, step?.at);
  const closed = await db
    .select({ type: events.type, payload: events.payload, at: events.createdAt })
    .from(events)
    .where(and(eq(events.taskId, i.id), inArray(events.type, [CLOSE_EV.started, CLOSE_EV.checked, CLOSE_EV.passed, CLOSE_EV.failed])))
    .orderBy(desc(events.id));
  // PLA-I125-7: the event says when the branch was read; one written before it did is as old as its start.
  const readAt = (when: Date) => {
    const start = closed.find((e) => e.type === CLOSE_EV.started && e.at <= when);
    return start && new Date((start.payload as { read_at?: string }).read_at ?? start.at);
  };
  const reading = closed.find((e) => e.type === CLOSE_EV.started)?.payload as { commit?: string; read_at?: string } | undefined;
  if (reading?.read_at) add(reading.commit, new Date(reading.read_at));
  const last = closed.find((e) => e.type !== CLOSE_EV.started);
  if (last) add((last.payload as { commit?: string }).commit, readAt(last.at) ?? last.at);
  // A room that failed may be of a commit the branch never had. One made for the live app was made at the commit known
  // then: it says nothing new, and with no close before it, it is only what there is when nothing else speaks.
  const [room] = await db.select({ sha: captureRooms.commit, at: captureRooms.createdAt }).from(captureRooms).where(and(eq(captureRooms.taskId, i.id), ne(captureRooms.state, "failed"))).orderBy(desc(captureRooms.createdAt)).limit(1);
  if (room) add(room.sha, readAt(room.at) ?? new Date(0));
  // A tie (times are read to the millisecond) goes to the one added last: what Plania itself delivered, closed or made a
  // room of knows the branch better than what the poller read of it.
  const head = seen.reduce<Seen | null>((best, s) => (best && best.at > s.at ? best : s), null);
  return head && seen.filter((s) => sameCommit(s.sha, head.sha)).reduce((first, s) => (s.at < first.at ? { sha: head.sha, at: s.at } : first), head);
}
type Seen = { sha: string; at: Date };

/** The commit a step delivered: the range finish recorded, else its pull request's head (the open one first), else the
 *  commit its newest passing result names (a project with no pull requests). Null while nothing says. */
export const stepHead = async (db: Q, t: Pick<Task, "id">): Promise<string | null> => (await stepHeadSeen(db, t))?.sha ?? null;

/** The same, with when it was delivered. */
export async function stepHeadSeen(db: Q, t: Pick<Task, "id">): Promise<Seen | null> {
  const to = (await stepRangeOf(db, t.id))?.to;
  if (to) {
    const [e] = await db.select({ at: events.createdAt }).from(events).where(and(eq(events.taskId, t.id), eq(events.type, STEP_COMMITS_EVENT), sql`${events.payload}->>'to' = ${to}`)).orderBy(events.id).limit(1);
    return { sha: to, at: e?.at ?? new Date(0) };
  }
  const prs = await db.select({ head: pullRequests.headSha, state: pullRequests.state, at: pullRequests.updatedAt }).from(pullRequests).where(and(eq(pullRequests.taskId, t.id), isNotNull(pullRequests.headSha), or(eq(pullRequests.state, "open"), eq(pullRequests.state, "merged")))).orderBy(desc(pullRequests.updatedAt));
  const pr = prs.find((p) => p.state === "open") ?? prs[0];
  if (pr?.head) return { sha: pr.head, at: pr.at };
  const [r] = await db.select({ commit: results.commit, at: results.createdAt }).from(results).where(and(eq(results.taskId, t.id), eq(results.verdict, "pass"), isNotNull(results.commit))).orderBy(desc(results.createdAt)).limit(1);
  return r?.commit ? { sha: r.commit, at: r.at } : null;
}
