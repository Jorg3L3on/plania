// Local AI base: the settings Plania reads from .env for the local model (Ollama on this machine), and which model
// each job uses. Off unless PLANIA_LOCAL_AI=1.
import { homedir } from "node:os";
import path from "node:path";

/** The jobs that may call the local model. */
export type LocalAiJob = "summary" | "tags" | "release_notes";

/** Which model each job uses: one line here changes it. Read by the jobs that build on this base. @public */
export const MODEL_FOR: Readonly<Record<LocalAiJob, string>> = {
  summary: "qwen3.5:9b",
  tags: "qwen3.5:9b",
  release_notes: "qwen3.5:9b",
};

export const DEFAULT_LOCAL_AI_URL = "http://127.0.0.1:11434";
export const DEFAULT_NIGHT = "03:00";
/** How long the night window stays open after its start. */
export const NIGHT_WINDOW_MINUTES = 60;
/** The owner's pause switch: `ai-free` and `ai-off` create it, `ai-on` and `ai-warm` remove it. */
export const pausedFile = (home: string = homedir()): string => path.join(home, ".ai-paused");

export type LocalAiSettings = {
  enabled: boolean;
  url: string;
  /** Minutes after local midnight at which the night window opens. */
  nightStart: number;
};

/** "HH:MM" (24 h) to minutes after midnight; anything else falls back to 03:00. */
export function parseNight(raw: string | undefined): number {
  const m = /^\s*([01]?\d|2[0-3]):([0-5]\d)\s*$/.exec(raw ?? "");
  if (!m) return parseNight(DEFAULT_NIGHT);
  return Number(m[1]) * 60 + Number(m[2]);
}

export function localAiSettings(env: NodeJS.ProcessEnv = process.env): LocalAiSettings {
  return {
    enabled: env.PLANIA_LOCAL_AI?.trim() === "1",
    url: env.PLANIA_LOCAL_AI_URL?.trim() || DEFAULT_LOCAL_AI_URL,
    nightStart: parseNight(env.PLANIA_LOCAL_AI_NIGHT),
  };
}
