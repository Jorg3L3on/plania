// How the home page (Proyectos, ui/src/pages/corriente.tsx) opens, by how far the company is (GET /api/guia and the
// projects listed). Pure: the page passes the count in.
import { pasosDe, tarjetaDe, type GuiaRead } from "./primera-entrega.js";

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
