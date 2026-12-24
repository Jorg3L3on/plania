// The step-by-step dialog's own words (components/wizard.tsx), the same in every wizard. Pure: no "@/" imports.
import { defineWords } from "./i18n.js";

/** A step as the wizard draws it: whether it is done, and whether a press opens it now. */
export type WizardPaso<Id extends string = string> = { id: Id; etiqueta: string; hecho: boolean; abre: boolean };

export const WIZARD_WORDS = defineWords({
  es: {
    paso: (n: number, total: number) => `Paso ${n} de ${total}`,
    atras: "Atrás",
    // Read out after a step passed with something still missing.
    falta: "falta algo",
  },
  en: {
    paso: (n: number, total: number) => `Step ${n} of ${total}`,
    atras: "Back",
    falta: "something missing",
  },
});
