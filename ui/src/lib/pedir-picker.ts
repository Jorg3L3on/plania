// PLA-I92-9: Pedir's project picker. It dropped paused projects without a word, so the owner could not tell why one
// was missing. Now every project is listed, the running ones first and the paused ones marked «pausado»; choosing a
// paused one turns Pedir into «Reanudar y pedir» (the resume the screen already calls, then the request). Pure, and
// read by the Pedir page (components/corriente/pedir.tsx) and the Pedir bar (pedir-bar.tsx).
// No "@/" imports: tests read lib files with node directly.
import { defineWords, getLanguage, words, type Language } from "./i18n.js";

export const PEDIR_PICKER_WORDS = defineWords({
  es: {
    pausedMark: "pausado",
    option: (title: string, paused: boolean) => (paused ? `${title} · pausado` : title),
    resumeAndAsk: "Reanudar y pedir",
    pausedNote: (title: string) => `${title} está pausado: no arranca trabajo. «Reanudar y pedir» lo reanuda y le deja tu pedido.`,
    resumeFailed: (title: string) => `No se pudo reanudar ${title}; tu pedido sigue aquí.`,
    loading: "Cargando tus proyectos…",
    failed: "No se pudieron leer tus proyectos.",
    retry: "Reintentar",
    none: "Todavía no hay proyectos a los que pedirles algo.",
  },
  en: {
    pausedMark: "paused",
    option: (title: string, paused: boolean) => (paused ? `${title} · paused` : title),
    resumeAndAsk: "Resume and ask",
    pausedNote: (title: string) => `${title} is paused: no work starts. «Resume and ask» resumes it and leaves your request.`,
    resumeFailed: (title: string) => `${title} could not be resumed; your request is still here.`,
    loading: "Loading your projects…",
    failed: "Your projects could not be read.",
    retry: "Try again",
    none: "There are no projects to ask yet.",
  },
});

export const pedirPickerWords = (language: Language = getLanguage()) => words(PEDIR_PICKER_WORDS, language);

type Pickable = { slug: string; paused?: boolean; light?: string };

/** A project the owner paused (the project's switch, or the light that says so). */
export const isPausedProject = (p: Pickable): boolean => !!p.paused || p.light === "paused";

/** Every project, the running ones first, each marked whether it is paused. Order within each group is kept. */
export function pedirPicker<T extends Pickable>(projects: readonly T[]): { project: T; paused: boolean }[] {
  const all = projects.map((project) => ({ project, paused: isPausedProject(project) }));
  return [...all.filter((x) => !x.paused), ...all.filter((x) => x.paused)];
}

/** PLA-I92-9 (review): whether sending resumes the project first. Only a request to a paused project does; a question
 * («pregunta») is read-only and leaves the project paused. */
export const resumesOnSend = (paused: boolean, mode: string): boolean => paused && mode !== "pregunta";

/** The project chosen first: the one asked for when it is listed, else the first running one, else the first. */
export function firstPick<T extends Pickable>(entries: { project: T; paused: boolean }[], initial: string | null | undefined): string {
  if (initial && entries.some((x) => x.project.slug === initial)) return initial;
  return (entries.find((x) => !x.paused) ?? entries[0])?.project.slug ?? "";
}

/** PLA-I92-10 (F-5): the line under the Pedir form while it cannot send yet (null: it can). The form is always drawn. */
export function pedirFormLine(
  q: { loading: boolean; failed: boolean; count: number },
  language: Language = getLanguage(),
): { state: "loading" | "failed" | "empty"; text: string; retry: string } | null {
  const w = words(PEDIR_PICKER_WORDS, language);
  if (q.count > 0) return null;
  if (q.loading) return { state: "loading", text: w.loading, retry: w.retry };
  if (q.failed) return { state: "failed", text: w.failed, retry: w.retry };
  return { state: "empty", text: w.none, retry: w.retry };
}
