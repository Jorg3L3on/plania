// PLA-I125-7: a photo that proves a version. The store hands over rows of any commit; the only way from one of those to
// something a card calls current, or a check calls proof, is this file: StillOf cannot be made anywhere else, and what
// draws a current photo (src/captures/proof.ts) or ticks a check (src/mcp/visual-proof.ts) takes nothing less.
import type { CaptureStill } from "../db/schema.js";
import { sameCommit } from "./version.js";

declare const OF_VERSION: unique symbol;
/** A still that came out, with nothing uncommitted, by Plania's camera, of a commit somebody asked for by name. */
export type StillOf = CaptureStill & { readonly [OF_VERSION]: true };

/** The stills among these that prove one of these commits, in the same order. An unknown commit is proved by none. A
 *  picture the builder handed in proves nothing, whatever commit it was handed in at (PLA-I125-6). */
export function stillsOf(rows: readonly CaptureStill[], ...commits: (string | null | undefined)[]): StillOf[] {
  return rows.filter((r): r is StillOf => r.status === "ok" && !r.dirty && !r.proof?.given && commits.some((c) => sameCommit(r.commit, c)));
}
