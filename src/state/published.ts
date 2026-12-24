// PLA-393: whether a merged step has reached the published branch, and since when. On a project that ships from an
// integration branch (settings.release: from → into) a merge into `from` deploys nothing: the step waits for the
// owner's Publicar, for as long as they like. Reading that wait as «the deploy is late» asked the owner about finished
// work an hour after every merge (MIC-I21) and moved it out of Merged, so Publicar no longer counted it.
import { and, eq, inArray, or, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { branches, events, pullRequests, type Project } from "../db/schema.js";
import { compareKey, releaseCompareOf } from "../mcp/release-compare.js";

export type MergedStep = { id: string; key: string; prUrl: string | null; statusChangedAt: Date | null };

/** When each step was published, by task id; null: not published yet, or nothing says it was. Any one of these says so:
 * - its PR merged straight into `into`;
 * - the owner's Publicar shipped it (release.merged names it);
 * - the poller's compare of the two branches, read after the merge, no longer has its commit ahead (a push by hand). */
export async function publishedAtOf(db: Db, p: Pick<Project, "id" | "settings">, steps: MergedStep[]): Promise<Map<string, Date | null>> {
  const out = new Map<string, Date | null>(steps.map((s) => [s.id, null]));
  const r = p.settings.release;
  if (!r || !steps.length) return out;
  const urls = steps.map((s) => s.prUrl).filter((u): u is string => !!u);
  const prs = await db
    .select({ taskId: pullRequests.taskId, url: pullRequests.url, base: pullRequests.baseBranch, sha: pullRequests.mergeSha, at: pullRequests.mergedAt })
    .from(pullRequests)
    .where(
      and(
        eq(pullRequests.projectId, p.id),
        sql`${pullRequests.mergedAt} is not null`,
        // A step built on its initiative's one PR has only the url: the PR row is the initiative's.
        or(inArray(pullRequests.taskId, steps.map((s) => s.id)), urls.length ? inArray(pullRequests.url, urls) : undefined),
      ),
    );
  const ships = await db
    .select({ at: events.createdAt, tickets: sql<string[] | null>`${events.payload}->'tickets'` })
    .from(events)
    .where(and(eq(events.projectId, p.id), eq(events.type, "release.merged")))
    .orderBy(events.id);
  const heads = await db.select().from(branches).where(and(eq(branches.projectId, p.id), inArray(branches.name, [r.from, r.into])));
  const from = heads.find((b) => b.name === r.from);
  const into = heads.find((b) => b.name === r.into);
  const cached = await releaseCompareOf(db, p.id);
  const compare = from?.headSha && into?.headSha && cached?.key === compareKey(from.headSha, into.headSha) ? cached : null;
  for (const s of steps) {
    const pr = prs.filter((x) => x.taskId === s.id || (!!s.prUrl && x.url === s.prUrl)).sort((a, b) => b.at!.getTime() - a.at!.getTime())[0];
    const mergedAt = pr?.at ?? s.statusChangedAt;
    if (!mergedAt) continue;
    if (pr?.base === r.into) {
      out.set(s.id, mergedAt);
      continue;
    }
    const ship = ships.find((e) => e.at >= mergedAt && !!e.tickets?.includes(s.key));
    if (ship) {
      out.set(s.id, ship.at);
      continue;
    }
    // A head read before the merge does not hold it, so a compare of that head says nothing about this step.
    if (!compare || !pr?.sha || !into?.headAt || !from?.headAt || from.headAt < mergedAt) continue;
    const sha = pr.sha.toLowerCase();
    // The cached list keeps only the newest commits: a step missing from a cut list may still be ahead.
    const whole = compare.commits.length >= compare.ahead;
    if (compare.contains || (whole && !compare.commits.some((c) => sha.startsWith(c.toLowerCase())))) out.set(s.id, into.headAt > mergedAt ? into.headAt : mergedAt);
  }
  return out;
}
