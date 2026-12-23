// PLA-I2-10: the words of Inicio's pieces (components/home/): the machine card
// and «Te toca». The page shell's own words are in home-words.ts. Pure: no "@/" imports.
import { defineWords } from "./i18n.js";

/** components/home/parts.tsx */
export const HOME_PARTS = defineWords({
  es: {
    machine: "La máquina",
    seen: (ago: string) => `vista ${ago}`,
    noPorts: "Ningún puerto vivo",
    ports: "Puertos vivos",
    bases: "Bases",
    orden: "Orden",
    databases: "bases de datos",
    inWorktrees: "en worktrees",
    findings: (n: number) => `${n} ${n === 1 ? "hallazgo" : "hallazgos"}`,
    orphan: (n: number) => `${n} sin dueño`,
    stale: (n: number) => `${n} ${n === 1 ? "obsoleto" : "obsoletos"}`,
    kind: { findings: (n: number): string => (n === 1 ? "hallazgo" : "hallazgos"), orphan: (_n: number): string => "sin dueño", stale: (n: number): string => (n === 1 ? "obsoleto" : "obsoletos") },
    seeMachineWarnings: (n: number) => `Ver la máquina, ${n} ${n === 1 ? "aviso" : "avisos"}`,
    seeMachine: "Ver la máquina",
    portsTitle: (n: number) => `${n} ${n === 1 ? "puerto vivo" : "puertos vivos"}`,
    otherPorts: "Sin proyecto",
    onHold: (n: number) => `${n} ${n === 1 ? "iniciativa en pausa" : "iniciativas en pausa"}`,
    tasksOpen: (n: number): string => (n === 1 ? "tarea abierta" : "tareas abiertas"),
  },
  en: {
    machine: "The machine",
    seen: (ago: string) => `seen ${ago}`,
    noPorts: "No live ports",
    ports: "Live ports",
    bases: "Databases",
    orden: "Order",
    databases: "databases",
    inWorktrees: "in worktrees",
    findings: (n: number) => `${n} ${n === 1 ? "finding" : "findings"}`,
    orphan: (n: number) => `${n} with no owner`,
    stale: (n: number) => `${n} stale`,
    kind: { findings: (n: number): string => (n === 1 ? "finding" : "findings"), orphan: (_n: number): string => "with no owner", stale: (_n: number): string => "stale" },
    seeMachineWarnings: (n: number) => `See the machine, ${n} ${n === 1 ? "warning" : "warnings"}`,
    seeMachine: "See the machine",
    portsTitle: (n: number) => `${n} live ${n === 1 ? "port" : "ports"}`,
    otherPorts: "No project",
    onHold: (n: number) => `${n} ${n === 1 ? "initiative paused" : "initiatives paused"}`,
    tasksOpen: (n: number): string => (n === 1 ? "open task" : "open tasks"),
  },
});

/** components/home/te-toca.tsx */
export const HOME_TE_TOCA = defineWords({
  es: {
    oneQuestion: "una pregunta",
    questionOf: (n: number, total: number) => `pregunta ${n} de ${total}`,
    waits: (wait: string) => `espera ${wait}`,
    proposal: "propuesta",
    otherAnswer: "Otra respuesta",
    answer: "Responder",
    decisionHint: "Si esto decide algo, una línea para el registro de decisiones (opcional)",
    decision: "Decisión",
    nextQuestion: "Siguiente pregunta",
    actionsIn: (n: number, project: string) => `${n === 1 ? "acción tuya" : "acciones tuyas"} en ${project}`,
    see: (n: number) => (n === 1 ? "Ver" : `Ver las ${n}`),
  },
  en: {
    oneQuestion: "one question",
    questionOf: (n: number, total: number) => `question ${n} of ${total}`,
    waits: (wait: string) => `waiting ${wait}`,
    proposal: "proposed",
    otherAnswer: "Another answer",
    answer: "Answer",
    decisionHint: "If this decides something, one line for the decision log (optional)",
    decision: "Decision",
    nextQuestion: "Next question",
    actionsIn: (n: number, project: string) => `${n === 1 ? "action of yours" : "actions of yours"} in ${project}`,
    see: (n: number) => (n === 1 ? "See" : `See all ${n}`),
  },
});
