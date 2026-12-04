// PLA-I86-10: where «Cuándo me pregunta» reads a delivery's proof clips (El Probador's clips, fork PLA-I3-10, which is
// PLA-I84-4 here). That step is not on this branch yet, so there are no clips: every approved behaviour reads as having
// none, and the landing check holds every delivery with no_clip. Nothing lands by itself until the clips exist. When
// PLA-I84-4 merges into plania2-mundo and on here, this file becomes a call to its clipsRead (the note on PLA-I86-2
// and PLA-I86-10 says so).
import type { Db } from "../db/client.js";

export type ClipView = { behaviour_id: string; current: boolean; [k: string]: unknown };
export type ClipsRead = { clips: ClipView[] };

/** Whether this branch can read clips at all. False until PLA-I84-4 is here. */
export const CLIPS_AVAILABLE = false;

type ClipsSource = (db: Db, input: { project: string; key: string }) => Promise<ClipsRead>;
let source: ClipsSource | null = null;
/** Tests stand in for El Probador's clips (null puts the empty source back); production never calls this. */
export const setClipsSource = (fn: ClipsSource | null): void => {
  source = fn;
};

export async function clipsRead(db: Db, input: { project: string; key: string }): Promise<ClipsRead> {
  return source ? source(db, input) : { clips: [] };
}
