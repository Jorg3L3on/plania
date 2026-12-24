// PLA-I125-2: the one way the capture path waits: for a condition, with a limit. No fixed sleep lives anywhere else in
// it: a pause that is long enough on an idle machine is too short on a busy one, and that is where wrong photos came from.
import { setTimeout as pause } from "node:timers/promises";

export type Clock = { now(): number; pause(ms: number): Promise<unknown> };
export const CLOCK: Clock = { now: () => Date.now(), pause: (ms) => pause(ms) };

/** Asks again every everyMs until the answer is not undefined; undefined once limitMs has passed. */
export async function until<T>(ask: () => Promise<T | undefined>, limitMs: number, everyMs: number, clock: Clock = CLOCK): Promise<T | undefined> {
  const end = clock.now() + limitMs;
  for (;;) {
    const got = await ask();
    if (got !== undefined || clock.now() >= end) return got;
    await clock.pause(Math.min(everyMs, Math.max(1, end - clock.now())));
  }
}

/** The promise, or late() once ms have passed: a page whose script never yields answers nothing at all. */
export async function within<T>(work: Promise<T>, ms: number, late: () => Error): Promise<T> {
  const stop = new AbortController();
  const limit = pause(ms, undefined, { signal: stop.signal }).then(
    () => Promise.reject(late()),
    () => new Promise<never>(() => undefined),
  );
  try {
    return await Promise.race([work, limit]);
  } finally {
    stop.abort();
    work.catch(() => undefined);
  }
}
