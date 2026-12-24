// PLA-I82-13 (guided test 4): with settings.velocidad.revision = por_modulo, one initiative's six steps were accepted on
// their photos into the test copy and the initiative then left the Panel with no review for the owner; another, under
// the same setting, asked for every step (its steps touched payments, a risk). The promise of «por módulo» is one
// review per module, so it is kept on both paths:
//   When every step of an open initiative of a por_modulo project has landed (Merged, Released or Done, at least one),
//   Plania asks the owner once on the initiative: a human-only question «Revisa el módulo» with every step's photos
//   (the release reel's pictures, carried on Te toca's card), whether the steps went in on their photos or the owner
//   already accepted some of them. One per initiative (event modulo.revision). It is asked in the PO's name, so the
//   owner's answer («Quiero cambios», or his own words) wakes the PO on the initiative.
// PLA-I99-3: and only once the initiative's close passed (closeCleared), when the project has a close at all.
// PLA-I88-19: the question says «antes de publicarlo», so it is only true while a step is still unpublished (Merged).
//   It is not asked when every step is already Released or Done, and an open one is withdrawn (closed as answered by
//   the system) once its initiative closes or every step is published: five such cards on closed, live initiatives
//   kept Te toca's count at 7 when one thing waited.
import { and, desc, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { events, projects, questions, tasks, type Project } from "../db/schema.js";
import { LANDED, OPEN_INITIATIVE, ST, TERMINAL } from "../state/status.js";
import { velocidadOf } from "../runner/velocidad.js";
import { serviceAgent } from "../runner/events.js";
import { ask } from "../mcp/questions.js";
import { SYSTEM_ACTOR, recordEvent, writeTx, type Ctx } from "../mcp/tx.js";
import { defineWords, say } from "../words.js";
import { agentWaivers } from "./auto-accept.js";
import { closeCleared } from "../runner/close-ready.js";
import { closeShownOf } from "../runner/close-qa.js";
import { isOneBranch } from "../runner/one-branch.js";
import { MODULE_REVIEW } from "../runner/review-marks.js";
import { anyAtEnd } from "../asking/levels.js";
import { mismatchedOf, ownerLooks } from "../asking/at-end.js";
import type { Assumed } from "../asking/assumed.js";
import { sinMarcas } from "../captures/preguntas.js";
import { closePhotos, finalProof, type FotoCambio, type FotosDelCambio } from "../captures/proof.js";

export { MODULE_REVIEW };
// PLA-I99-12: the landing (src/api/landing.ts) asks the same question before it asks this review.
export { closeCleared };

export const MODULE_REVIEW_WORDS = defineWords({
  es: {
    question: (title: string, n: number, onPhotos: number) =>
      `«${title}» está completo en la copia de prueba: ${n === 1 ? "su paso entró" : `sus ${n} pasos entraron`}${onPhotos ? ` (${onPhotos === n ? "todos" : onPhotos} con sus fotos, sin pedirte el visto bueno)` : ""}. Revisa el módulo entero antes de publicarlo.`,
    // PLA-I99-12 (ADR 0022): an initiative on one branch has not gone into the test copy yet: the owner's «Se ve bien»
    // is what puts it there.
    questionOne: (title: string, n: number, onPhotos: number) =>
      `«${title}» está completo: ${n === 1 ? "su paso está aprobado" : `sus ${n} pasos están aprobados`}${onPhotos ? ` (${onPhotos === n ? "todos" : onPhotos} con sus fotos, sin pedirte el visto bueno)` : ""}. Revisa el módulo entero: con «Se ve bien» entra completo a la copia de prueba.`,
    // PLA-I108-6: «Al final». The product owner approved the steps; this is the owner's one card for the initiative.
    questionFinal: (title: string, n: number, byPo: number, landed: boolean) =>
      `«${title}» está terminada: PO aprobó ${byPo === n ? (n === 1 ? "su paso" : `sus ${n} pasos`) : `${byPo} de sus ${n} pasos`} con las comprobaciones en verde, sin pedirte nada. Mira las fotos del cambio y lo que se asumió. ${landed ? "Ya está en la copia de prueba; publicar sigue siendo tuyo." : "Con «Se ve bien» entra completa a la copia de prueba; publicar sigue siendo tuyo."}`,
    ok: "Se ve bien",
    changes: "Quiero cambios",
    // PLA-I101-2/3: steps that went in without the owner seeing the change or with a point left unchecked.
    sinFoto: (titles: string[]) => ` Sin foto del cambio (míralos en la copia de prueba): ${titles.map((t) => `«${t}»`).join(", ")}.`,
    sinComprobar: (items: string) => ` Puntos que el equipo dejó sin comprobar: ${items}.`,
    item: (title: string, text: string, reason: string) => `«${title}»: «${text}»${reason ? ` (${reason})` : ""}`,
    // PLA-I99-4: what the initiative's close found, said in the question for a reader without the card.
    qa: (n: number) => (n === 0 ? " QA revisó la iniciativa completa y no encontró nada que corregir." : ` QA revisó la iniciativa completa y dejó ${n === 1 ? "1 hallazgo" : `${n} hallazgos`}: míralos abajo.`),
  },
  en: {
    question: (title: string, n: number, onPhotos: number) =>
      `«${title}» is complete in the test copy: ${n === 1 ? "its step went in" : `its ${n} steps went in`}${onPhotos ? ` (${onPhotos === n ? "all" : onPhotos} on their photos, without asking for your go-ahead)` : ""}. Review the whole module before publishing it.`,
    questionOne: (title: string, n: number, onPhotos: number) =>
      `«${title}» is complete: ${n === 1 ? "its step is approved" : `its ${n} steps are approved`}${onPhotos ? ` (${onPhotos === n ? "all" : onPhotos} on their photos, without asking for your go-ahead)` : ""}. Review the whole module: with «Looks good» it goes into the test copy whole.`,
    questionFinal: (title: string, n: number, byPo: number, landed: boolean) =>
      `«${title}» is finished: the product owner approved ${byPo === n ? (n === 1 ? "its step" : `its ${n} steps`) : `${byPo} of its ${n} steps`} on green checks, without asking you anything. Look at the pictures of the change and at what was assumed. ${landed ? "It is already in the test copy; publishing is still yours." : "With «Looks good» it goes into the test copy whole; publishing is still yours."}`,
    ok: "Looks good",
    changes: "I want changes",
    sinFoto: (titles: string[]) => ` No photo of the change (look at them in the test copy): ${titles.map((t) => `«${t}»`).join(", ")}.`,
    sinComprobar: (items: string) => ` Points the team left unchecked: ${items}.`,
    item: (title: string, text: string, reason: string) => `«${title}»: «${text}»${reason ? ` (${reason})` : ""}`,
    qa: (n: number) => (n === 0 ? " QA reviewed the whole initiative and found nothing to fix." : ` QA reviewed the whole initiative and left ${n === 1 ? "1 finding" : `${n} findings`}: see them below.`),
  },
});

type Step = { id?: string; key: string; title: string; status: string; sinFoto?: boolean; cambio?: string | null };

/** The open initiatives of a por_modulo project whose steps have all landed and that have no module review yet. */
async function due(db: Db, p: Project): Promise<{ id: string; key: string; title: string; steps: Step[] }[]> {
  const inits = await db
    .select({ id: tasks.id, key: tasks.key, title: tasks.title })
    .from(tasks)
    .where(and(eq(tasks.projectId, p.id), eq(tasks.kind, "initiative"), inArray(tasks.status, [...OPEN_INITIATIVE].filter((s) => s !== ST.onHold))));
  const out: { id: string; key: string; title: string; steps: Step[] }[] = [];
  for (const i of inits) {
    const steps = await db
      .select({ id: tasks.id, key: tasks.key, title: tasks.title, status: tasks.status, cambio: tasks.cambio, sinFoto: sql<boolean>`coalesce((${tasks.probador}->>'sin_foto')::boolean, false)` })
      .from(tasks)
      .where(and(eq(tasks.parentId, i.id), eq(tasks.kind, "ticket"), sql`${tasks.status} <> ${ST.wontDo}`))
      .orderBy(tasks.phase, tasks.key);
    if (!steps.length || !steps.every((s) => (LANDED as readonly string[]).includes(s.status))) continue;
    // PLA-I99-12 (ADR 0022): an initiative on one branch is reviewed before its one pull request lands, never after
    // (src/api/landing.ts asks it).
    if (await isOneBranch(db, i.id)) continue;
    // PLA-I88-19: nothing left to publish, so nothing to review before publishing.
    if (!steps.some((s) => s.status === ST.merged)) continue;
    // PLA-I108-6: the owner approves once. He accepted every step himself on the screen: no review on top of it. And a
    // project that reviews per step is asked only for the steps the product owner approved for him («Al final»).
    const how = await acceptedHow(db, p.id, steps.map((s) => s.key));
    if (how.owner === steps.length) continue;
    if (velocidadOf(p.settings).revision !== "por_modulo" && how.po === 0) continue;
    // PLA-I111-5: only internal steps, in on green checks, and no route mismatch: nothing for him to look at.
    const mis = await mismatchedOf(db, steps.map((s) => s.id));
    if (!ownerLooks(steps.map((s) => ({ cambio: s.cambio, mismatch: mis.has(s.id) })))) continue;
    const [seen] = await db.select({ id: events.id }).from(events).where(and(eq(events.taskId, i.id), eq(events.type, MODULE_REVIEW))).limit(1);
    // PLA-I99-3: the owner is asked only after the initiative's close passed on its branch (src/runner/close.ts).
    if (!seen && (await closeCleared(db, p, i.id))) out.push({ ...i, steps });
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

/** PLA-I108-6: how these steps went into the test copy, by each step's newest merge: the owner's own Aceptar on the
 *  screen, the product owner's approval under «Al final», or anything else (a switch, a merge outside Plania). */
async function acceptedHow(db: Db, projectId: string, keys: string[]): Promise<{ owner: number; po: number }> {
  if (!keys.length) return { owner: 0, po: 0 };
  const rows = await db
    .select({ key: events.taskKey, by: sql<string | null>`${events.payload}->>'by'`, id: events.id })
    .from(events)
    .where(and(eq(events.projectId, projectId), eq(events.type, "pr.merged"), inArray(events.taskKey, keys)))
    .orderBy(events.id);
  const newest = new Map<string, string | null>();
  for (const r of rows) if (r.key) newest.set(r.key, r.by);
  const all = [...newest.values()];
  return { owner: all.filter((b) => b === "screen").length, po: all.filter((b) => b === "po").length };
}

export const WITHDRAWN_MODULE_REVIEW = "Withdrawn: the module is already published or its initiative is closed";

/** PLA-I88-19: closes open module reviews whose initiative is closed or whose steps are all published. Returns their initiative keys. */
export async function withdrawStaleModuleReviews(db: Db): Promise<string[]> {
  const asked = await db
    .select({ projectId: events.projectId, taskId: events.taskId, payload: events.payload })
    .from(events)
    .where(eq(events.type, MODULE_REVIEW));
  const out: string[] = [];
  for (const a of asked) {
    const qid = (a.payload as { question_id?: unknown }).question_id;
    if (typeof qid !== "string" || !a.taskId || !a.projectId) continue;
    const [q] = await db.select({ id: questions.id }).from(questions).where(and(eq(questions.id, qid), isNull(questions.answeredAt))).limit(1);
    if (!q) continue;
    const [i] = await db.select({ id: tasks.id, key: tasks.key, status: tasks.status }).from(tasks).where(eq(tasks.id, a.taskId)).limit(1);
    if (!i) continue;
    const closed = (TERMINAL as readonly string[]).includes(i.status);
    if (!closed) {
      // PLA-I99-12: a review asked before the landing stays while its steps wait In review; the landing sweep
      // withdraws one that a later delivery made stale.
      if (await isOneBranch(db, i.id)) {
        const waiting = await db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.parentId, i.id), eq(tasks.kind, "ticket"), eq(tasks.status, ST.inReview))).limit(1);
        if (waiting.length) continue;
      }
      const steps = await db
        .select({ status: tasks.status })
        .from(tasks)
        .where(and(eq(tasks.parentId, i.id), eq(tasks.kind, "ticket"), sql`${tasks.status} <> ${ST.wontDo}`));
      // Still a step to publish, or a step not landed yet: the review stays.
      if (!steps.length || !steps.every((s) => s.status === ST.released || s.status === ST.done)) continue;
    }
    try {
      const [p] = await db.select().from(projects).where(eq(projects.id, a.projectId)).limit(1);
      if (!p) continue;
      if (await withdrawReview(db, p, i, qid)) out.push(i.key);
    } catch (e) {
      console.log(`[module-review] withdraw ${i.key}: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    }
  }
  return out;
}

/** Closes one open module review as answered by the system. True when it was open. */
export async function withdrawReview(db: Db, p: Pick<Project, "id" | "slug">, i: { id: string; key: string }, qid: string, why: string = WITHDRAWN_MODULE_REVIEW): Promise<boolean> {
  const n = await writeTx(db, p, { actor: SYSTEM_ACTOR, system: true, requestId: `modulo-retirado:${qid}`, tool: "jobs.heartbeat" } satisfies Ctx, async (tx, emit) => {
    const open = await tx
      .update(questions)
      .set({ answer: why, answeredBy: SYSTEM_ACTOR, answeredAt: sql`now()` })
      .where(and(eq(questions.id, qid), isNull(questions.answeredAt)))
      .returning({ id: questions.id });
    for (const r of open) await emit("question.answered", { id: i.id, key: i.key }, { question_id: r.id, answer: why, withdrawn: true });
    return open.length;
  });
  return n > 0;
}

/** PLA-I101-2: the steps the owner should look at himself, named after the question. */
function unseen(steps: Step[]): string {
  const w = say(MODULE_REVIEW_WORDS);
  const blind = steps.filter((s) => s.sinFoto).map((s) => s.title);
  return blind.length ? w.sinFoto(blind) : "";
}

/** PLA-I101-3: the checks an agent waived on its own (they no longer hold a step under por_modulo), with their reasons. */
async function unchecked(db: Db, steps: Step[]): Promise<string> {
  const w = say(MODULE_REVIEW_WORDS);
  const items: string[] = [];
  for (const s of steps) if (s.id) for (const c of await agentWaivers(db, s.id)) items.push(w.item(s.title, c.text, c.reason.slice(0, 160)));
  return items.length ? w.sinComprobar(items.join("; ")) : "";
}

/** PLA-I99-4: the close's QA line for the question, when a QA run walked the initiative. */
async function qaLine(db: Db, initiativeId: string): Promise<string> {
  const shown = await closeShownOf(db, initiativeId);
  return shown?.qa ? say(MODULE_REVIEW_WORDS).qa(shown.findings.length) : "";
}

/** Asks one module review and writes its marker. round: an initiative on one branch may be reviewed again after a
 *  later delivery (PLA-I99-12); each round is its own question. */
export async function askModuleReview(db: Db, p: Project, i: { id: string; key: string; title: string; steps: Step[] }, o: { onPhotos: number; byPo?: number; oneBranch?: boolean; round?: string }): Promise<string | null> {
  const w = say(MODULE_REVIEW_WORDS);
  // Asked in the PO's name, so the owner's answer («Quiero cambios» and his words) wakes the PO on the initiative.
  const po = await serviceAgent(db, "product-owner", { id: p.id, slug: p.slug });
  const actor = po ? { agent: po.slug, session_id: "modulo-revision", machine: "plania" } : SYSTEM_ACTOR;
  // PLA-I108-6: steps the product owner approved make it the owner's one card for the whole initiative.
  const lead = o.byPo ? w.questionFinal(i.title, i.steps.length, o.byPo, !o.oneBranch) : o.oneBranch ? w.questionOne(i.title, i.steps.length, o.onPhotos) : w.question(i.title, i.steps.length, o.onPhotos);
  const r = (await ask(
    db,
    { project: p.slug, key: i.key, question: (lead + unseen(i.steps) + (await unchecked(db, i.steps)) + (await qaLine(db, i.id))).slice(0, 1900), options: [w.ok, w.changes], human_only: true, urgency: "soon" },
    { actor, system: true, tool: "modulo.revision", requestId: `modulo:${i.id}${o.round ? `:${o.round}` : ""}` },
    o.oneBranch ? { ownWords: true, again: true } : {},
  )) as { question_id?: string };
  // PLA-I98-6: through writeTx (recordEvent), so the bus and the loop hear the marker.
  await recordEvent(db, p, { actor: SYSTEM_ACTOR, system: true, tool: "modulo.revision" }, MODULE_REVIEW, { id: i.id, key: i.key }, { question_id: r.question_id ?? null, steps: i.steps.map((s) => s.key), on_photos: o.onPhotos, ...(o.byPo ? { by_po: o.byPo } : {}), ...(o.oneBranch ? { before_landing: true } : {}) });
  return r.question_id ?? null;
}

/** One pass: asks each due module's review. Returns the initiative keys asked. Never throws for one initiative. */
export async function sweepModuleReviews(db: Db): Promise<string[]> {
  const asked: string[] = [];
  const all = (await db.select().from(projects)).filter((p) => velocidadOf(p.settings).revision === "por_modulo" || anyAtEnd(p.settings));
  for (const p of all) {
    for (const i of await due(db, p)) {
      try {
        const keys = i.steps.map((s) => s.key);
        await askModuleReview(db, p, i, { onPhotos: await onPhotos(db, p.id, keys), byPo: (await acceptedHow(db, p.id, keys)).po });
        asked.push(i.key);
      } catch (e) {
        console.log(`[module-review] ${p.slug}/${i.key}: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
      }
    }
  }
  return asked;
}

/** PLA-I99-4: what the module review card shows from the initiative's close: QA's findings, each with the title of the
 *  step it names, and its photos of the whole app at the version he is asked about (PLA-I125-1: they were dropped here,
 *  so a final review showed older ones). The screen draws none of them on its own yet. */
export type CloseCard = {
  photos: Pick<FotoCambio, "label" | "path" | "viewport" | "image_url" | "commit" | "taken_at">[];
  findings: { step: string | null; step_title: string | null; what: string; where: string; blocks: boolean }[];
  notes: string | null;
  qa: boolean;
};
export async function moduleCloses(db: Db, questionIds: string[]): Promise<Map<string, CloseCard>> {
  const out = new Map<string, CloseCard>();
  if (!questionIds.length) return out;
  const rows = await db
    .select({ taskId: events.taskId, projectId: events.projectId, payload: events.payload, slug: projects.slug })
    .from(events)
    .innerJoin(projects, eq(projects.id, events.projectId))
    .where(and(eq(events.type, MODULE_REVIEW), sql`${events.payload}->>'question_id' in (${sql.join(questionIds.map((id) => sql`${id}`), sql`, `)})`));
  for (const r of rows) {
    if (!r.taskId) continue;
    const shown = await closeShownOf(db, r.taskId);
    if (!shown) continue;
    const photos = await closePhotos(db, r.slug, r.taskId);
    if (!shown.qa && !photos.length) continue;
    const keys = [...new Set(shown.findings.map((f) => f.step).filter((k): k is string => !!k))];
    const titled = keys.length ? await db.select({ key: tasks.key, title: tasks.title }).from(tasks).where(and(eq(tasks.projectId, r.projectId!), inArray(tasks.key, keys))) : [];
    out.set((r.payload as { question_id: string }).question_id, {
      photos: photos.map(({ label, path, viewport, image_url, commit, taken_at }) => ({ label, path, viewport, image_url, commit, taken_at })),
      findings: shown.findings.map((f) => ({ ...f, step_title: titled.find((t) => t.key === f.step)?.title ?? null })),
      notes: shown.notes,
      qa: shown.qa,
    });
  }
  return out;
}

// ---- PLA-I108-6: the owner's one card for the whole initiative (src/asking/at-end.ts has the whole picture)

/**
 * PLA-I109-2: «Fotos del cambio» for the owner's final card, by review question id: every step of the initiative in
 * order, with its builder's own photos of the change (framed on the part that changed), and the steps that change no
 * screen said as such (src/captures/proof.ts, only of the version he is asked about), and the close's findings. No before, no pass after the close, no
 * regression gallery.
 */
export async function finalFotos(db: Db, questionIds: string[]): Promise<{ closes: Map<string, CloseCard>; fotos: Map<string, FotosDelCambio> }> {
  const [fotos, closes] = await Promise.all([initiativeFotos(db, questionIds).catch(() => new Map<string, FotosDelCambio>()), moduleCloses(db, questionIds).catch(() => new Map<string, CloseCard>())]);
  return { closes, fotos };
}

/**
 * PLA-I121-1: when the owner last asked for changes on this initiative, before this question: the photos he had already
 * seen by then are old. A review Plania withdrew was never answered by him, and «Se ve bien» rejects nothing: neither
 * counts. Null on a first review.
 */
async function changesAskedAt(db: Db, taskId: string, questionId: string): Promise<Date | null> {
  const [q] = await db.select({ askedAt: questions.askedAt }).from(questions).where(eq(questions.id, questionId)).limit(1);
  if (!q) return null;
  const answered = await db
    .select({ answer: questions.answer, by: questions.answeredBy, at: questions.answeredAt })
    .from(questions)
    .innerJoin(events, and(eq(events.taskId, questions.taskId), eq(events.type, MODULE_REVIEW), sql`${events.payload}->>'question_id' = ${questions.id}::text`))
    .where(and(eq(questions.taskId, taskId), ne(questions.id, questionId), isNotNull(questions.answeredAt), sql`${questions.askedAt} < ${q.askedAt.toISOString()}::timestamptz`))
    .orderBy(desc(questions.answeredAt));
  const ok: string[] = [MODULE_REVIEW_WORDS.es.ok, MODULE_REVIEW_WORDS.en.ok];
  return answered.find((a) => a.by?.agent !== SYSTEM_ACTOR.agent && !ok.includes(String(a.answer ?? "").trim()))?.at ?? null;
}

/**
 * PLA-I122: what the owner already answered on this initiative's reviews before this question, newest first, and which
 * round this question is. A review Plania withdrew was never answered by him and is no round.
 */
export async function reviewRounds(db: Db, questionId: string): Promise<{ round: number; said: { n: number; at: Date; answer: string }[] }> {
  const [q] = await db.select({ taskId: questions.taskId, askedAt: questions.askedAt }).from(questions).where(eq(questions.id, questionId)).limit(1);
  if (!q) return { round: 1, said: [] };
  const rows = await db
    .select({ answer: questions.answer, by: questions.answeredBy, at: questions.answeredAt })
    .from(questions)
    .innerJoin(events, and(eq(events.taskId, questions.taskId), eq(events.type, MODULE_REVIEW), sql`${events.payload}->>'question_id' = ${questions.id}::text`))
    .where(and(eq(questions.taskId, q.taskId), ne(questions.id, questionId), isNotNull(questions.answeredAt), sql`${questions.askedAt} < ${q.askedAt.toISOString()}::timestamptz`))
    .orderBy(questions.answeredAt);
  const said = rows.filter((r) => r.by?.agent !== SYSTEM_ACTOR.agent && r.answer && r.at).map((r, i) => ({ n: i + 1, at: r.at!, answer: sinMarcas(r.answer!) }));
  return { round: said.length + 1, said: said.reverse() };
}

/** The initiatives of these review questions, each with its photos of the change. */
async function initiativeFotos(db: Db, questionIds: string[]): Promise<Map<string, FotosDelCambio>> {
  const out = new Map<string, FotosDelCambio>();
  if (!questionIds.length) return out;
  const rows = await db
    .select({ taskId: events.taskId, taskKey: events.taskKey, payload: events.payload, slug: projects.slug })
    .from(events)
    .innerJoin(projects, eq(projects.id, events.projectId))
    .where(and(eq(events.type, MODULE_REVIEW), sql`${events.payload}->>'question_id' in (${sql.join(questionIds.map((id) => sql`${id}`), sql`, `)})`));
  for (const r of rows) {
    if (!r.taskId || !r.taskKey) continue;
    const { question_id } = r.payload as { question_id: string };
    const read = await finalProof(db, r.slug, r.taskKey, await changesAskedAt(db, r.taskId, question_id));
    if (read?.pasos.length) out.set(question_id, read);
  }
  return out;
}

/** What the owner's one card adds to a module review: what was assumed, and how many steps the product owner approved. */
export type FinalCard = { assumed: Assumed[]; by_po: number; steps: number };

/** The final cards among these questions (module reviews), by question id. */
export async function finalCards(db: Db, questionIds: string[]): Promise<Map<string, FinalCard>> {
  const out = new Map<string, FinalCard>();
  if (!questionIds.length) return out;
  const rows = await db
    .select({ taskId: events.taskId, taskKey: events.taskKey, projectId: events.projectId, payload: events.payload })
    .from(events)
    .where(and(eq(events.type, MODULE_REVIEW), sql`${events.payload}->>'question_id' in (${sql.join(questionIds.map((id) => sql`${id}`), sql`, `)})`));
  // Loaded here: what was assumed reads the stage data, which reaches this file (an import cycle).
  const { assumedOf } = await import("../asking/assumed.js");
  for (const r of rows) {
    if (!r.taskId || !r.taskKey || !r.projectId) continue;
    const x = r.payload as { question_id: string; by_po?: number; steps?: string[] };
    out.set(x.question_id, { assumed: await assumedOf(db, r.projectId, { id: r.taskId, key: r.taskKey }), by_po: Number(x.by_po ?? 0), steps: x.steps?.length ?? 0 });
  }
  return out;
}
