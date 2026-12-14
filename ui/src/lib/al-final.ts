// PLA-I108-6: the words of «Al final» on the screen, in both languages (lib/i18n.ts), and their pure shaping: the
// prediction on the ficha once the plan is delivered, the owner's one card at the end («Lo que asumí», Publicar) and
// why the automatic accept stopped on a step. No "@/" imports: a test reads this file with node.
import { defineWords, words } from "./i18n.js";

export type PrevisionPaso = { title: string; n: number; motivo: "fijo" | "siempre"; kinds: string[] };
export type Prevision = { kind: "al_final"; po: boolean } | { kind: "pasos"; pasos: PrevisionPaso[]; resto: number };
export type Asumido = { question: string; answer: string; step: string | null; from: "plan" | "build" };
export type FinalCard = { assumed: Asumido[]; by_po: number; steps: number };
export type AcceptHold = { at: string; reason: string; waits: boolean };
// PLA-I108 (join): the initiative's single before-and-after pass (src/captures/initiative-pass.ts initiativePhotosRead),
// as much of it as the card's shaping reads. The views themselves are El Probador's pairs (lib/api.ts ParVista).
export type FotosVista = { key: string; label: string; kind: "nueva" | "cambio" | "igual" | "sin_antes" | "error" };
export type FotosFinal<V extends FotosVista = FotosVista> = { state: "none" | "tomando" | "lista"; stale: boolean; error: string | null; vistas: V[] };

export const AL_FINAL_WORDS = defineWords({
  es: {
    // The prediction.
    previsionCap: "Cuándo te va a necesitar",
    alFinalPo: "Esta no te va a necesitar hasta el final: PO aprueba cada paso con las comprobaciones en verde y tú la revisas entera una sola vez.",
    alFinal: "Esta no te va a necesitar hasta el final: los pasos entran solos con sus pruebas y tú la revisas entera una sola vez.",
    pasoFijo: (n: number, title: string, why: string) => `El paso ${n}, «${title}», te va a preguntar: ${why}.`,
    pasoSiempre: (n: number, title: string) => `El paso ${n}, «${title}», te va a pedir que lo aceptes: lo tienes en «Siempre».`,
    resto: (n: number) => (n === 1 ? "El otro paso sigue sin ti." : `Los otros ${n} pasos siguen sin ti.`),
    esPrevision: "Es una previsión: lo decide lo que cada paso toque de verdad.",
    kinds: { payments: "toca pagos", deleting_data: "toca datos guardados", sign_in: "toca el inicio de sesión", releases: "cambia cómo se publica" } as Record<string, string>,
    kindsJoin: " y ",
    // The owner's one card.
    asumidoCap: "Lo que asumí",
    asumidoWho: "PO decidió esto por ti mientras se construía. Si algo no es así, pide cambios.",
    asumidoPlan: "Del plan",
    asumidoPaso: (title: string) => `En «${title}»`,
    asumidoNada: "No hubo que asumir nada: no quedó ninguna decisión abierta.",
    aprobarPublicar: "Aprobar y publicar",
    aprobarPublicarHint: "Publicar sigue siendo tuyo: se abre para que lo confirmes.",
    // The one before and after of the whole initiative, on the same card.
    fotosCap: "Antes y después",
    fotosResumen: (n: number, nuevas: number, cambian: number) =>
      `${n === 1 ? "1 pantalla de la iniciativa completa" : `${n} pantallas de la iniciativa completa`}${nuevas || cambian ? `: ${[nuevas ? (nuevas === 1 ? "1 nueva" : `${nuevas} nuevas`) : "", cambian ? (cambian === 1 ? "1 cambió" : `${cambian} cambiaron`) : ""].filter(Boolean).join(", ")}` : ""}.`,
    fotosTomando: "Plania está tomando las fotos del antes y el después. Aparecen aquí en cuanto estén.",
    fotosNinguna: "Esta iniciativa no tiene fotos del antes y el después: ningún paso dijo qué pantalla mostrar.",
    fotosViejas: "Estas fotos son de antes del último cambio. Plania las vuelve a tomar cuando termine de comprobarlo.",
    fotosViejasTomando: "Estas fotos son de antes del último cambio. Plania está tomando las nuevas.",
    fotosFallo: "Alguna foto no salió. Lo demás está completo.",
    fotosVistas: "Pantallas de la iniciativa",
    fotosGrande: "Ver grande",
    fotosCerrar: "Cerrar",
    // A step's holds.
    holdCap: "Por qué no se aceptó solo",
    holdWaits: "Por qué todavía no se aceptó solo",
    holdAt: (at: string) => `(${at})`,
    holdMore: (n: number) => (n === 1 ? "Antes se detuvo 1 vez más" : `Antes se detuvo ${n} veces más`),
  },
  en: {
    previsionCap: "When it will need you",
    alFinalPo: "This one will not need you until the end: the product owner approves each step on green checks and you review it whole, once.",
    alFinal: "This one will not need you until the end: the steps go in by themselves on their tests and you review it whole, once.",
    pasoFijo: (n: number, title: string, why: string) => `Step ${n}, «${title}», will ask you: ${why}.`,
    pasoSiempre: (n: number, title: string) => `Step ${n}, «${title}», will ask you to accept it: you have it at «Always».`,
    resto: (n: number) => (n === 1 ? "The other step goes on without you." : `The other ${n} steps go on without you.`),
    esPrevision: "It is a prediction: what each step really touches decides.",
    kinds: { payments: "it touches payments", deleting_data: "it touches stored data", sign_in: "it touches sign-in", releases: "it changes how it ships" } as Record<string, string>,
    kindsJoin: " and ",
    asumidoCap: "What I assumed",
    asumidoWho: "The product owner decided this for you while it was built. If something is not so, ask for changes.",
    asumidoPlan: "From the plan",
    asumidoPaso: (title: string) => `On «${title}»`,
    asumidoNada: "Nothing had to be assumed: no decision was left open.",
    aprobarPublicar: "Approve and publish",
    aprobarPublicarHint: "Publishing is still yours: it opens for you to confirm.",
    fotosCap: "Before and after",
    fotosResumen: (n: number, nuevas: number, cambian: number) =>
      `${n === 1 ? "1 screen of the whole initiative" : `${n} screens of the whole initiative`}${nuevas || cambian ? `: ${[nuevas ? `${nuevas} new` : "", cambian ? `${cambian} changed` : ""].filter(Boolean).join(", ")}` : ""}.`,
    fotosTomando: "Plania is taking the before and after pictures. They show here as soon as they are ready.",
    fotosNinguna: "This initiative has no before and after pictures: no step said which screen to show.",
    fotosViejas: "These pictures are from before the last change. Plania takes them again once it has checked it.",
    fotosViejasTomando: "These pictures are from before the last change. Plania is taking the new ones.",
    fotosFallo: "A picture did not come out. The rest is complete.",
    fotosVistas: "The initiative's screens",
    fotosGrande: "See it large",
    fotosCerrar: "Close",
    holdCap: "Why it was not accepted by itself",
    holdWaits: "Why it has not been accepted by itself yet",
    holdAt: (at: string) => `(${at})`,
    holdMore: (n: number) => (n === 1 ? "It stopped 1 more time before" : `It stopped ${n} more times before`),
  },
});

const w = () => words(AL_FINAL_WORDS);

/** The prediction as lines: what will happen, then that it is a prediction. null: nothing to say (no plan yet). */
export function previsionLines(p: Prevision | null | undefined): { tone: "calm" | "you"; lines: string[]; note: string } | null {
  if (!p) return null;
  if (p.kind === "al_final") return { tone: "calm", lines: [p.po ? w().alFinalPo : w().alFinal], note: w().esPrevision };
  const lines = p.pasos.map((s) => (s.motivo === "fijo" ? w().pasoFijo(s.n, s.title, s.kinds.map((k) => w().kinds[k] ?? k).join(w().kindsJoin)) : w().pasoSiempre(s.n, s.title)));
  if (p.resto > 0) lines.push(w().resto(p.resto));
  return { tone: "you", lines, note: w().esPrevision };
}

/** «Lo que asumí» as rows: where each was decided, the question and the answer taken. */
export function asumidoRows(f: FinalCard | null | undefined): { where: string; question: string; answer: string }[] {
  return (f?.assumed ?? []).map((a) => ({ where: a.from === "plan" || !a.step ? w().asumidoPlan : w().asumidoPaso(a.step), question: a.question, answer: a.answer }));
}

/**
 * PLA-I108 (join): the initiative's single before and after as the owner's final card draws it. One of four states:
 *   none     no pass and none on its way: one line, no pictures
 *   tomando  the close is taking them and there is nothing to show yet: «Plania está tomando las fotos»
 *   lista    the pairs, opening on a new screen, else on the first that changed
 *   stale    the pairs of an older commit (a step was delivered again): shown, with a line that says so
 * null: the card is not of an initiative photographed once (it draws what it drew before).
 */
export function fotosView<V extends FotosVista>(f: FotosFinal<V> | null | undefined): { state: "none" | "tomando" | "lista" | "stale"; line: string; note: string | null; vistas: V[]; first: string | null } | null {
  if (!f) return null;
  const vistas = f.vistas ?? [];
  if (!vistas.length) return f.state === "tomando" ? { state: "tomando", line: w().fotosTomando, note: null, vistas, first: null } : { state: "none", line: w().fotosNinguna, note: null, vistas, first: null };
  const first = (vistas.find((v) => v.kind === "nueva") ?? vistas.find((v) => v.kind === "cambio") ?? vistas[0]!).key;
  const line = w().fotosResumen(vistas.length, vistas.filter((v) => v.kind === "nueva").length, vistas.filter((v) => v.kind === "cambio").length);
  const old = f.stale || f.state === "tomando";
  return { state: old ? "stale" : "lista", line, note: old ? (f.state === "tomando" ? w().fotosViejasTomando : w().fotosViejas) : f.error ? w().fotosFallo : null, vistas, first };
}

/** Whether a card is the owner's one card for an initiative (a module review): it offers Publicar beside the answer. */
export const esFinal = (d: { kind: string; final?: FinalCard | null; state?: unknown }): boolean => d.kind === "question" && !!d.final && !d.state;

/** PLA-349: the final card with photos is taller than the view (at 1440x800 its answer sat below the fold): its
 *  options and buttons stay at the foot of the view. A card without photos is short and keeps them in place. */
// PLA-I109-3: photos of the change from any step.
export const pieFijo = (d: { kind: string; final?: FinalCard | null; state?: unknown; fotos?: { pasos?: readonly { fotos?: readonly unknown[] }[] } | null }): boolean =>
  esFinal(d) && !!d.fotos?.pasos?.some((p) => !!p.fotos?.length);

type LadoFoto = { still?: object | null };
/** PLA-349: which photo «Ver grande» opens. On a phone the desktop photo, fitted to the screen, was no larger than
 *  the thumbnail: there it opens the phone's photo of that side (taken at the phone's width, so it reads at its real
 *  size); the desktop one only where the phone's did not come out. */
export function anchoGrande(v: { desktop: Record<"antes" | "despues", LadoFoto>; phone: Record<"antes" | "despues", LadoFoto> }, side: "antes" | "despues", narrow: boolean): "desktop" | "phone" {
  if (!narrow) return "desktop";
  return v.phone[side].still || !v.desktop[side].still ? "phone" : "desktop";
}

/** The index (1-based) of «Se ve bien» among a module review's options: the first one, as the server asks it. */
export const OK_OPTION = 1;

/** A step's holds for its page: the newest, what it is called, and how many came before. null: it never stopped. */
export function holdView(holds: readonly AcceptHold[] | null | undefined, fmt: (iso: string) => string, landed: boolean): { cap: string; reason: string; at: string; more: string | null } | null {
  const [last, ...rest] = holds ?? [];
  if (!last) return null;
  // A wait that ended (the step went in) is no longer news; a real hold stays as the record of why he was asked.
  if (last.waits && landed) return null;
  return { cap: last.waits ? w().holdWaits : w().holdCap, reason: last.reason, at: w().holdAt(fmt(last.at)), more: rest.length ? w().holdMore(rest.length) : null };
}
