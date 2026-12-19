// Local AI base: may a job load a model right now? Three checks, cheapest first, none of which loads a model:
// PLANIA_LOCAL_AI=1, no ~/.ai-paused, and Ollama answering GET /api/version within 2 seconds. Any failure means
// the job skips quietly; nothing here throws.
import { existsSync } from "node:fs";
import { assertLocalUrl, type Fetch } from "./client.js";
import { NIGHT_WINDOW_MINUTES, localAiSettings, pausedFile } from "./config.js";
import { screenTz } from "../locale.js";

export type LocalAiState = "ready" | "paused" | "off";
/** Why it is not ready: switched off in .env, paused by the owner, or Ollama not answering (or not on this machine). */
export type LocalAiReason = "disabled" | "paused" | "unreachable" | null;

export type LocalAiStatus = { state: LocalAiState; reason: LocalAiReason; checked_at: string; night: boolean };

export type LocalAiDeps = {
  env?: NodeJS.ProcessEnv;
  fetch?: Fetch;
  exists?: (file: string) => boolean;
  pausedPath?: string;
  versionTimeoutMs?: number;
};

export const VERSION_TIMEOUT_MS = 2_000;

/** Minutes after local midnight in the zone, from the wall clock there. */
export function minutesInZone(now: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return get("hour") * 60 + get("minute");
}

/** True from the window's start for NIGHT_WINDOW_MINUTES, across midnight too. */
export function inNightWindow(now: Date, tz: string, start: number, minutes: number = NIGHT_WINDOW_MINUTES): boolean {
  return (minutesInZone(now, tz) - start + 1440) % 1440 < minutes;
}

async function ollamaAnswers(url: string, doFetch: Fetch, timeoutMs: number): Promise<boolean> {
  try {
    const base = assertLocalUrl(url);
    const res = await doFetch(new URL("/api/version", base), { redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
    return res.ok;
  } catch {
    return false;
  }
}

export async function checkLocalAi(now: Date, deps: LocalAiDeps = {}): Promise<LocalAiStatus> {
  const env = deps.env ?? process.env;
  const settings = localAiSettings(env);
  const at = now.toISOString();
  const night = inNightWindow(now, screenTz(env), settings.nightStart);
  const out = (state: LocalAiState, reason: LocalAiReason): LocalAiStatus => ({ state, reason, checked_at: at, night });
  if (!settings.enabled) return out("off", "disabled");
  if ((deps.exists ?? existsSync)(deps.pausedPath ?? pausedFile())) return out("paused", "paused");
  const up = await ollamaAnswers(settings.url, deps.fetch ?? fetch, deps.versionTimeoutMs ?? VERSION_TIMEOUT_MS);
  return up ? out("ready", null) : out("off", "unreachable");
}
