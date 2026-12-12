// PLA-I104: the words of Equipo › Revisiones (ui/src/components/corriente/revisiones.tsx), frames B1, B2 and B3 of
// the PLA-IDEA45 canvas.
import { defineWords } from "./i18n.js";

export const REVISIONES_WORDS = defineWords({
  es: {
    title: (project: string) => `Revisiones de ${project}`,
    sub: "Lo que se repetía, revisado en cada paso antes de que llegue a ti.",
    // empty, loading, error (frame B3)
    emptyTitle: "Todavía no hay revisiones.",
    emptyLine: "Nacen de una lección que se repite: cuando una corrección vuelve dos veces, la lección te ofrece «Volverla revisión» y tu PO te propone una. Mientras, tus agentes aprenden con lecciones.",
    seeLessons: "Ver las lecciones del equipo",
    loading: "Leyendo las revisiones…",
    errorTitle: "No se pudieron leer las revisiones.",
    errorLine: "Si la máquina está dormida, vuelve a intentar al despertarla. Las revisiones siguen corriendo aunque no las veas.",
    retry: "Reintentar",
    // a check, in short
    state: { proposed: "Propuesta", active: "Activa", off: "Apagada", retired: "Retirada" } as Record<string, string>,
    runsOn: { product_test: "Prueba en el producto", plania_step: "Plania, en cada paso", photo: "Foto de la pantalla" } as Record<string, string>,
    listLabel: "Las revisiones del proyecto",
  },
  en: {
    title: (project: string) => `Checks of ${project}`,
    sub: "What kept coming back, checked on every step before it reaches you.",
    emptyTitle: "No checks yet.",
    emptyLine: "They come from a lesson that repeats: when a correction comes back twice, the lesson offers «Make it a check» and your PO proposes one. Meanwhile your agents learn through lessons.",
    seeLessons: "See the team's lessons",
    loading: "Reading the checks…",
    errorTitle: "The checks could not be read.",
    errorLine: "If the machine is asleep, try again when it wakes. Checks keep running even when you cannot see them.",
    retry: "Try again",
    state: { proposed: "Proposed", active: "Active", off: "Off", retired: "Retired" } as Record<string, string>,
    runsOn: { product_test: "A test in the product", plania_step: "Plania, on every step", photo: "A photo of the screen" } as Record<string, string>,
    listLabel: "The project's checks",
  },
});
