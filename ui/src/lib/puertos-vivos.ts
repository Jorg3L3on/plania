// La máquina's live ports (components/home/la-maquina.tsx): each with whose it is and how long it has been up. Pure, no "@/"
// imports: test/inicio-secciones.test.ts loads it with node:test.
import { HOME_PARTS } from "./home-pieces-words.js";
import { getLanguage, words, type Language } from "./i18n.js";
import { span } from "./time.js";
import type { FootprintItem } from "./types.js";

function portOf(it: Pick<FootprintItem, "locator" | "details">): string {
  const port = typeof it.details.port === "number" ? it.details.port : it.locator.replace(/^port:/, "");
  return `:${port}`;
}

/** By owner, then port. */
export function puertosVivos(items: readonly FootprintItem[], nowMs = Date.now(), language: Language = getLanguage()): { port: string; owner: string; up: string }[] {
  return items
    .filter((it) => it.kind === "server" && it.state === "live")
    .map((it) => ({
      port: portOf(it),
      owner: it.project ?? it.repo ?? words(HOME_PARTS, language).system,
      up: it.first_seen_at ? span(it.first_seen_at, nowMs, language) : "",
    }))
    .sort((a, b) => a.owner.localeCompare(b.owner) || a.port.localeCompare(b.port, undefined, { numeric: true }));
}
