// PLA-I94-5: the initiative ficha's Historial page. Stub until the ticket is built: the old trail.
import { words } from "@/lib/i18n";
import { FICHA_RIEL_WORDS } from "@/lib/ficha-riel-words";
import type { FichaPageProps } from "./ficha-page";

export const HistorialPage = ({ riel, head, legacy }: FichaPageProps) => {
  const r = words(FICHA_RIEL_WORDS);
  return (
    <>
      {head(r.titles.historial, { eye: r.eyebrow.historial(riel.historial) })}
      <div className="fi-scroll">{legacy.trail}</div>
    </>
  );
};
