// Publicar as one big sheet (canvas «Publicar · la herramienta nueva»): what the owner reads about each step a release
// ships, next to its photo. The sentence the builder wrote for him (muestra.frase), the screens it touched (the views'
// labels), whether it changes the screen at all, and the tests its last finished QA lane ran. Nothing here is new data:
// it is read from the task and its QA lanes, so a step with none of it still lists by its title.
import { and, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { qaLanes, tasks } from "../db/schema.js";
import { testsOf } from "../runner/qa-tests.js";

export type ReleaseStep = {
  key: string;
  frase: string | null;
  where: string[];
  se_ve: boolean | null;
  tests: { pass: number; total: number } | null;
};

const DONE_LANES = ["pass", "fail"] as const;

export async function releaseSteps(db: Db, projectId: string, tickets: { key: string }[]): Promise<ReleaseStep[]> {
  const keys = tickets.slice(0, 20).map((t) => t.key);
  if (!keys.length) return [];
  const rows = await db
    .select({ id: tasks.id, key: tasks.key, muestra: tasks.muestra, seVe: tasks.seVe, cambio: tasks.cambio })
    .from(tasks)
    .where(and(eq(tasks.projectId, projectId), inArray(tasks.key, keys)));
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const out: ReleaseStep[] = [];
  for (const key of keys) {
    const t = byKey.get(key);
    if (!t) continue;
    const [lane] = await db
      .select({ verify: qaLanes.verify })
      .from(qaLanes)
      .where(and(eq(qaLanes.taskId, t.id), inArray(qaLanes.status, [...DONE_LANES])))
      .orderBy(desc(qaLanes.createdAt))
      .limit(1);
    const tests = lane ? testsOf(lane.verify ?? []) : null;
    const seVe = t.seVe === false || t.cambio === "no_se_ve" ? false : t.seVe === true || t.cambio === "se_ve" ? true : null;
    out.push({
      key,
      frase: t.muestra?.frase ?? null,
      where: (t.muestra?.vistas ?? []).map((v) => v.label).slice(0, 3),
      se_ve: seVe,
      tests: tests && tests.total > 0 ? tests : null,
    });
  }
  return out;
}
