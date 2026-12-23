// PLA-I2-10: the words of the global header (ui/src/components/corriente/header.tsx).
import { defineWords } from "./i18n.js";

export const HEADER_WORDS = defineWords({
  es: {
    // PLA-372: the page's title is Proyectos, as the nav calls it.
    company: "Proyectos",
    // PLA-I81-1: «Panel» is each project's entry now. PLA-373: the view of every project is «Todos», under the title Proyectos.
    corriente: "Todos",
    plomeria: "Plomería",
    // The kicker of the brief's settings sheet.
    brief: "Brief",
    metas: "Metas",
    close: "Cerrar",
  },
  en: {
    company: "Projects",
    corriente: "All",
    plomeria: "Plomería",
    brief: "Brief",
    metas: "Goals",
    close: "Close",
  },
});
