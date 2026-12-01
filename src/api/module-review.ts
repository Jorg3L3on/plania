// PLA-I82-13 (guided test 4): with settings.velocidad.revision = por_modulo, one initiative's six steps were accepted on
// their photos into the test copy and the initiative then left the Panel with no review for the owner; another, under
// the same setting, asked for every step (its steps touched payments, a risk). The promise of «por módulo» is one
// review per module, so it is kept on both paths:
//   When every step of an open initiative of a por_modulo project has landed (Merged, Released or Done, at least one),
//   Plania asks the owner once on the initiative: a human-only question «Revisa el módulo» with every step's photos
//   (the release reel's pictures, carried on Te toca's card), whether the steps went in on their photos or the owner
//   already accepted some of them. One per initiative (event modulo.revision). It is asked in the PO's name, so the
//   owner's answer («Quiero cambios», or his own words) wakes the PO on the initiative.
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { events, projects, tasks, type Project } from "../db/schema.js";
import { LANDED, OPEN_INITIATIVE, ST } from "../state/status.js";
import { velocidadOf } from "../runner/velocidad.js";
import { serviceAgent } from "../runner/events.js";
import { ask } from "../mcp/questions.js";
import { SYSTEM_ACTOR } from "../mcp/tx.js";
import { releaseReel, type ReelItem } from "../captures/probador.js";
import { defineWords, say } from "../words.js";

export const MODULE_REVIEW = "modulo.revision";

export const MODULE_REVIEW_WORDS = defineWords({
  es: {
    question: (title: string, n: number, onPhotos: number) =>
      `«${title}» está completo en la copia de prueba: ${n === 1 ? "su paso entró" : `sus ${n} pasos entraron`}${onPhotos ? ` (${onPhotos === n ? "todos" : onPhotos} con sus fotos, sin pedirte el visto bueno)` : ""}. Revisa el módulo entero antes de publicarlo.`,
    ok: "Se ve bien",
    changes: "Quiero cambios",
  },
  en: {
    question: (title: string, n: number, onPhotos: number) =>
      `«${title}» is complete in the test copy: ${n === 1 ? "its step went in" : `its ${n} steps went in`}${onPhotos ? ` (${onPhotos === n ? "all" : onPhotos} on their photos, without asking for your go-ahead)` : ""}. Review the whole module before publishing it.`,
    ok: "Looks good",
    changes: "I want changes",
  },
});

type Step = { key: string; title: string; status: string };

/** The open initiatives of a por_modulo project whose steps have all landed and that have no module review yet. */
async function due(db: Db, p: Project): Promise<{ id: string; key: string; title: string; steps: Step[] }[]> {
  const inits = await db
    .select({ id: tasks.id, key: tasks.key, title: tasks.title })
    .from(tasks)
    .where(and(eq(tasks.projectId, p.id), eq(tasks.kind, "initiative"), inArray(tasks.status, [...OPEN_INITIATIVE].filter((s) => s !== ST.onHold))));
  const out: { id: string; key: string; title: string; steps: Step[] }[] = [];
  for (const i of inits) {
    const steps = await db
      .select({ key: tasks.key, title: tasks.title, status: tasks.status })
      .from(tasks)
      .where(and(eq(tasks.parentId, i.id), eq(tasks.kind, "ticket"), sql`${tasks.status} <> ${ST.wontDo}`))
      .orderBy(tasks.phase, tasks.key);
    if (!steps.length || !steps.every((s) => (LANDED as readonly string[]).includes(s.status))) continue;
    const [seen] = await db.select({ id: events.id }).from(events).where(and(eq(events.taskId, i.id), eq(events.type, MODULE_REVIEW))).limit(1);
    if (!seen) out.push({ ...i, steps });
  }
  return out;
}

/** How many of these steps went into the test copy on their photos (accepted by the project's switch, not the owner). */
async function onPhotos(db: Db, projectId: string, keys: string[]): Promise<number> {
  if (!keys.length) return 0;
  const rows = await db
    .selectDistinct({ key: events.taskKey })
    .from(events)
    .where(and(eq(events.projectId, projectId), eq(events.type, "pr.merged"), inArray(events.taskKey, keys), sql`${events.payload}->>'by' = 'auto'`));
  return rows.length;
}

/** One pass: asks each due module's review. Returns the initiative keys asked. Never throws for one initiative. */
export async function sweepModuleReviews(db: Db): Promise<string[]> {
  const asked: string[] = [];
  const all = (await db.select().from(projects)).filter((p) => velocidadOf(p.settings).revision === "por_modulo");
  for (const p of all) {
    for (const i of await due(db, p)) {
      try {
        const n = await onPhotos(db, p.id, i.steps.map((s) => s.key));
        const w = say(MODULE_REVIEW_WORDS);
        // Asked in the PO's name, so the owner's answer («Quiero cambios» and his words) wakes the PO on the initiative.
        const po = await serviceAgent(db, "product-owner", { id: p.id, slug: p.slug });
        const actor = po ? { agent: po.slug, session_id: "modulo-revision", machine: "plania" } : SYSTEM_ACTOR;
        const r = (await ask(
          db,
          { project: p.slug, key: i.key, question: w.question(i.title, i.steps.length, n), options: [w.ok, w.changes], human_only: true, urgency: "soon" },
          { actor, system: true, tool: "modulo.revision", requestId: `modulo:${i.id}` },
        )) as { question_id?: string };
        await db.insert(events).values({ projectId: p.id, taskId: i.id, taskKey: i.key, type: MODULE_REVIEW, actor: SYSTEM_ACTOR, payload: { question_id: r.question_id ?? null, steps: i.steps.map((s) => s.key), on_photos: n } });
        asked.push(i.key);
      } catch (e) {
        console.log(`[module-review] ${p.slug}/${i.key}: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
      }
    }
  }
  return asked;
}

/** The module review questions among these, with every step's photos: question id → reel. */
export async function moduleReels(db: Db, questionIds: string[]): Promise<Map<string, ReelItem[]>> {
  const out = new Map<string, ReelItem[]>();
  if (!questionIds.length) return out;
  const rows = await db
    .select({ projectId: events.projectId, payload: events.payload, slug: projects.slug })
    .from(events)
    .innerJoin(projects, eq(projects.id, events.projectId))
    .where(and(eq(events.type, MODULE_REVIEW), sql`${events.payload}->>'question_id' in (${sql.join(questionIds.map((id) => sql`${id}`), sql`, `)})`));
  for (const r of rows) {
    const payload = r.payload as { question_id: string; steps?: string[] };
    const keys = payload.steps ?? [];
    const titled = keys.length ? await db.select({ key: tasks.key, title: tasks.title }).from(tasks).where(and(eq(tasks.projectId, r.projectId!), inArray(tasks.key, keys))) : [];
    const ordered = keys.map((k) => titled.find((t) => t.key === k)).filter((t): t is { key: string; title: string } => !!t);
    out.set(payload.question_id, await releaseReel(db, r.projectId!, r.slug, ordered));
  }
  return out;
}
