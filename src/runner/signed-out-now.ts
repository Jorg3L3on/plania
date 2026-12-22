// PLA-356: whether Claude is signed out on this machine right now, as the runs tell it. A signed-out run fails before
// any work (src/runner/signed-out.ts), and every later run fails the same way until the owner signs in again. The app's
// header says it once (GET /api/inbox) and «Despertar» asks before it queues one more run that would fail.
// Nothing is stored: a later run in which Claude answered ends it. That is a run that went well, or one of more than
// one turn, since a signed-out Claude never gets past its first (isSignedOut).
import { sql } from "drizzle-orm";
import { agentRuns } from "../db/schema.js";
import type { Q } from "../mcp/tx.js";
import { SIGNED_OUT } from "./signed-out.js";

export type SignedOutNow = { since: string };

const FAILED_SIGNED_OUT = `fail: ${SIGNED_OUT}%`;

export async function signedOutNow(db: Q): Promise<SignedOutNow | null> {
  const rows = (
    await db.execute(sql`
      select min(r.ended_at) as since
      from ${agentRuns} r
      where r.status = 'fail' and r.summary like ${FAILED_SIGNED_OUT} and r.ended_at is not null
        and r.ended_at > coalesce(
          (select max(g.ended_at) from ${agentRuns} g
            where g.status in ('ok', 'fail', 'stopped') and (g.status = 'ok' or g.turns > 1) and g.summary not like ${FAILED_SIGNED_OUT}),
          '-infinity'::timestamptz)`)
  ).rows as { since: Date | string | null }[];
  const since = rows[0]?.since;
  return since ? { since: new Date(since).toISOString() } : null;
}
