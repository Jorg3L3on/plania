// PLA-I86-3 (fork PLA-I3-13): the sketch rows the runner and the round share.
import { eq } from "drizzle-orm";
import { sketches, type Sketch } from "../db/schema.js";
import type { Q } from "../mcp/tx.js";

export const SKETCH_OUTPUT_MAX = 6_000;

export async function sketchById(db: Q, id: string): Promise<Sketch | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [row] = await db.select().from(sketches).where(eq(sketches.id, id)).limit(1);
  return row ?? null;
}

type Patch = Partial<Pick<Sketch, "runId" | "worktreePath" | "status" | "summary" | "output" | "diff" | "endedAt">>;

// A run-bookkeeping write, like the runner's own agent_runs updates: on the handle it is given (the plain Db, or a
// write's tx so the change goes in that write).
export async function setSketch(db: Q, sketch: Pick<Sketch, "id" | "projectId">, patch: Patch): Promise<void> {
  await db
    .update(sketches)
    .set({ ...patch, ...(patch.summary !== undefined ? { summary: patch.summary.slice(0, 500) } : {}) })
    .where(eq(sketches.id, sketch.id));
}

/** A run's end as a sketch's status: kept and discarded are the owner's and stay. */
export const sketchStatusOf = (s: "ok" | "fail" | "stopped" | "skipped"): Sketch["status"] => (s === "ok" ? "done" : s === "stopped" ? "stopped" : "failed");
