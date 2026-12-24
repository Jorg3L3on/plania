// PLA-I2-10: the words of La máquina, beside Proyectos' headline. Pure: no "@/" imports.
import { defineWords } from "./i18n.js";

/** components/home/la-maquina.tsx */
export const HOME_PARTS = defineWords({
  es: {
    machine: "La máquina",
    seen: (ago: string) => `vista ${ago}`,
    failed: "No se pudo leer la máquina.",
    system: "sistema",
    noPorts: "Ningún puerto vivo",
    ports: "Puertos vivos",
    bases: "Bases",
    orden: "Orden",
    databases: "bases de datos",
    inWorktrees: "en worktrees",
    findings: (n: number) => `${n} ${n === 1 ? "hallazgo" : "hallazgos"}`,
    orphan: (n: number) => `${n} sin dueño`,
    stale: (n: number) => `${n} ${n === 1 ? "obsoleto" : "obsoletos"}`,
    seeMachineWarnings: (n: number) => `Ver la máquina, ${n} ${n === 1 ? "aviso" : "avisos"}`,
    seeMachine: "Ver la máquina",
  },
  en: {
    machine: "The machine",
    seen: (ago: string) => `seen ${ago}`,
    failed: "The machine could not be read.",
    system: "system",
    noPorts: "No live ports",
    ports: "Live ports",
    bases: "Databases",
    orden: "Order",
    databases: "databases",
    inWorktrees: "in worktrees",
    findings: (n: number) => `${n} ${n === 1 ? "finding" : "findings"}`,
    orphan: (n: number) => `${n} with no owner`,
    stale: (n: number) => `${n} stale`,
    seeMachineWarnings: (n: number) => `See the machine, ${n} ${n === 1 ? "warning" : "warnings"}`,
    seeMachine: "See the machine",
  },
});
