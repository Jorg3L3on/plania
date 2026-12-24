// PLA-I125-6: the words of the proof ladder (canvas «Fotos V2», boards 13 and 14): what the review's card is showing, and
// when something better is missing, why and whose turn it is. Which one it is was decided by the server's one reader
// (src/captures/escalera.ts); here it is only said. No "@/" imports: a test and the server read this file with node.
import { defineWords, getLanguage, words, type Language } from "./i18n.js";
import { SALA_WORDS } from "./sala.js";
import type { SalaRead } from "./sala-types.js";

type Falla = NonNullable<SalaRead["reason"]>;
export type Why = { reason: Falla | "not_yet" | "no_settings" | "no_system" | "busy"; owner: NonNullable<SalaRead["owner"]> | "plania" };
/** Mirror of the server's (src/captures/escalera.ts). */
export type Escalera = { rung: "live" | "final" | "work" | "none"; photos: "final" | "work" | "none"; live: Why | null; why: Why | null };

export const ESCALERA_WORDS = defineWords({
  es: {
    label: "Qué estás viendo",
    photos: {
      final: "Fotos de la versión final.",
      work: "Fotos de trabajo, de antes de la versión final: cada una dice de cuándo es.",
      none: "No hay ninguna foto que enseñarte.",
    } as Record<Escalera["photos"], string>,
    live: { final: "También puedes probarla en vivo.", work: "La versión final puedes probarla en vivo.", none: "Puedes probar la versión final en vivo." } as Record<Escalera["photos"], string>,
    noLive: "En vivo, ahora no se puede.",
    decide: "Puedes decidir de todas formas.",
    reasons: {
      not_yet: "Plania todavía no termina de probar esta versión.",
      no_settings: "Falta decirle a Plania cómo se enciende la app.",
      no_system: "Esta máquina no puede tomar fotos ni encender la app.",
      busy: "Plania está usando esta copia para revisar.",
    },
    owners: {
      not_yet: "Le toca a Plania; tú no tienes que hacer nada.",
      no_settings: "Se dice en los ajustes del proyecto.",
      no_system: "No es del cambio.",
      busy: "Se libera sola en un rato.",
    },
    // PLA-398: a change can also keep the app from starting, a page from opening or the test account from getting in.
    whose: {
      camera: "No sé si es por el cambio.",
      setup: "Puede ser de esta máquina, de los ajustes del proyecto o del cambio.",
      data: "Puede ser de la copia de los datos o del cambio.",
    },
    noLiveTitle: "Ya la probé y las fotos están listas. En vivo, ahora no se puede.",
    noLiveText: "El resultado y las fotos son de la misma versión final, así que puedes decidir con ellos o esperar.",
    noLiveFoot: "Plania nunca te enseña una foto vieja sin decirlo, ni un recuadro vacío.",
    usePhotos: "Revisar con las fotos",
    tryLive: "Intentar en vivo",
  },
  en: {
    label: "What you are looking at",
    photos: {
      final: "Photos of the final version.",
      work: "Working photos, from before the final version: each one says when it is from.",
      none: "There is no photo to show you.",
    } as Record<Escalera["photos"], string>,
    live: { final: "You can also try it live.", work: "You can try the final version live.", none: "You can try the final version live." } as Record<Escalera["photos"], string>,
    noLive: "Live is not possible right now.",
    decide: "You can decide anyway.",
    reasons: {
      not_yet: "Plania has not finished testing this version.",
      no_settings: "Nobody has told Plania how the app starts.",
      no_system: "This machine cannot take photos or start the app.",
      busy: "Plania is using this copy to review.",
    },
    owners: {
      not_yet: "It is Plania's turn; you don't have to do anything.",
      no_settings: "It is set in the project's settings.",
      no_system: "It is not the change.",
      busy: "It frees itself in a while.",
    },
    whose: {
      camera: "I don't know whether it is the change.",
      setup: "It may be this machine, the project's settings or the change.",
      data: "It may be the copy of the data or the change.",
    },
    noLiveTitle: "I tested it and the photos are ready. Live is not possible right now.",
    noLiveText: "The result and the photos are of the same final version, so you can decide with them or wait.",
    noLiveFoot: "Plania never shows you an old photo without saying so, nor an empty box.",
    usePhotos: "Review with the photos",
    tryLive: "Try it live",
  },
});
export const escaleraWords = (language: Language = getLanguage()) => words(ESCALERA_WORDS, language);

/** Why, and whose turn it is, in one line. */
export function porque(y: Why, language: Language = getLanguage()): string {
  const w = escaleraWords(language);
  const s = words(SALA_WORDS, language);
  if (y.reason in w.reasons) return `${w.reasons[y.reason as keyof typeof w.reasons]} ${w.owners[y.reason as keyof typeof w.owners]}`;
  return `${s.reasons[y.reason as Falla]} ${y.owner in w.whose ? w.whose[y.owner as keyof typeof w.whose] : s.owners[y.owner as keyof typeof s.owners]}`;
}

/** The line every card carries: which proof it shows, and why there is none better. */
export function queVes(e: Escalera, language: Language = getLanguage()): string {
  const w = escaleraWords(language);
  const why = e.why ? porque(e.why, language) : "";
  const live = e.live ? (e.photos === "final" ? `${w.noLive} ${porque(e.live, language)}` : "") : w.live[e.photos];
  return [w.photos[e.photos], why, live, e.rung === "none" ? w.decide : ""].filter(Boolean).join(" ");
}
