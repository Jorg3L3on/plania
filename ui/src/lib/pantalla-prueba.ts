// PLA-271 (guided test): the proof a delivery card shows on the new screen's Te toca, from the same read Compañía's
// delivery card uses (El Probador's photos, the delivery's test copy). The card showed only Aceptar and Pedir cambios, so
// a change was accepted without being seen. Screen only: the server imports lib/pantalla.ts, never this file (it reads
// lib/probador.ts, which the server does not compile). Words: lib/pantalla-words.ts.
import type { ProbadorRead } from "./api";
import { getLanguage, words, type Language } from "./i18n.js";
import { ownerLine } from "./pantalla.js";
import { PANTALLA_WORDS } from "./pantalla-words.js";
import { firstVista, frameOf } from "./probador.js";

/** What El Probador's read says about a delivery (GET /api/projects/:slug/probador/:key), as much as the card needs. */
export type ProofRead = Pick<ProbadorRead, "vistas" | "state" | "entrega">;
export type ProofPhoto = { src: string; alt: string };
export type ProofView = {
  // The first changed view at desktop width: its before photo (null on a new screen) and its after photo.
  pair: { antes: ProofPhoto | null; despues: ProofPhoto; label: string; antesLabel: string; despuesLabel: string } | null;
  // Said while El Probador is still taking them.
  taking: string | null;
  // The link that opens the photos at full size, on Compañía's card.
  see: string | null;
  // The delivery's test copy, when it is up.
  live: { url: string; label: string } | null;
};

/** A before and after pair when the photos exist, «Pruébala en vivo» when the test copy is up; nothing otherwise. */
export function deliveryProof(r: ProofRead | null | undefined, language: Language = getLanguage()): ProofView {
  const w = words(PANTALLA_WORDS, language);
  const key = r ? firstVista(r as ProbadorRead) : null;
  const v = key ? r!.vistas.find((x) => x.key === key) : undefined;
  const after = v ? frameOf(v, "desktop", "despues", language) : null;
  const before = v ? frameOf(v, "desktop", "antes", language) : null;
  const pair =
    v && after?.kind === "still"
      ? { antes: before?.kind === "still" ? { src: before.src, alt: before.alt } : null, despues: { src: after.src, alt: after.alt }, label: ownerLine(v.label), antesLabel: w.antes, despuesLabel: w.despues }
      : null;
  const url = r?.entrega?.phase === "live" ? r.entrega.url : null;
  return {
    pair,
    taking: !pair && r?.state?.state === "tomando" ? w.takingPhotos : null,
    see: pair ? w.seeBeforeAfter : null,
    live: url ? { url, label: w.tryLive } : null,
  };
}
