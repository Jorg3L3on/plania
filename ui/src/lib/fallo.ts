// PLA-356: why an idea's last run failed, in the owner's words, for its row and its ficha (they said «Quieta»). Pure.
// Claude signed out stops every idea at once, so what to do about it is said once, in the header's notice
// (components/app-shell.tsx); here it is only named.
import { arranqueOf, failReason } from "./arranque";
import { reasonOf } from "./calidad";
import { defineWords, getLanguage, words, type Language } from "./i18n.js";

export const FALLO_WORDS = defineWords({
  es: {
    cap: "Falló",
    line: (por: string) => `La última corrida falló: ${por}.`,
    again: "Si la despiertas, lo intenta otra vez.",
    seeNotice: "El aviso de arriba dice qué hacer.",
  },
  en: {
    cap: "Failed",
    line: (por: string) => `The last run failed: ${por}.`,
    again: "If you wake it, it tries again.",
    seeNotice: "The notice at the top says what to do.",
  },
});

export type Fallo = { summary: string; at: string | null };
/** por: what happened; sigue: what fixes it, or where that is said. */
export type FalloAviso = { cap: string; por: string; sigue: string };

const lower = (s: string) => `${s.charAt(0).toLowerCase()}${s.slice(1)}`;
// "Claude no tiene la sesión…" keeps its capital: it is a name.
const inside = (s: string) => (/^(Claude|Plania|GitHub|Git)\b/.test(s) ? s : lower(s));

export function falloAviso(f: Fallo | null | undefined, language: Language = getLanguage()): FalloAviso | null {
  if (!f) return null;
  const w = words(FALLO_WORDS, language);
  const start = arranqueOf(f.summary, language);
  const por = w.line(inside(start?.por ?? reasonOf(f.summary, language)));
  return { cap: w.cap, por, sigue: failReason(f.summary) === "signed out" ? w.seeNotice : (start?.arregla ?? w.again) };
}
