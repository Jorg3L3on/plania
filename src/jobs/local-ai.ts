// Local AI base: the local-ai job. Every 10 minutes it checks whether the local model may be used (src/ai/status.ts)
// and keeps the answer for the Máquina page. For now it only records the state; the night summary, idea tags and
// release notes will run from here, inside the night window or from a button, and only when the state is ready.
import { checkLocalAi, type LocalAiDeps, type LocalAiStatus } from "../ai/status.js";
import type { Job } from "./index.js";

export const LOCAL_AI_INTERVAL_MS = 10 * 60_000;

// Module state: a restart simply checks again.
let last: LocalAiStatus | null = null;

/** Tests read the last check. @public */
export const lastLocalAi = (): LocalAiStatus | null => last;

/** Test hook: forget the last check. @public */
export const resetLocalAi = (): void => {
  last = null;
};

/** Runs the check and keeps it. Returns a summary key only when the state changed, so the log stays quiet. */
export async function recordLocalAi(now: Date, deps?: LocalAiDeps): Promise<Record<string, number>> {
  const before = last;
  const status = await keep(now, deps);
  const changed = before?.state !== status.state || before?.reason !== status.reason;
  return changed ? { [status.reason ? `${status.state}_${status.reason}` : status.state]: 1 } : {};
}

async function keep(now: Date, deps?: LocalAiDeps): Promise<LocalAiStatus> {
  const status = await checkLocalAi(now, deps);
  last = status;
  return status;
}

/** What the Máquina page shows: the job's last check, or a fresh one when the job has not run yet (or is late). */
export async function localAiForScreen(now: Date = new Date(), deps?: LocalAiDeps): Promise<LocalAiStatus> {
  if (last && now.getTime() - new Date(last.checked_at).getTime() <= LOCAL_AI_INTERVAL_MS * 1.5) return last;
  return keep(now, deps);
}

export const localAiJob: Job = {
  name: "local-ai",
  intervalMs: LOCAL_AI_INTERVAL_MS,
  runOnce: async (_db, now) => recordLocalAi(now),
};
