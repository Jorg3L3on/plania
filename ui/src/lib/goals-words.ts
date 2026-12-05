// PLA-I2-10: the words of Inicio's goals card, in both languages (lib/i18n.ts). Metas on Compañía has its own
// (lib/metas.ts, ADR 0022).
// No "@/" imports: the server and node tests import wording modules directly.
import { defineWords } from "./i18n.js";

export const GOALS_WORDS = defineWords({
  es: {
    progress: (done: number, total: number) => `${done} de ${total} hechos`,
    more: (n: number) => `y ${n} más`,
    seeGoals: "Ver metas",
  },
  en: {
    progress: (done: number, total: number) => `${done} of ${total} done`,
    more: (n: number) => `and ${n} more`,
    seeGoals: "See goals",
  },
});
