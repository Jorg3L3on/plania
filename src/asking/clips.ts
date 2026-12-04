// PLA-I86-10: where «Cuándo me pregunta» reads a delivery's proof clips: Plania's own clips from PLA-I84-4 (Video de
// prueba, src/world/clips.ts). Only Plania's clips are read there (a verifier's clip is a note, never proof), and each
// says whether it still shows the behaviour's latest proof (current). The landing check holds a delivery with no_clip
// when an approved behaviour has none, and with clip_stale when its clip is not current.
import type { Db } from "../db/client.js";
import { clipsRead as worldClipsRead } from "../world/clips.js";

// The part of a clip the asking levels read: whose behaviour it is, whether it is still the latest proof, and its id
// for the page (which plays it with the delivery card's player, ui/src/components/corriente/video-prueba.tsx).
export type ClipView = { id: string; behaviour_id: string; current: boolean };
export type ClipsRead = { clips: ClipView[] };

type ClipsSource = (db: Db, input: { project: string; key: string }) => Promise<ClipsRead>;

/** Plania's own clips of a ticket, from PLA-I84-4's read. A project with the world off has none. */
export const planiaClips: ClipsSource = async (db, input) => ({
  clips: (await worldClipsRead(db, input)).clips.map((c) => ({ id: c.id, behaviour_id: c.behaviour_id, current: c.current })),
});

let source: ClipsSource = planiaClips;
/** Tests stand in for the clips (null puts Plania's own read back). */
export const setClipsSource = (fn: ClipsSource | null): void => {
  source = fn ?? planiaClips;
};

export async function clipsRead(db: Db, input: { project: string; key: string }): Promise<ClipsRead> {
  return source(db, input);
}
