// PLA-I2-10: the words of La máquina's strip beside Proyectos' headline. Pure: no "@/" imports.
import { defineWords } from "./i18n.js";

/** components/home/la-maquina.tsx */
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
    warnings: (n: number) => `${n} ${n === 1 ? "aviso" : "avisos"}`,
    morePorts: (n: number) => `y ${n} más`,
    failed: "No se pudo leer la máquina.",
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
    warnings: (n: number) => `${n} ${n === 1 ? "warning" : "warnings"}`,
    morePorts: (n: number) => `and ${n} more`,
    failed: "The machine could not be read.",
  },
});
