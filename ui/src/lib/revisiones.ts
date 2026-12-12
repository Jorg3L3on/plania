// PLA-I104: Equipo › Revisiones, the pure part: what a lesson's row offers about its check, what a refusal says, and
// (PLA-I104-5) the stream's numbers. Tested without a browser (test/i104-revisiones-ui.test.ts). No "@/" imports.
import { getLanguage, words, type Language } from "./i18n.js";
import { REVISIONES_WORDS } from "./revisiones-words.js";

export type LessonCheckState = { repeats?: { flagged: boolean }; check?: { id: string; state: string; name: string } | null; check_asked?: boolean };

/** What a lesson's row offers about becoming a check (frame A1): the button only on a flagged lesson with no check
 *  yet; while the PO writes, a line; once there is one, the way to it. */
export function lessonCheckOffer(l: LessonCheckState): { kind: "none" } | { kind: "ask" } | { kind: "asked" } | { kind: "proposal"; id: string } | { kind: "check"; id: string; name: string } {
  if (l.check) return l.check.state === "proposed" ? { kind: "proposal", id: l.check.id } : { kind: "check", id: l.check.id, name: l.check.name };
  if (l.check_asked) return { kind: "asked" };
  return l.repeats?.flagged ? { kind: "ask" } : { kind: "none" };
}

/** A refused decision on a proposal, in words. */
export function checkError(code: string | null, field = "", language: Language = getLanguage()): string | null {
  if (!code) return null;
  const w = words(REVISIONES_WORDS, language);
  const f = w.errors[code];
  return f ? f(field) : w.failed(code);
}

/** A refused «Volverla revisión», in words. */
export function askError(code: string | null, language: Language = getLanguage()): string | null {
  if (!code) return null;
  const w = words(REVISIONES_WORDS, language);
  return w.askErrors[code] ?? w.errors[code]?.("") ?? w.failed(code);
}

/** The two places the owner chooses between; a photo proposal keeps its own. */
export const placesOf = (runsOn: string): string[] => (runsOn === "photo" ? ["photo"] : ["product_test", "plania_step"]);
