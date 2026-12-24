// The poller's compare of a project's two release branches, as it is kept in poll_state. Its own file (PLA-393) so a
// step's turn can read it without importing the whole release plan.
import { and, eq } from "drizzle-orm";
import { pollState } from "../db/schema.js";
import type { Q } from "./tx.js";

// behind_by and status come from GitHub's compare of into...from (PLA-I41-7); caches written before
// that ticket lack them.
export type ReleaseCompare = {
  key: string;
  from_head: string;
  into_head: string;
  ahead: number;
  behind_by?: number;
  status?: "ahead" | "behind" | "identical" | "diverged";
  contains: boolean;
  commits: string[];
  shipped_at?: string;
  // PLA-82 (F-32): migration files the release adds (absent in compares cached before it).
  migration_files?: string[];
  // PLA-272: the commits ahead grouped into changes (one per merged PR, or one per commit that came without a PR),
  // from the same compare response. Absent in compares cached before it; the poller compares again once to fill it.
  changes?: CompareChange[];
};

export type CompareChange = { pr: number | null; title: string; commits: string[] };

export const compareKey = (fromHead: string, intoHead: string) => `${fromHead}...${intoHead}`;

export async function releaseCompareOf(db: Q, projectId: string): Promise<ReleaseCompare | null> {
  const [row] = await db.select({ cursor: pollState.cursor }).from(pollState).where(and(eq(pollState.projectId, projectId), eq(pollState.source, "github"))).limit(1);
  return (row?.cursor.release as ReleaseCompare | undefined) ?? null;
}
