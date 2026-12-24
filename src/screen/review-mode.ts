// PLA-I125-4: «Cómo revisas»: what a finished initiative's card opens with. Kept with the person (owner_profile, one row,
// id 1), like their screen (setting.ts): only the owner's session reads or writes it (src/api/screen.ts), no MCP tool
// does. It decides the opening and nothing else: every card can switch to the other two.
import { eq, sql } from "drizzle-orm";
import { ownerProfile } from "../db/schema.js";
import type { Q } from "../mcp/tx.js";

export const REVIEW_MODES = ["wrong", "all", "live"] as const;
export type ReviewMode = (typeof REVIEW_MODES)[number];
export const REVIEW_MODE_DEFAULT: ReviewMode = "wrong";

/** The stored choice; anything unset or unknown is the default. */
export async function readReviewMode(db: Q): Promise<ReviewMode> {
  const [row] = await db.select({ review: ownerProfile.review }).from(ownerProfile).where(eq(ownerProfile.id, 1)).limit(1);
  return REVIEW_MODES.find((m) => m === row?.review) ?? REVIEW_MODE_DEFAULT;
}

/** An upsert of the one row that sets only this. */
export async function setReviewMode(db: Q, review: ReviewMode): Promise<ReviewMode> {
  // oxlint-disable-next-line plania/write-through-writetx -- the owner's own preference, like setting.ts: no task, no event
  await db
    .insert(ownerProfile)
    .values({ id: 1, review, updatedAt: sql`now()` })
    .onConflictDoUpdate({ target: ownerProfile.id, set: { review, updatedAt: sql`now()` } });
  return readReviewMode(db);
}
