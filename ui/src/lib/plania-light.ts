// Plania Light on this screen: the one line Plomería and the limits page show about the copy that goes to Light
// (src/jobs/light-sync.ts writes the state it reads, src/light/status.ts serves it). Pure, no "@/" imports: the
// server imports it for the limits page.
import { defineWords, getLanguage, words, type Language } from "./i18n.js";

export type LightStatusView = {
  /** Both variables are set and valid: light-sync runs. */
  on: boolean;
  /** Set but wrong (half set, not https, a short or reused secret): why it is off, in a few words. */
  config_error: string | null;
  last_ok_at: string | null;
  last_attempt_at: string | null;
  /** How many projects went out in the last send Light accepted. */
  projects: number;
  /** Why the last attempt did not go through, null when it did. */
  error: string | null;
  /** When the secret check stopped the last send: the fields (never the values). */
  blocked: string[];
};

export const PLANIA_LIGHT_WORDS = defineWords({
  es: {
    title: "Plania Light",
    off: "Apagado. Se enciende con PLANIA_LIGHT_URL y PLANIA_LIGHT_SECRET en el archivo .env.",
    badConfig: "Apagado: la configuración no sirve. Revisa PLANIA_LIGHT_URL y PLANIA_LIGHT_SECRET en el archivo .env.",
    never: "Encendido. Todavía no se ha enviado nada.",
    sent: (n: number, when: string) => `Encendido. ${n === 1 ? "Sale 1 proyecto" : `Salen ${n} proyectos`}; el último envío fue ${when}.`,
    blocked: (fields: string) => `No se envió nada: el revisor de secretos encontró algo en ${fields}. Corrige ese texto en Plania y se enviará solo.`,
    failed: (when: string | null) => `El último intento falló${when ? ` (${when})` : ""}; Plania lo vuelve a intentar sola.`,
    ago: (min: number) => (min < 1 ? "hace un momento" : min < 60 ? `hace ${min} min` : min < 60 * 24 ? `hace ${Math.round(min / 60)} h` : `hace ${Math.round(min / 1440)} días`),
  },
  en: {
    title: "Plania Light",
    off: "Off. It turns on with PLANIA_LIGHT_URL and PLANIA_LIGHT_SECRET in the .env file.",
    badConfig: "Off: the settings do not work. Check PLANIA_LIGHT_URL and PLANIA_LIGHT_SECRET in the .env file.",
    never: "On. Nothing has been sent yet.",
    sent: (n: number, when: string) => `On. ${n === 1 ? "1 project goes out" : `${n} projects go out`}; the last send was ${when}.`,
    blocked: (fields: string) => `Nothing was sent: the secrets scanner found something in ${fields}. Fix that text in Plania and it will send on its own.`,
    failed: (when: string | null) => `The last try failed${when ? ` (${when})` : ""}; Plania tries again on its own.`,
    ago: (min: number) => (min < 1 ? "just now" : min < 60 ? `${min} min ago` : min < 60 * 24 ? `${Math.round(min / 60)} h ago` : `${Math.round(min / 1440)} days ago`),
  },
});

/** The fields the scanner stopped, said plainly (an idea's title, not a JSON path). */
const FIELDS: [RegExp, FieldName][] = [
  [/\.ideas\[\d+\]\.title$/, "ideaTitle"],
  [/\.initiatives\[\d+\]\.title$/, "initiativeTitle"],
  [/\.initiatives\[\d+\]\.next_action$/, "initiativeNext"],
  [/\.te_toca\.items\[\d+\]\.title$/, "teToca"],
  [/\.running\[\d+\]\./, "agent"],
  [/^projects\[\d+\]\.title$/, "projectTitle"],
  [/^projects\[\d+\]\.headline$/, "projectHeadline"],
  [/^activity\[\d+\]/, "activity"],
  [/^headline\./, "headline"],
];
type FieldName = keyof typeof FIELD_WORDS.es;
const FIELD_WORDS = defineWords({
  es: {
    ideaTitle: "el título de una idea",
    initiativeTitle: "el título de una iniciativa",
    initiativeNext: "lo siguiente de una iniciativa",
    teToca: "algo de lo que te toca",
    agent: "el nombre de un agente",
    projectTitle: "el nombre de un proyecto",
    projectHeadline: "la línea de un proyecto",
    activity: "una línea de lo que pasó",
    headline: "el titular de inicio",
    other: "un texto",
  },
  en: {
    ideaTitle: "an idea's title",
    initiativeTitle: "an initiative's title",
    initiativeNext: "an initiative's next step",
    teToca: "something that is your turn",
    agent: "an agent's name",
    projectTitle: "a project's name",
    projectHeadline: "a project's line",
    activity: "a line of what happened",
    headline: "the home headline",
    other: "a text",
  },
});
export function fieldWords(field: string, language: Language = getLanguage()): string {
  const name = FIELDS.find(([re]) => re.test(field))?.[1] ?? "other";
  return words(FIELD_WORDS, language)[name];
}

/** The line, or null when Light was never set up (nothing to say). */
export function lightLine(v: LightStatusView | null, nowMs = Date.now(), language: Language = getLanguage()): string | null {
  const w = words(PLANIA_LIGHT_WORDS, language);
  if (!v) return null;
  if (v.config_error) return w.badConfig;
  if (!v.on) return w.off;
  const ago = (iso: string | null) => (iso ? w.ago(Math.max(0, Math.round((nowMs - Date.parse(iso)) / 60_000))) : null);
  if (v.blocked.length) return w.blocked([...new Set(v.blocked.map((f) => fieldWords(f, language)))].join(", "));
  if (v.error) return w.failed(ago(v.last_attempt_at));
  if (!v.last_ok_at) return w.never;
  return w.sent(v.projects, ago(v.last_ok_at)!);
}
