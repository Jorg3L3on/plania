// PLA-I105-3: visual Done-when items close with photos and never stop the step.
//
// Which items those are is read from what was asked for on a screen (src/captures/veredicto/pedido.ts), never from words
// like «pantalla» or «aparece»: that match ticked FIL-I95's «una prueba con dos cuentas …» with a photo (PLA-I125-3).
// For a builder's run on a project Plania photographs (settings.capture), screenChecks says two sets:
//   - about: the item names something asked for. It is ticked by a visual or live result that carries a stored still of
//     this ticket (photoProof), or by finish naming it (check_ns) with the photos finish demands; any other result
//     leaves it open, with warning VISUAL_NEEDS_PHOTO naming the look tool;
//   - byVerdict: on a step of an initiative, the item says only that the asked thing is there. No builder ticks it:
//     finish leaves it waiting (checks.waiting_photos_at; it does not hold In review) and the verdict's item about it
//     closes it when the initiative is tested whole (settleVerdict, src/captures/veredicto/ronda.ts).
// The owner, the QA lane, a QA seat and the server itself keep their own rules (mayWaiveVisual).
import { and, eq, isNull } from "drizzle-orm";
import type { Muestra } from "../captures/muestra.js";
import { checks, type Project, type Task } from "../db/schema.js";
import { stillsOf } from "../captures/of-version.js";
import { stillsById } from "../captures/store.js";
import { isRunSession } from "../runner/run-session.js";
import type { Ctx, Q } from "./tx.js";
import { mayWaiveVisual } from "./visual-check.js";

const STILL_LINK = /\/captures\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.png(?:[?#].*)?$/i;
export const stillIdsOf = (attachments: readonly string[] | undefined): string[] => [...new Set((attachments ?? []).map((a) => STILL_LINK.exec(a.trim())?.[1]?.toLowerCase()).filter((x): x is string => !!x))];
export const VISUAL_NEEDS_PHOTO_HINT =
  "a visual item is proven by photos: call look {views}, open the stills, then add_result kind visual with commit (the one they were taken at), attachments (the stills' image_url) and check_ns, or name it in finish's check_ns with those photos taken. Never ask the owner to accept them unseen";

export const BY_VERDICT_HINT = "leave these open: Plania closes them itself when it tests the whole initiative on its page. They do not stop finish. One it cannot check is the owner's, on the final review";

/** A ticket's items about its screen (about), and the ones only the initiative's verdict closes (byVerdict). muestra: the
 *  one being delivered, when the ticket does not hold it yet. */
export async function screenChecks(tx: Q, p: Pick<Project, "settings">, t: Task, muestra?: Muestra | null): Promise<{ about: Set<number>; byVerdict: Set<number> }> {
  // Loaded when asked for: the plan's reader and this file reach each other.
  const { askedChecks } = await import("../captures/veredicto/pedido.js");
  const { about, proves } = await askedChecks(tx, t, muestra);
  return { about, byVerdict: t.parentId && p.settings?.capture?.pages?.length ? proves : new Set() };
}

/** The photo rule is for a builder's run on a project Plania can photograph. */
export async function photoRuleApplies(tx: Q, p: Pick<Project, "settings">, ctx: Ctx): Promise<boolean> {
  if (!p.settings?.capture) return false;
  if (ctx.human || ctx.system) return false;
  if (!isRunSession(ctx.actor?.session_id) && !isRunSession(ctx.runSession)) return false;
  return !(await mayWaiveVisual(tx, ctx));
}

/** A visual or live result that carries at least one stored still of this ticket, of the result's commit, taken on a
 * clean worktree when it is a builder's look. */
export async function photoProof(tx: Q, t: Pick<Task, "id">, r: { kind: string; attachments?: readonly string[]; commit?: string | null }): Promise<boolean> {
  if (r.kind !== "visual" && r.kind !== "live") return false;
  const ids = stillIdsOf(r.attachments);
  if (!ids.length) return false;
  // PLA-I125-7: of that commit and no other. A result that names none proves nothing: it was tied by the still's ticket
  // alone, so a photo of any earlier commit ticked the check.
  return stillsOf(await stillsById(tx, ids), r.commit).some((s) => s.taskId === t.id);
}

// A builder asking the owner to accept a visual item nobody looked at. The words that give it away, in the two
// languages runs write in: it could not look, or it offers something "as proof" / "to be taken as good".
const UNSEEN =
  /\b(sin (medir|ver|mirar|abrir|probar|comprobar)|no (pude|puedo|pudimos|se pudo|logr[ée]) (medir|ver|mirar|abrir|levantar|arrancar|probar|comprobar|crear|tomar)\w*|no me dej\w+|como prueba|dar(las|los|la|lo)? por (buen|v[áa]lid)\w+|por buenas?|could ?n[o']t (measure|see|look|open|start|verify|take)|unable to (measure|see|look|open|start|verify)|without (measuring|seeing|looking|opening|verifying)|as proof|accept (it|them) (unseen|without))\b/i;
/** ask: a builder's run asks the owner to stand in for photos of an open visual item. */
export async function asksToAcceptUnseen(tx: Q, p: Pick<Project, "settings">, t: Task, text: string, ctx: Ctx): Promise<number[] | null> {
  if (!UNSEEN.test(text)) return null;
  if (!(await photoRuleApplies(tx, p, ctx))) return null;
  const { about } = await screenChecks(tx, p, t);
  const open = (await tx.select({ n: checks.n }).from(checks).where(and(eq(checks.taskId, t.id), eq(checks.done, false), isNull(checks.waivedAt))).orderBy(checks.n)).filter((c) => about.has(c.n));
  return open.length ? open.map((c) => c.n) : null;
}
