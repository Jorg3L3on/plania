// PLA-I84-3 (Tu uso es la ley, the fork's PLA-I3-9): the words the owner reads about his walks through a change's
// preview, and the plain line each recorded step becomes. Pure: the server renders a walk-made scenario's steps with
// stepLine (src/world/walks.ts) and the delivery card's «Grabar mi recorrido» block uses the rest
// (components/corriente/recorrido.tsx). Its only import is lib/i18n.ts, so tests load it directly.
//
// A step is intent, never coordinates: what was acted on, by its role and its visible name or label. A field marked
// secret (a password, a one-time code, a card) carries no text: only that it was filled.
import { defineWords, getLanguage, words, type Language } from "./i18n.js";

export type WalkAction = "open" | "click" | "type" | "choose" | "check" | "uncheck" | "see";
export type WalkStep = { action: WalkAction | string; role?: string; name?: string; text?: string; secret?: true; path?: string };
/** Where a behaviour stands, as list_behaviours and the owner's route say it (src/world/records.ts). */
export type WalkBehaviourStatus = "waiting_owner" | "waiting_scenarios" | "unproven" | "failing" | "not_proof" | "proven" | "needs_review" | "retired";

const q = (s: string | undefined) => `"${(s ?? "").trim()}"`;

export const WALK_WORDS = defineWords({
  es: {
    record: "Grabar mi recorrido",
    recordLead: "Usa la vista previa de este cambio como siempre. Lo que hagas se vuelve la prueba de un comportamiento, y Plania la repite en cada cambio.",
    recordFor: "Qué comportamiento recorres",
    opening: "Abriendo la vista previa…",
    openAgain: "Abrir la vista previa otra vez",
    noBehaviours: "Primero aprueba un comportamiento de este cambio: tu recorrido será su prueba.",
    stepsSoFar: (n: number) => (n === 1 ? "1 paso grabado" : `${n} pasos grabados`),
    saved: "Guardado: Plania repetirá tu recorrido en la versión de antes y en la nueva.",
    failed: "No se pudo",
    walksTitle: "Tus recorridos",
    quoted: (t: string) => `«${t}»`,
    secretUnreplayable: "Un paso rellena una contraseña y el proyecto no tiene usuario de prueba: Plania no puede repetirlo.",
    repairWait: "Un verificador puede reparar ese paso; verás aquí el antes y el ahora.",
    okButton: "Así está bien",
    okHint: "Guarda tu recorrido como la prueba de este comportamiento. Reemplaza las que escribió el verificador; esas quedan en el historial.",
    recording: "Grabando tu recorrido",
    recordingHint: "Usa la vista previa como siempre. Se guarda qué pulsas, qué escribes y qué aparece; nunca lo que escribes en una contraseña, un código o una tarjeta.",
    discard: "Descartar",
    empty: "Todavía no hiciste nada en la vista previa",
    noSession: "Abre la vista previa desde Plania",
    noPreview: "La vista previa no responde",
    previewOff: "Enciende la copia de la entrega de este cambio para recorrerla",
    needsReview: "sin revisar",
    needsReviewHint: (n: number) => `Plania no encontró el paso ${n} en la versión nueva. No cuenta como aprobado hasta que se revise.`,
    superseded: "reemplazado por tu recorrido",
    fromWalk: "tu recorrido",
    repaired: (n: number, before: string, after: string) => `Paso ${n} reparado: antes «${before}», ahora «${after}»`,
    repairedBy: (who: string, when: string) => `por ${who}, ${when}`,
    stripped: (n: number) => `${n} ${n === 1 ? "dato no se guardó" : "datos no se guardaron"} (contraseñas, códigos o tarjetas)`,
    status: {
      waiting_owner: "espera tu aprobación",
      waiting_scenarios: "sin prueba todavía",
      unproven: "sin comprobar",
      failing: "falla",
      not_proof: "no prueba nada: ya pasaba antes",
      proven: "comprobado",
      needs_review: "sin revisar",
      retired: "retirado",
    } satisfies Record<WalkBehaviourStatus, string>,
    roles: { button: "el botón", link: "el enlace", tab: "la pestaña", menuitem: "la opción", option: "la opción", switch: "el interruptor", checkbox: "la casilla", radio: "la opción" } as Record<string, string>,
    open: (path: string) => `abre la página ${path}`,
    click: (role: string, name: string) => `pulsa ${role ? `${role} ` : ""}${name}`,
    type: (name: string, text: string) => `escribe ${text} en ${name}`,
    fillSecret: (name: string) => `rellena ${name} (lo escrito no se guarda)`,
    choose: (name: string, text: string) => `elige ${text} en ${name}`,
    check: (name: string) => `marca ${name}`,
    uncheck: (name: string) => `desmarca ${name}`,
    see: (text: string) => `aparece ${text}`,
  },
  en: {
    record: "Record my walk",
    recordLead: "Use this change's preview as usual. What you do becomes the test of a behaviour, and Plania repeats it on every change.",
    recordFor: "Which behaviour you walk",
    opening: "Opening the preview…",
    openAgain: "Open the preview again",
    noBehaviours: "First approve a behaviour of this change: your walk will be its test.",
    stepsSoFar: (n: number) => (n === 1 ? "1 step recorded" : `${n} steps recorded`),
    saved: "Saved: Plania will repeat your walk on the version before and on the new one.",
    failed: "It did not work",
    walksTitle: "Your walks",
    quoted: (t: string) => `“${t}”`,
    secretUnreplayable: "A step fills a password and the project has no test user: Plania cannot repeat it.",
    repairWait: "A verifier may repair that step; you will see the before and the now here.",
    okButton: "This is right",
    okHint: "Saves your walk as the test of this behaviour. It replaces the ones the verifier wrote; those stay in the history.",
    recording: "Recording your walk",
    recordingHint: "Use the preview as usual. What you press, type and see is kept; never what you type in a password, a code or a card.",
    discard: "Discard",
    empty: "You have not done anything in the preview yet",
    noSession: "Open the preview from Plania",
    noPreview: "The preview does not answer",
    previewOff: "Turn on this change's delivery copy to walk through it",
    needsReview: "needs review",
    needsReviewHint: (n: number) => `Plania could not find step ${n} on the new version. It does not count as passing until it is reviewed.`,
    superseded: "replaced by your walk",
    fromWalk: "your walk",
    repaired: (n: number, before: string, after: string) => `Step ${n} repaired: before «${before}», now «${after}»`,
    repairedBy: (who: string, when: string) => `by ${who}, ${when}`,
    stripped: (n: number) => `${n} ${n === 1 ? "value was" : "values were"} not kept (passwords, codes or cards)`,
    status: {
      waiting_owner: "waits for your approval",
      waiting_scenarios: "no test yet",
      unproven: "not checked",
      failing: "fails",
      not_proof: "proves nothing: it already passed before",
      proven: "checked",
      needs_review: "needs review",
      retired: "retired",
    } satisfies Record<WalkBehaviourStatus, string>,
    roles: { button: "the button", link: "the link", tab: "the tab", menuitem: "the option", option: "the option", switch: "the switch", checkbox: "the box", radio: "the option" } as Record<string, string>,
    open: (path: string) => `opens the page ${path}`,
    click: (role: string, name: string) => `presses ${role ? `${role} ` : ""}${name}`,
    type: (name: string, text: string) => `types ${text} in ${name}`,
    fillSecret: (name: string) => `fills ${name} (what was typed is not kept)`,
    choose: (name: string, text: string) => `picks ${text} in ${name}`,
    check: (name: string) => `ticks ${name}`,
    uncheck: (name: string) => `unticks ${name}`,
    see: (text: string) => `${text} appears`,
  },
});

export const walkWords = (language: Language = getLanguage()) => words(WALK_WORDS, language);

/** One step as a plain line («pulsa el botón "Guardar"»). Never a coordinate; a secret field never shows text. */
export function stepLine(s: WalkStep, language: Language = "es"): string {
  const w = words(WALK_WORDS, language);
  switch (s.action) {
    case "open":
      return w.open(s.path ?? "/");
    case "click":
      return w.click(w.roles[s.role ?? ""] ?? "", q(s.name));
    case "type":
      return s.secret ? w.fillSecret(q(s.name)) : w.type(q(s.name), q(s.text));
    case "choose":
      return w.choose(q(s.name), q(s.text));
    case "check":
      return w.check(q(s.name));
    case "uncheck":
      return w.uncheck(q(s.name));
    case "see":
      return w.see(q(s.text ?? s.name));
    default:
      return q(s.name ?? s.text);
  }
}

/** A behaviour's status in the owner's words; «sin revisar» for a walk a verifier could not replay. */
export const statusWords = (status: WalkBehaviourStatus, language: Language = getLanguage()): string => words(WALK_WORDS, language).status[status] ?? status;

/** A repair as the owner reads it: the step's number (from 1), and the line before and after. */
export const repairLine = (r: { step: number; before: WalkStep; after: WalkStep }, language: Language = getLanguage()): string =>
  words(WALK_WORDS, language).repaired(r.step + 1, stepLine(r.before, language), stepLine(r.after, language));

// ---- What the screen reads (src/api/world.ts, src/api/walks.ts), only the parts the delivery card uses.

export type WalkRepairRead = { step: number; before: WalkStep; after: WalkStep; before_line: string; after_line: string; at: string };
export type WorldBehaviourRead = {
  id: string;
  text: string;
  state: "proposed" | "approved" | "retired";
  status: WalkBehaviourStatus;
  hidden?: { id: string; proof: string; superseded?: boolean; walk?: { id: string; lines: string[]; review: "ok" | "needs_review"; review_step: number | null; stripped: number; repairs: WalkRepairRead[] } }[];
};
export type WorldRead = { key: string; behaviours: WorldBehaviourRead[] };
export type WalkReplayRead = { version: "old" | "new"; outcome: "passed" | "failed" | "target_not_found" | "error"; step: number | null; note: string | null; source: "plania" | "verifier"; at: string };
export type WalkRead = { id: string; behaviour_id: string; state: "recording" | "saved" | "discarded"; lines: string[]; stripped: number; review: "ok" | "needs_review"; review_step: number | null; replays: WalkReplayRead[]; repairs: WalkRepairRead[] };
export type WalksRead = { key: string; walks: WalkRead[] };

/** The walk of a behaviour Plania last replayed with a note the owner should read (a secret step it cannot fill). */
export const replayTrouble = (w: Pick<WalkRead, "replays">): "secret" | null => {
  const mine = w.replays.filter((r) => r.source === "plania");
  return mine.length && mine[mine.length - 1]!.note === "secret_unreplayable" ? "secret" : null;
};
