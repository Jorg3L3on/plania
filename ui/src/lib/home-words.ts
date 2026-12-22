// PLA-I2-10: the words of Inicio's page shell, in both languages. No "@/" imports.
import { defineWords } from "./i18n.js";

export const HOME_PAGE = defineWords({
  es: {
    failed: "No se pudieron cargar los proyectos.",
    // The page's head in the night look (boards Inicio, InicioPrimera): the kicker and the greeting.
    kicker: "Inicio",
    greeting: "Hola.",
    welcome: "Te damos la bienvenida a Plania",
    loading: "Cargando los proyectos",
    // PLA-I123-2: the centre card. Te toca's sentences are its own (tetoca-words.ts).
    worksIn: (seat: string, project: string) => `${seat} trabaja en ${project}.`,
    teToca: "Te toca",
    brief: "Brief",
    briefWaits: (num: string, n: number) => (n === 1 ? `${num} línea te espera.` : `${num} líneas te esperan.`),
    briefQuiet: "Nada te espera en el de hoy.",
    briefNone: "Nada nuevo hoy.",
  },
  en: {
    failed: "The projects could not be loaded.",
    kicker: "Home",
    greeting: "Hello.",
    welcome: "Welcome to Plania",
    loading: "Loading the projects",
    worksIn: (seat: string, project: string) => `${seat} is working on ${project}.`,
    teToca: "Your turn",
    brief: "Brief",
    briefWaits: (num: string, n: number) => (n === 1 ? `${num} line waits for you.` : `${num} lines wait for you.`),
    briefQuiet: "Nothing in today's waits for you.",
    briefNone: "Nothing new today.",
  },
});

/** PLA-I123-2: the projects on the left (components/home/proyectos-lista.tsx): what a bar says, and the key under them. */
export const HOME_LIST = defineWords({
  es: {
    aria: "Proyectos",
    bar: { hay: "hay trabajo", agente: "un agente trabaja", toca: "te espera" },
    noBars: "Nada en camino",
    key: "Cómo leer las barras",
    questionsWait: (num: string, n: number) => `${num} ${n === 1 ? "pregunta te espera" : "preguntas te esperan"}`,
    addProject: "Agregar proyecto",
  },
  en: {
    aria: "Projects",
    bar: { hay: "there is work", agente: "an agent works", toca: "waits on you" },
    noBars: "Nothing on the way",
    key: "How to read the bars",
    questionsWait: (num: string, n: number) => `${num} ${n === 1 ? "question waits for you" : "questions wait for you"}`,
    addProject: "Add project",
  },
});
