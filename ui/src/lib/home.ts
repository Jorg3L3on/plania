// La máquina's live servers, for its strip on Proyectos (components/home/la-maquina.tsx). Pure over the /api shapes, so
// test/home.test.ts can load this file with node:test.
import { span } from "./time.js";
import type { FootprintItem } from "./types.js";
import { defineWords, getLanguage, words, type Language } from "./i18n.js";

const HOME_WORDS = defineWords({
  es: { system: "sistema" },
  en: { system: "system" },
});

/** ":3069" for a server row (the same name the Máquina gives it). */
function portOf(it: Pick<FootprintItem, "locator" | "details">): string {
  const port = typeof it.details.port === "number" ? it.details.port : it.locator.replace(/^port:/, "");
  return `:${port}`;
}

type Server = Pick<FootprintItem, "kind" | "state" | "project" | "repo" | "locator" | "details" | "first_seen_at">;

type LiveServer = { port: string; owner: string; up: string };

export function liveServersOf(items: Server[], nowMs = Date.now(), language: Language = getLanguage()): LiveServer[] {
  return items
    .filter((it) => it.kind === "server" && it.state === "live")
    .map((it) => ({
      port: portOf(it),
      owner: it.project ?? it.repo ?? words(HOME_WORDS, language).system,
      up: it.first_seen_at ? span(it.first_seen_at, nowMs, language) : "",
    }))
    .sort((a, b) => a.owner.localeCompare(b.owner) || a.port.localeCompare(b.port, undefined, { numeric: true }));
}
