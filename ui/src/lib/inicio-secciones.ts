// How the home page (Proyectos, ui/src/pages/corriente.tsx) opens, by how far the company is (GET /api/guia and the
// projects listed), and whether La máquina's figures say anything. Pure: the page passes the counts in.
import { pasosDe, tarjetaDe, type GuiaRead } from "./primera-entrega.js";
import type { Machine } from "./types.js";

/**
 * bienvenida: no project yet. The first-delivery guide is the page: it is the one thing to do.
 * arranque: a project, the guide's first task not sent yet. The page is the usual one and the guide is one line on top.
 * normal: the guide is done (or gone). Unknown (no reading) counts as normal, so a failed /api/guia never hides an
 * established owner's page.
 */
export type Modo = "bienvenida" | "arranque" | "normal";

export function modoDe(r: GuiaRead | null | undefined, proyectos: number): Modo {
  if (!r || !r.visible) return "normal";
  if (proyectos === 0) return "bienvenida";
  return tarjetaDe(pasosDe(r)).enAsistente && r.proyecto ? "arranque" : "normal";
}

/** The machine holds something worth a look: a port, a database, worktrees on disk, or a finding. */
export function maquinaEnUso(m: Machine | null | undefined, servidores: number): boolean {
  if (!m) return false;
  const t = m.totals;
  return servidores > 0 || t.databases > 0 || t.worktree_kb > 0 || t.orphan > 0 || t.stale > 0 || m.findings.length > 0;
}
