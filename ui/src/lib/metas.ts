// ADR 0025: the Metas place on Compañía (/ceo?v=metas), its words and its rules, pure so the node tests load it
// (test/metas-vista.test.ts). The server sorts every list (src/mcp/goal-order.ts); nothing here re-sorts goals.
// No "@/" imports: the node tests import this module directly.
import { defineWords, getLanguage, words, type Language } from "./i18n.js";
import { porcentaje } from "./metas-linea.js";

export type Nivel = "urgent" | "important" | "normal";

// The fields of a goal these rules read (components/goals/model.ts Goal has them all).
export type MetaVista = {
  id: string;
  title: string;
  why: string;
  status: string;
  priority: Nivel;
  effective_priority: Nivel;
  priority_from: { id: string; title: string } | null;
  target_on: string | null;
  project: string | null;
  parent_ids: string[];
  progress: { done: number; total: number };
  initiatives: { key: string; title: string; status: string }[];
  children: MetaVista[];
};

export const METAS_WORDS = defineWords({
  es: {
    titulo: "Metas",
    lema: "Meta de la compañía → meta de proyecto → iniciativa. El nivel ordena; ninguna espera a otra.",
    nueva: "Nueva meta",
    nivel: { urgent: "Urgente", important: "Importante", normal: "Normal" },
    porNivel: (titulo: string) => `por «${titulo}»`,
    sinEmpresa: "Sin meta de la compañía",
    sinEmpresaNota: "Metas de proyecto que no cuelgan de ninguna meta de la compañía.",
    verCerradas: (n: number) => `Ver hechas y archivadas (${n})`,
    ocultarCerradas: "Ocultar hechas y archivadas",
    vacio: "Todavía no hay metas. Empieza por una de la compañía: hacia dónde van todos los proyectos.",
    subir: "Subir",
    bajar: "Bajar",
    editar: "Editar",
    subirDe: (t: string) => `Subir «${t}»`,
    bajarDe: (t: string) => `Bajar «${t}»`,
    editarDe: (t: string) => `Editar «${t}»`,
    tareas: (done: number, total: number) => `${done} de ${total} ${total === 1 ? "tarea" : "tareas"}`,
    sinTareas: "Sin tareas todavía",
    para: (dia: string) => `para el ${dia}`,
    iniciativas: (n: number) => (n === 1 ? "1 iniciativa" : `${n} iniciativas`),
    estado: { active: "Activa", done: "Hecha", dropped: "Archivada" } as Record<string, string>,
    noCargo: "No se pudieron cargar las metas.",
    reintentar: "Reintentar",
    noMovio: "No se pudo mover la meta.",
    // the form
    hojaNueva: "Nueva meta",
    hojaEditar: "Editar meta",
    campoTitulo: "Meta",
    campoPorque: "Por qué",
    porqueAyuda: "La razón. Aparece en cada tarea que sirve a esta meta.",
    campoDeQuien: "¿De quién es?",
    deCompania: "De la compañía",
    campoEmpresa: "Metas de la compañía a las que sirve",
    empresaAyuda: "Puede servir a varias. Cuenta en el avance de cada una.",
    sinMetasEmpresa: "No hay metas de la compañía activas.",
    campoNivel: "Nivel",
    nivelHereda: (nivel: string, titulo: string) => `Ahora cuenta como ${nivel} por «${titulo}».`,
    campoFecha: "Fecha",
    fechaAyuda: "Solo se guarda: nada se vence por ella.",
    campoEstado: "Estado",
    abiertas: (n: number) =>
      `Quedan ${n === 1 ? "1 iniciativa abierta" : `${n} iniciativas abiertas`}. Seguirán abiertas y ligadas a esta meta; ciérralas tú si ya no van.`,
    guardar: "Guardar",
    crear: "Crear meta",
    cancelar: "Cancelar",
    guardada: "Meta guardada",
    creada: "Meta creada",
    fallo: "No se pudo guardar la meta.",
    falloCodigo: (code: string): string => (code === "INVALID_GOAL" ? "Revisa el título, el nivel o la fecha." : code === "GOAL_NOT_FOUND" ? "Esa meta ya no está." : "No se pudo guardar la meta."),
  },
  en: {
    titulo: "Goals",
    lema: "Company goal → project goal → initiative. The level orders them; none waits for another.",
    nueva: "New goal",
    nivel: { urgent: "Urgent", important: "Important", normal: "Normal" },
    porNivel: (titulo: string) => `from «${titulo}»`,
    sinEmpresa: "No company goal",
    sinEmpresaNota: "Project goals that sit under no company goal.",
    verCerradas: (n: number) => `Show done and archived (${n})`,
    ocultarCerradas: "Hide done and archived",
    vacio: "No goals yet. Start with a company one: where every project is heading.",
    subir: "Move up",
    bajar: "Move down",
    editar: "Edit",
    subirDe: (t: string) => `Move «${t}» up`,
    bajarDe: (t: string) => `Move «${t}» down`,
    editarDe: (t: string) => `Edit «${t}»`,
    tareas: (done: number, total: number) => `${done} of ${total} ${total === 1 ? "task" : "tasks"}`,
    sinTareas: "No tasks yet",
    para: (dia: string) => `by ${dia}`,
    iniciativas: (n: number) => (n === 1 ? "1 initiative" : `${n} initiatives`),
    estado: { active: "Active", done: "Done", dropped: "Archived" } as Record<string, string>,
    noCargo: "Could not load the goals.",
    reintentar: "Retry",
    noMovio: "Could not move the goal.",
    hojaNueva: "New goal",
    hojaEditar: "Edit goal",
    campoTitulo: "Goal",
    campoPorque: "Why",
    porqueAyuda: "The reason. It shows on every task that serves this goal.",
    campoDeQuien: "Whose is it?",
    deCompania: "The company's",
    campoEmpresa: "Company goals it serves",
    empresaAyuda: "It may serve several. It counts in each one's progress.",
    sinMetasEmpresa: "No active company goals.",
    campoNivel: "Level",
    nivelHereda: (nivel: string, titulo: string) => `It now counts as ${nivel} from «${titulo}».`,
    campoFecha: "Date",
    fechaAyuda: "Stored only: nothing becomes overdue from it.",
    campoEstado: "Status",
    abiertas: (n: number) =>
      `${n === 1 ? "1 initiative is" : `${n} initiatives are`} still open. They stay open and linked to this goal; close them yourself if they no longer fit.`,
    guardar: "Save",
    crear: "Create goal",
    cancelar: "Cancel",
    guardada: "Goal saved",
    creada: "Goal created",
    fallo: "Could not save the goal.",
    falloCodigo: (code: string): string => (code === "INVALID_GOAL" ? "Check the title, the level or the date." : code === "GOAL_NOT_FOUND" ? "That goal is gone." : "Could not save the goal."),
  },
});

export const metasWords = (language: Language = getLanguage()) => words(METAS_WORDS, language);

export const NIVELES: Nivel[] = ["urgent", "important", "normal"];

const abierta = (g: { status: string }) => g.status === "active";

/** Initiatives still under way: not Done, not Won't do. Closing the goal leaves them as they are. */
export const iniciativasAbiertas = (g: Pick<MetaVista, "initiatives">): number => g.initiatives.filter((i) => i.status !== "Done" && i.status !== "Won't do").length;

export type GrupoSuelto<T> = { project: string; metas: T[] };
export type Vista<T> = { empresa: { meta: T; hijas: T[] }[]; sueltas: GrupoSuelto<T>[]; cerradas: number };

/**
 * What the place draws, in the server's order. Closed goals hide unless `verCerradas`; a closed company goal still
 * shows when an active project goal sits under it, so no active goal ever drops out of sight. `cerradas` counts the
 * closed goals hidden or shown (each once).
 */
export function vistaMetas<T extends MetaVista>(goals: readonly T[], verCerradas: boolean): Vista<T> {
  const cerradasIds = new Set<string>();
  const empresa: Vista<T>["empresa"] = [];
  const sueltas: GrupoSuelto<T>[] = [];
  for (const g of goals) {
    if (g.project === null) {
      const hijas = (g.children as T[]).filter((h) => {
        if (!abierta(h)) cerradasIds.add(h.id);
        return verCerradas || abierta(h);
      });
      if (!abierta(g)) cerradasIds.add(g.id);
      if (verCerradas || abierta(g) || hijas.some(abierta)) empresa.push({ meta: g, hijas });
      continue;
    }
    if (!abierta(g)) cerradasIds.add(g.id);
    if (!verCerradas && !abierta(g)) continue;
    const grupo = sueltas.find((s) => s.project === g.project);
    if (grupo) grupo.metas.push(g);
    else sueltas.push({ project: g.project, metas: [g] });
  }
  return { empresa, sueltas, cerradas: cerradasIds.size };
}

/**
 * Whether Subir / Bajar can move a goal among the siblings drawn with it: only past one, however far, with the same
 * effective level, the same source of it (set or inherited) and the same open or closed state, as the server does.
 */
export function puedeMover(hermanas: readonly MetaVista[], id: string, dir: "up" | "down"): boolean {
  const at = hermanas.findIndex((g) => g.id === id);
  if (at < 0) return false;
  const par = (g: MetaVista) => `${g.effective_priority}|${g.priority_from === null}|${abierta(g)}`;
  const mia = par(hermanas[at]!);
  return (dir === "up" ? hermanas.slice(0, at) : hermanas.slice(at + 1)).some((g) => par(g) === mia);
}

/** A project's goals once each (a goal under two company goals shows twice in the tree), active first, in order. */
export function metasDeProyecto<T extends MetaVista>(goals: readonly T[], slug: string): T[] {
  const vistas = new Map<string, T>();
  const walk = (list: readonly T[]) => {
    for (const g of list) {
      if (g.project === slug && !vistas.has(g.id)) vistas.set(g.id, g);
      walk(g.children as T[]);
    }
  };
  walk(goals);
  const todas = [...vistas.values()];
  return [...todas.filter(abierta), ...todas.filter((g) => !abierta(g))];
}

/** Under a company goal, each project's share done: "Tienda 60% · App 20%", projects with work only, in first-seen order. */
export function desglosePorProyecto(meta: Pick<MetaVista, "children">, nombre: (slug: string) => string): { project: string; label: string; pct: number }[] {
  const por = new Map<string, { done: number; total: number }>();
  for (const h of meta.children) {
    if (!h.project || !abierta(h) || h.progress.total === 0) continue;
    const s = por.get(h.project) ?? { done: 0, total: 0 };
    por.set(h.project, { done: s.done + h.progress.done, total: s.total + h.progress.total });
  }
  return [...por.entries()].map(([project, s]) => ({ project, label: nombre(project), pct: porcentaje(s.done, s.total) }));
}
