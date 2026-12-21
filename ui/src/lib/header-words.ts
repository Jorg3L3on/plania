// PLA-I2-10: the words of the global header (ui/src/components/corriente/header.tsx).
import { defineWords } from "./i18n.js";

export const HEADER_WORDS = defineWords({
  es: {
    // PLA-372: the page's title is Proyectos, as the nav calls it.
    company: "Proyectos",
    // PLA-I81-1: «Panel» is each project's entry now. PLA-373: the view of every project is «Todos», under the title Proyectos.
    corriente: "Todos",
    tetoca: "Te toca",
    asistente: "Asistente",
    plomeria: "Plomería",
    brief: "Brief",
    unread: (n: number) => `${n} sin leer`,
    live: "En vivo",
    stopped: "Detenida",
    close: "Cerrar",
  },
  en: {
    company: "Projects",
    corriente: "All",
    tetoca: "Your turn",
    asistente: "Asistente",
    plomeria: "Plomería",
    brief: "Brief",
    unread: (n: number) => `${n} unread`,
    live: "Live",
    stopped: "Stopped",
    close: "Close",
  },
});
