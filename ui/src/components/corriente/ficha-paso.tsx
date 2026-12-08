// PLA-I94-5: a step's page inside the initiative ficha, and the Docs page. Stub until the ticket is built.
import { Link } from "react-router";
import { words } from "@/lib/i18n";
import { FICHA_RIEL_WORDS } from "@/lib/ficha-riel-words";
import { pasoKey } from "@/lib/ficha-riel";
import { whoName } from "./idea";
import type { FichaPageProps } from "./ficha-page";

export const PasoPage = ({ page, riel, d, head, links }: FichaPageProps) => {
  const r = words(FICHA_RIEL_WORDS);
  const step = riel.steps.find((s) => s.key === pasoKey(page));
  if (!step) return null;
  const bs = d.built?.steps.find((s) => s.key === step.key);
  return (
    <>
      {head(step.full, { eye: [r.eyebrow.paso(step.n, riel.total), bs?.pr ? r.pr(bs.pr.number) : null].filter(Boolean).join(" · "), chip: { tone: step.icon, text: (step.meta ?? "").split(" · ")[0] ?? "" } })}
      <div className="fi-scroll">
        <p className="cor-text">{r.stepSoon}</p>
        <Link className="cor-btn secondary" to={links.paso(step.key)} data-control="ficha-abrir-paso">
          {r.openStep}
        </Link>
      </div>
    </>
  );
};

export const DocsPage = ({ d, head, links, fmt }: FichaPageProps) => {
  const r = words(FICHA_RIEL_WORDS);
  const docs = d.stops.filter((s) => s.doc);
  return (
    <>
      {head(r.titles.docs, { eye: r.eyebrow.docs(docs.length) })}
      <div className="fi-scroll">
        {docs.length ? (
          <ul className="fi-docs">
            {docs.map((s) => (
              <li key={s.stop}>
                <Link className="fi-doc" to={links.doc(s.doc!.id)} data-control={`ficha-doc-${s.stop}`}>
                  <b className="fi-doc-t">{s.doc!.title}</b>
                  <span className="fi-doc-m">{[whoName(s.by), s.at ? fmt(s.at) : null].filter(Boolean).join(" · ")}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="cor-text">{r.noDocs}</p>
        )}
      </div>
    </>
  );
};
