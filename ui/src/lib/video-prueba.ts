// PLA-I84-4 (Video de prueba, the fork's PLA-I3-10): the delivery card's clip block, built from the server's read (GET
// /api/projects/:slug/world/:key/clips) with no browser. Every word the owner reads here, in Spanish and in the English
// the repo keeps beside it. The caption is the behaviour's own text, as the owner wrote or approved it: never rewritten.
// «Nada más cambió» shows only when the server counted something (others not null); it is never invented. Plania took
// the frames itself during its own pass of the checks, so the reviewer line says Plania checked it, not the builder.
// Pure: its only import is lib/i18n.ts, so node tests import this file.
import { defineWords, words, type Language } from "./i18n.js";

export const VIDEO_WORDS = defineWords({
  es: {
    title: "Video de prueba",
    left: "Antes: falla",
    right: "Ahora: funciona",
    reviewed: "Lo comprobó Plania, no el que lo construyó",
    others: (ok: number, total: number) => (ok === total ? `Nada más cambió: ${ok} de ${total} siguen bien` : `Ojo: solo ${ok} de ${total} siguen bien`),
    noViews: "Sin video: la entrega no tiene vistas para fotografiar",
    // PLA-I88-9: the other reasons a proven behaviour has no clip.
    realData: "Sin video: el proyecto trabaja con datos reales y Plania no lo graba",
    notTaken: "Sin video: Plania no pudo fotografiar la prueba",
    seconds: (s: number) => `${s} s`,
    play: "Ver",
    pause: "Pausa",
    again: "Ver otra vez",
    step: "Ver paso a paso",
    next: "Siguiente",
    stuck: "Se quedó aquí",
    frame: (n: number, total: number) => `Cuadro ${n} de ${total}`,
    aria: (caption: string) => `Video de prueba: ${caption}`,
  },
  en: {
    title: "Proof clip",
    left: "Before: fails",
    right: "Now: works",
    reviewed: "Checked by Plania, not by whoever built it",
    others: (ok: number, total: number) => (ok === total ? `Nothing else changed: ${ok} of ${total} still fine` : `Careful: only ${ok} of ${total} still fine`),
    noViews: "No clip: the delivery has no views to photograph",
    realData: "No clip: the project works on real data and Plania does not record it",
    notTaken: "No clip: Plania could not photograph the check",
    seconds: (s: number) => `${s} s`,
    play: "Play",
    pause: "Pause",
    again: "Play again",
    step: "Step through",
    next: "Next",
    stuck: "Stopped here",
    frame: (n: number, total: number) => `Frame ${n} of ${total}`,
    aria: (caption: string) => `Proof clip: ${caption}`,
  },
});

type Side = { url: string; width: number | null; height: number | null; stuck?: boolean };
export type ClipFrame = { ms: number; old: Side; new: Side };
export type ClipRead = {
  id: string;
  behaviour_id: string;
  caption: string;
  duration_ms: number;
  frames: ClipFrame[];
  recorded_at: string;
  by_plania: boolean;
  current: boolean;
  others: { ok: number; total: number } | null;
};
export type ClipsRead = { key: string; on: boolean; clips: ClipRead[]; missing?: { behaviour_id: string; caption: string; reason: "no_views" | "real_data" | "not_taken" }[] };

export type ClipBlock = {
  id: string;
  title: string;
  caption: string;
  aria: string;
  left: string; // the old version, on the left
  right: string; // the new version, on the right
  reviewed: string;
  others: string | null;
  othersOk: boolean | null;
  length: string;
  frames: ClipFrame[];
  starts: number[]; // when each frame starts, in ms
  durationMs: number;
};

/** The card's clip blocks: one per behaviour with a clip that is still its proof, taken by Plania, with frames. */
export function clipBlocks(read: ClipsRead | null | undefined, language?: Language): ClipBlock[] {
  if (!read?.on) return [];
  const w = words(VIDEO_WORDS, language);
  return read.clips
    .filter((c) => c.current && c.by_plania && c.frames.length > 0)
    .map((c) => {
      const starts: number[] = [];
      let at = 0;
      for (const f of c.frames) {
        starts.push(at);
        at += f.ms;
      }
      return {
        id: c.id,
        title: w.title,
        caption: c.caption,
        aria: w.aria(c.caption),
        left: w.left,
        right: w.right,
        reviewed: w.reviewed,
        others: c.others && c.others.total > 0 ? w.others(c.others.ok, c.others.total) : null,
        othersOk: c.others && c.others.total > 0 ? c.others.ok === c.others.total : null,
        length: w.seconds(Math.max(1, Math.round(at / 1000))),
        frames: c.frames,
        starts,
        durationMs: at,
      };
    });
}

/** «Sin video…» once, when a proven behaviour has no clip, with the first reason the server gives (PLA-I88-9: every
 *  reason, not only a delivery with no view). */
export function clipMissingLine(read: ClipsRead | null | undefined, language?: Language): string | null {
  const m = read?.on ? read.missing?.[0] : undefined;
  if (!m) return null;
  const w = words(VIDEO_WORDS, language);
  return m.reason === "real_data" ? w.realData : m.reason === "not_taken" ? w.notTaken : w.noViews;
}

/** The frame on screen at elapsed ms; the last one once the clip has ended. */
export function frameAt(block: Pick<ClipBlock, "starts" | "durationMs">, elapsedMs: number): number {
  if (!block.starts.length) return 0;
  if (elapsedMs >= block.durationMs) return block.starts.length - 1;
  let i = 0;
  while (i + 1 < block.starts.length && block.starts[i + 1]! <= elapsedMs) i++;
  return i;
}

/** Where a step forward lands: the next frame's start, back to the first after the last. */
export function nextStart(block: Pick<ClipBlock, "starts">, i: number): number {
  return block.starts[i + 1 < block.starts.length ? i + 1 : 0] ?? 0;
}
