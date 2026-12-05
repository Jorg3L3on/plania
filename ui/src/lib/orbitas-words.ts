// PLA-I90 (PLA-IDEA42): the words of a project's Panel drawn as orbits (lib/orbitas.ts and its parts), in both
// languages. Plain words for the owner: no ticket keys, no branch names, no agent names.
import { defineWords } from "./i18n.js";
import type { Estado, Frase, Ring } from "./orbitas";

const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;

/** The header sentence in up to three parts: the main one, what waits on the owner (amber), what is stopped (red). */
export type FraseParts = { main: string; owner: string; stopped: string };

export const ORBITAS = defineWords({
  es: {
    aria: (title: string) => `Panel de ${title}: lo abierto, en órbita`,
    rings: { now: "Ahora", next: "Siguiente", idea: "Ideas" } as Record<Ring, string>,
    estados: { moving: "se mueve", owner: "te espera", stopped: "parado", queued: "en fila", idea: "idea", new: "nueva" } as Record<Estado, string>,
    frase: (f: Frase, title: string): FraseParts => ({
      main:
        f.main === "empty"
          ? "Nada en marcha"
          : f.main === "paused"
            ? `${title} está en pausa`
            : f.main === "still"
              ? "Nada se mueve ahora"
              : `${f.moving} en marcha`,
      owner: f.main === "empty" || f.owner === 0 ? "" : ` · ${f.owner} ${f.owner === 1 ? "te espera" : "te esperan"}`,
      stopped: f.main === "empty" || f.main === "paused" || f.stopped === 0 ? "" : ` · ${n(f.stopped, "parado", "parados")}`,
    }),
    sub: { moving: "Más cerca del centro, más cerca de salir.", still: "Más cerca del centro, más cerca de salir.", paused: "Nada arranca hasta que reanudes. Lo que te espera sigue aquí.", empty: "Pide algo abajo: aparece en el anillo de fuera y viaja hacia el centro." } as Record<Frase["main"], string>,
    // The core counts what moves; paused, that is none, and the sentence says why.
    core: (_paused: boolean): string => "en marcha",
    // PLA-I82-1: work held by the machine, not by the project.
    machine: (k: number, short: "memory" | "disk" | null) =>
      `${k === 1 ? "Una cosa espera" : `${k} cosas esperan`} a la máquina, no al proyecto: ${short === "disk" ? "le queda poco disco libre" : short === "memory" ? "le queda poca memoria libre" : "le falta memoria o disco libre"}.`,
    stoppedFor: (days: number) => (days < 1 ? "parado hoy" : `parado ${days} d`),
    steps: (done: number, total: number) => `${done}/${total}`,
    more: (k: number) => `${k} más`,
    system: "Lo abierto del proyecto en tres anillos: más cerca del centro, más cerca de salir",
    glyph: (title: string, state: string) => `${title}, ${state}`,
    legendName: "Qué significa cada punto",
    legend: { size: "Tamaño: cuánto trabajo es", steps: "Anillo: sus pasos; el blanco va ahora", trail: "Estela: se trabaja ahora", you: "Ámbar: te espera; ábrelo en «Te toca»" },
    names: "Nombres",
    namesHint: "Mostrar el nombre de todos los puntos",
    toca: (k: number) => `Te toca · ${k}`,
    tocaMore: (k: number) => `Ver ${k} más`,
    since: (when: string) => `desde ${when}`,
    moved: (when: string) => `Se movió ${when}`,
    open: "Abrir ficha",
    ofSteps: (done: number, total: number) => `${done} de ${total}`,
    waiting: (k: number) => `${k} esperando`,
    stepNow: "Ahora",
    stepNext: "Luego",
    howTo: "Cómo leerlo",
    folded: "Agrupadas para que el anillo se lea",
    tocaPill: "Te toca",
    tocaPillAria: (k: number) => `${k === 1 ? "Una cosa te espera" : `${k} cosas te esperan`}: ver cuáles`,
    tocaEmpty: "Nada te espera ahora.",
    backToca: (k: number) => `Te toca · ${k}`,
    close: "Cerrar",
    zoomIn: "Acercar",
    zoomOut: "Alejar",
    zoomFit: "Ver todo",
    zoomHint: "También: la rueda del ratón o pellizca; arrastra para moverte",
    nothingSel: "Toca un punto para ver qué es y cómo va.",
  },
  en: {
    aria: (title: string) => `${title} panel: what is open, in orbit`,
    rings: { now: "Now", next: "Next", idea: "Ideas" } as Record<Ring, string>,
    estados: { moving: "moving", owner: "waiting on you", stopped: "stopped", queued: "queued", idea: "idea", new: "new" } as Record<Estado, string>,
    frase: (f: Frase, title: string): FraseParts => ({
      main:
        f.main === "empty"
          ? "Nothing under way"
          : f.main === "paused"
            ? `${title} is paused`
            : f.main === "still"
              ? "Nothing is moving now"
              : `${f.moving} under way`,
      owner: f.main === "empty" || f.owner === 0 ? "" : ` · ${f.owner} waiting on you`,
      stopped: f.main === "empty" || f.main === "paused" || f.stopped === 0 ? "" : ` · ${f.stopped} stopped`,
    }),
    sub: { moving: "Closer to the centre, closer to going out.", still: "Closer to the centre, closer to going out.", paused: "Nothing starts until you resume. What waits on you stays here.", empty: "Ask for something below: it appears on the outer ring and travels to the centre." } as Record<Frase["main"], string>,
    core: (_paused: boolean) => "under way",
    machine: (k: number, short: "memory" | "disk" | null) =>
      `${k === 1 ? "One thing waits" : `${k} things wait`} for the machine, not the project: ${short === "disk" ? "it is low on free disk" : short === "memory" ? "it is low on free memory" : "it is low on free memory or disk"}.`,
    stoppedFor: (days: number) => (days < 1 ? "stopped today" : `stopped ${days} d`),
    steps: (done: number, total: number) => `${done}/${total}`,
    more: (k: number) => `${k} more`,
    system: "What is open in the project, on three rings: closer to the centre, closer to going out",
    glyph: (title: string, state: string) => `${title}, ${state}`,
    legendName: "What each dot means",
    legend: { size: "Size: how much work it is", steps: "Ring: its steps; the white one is now", trail: "Tail: being worked on now", you: "Amber: waiting on you; open it in «Your turn»" },
    names: "Names",
    namesHint: "Show every dot's name",
    toca: (k: number) => `Your turn · ${k}`,
    tocaMore: (k: number) => `See ${k} more`,
    since: (when: string) => `since ${when}`,
    moved: (when: string) => `Moved ${when}`,
    open: "Open",
    ofSteps: (done: number, total: number) => `${done} of ${total}`,
    waiting: (k: number) => `${k} waiting`,
    stepNow: "Now",
    stepNext: "Next",
    howTo: "How to read it",
    folded: "Grouped so the ring stays readable",
    tocaPill: "Your turn",
    tocaPillAria: (k: number) => `${k === 1 ? "One thing waits" : `${k} things wait`} on you: see which`,
    tocaEmpty: "Nothing waits on you now.",
    backToca: (k: number) => `Your turn · ${k}`,
    close: "Close",
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    zoomFit: "See all",
    zoomHint: "Also: the mouse wheel or a pinch; drag to move around",
    nothingSel: "Pick a dot to see what it is and how it goes.",
  },
});
