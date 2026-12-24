// PLA-I125-3: what was asked, one list per initiative, read from the plan's steps and what they promise (Done when, the
// sample's sentence, its steps to try it and its views). It is written once on the initiative (event initiative.asked)
// and every round tests that list; a step added later adds its things and changes none of the others.
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { checks, events, tasks, type Project, type Task } from "../../db/schema.js";
import { planOfInitiative } from "../../mcp/plan-step.js";
import { cambioOfStep, type PlanStep } from "../../mcp/stage-docs.js";
import { writeTx, type Ctx, type Q } from "../../mcp/tx.js";
import { ST } from "../../state/status.js";
import type { Muestra } from "../muestra.js";
import { flat } from "./texto.js";
import type { Asked } from "./tipos.js";

export const ASKED_EV = "initiative.asked";

const has = (text: string, name: string): boolean => ` ${flat(text)} `.includes(` ${flat(name)} `);

export type AskedStep = {
  key: string;
  title: string;
  esqueleto?: boolean;
  /** Everything the plan and the ticket say about the step, Done when first. */
  done_when: string[];
  muestra: Pick<Muestra, "frase" | "vistas" | "pasos"> | null;
  checks: { n: number; text: string }[];
};

const quotesOf = (s: string): string[] => [...s.matchAll(/«([^«»]{2,60})»/g)].map((m) => m[1]!.trim());
const capital = (s: string) => /^[¿¡]?\p{Lu}/u.test(s);
/** «Tu función y Tú contra la crítica» names two things. In Spanish only a name keeps its capital after «y», so a title
 *  like «Fecha y hora de la cita» stays one. */
export function namesIn(title: string): string[] {
  const quoted = quotesOf(title);
  if (quoted.length) return [...new Set(quoted)];
  const pieces = title.split(/\s+y\s+|\s*,\s+(?:y\s+)?/).map((x) => x.trim()).filter(Boolean);
  return pieces.length > 1 && pieces.every(capital) ? pieces : [title.trim()];
}
/** The plan uses it as a name the page shows: between «», with its capital inside a sentence, or before a colon. */
function shownAsName(name: string, texts: string[]): boolean {
  const re = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return texts.some((t) => quotesOf(t).some((q) => flat(q) === flat(name)) || (capital(name) && (new RegExp(`[\\p{L}\\p{N},]\\s+${re}(?![\\p{L}\\p{N}])`, "u").test(t) || new RegExp(`^${re}:`, "u").test(t))));
}
// A clause that says when, or that something is not there, promises nothing that must be seen.
const HEDGED = /(^|\s)(no|nunca|sin|ni|si|cuando|mientras|hasta|o|not|never|without|if|when|unless|or)(\s|$)/i;
/** The clauses of a text that promise something for certain. An «if …,» hedges the rest of its sentence. */
const promisesIn = (s: string) => s.split(/[;.](?:\s|$)/).flatMap((sentence) => { const all = sentence.split(/[,:](?:\s|$)/); const at = all.findIndex((c) => HEDGED.test(c)); return at < 0 ? all : all.slice(0, at); });
const SMALL = new Set("a al con de del el en es la las lo los que se su sus tu tus un una y the of in on is are and to with its your".split(" "));
/** A Done when item that says no more than that this is there: it names it, promises nothing else and denies nothing.
 *  «Una prueba con dos cuentas confirma que …» says more than a page can show, whatever words it uses. */
export function onlyShows(text: string, names: string[]): boolean {
  if (!names.some((n) => has(text, n)) || HEDGED.test(text)) return false;
  let rest = ` ${flat(text)} `;
  for (const n of names) rest = rest.replaceAll(` ${flat(n)} `, " ");
  return rest.split(" ").filter((w) => w && !SMALL.has(w)).length <= 4;
}
// The page's own frame is not a part anybody asked for.
const WHOLE_PAGE = /^(html|body|main|#root|#__next|\[role=["']?main["']?\])$/i;

/** The things one step was asked for. Pure. */
export function askedOfStep(s: AskedStep): Asked[] {
  const names = namesIn(s.title);
  const said = [...s.done_when, ...s.checks.map((c) => c.text), s.muestra?.frase ?? "", ...(s.muestra?.pasos ?? [])].filter(Boolean);
  const labels = (s.muestra?.vistas ?? []).map((v) => flat(v.label));
  const visible = quotesOf(s.title).length > 0 || names.some((n) => shownAsName(n, said) || labels.includes(flat(n)));
  const scrolls = [...new Set((s.muestra?.vistas ?? []).map((v) => v.scroll).filter((x): x is string => !!x && !WHOLE_PAGE.test(x.trim())))];
  const promised = [...s.done_when, ...s.checks.map((c) => c.text)].flatMap((t) => promisesIn(t).map((c) => ({ clause: c, quotes: quotesOf(c) })));
  return names.map((name, k): Asked => {
    const promises = promised.flatMap(({ clause, quotes }) => {
      const named = names.filter((n) => has(clause, n));
      const mine = names.length === 1 || (named.length ? named.includes(name) : false);
      return mine ? quotes.filter((q) => !names.some((n) => flat(n) === flat(q))) : [];
    });
    const own = [...new Set(promises)].slice(0, 8);
    return {
      key: names.length === 1 ? s.key : `${s.key}/${k + 1}`,
      step: s.key,
      name,
      words: s.muestra?.frase && names.length === 1 ? s.muestra.frase : (s.done_when[0] ?? s.checks[0]?.text ?? s.title),
      visible,
      selector: names.length === 1 && scrolls.length === 1 ? scrolls[0]! : null,
      promises: own,
      checks: s.checks.filter((c) => onlyShows(c.text, [name, ...own])).map((c) => c.n),
    };
  });
}

/** What was asked of an initiative, from its steps. The skeleton step only makes room for the others. */
export function askedOfSteps(steps: AskedStep[]): Asked[] {
  const real = steps.filter((s) => !s.esqueleto);
  return (real.length ? real : steps).flatMap(askedOfStep);
}

type StepRow = Pick<Task, "id" | "key" | "title" | "phase" | "seVe" | "cambio" | "muestra">;
function askedStepOf(t: StepRow, plan: PlanStep | null, own: { n: number; text: string }[]): AskedStep | null {
  const cambio = typeof t.seVe === "boolean" ? (t.seVe ? "se_ve" : "no_se_ve") : (t.cambio ?? (plan ? cambioOfStep(plan) : undefined));
  const muestra = t.muestra ?? plan?.muestra ?? null;
  // Nothing of it is on a screen: there is nothing a page could show.
  if (cambio === "no_se_ve" || cambio === "se_comporta" || (!cambio && !muestra)) return null;
  // The skeleton is the plan's mark; a title that says so covers the plans that were never marked.
  return { key: t.key, title: t.title, esqueleto: plan?.esqueleto ?? /^esqueleto\b/i.test(t.title), done_when: plan?.done_when ? [plan.done_when] : [], muestra, checks: own };
}

/** A ticket's Done when items as the screen sees them. about: it names something asked for on a screen, so a look is what
 *  proves it. proves: it says only that this is there, so the verdict's item about it closes it and nothing else is needed.
 *  Read from what was asked, never from words like «pantalla» or «aparece» (PLA-I125-3): FIL-I95's «una prueba con dos
 *  cuentas … nunca aparece la línea de otra persona» was ticked by a photo because of its «aparece». */
export async function askedChecks(tx: Q, t: StepRow & Pick<Task, "projectId" | "parentId">, muestra?: Muestra | null): Promise<{ about: Set<number>; proves: Set<number> }> {
  const rows = await tx.select({ n: checks.n, text: checks.text }).from(checks).where(eq(checks.taskId, t.id)).orderBy(checks.n);
  if (!rows.length) return { about: new Set(), proves: new Set() };
  const plan = t.parentId ? await planStepOf(tx, t) : null;
  const s = askedStepOf({ ...t, muestra: muestra ?? t.muestra }, plan, rows);
  const asked = s ? askedOfStep(s) : [];
  return { about: new Set(rows.filter((c) => asked.some((a) => [a.name, ...a.promises].some((n) => has(c.text, n)))).map((c) => c.n)), proves: new Set(asked.flatMap((a) => a.checks)) };
}
async function planStepOf(tx: Q, t: Pick<Task, "projectId" | "parentId" | "phase">): Promise<PlanStep | null> {
  if (!t.parentId || !t.phase) return null;
  const [ini] = await tx.select({ key: tasks.key }).from(tasks).where(eq(tasks.id, t.parentId)).limit(1);
  return (ini && (await planOfInitiative(tx, t.projectId, ini.key))?.[t.phase - 1]) || null;
}

/** The stored list; null when nobody asked for it yet. */
export async function storedAsked(db: Q, initiativeId: string): Promise<Asked[] | null> {
  const [row] = await db
    .select({ payload: events.payload })
    .from(events)
    .where(and(eq(events.taskId, initiativeId), eq(events.type, ASKED_EV)))
    .orderBy(desc(events.createdAt), desc(events.id))
    .limit(1);
  return (row?.payload as { asked?: Asked[] } | undefined)?.asked ?? null;
}

/** The initiative's list, written the first time. A step it does not know yet adds its things at the end. */
export async function askedOf(db: Db, p: Project, ini: { id: string; key: string }, ctx: Ctx): Promise<Asked[]> {
  return writeTx(db, p, ctx, async (tx, emit) => {
    const had = (await storedAsked(tx, ini.id)) ?? [];
    const rows = await tx
      .select()
      .from(tasks)
      .where(and(eq(tasks.parentId, ini.id), eq(tasks.kind, "ticket"), sql`${tasks.status} <> ${ST.wontDo}`))
      .orderBy(asc(tasks.phase), asc(tasks.createdAt));
    const plan = await planOfInitiative(tx, p.id, ini.key);
    const own = rows.length ? await tx.select({ taskId: checks.taskId, n: checks.n, text: checks.text }).from(checks).where(inArray(checks.taskId, rows.map((r) => r.id))).orderBy(checks.n) : [];
    const steps = rows.flatMap((t) => askedStepOf(t, (t.phase && plan?.[t.phase - 1]) || null, own.filter((c) => c.taskId === t.id)) ?? []);
    const known = new Set(had.map((a) => a.step));
    const more = askedOfSteps(steps).filter((a) => !known.has(a.step));
    // A step that was dropped is no longer asked for; its things stay in the stored list, with their keys.
    const live = new Set(rows.map((r) => r.key));
    const all = [...had, ...more];
    if (more.length) await emit(ASKED_EV, ini, { asked: all });
    return all.filter((a) => live.has(a.step));
  });
}
