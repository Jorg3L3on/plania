// What a visual check is and who may waive one. A leaf: src/mcp/checks.ts and src/mcp/visual-proof.ts both read it.
import { eq, sql } from "drizzle-orm";
import { agentRuns, agents } from "../db/schema.js";
import { roleOf } from "../runner/limits.js";
import { runPrefixOf } from "../runner/run-session.js";
import type { Ctx, Q } from "./tx.js";

// PLA-I74-11: a check about what the screen shows (how it looks, a still, a viewport) is waived only by the QA lane, a
// QA seat or the owner. The builder waived its own visual checks; nobody had looked.
const VISUAL = /\b(visual(?:es|mente)?|visually|pantallas?|screens?|capturas?|stills?|screenshots?|fotos?|se ve[n]?|verse|looks?|layout|dise[ñn]o|design|viewports?|m[óo]vil|mobile|tel[ée]fono|phone|desktop|escritorio|responsive|\d{3,4}\s?px|\d{3,4}x\d{3,4}|a11y|accesib\w*|contraste|contrast|aparece[n]?|appears?|visible[s]?|render\w*)\b/i;
export const isVisualCheck = (text: string): boolean => VISUAL.test(text);

/** Who may waive a visual check: the owner's screen (human), a server move (system), the QA lane, or a QA seat's run. */
export async function mayWaiveVisual(tx: Q, ctx: Ctx): Promise<boolean> {
  if (ctx.human || ctx.system) return true;
  if (ctx.actor?.session_id === "qa-lane") return true;
  const prefix = runPrefixOf(ctx.actor?.session_id) ?? runPrefixOf(ctx.runSession);
  let seat: (typeof agents.$inferSelect) | undefined;
  if (prefix) {
    const [run] = await tx
      .select({ agentId: agentRuns.agentId })
      .from(agentRuns)
      .where(sql`replace(${agentRuns.id}::text, '-', '') like ${`${prefix}%`}`)
      .orderBy(sql`${agentRuns.queuedAt} desc`)
      .limit(1);
    if (run) [seat] = await tx.select().from(agents).where(eq(agents.id, run.agentId)).limit(1);
  }
  // Only a run proves a seat: an actor that merely calls itself qa is not one.
  return !!seat && roleOf(seat) === "qa";
}
