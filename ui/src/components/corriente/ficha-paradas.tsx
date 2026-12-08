// PLA-I94-4: the pages of the initiative's stops (Buzón … Lista, Construcción, Publicado). Stub until the ticket is built.
import { words } from "@/lib/i18n";
import { FICHA_RIEL_WORDS } from "@/lib/ficha-riel-words";
import type { FichaPageProps } from "./ficha-page";

export const ParadaPage = ({ page, riel, head, legacy }: FichaPageProps) => {
  const r = words(FICHA_RIEL_WORDS);
  const it = page === "construccion" ? null : page === "publicado" ? riel.publicado : riel.camino.find((c) => c.id === page);
  return (
    <>
      {head(r.titles[page as keyof typeof r.titles], { chip: it && it.icon !== "done" ? { tone: it.icon, text: it.meta ?? "" } : null })}
      <div className="fi-scroll">{legacy.delivery}</div>
    </>
  );
};
