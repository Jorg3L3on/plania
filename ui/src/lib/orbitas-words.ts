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
    core: (paused: boolean): string => (paused ? "en pausa" : "en marcha"),
    stoppedFor: (days: number) => (days < 1 ? "parado hoy" : `parado ${days} d`),
    steps: (done: number, total: number) => `${done}/${total}`,
    more: (k: number) => `${k} más`,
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
    core: (paused: boolean) => (paused ? "paused" : "under way"),
    stoppedFor: (days: number) => (days < 1 ? "stopped today" : `stopped ${days} d`),
    steps: (done: number, total: number) => `${done}/${total}`,
    more: (k: number) => `${k} more`,
  },
});
