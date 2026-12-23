// ADR 0025: one goal's level, set inside a write already open (a level proposal the owner said Sí to:
// api/company-decisions.ts). In its own file with types only from tx.ts, so its caller joins no import cycle.
import { eq, sql } from "drizzle-orm";
import { goals } from "../db/schema.js";
import { ToolError } from "./errors.js";
import type { GoalPriority } from "./goal-order.js";
import type { Emit, Q } from "./tx.js";

export async function setGoalLevel(tx: Q, emit: Emit, id: string, priority: GoalPriority): Promise<void> {
  const [goal] = await tx.update(goals).set({ priority, updatedAt: sql`now()` }).where(eq(goals.id, id)).returning({ id: goals.id, title: goals.title, status: goals.status });
  if (!goal) throw new ToolError("GOAL_NOT_FOUND", { field: "id" });
  await emit("goal.set", null, goal);
}
