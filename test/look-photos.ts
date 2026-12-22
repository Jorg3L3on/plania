// PLA-I109-2: a screen delivery finishes only with its builder's own photos of the delivered commit, at desktop and
// phone, each having found its part. Tests that reach finish with a muestra record those looks here first.
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { captureStills, projects, tasks } from "../src/db/schema.js";
import type { Db } from "../src/db/client.js";

type View = { key: string; label?: string; path: string };

export async function seedLooks(
  db: Db,
  slug: string,
  key: string,
  vistas: View[],
  commit: string,
  opts: { sizes?: string[]; part?: { x: number; y: number; w: number; h: number } | null; dirty?: boolean; status?: "ok" | "error" } = {},
): Promise<string[]> {
  const [p] = await db.select({ id: projects.id }).from(projects).where(eq(projects.slug, slug)).limit(1);
  const [t] = await db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.projectId, p!.id), eq(tasks.key, key))).limit(1);
  const runId = randomUUID();
  const ids: string[] = [];
  for (const v of vistas)
    for (const vp of opts.sizes ?? ["desktop", "phone"]) {
      const [row] = await db
        .insert(captureStills)
        .values({
          projectId: p!.id,
          taskId: t!.id,
          runId,
          pageKey: v.key,
          pageLabel: v.label ?? v.key,
          path: v.path,
          viewport: vp,
          width: vp === "phone" ? 390 : 1440,
          height: 2000,
          status: opts.status ?? "ok",
          error: opts.status === "error" ? "failed" : null,
          file: opts.status === "error" ? null : "0".repeat(64) + ".png",
          commit,
          actor: { agent: "test", session_id: "look" },
          side: "mira",
          dirty: Boolean(opts.dirty),
          part: opts.part === undefined ? { x: 0, y: 1200, w: 1440, h: 300 } : opts.part,
        })
        .returning({ id: captureStills.id });
      ids.push(row!.id);
    }
  return ids;
}
