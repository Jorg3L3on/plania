// PLA-I102-2 (PLA-IDEA46): «No cuadra» and «Supuestos», two tool tabs of the idea's desk (ficha-mesa.tsx).
// No cuadra: each assumption the stops answer differently, each stop with its answer, and one «Quedarme con esta» per
// distinct answer; his pick wakes the PO to fix the docs. Supuestos: every assumption on a map, evidence across and
// importance up; a point opens who assumed it, what it says today, «Cambiar» and «Pídele pruebas». Data: lib/ficha-cuadra.ts.
import { useState } from "react";
import type { IdeaAssumption } from "@/lib/api";
import { words } from "@/lib/i18n";
import { FICHA_CUADRA_WORDS } from "@/lib/ficha-cuadra-words";
import { FICHA_RIEL_WORDS } from "@/lib/ficha-riel-words";
import { changeChoices, currentAnswer, disagreements, mapOf, norm } from "@/lib/ficha-cuadra";
import type { CorrienteActs } from "./acts";
import type { FichaPageProps } from "./ficha-page";

const say = () => words(FICHA_CUADRA_WORDS);
const open = (d: FichaPageProps["d"]) => d.status === "Open" && !d.promoted_to;

/** «Pídele pruebas»: for now a note to Research on the idea. One place, so it can later ask through «Investigar». */
// PLA-I102-4: the request goes to Research as one question about the idea («Investigar»), answered on this desk.
export function pidelePruebas(acts: Pick<CorrienteActs, "investigar">, slug: string, key: string, a: Pick<IdeaAssumption, "question" | "answers" | "owner">): void {
  acts.investigar(slug, key, say().askText(a.question, currentAnswer(a) ?? "").slice(0, 500));
}

export const NoCuadra = ({ props }: { props: FichaPageProps }) => {
  const t = say();
  const { d, p, acts } = props;
  const stops = words(FICHA_RIEL_WORDS).stops as Record<string, string>;
  const off = disagreements(d);
  const busy = acts.busy === `pedido-${d.key}:cuadra`;
  const can = open(d);
  return (
    <div className="fq">
      <p className="fm-lead-line">{t.lead}</p>
      {!off.length && <p className="fm-wait">{t.none}</p>}
      {off.map((x) => {
        const mine = x.owner ? norm(x.owner.answer) : null;
        return (
          <section key={x.id} className="fq-card" data-supuesto={x.id}>
            <h5 className="fq-q">{x.question}</h5>
            <dl className="fq-rows">
              {x.answers.map((a) => (
                <div key={a.stop} className={`fq-row${mine !== null && norm(a.answer) !== mine ? " off" : ""}`}>
                  <dt className="fq-st">{stops[a.stop] ?? a.stop}</dt>
                  <dd className="fq-an">{a.answer}</dd>
                </div>
              ))}
            </dl>
            {x.owner ? (
              <p className="fq-picked" data-eleccion>
                {t.picked(x.owner.answer)}
              </p>
            ) : (
              can && (
                <div className="fq-keep" role="group" aria-label={t.keepLead}>
                  {x.choices.map((c) => (
                    <button key={c} type="button" className="fi-btn fq-choice" disabled={busy} title={t.keep(c)} aria-label={t.keep(c)} onClick={() => acts.cuadra(p.slug, d.key, { id: x.id, answer: c })} data-control="cuadra-quedarme">
                      {c}
                    </button>
                  ))}
                </div>
              )
            )}
          </section>
        );
      })}
    </div>
  );
};

export const Supuestos = ({ props }: { props: FichaPageProps }) => {
  const t = say();
  const { d, p, acts } = props;
  const points = mapOf(d);
  const [sel, setSel] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [asked, setAsked] = useState<string[]>([]);
  if (!points.length) return <p className="fm-wait">{t.mapNone}</p>;
  const on = points.find((x) => x.id === sel) ?? points.find((x) => x.hot) ?? points[0]!;
  const a = on.a;
  const decision = a.n !== null ? d.decisions?.find((x) => x.n === a.n) : undefined;
  const now = currentAnswer(a);
  const can = open(d);
  const busy = acts.busy === `pedido-${d.key}:decision` || acts.busy === `pedido-${d.key}:investigar`;
  const marks = t.marks(a.importance ? t.importance[a.importance]! : t.importanceNone, a.evidence ? t.evidence[a.evidence]! : t.evidenceNone);
  const pick = (id: string) => {
    setSel(id);
    setChanging(false);
  };
  return (
    <div className="fq">
      <p className="fm-lead-line">{t.mapLead}</p>
      <div className="fq-map" role="group" aria-label={t.map}>
        <svg className="fq-grid" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <rect className="fq-hot" x="50" y="0" width="50" height="50" />
          <line className="fq-line" x1="50" y1="0" x2="50" y2="100" />
          <line className="fq-line" x1="0" y1="50" x2="100" y2="50" />
        </svg>
        <span className="fi-mono fq-ax fq-ax-first">{t.first}</span>
        <span className="fi-mono fq-ax fq-ax-up">↑ {t.matters}</span>
        <span className="fi-mono fq-ax fq-ax-l">{t.proof}</span>
        <span className="fi-mono fq-ax fq-ax-r">{t.noProof} →</span>
        {points.map((x) => (
          <button
            key={x.id}
            type="button"
            className={`fq-pt${x.hot ? " hot" : ""}${x.left ? " left" : ""}${x.id === on.id ? " on" : ""}`}
            style={{ left: `${(x.x * 100).toFixed(1)}%`, top: `${(x.y * 100).toFixed(1)}%` }}
            aria-pressed={x.id === on.id}
            title={x.a.question}
            onClick={() => pick(x.id)}
            data-control="supuesto-punto"
          >
            <i className="fq-dot" aria-hidden />
            <span className="fq-lbl">{x.label}</span>
          </button>
        ))}
      </div>
      <section className="fq-card" data-supuesto={a.id} aria-live="polite">
        <h5 className="fq-q">{a.question}</h5>
        <p className="fq-say">
          {t.assumedBy(t.by[a.by] ?? a.by)} {marks}
        </p>
        {now && <p className="fq-say">{t.now(now)}</p>}
        {asked.includes(a.id) && <p className="fq-picked">{t.asked}</p>}
        {can && changing && decision ? (
          <div className="fq-keep" role="group" aria-label={t.changeLead}>
            {/* PLA-I106-4: the option in force is the one that cannot be picked (it was the one after it: `chosen` is
                1-based), and it says why. */}
            {changeChoices(decision).map((o) => (
              <button
                key={o.n}
                type="button"
                className="fi-btn fq-choice"
                disabled={busy || o.current}
                onClick={() => {
                  setChanging(false);
                  acts.decision(p.slug, d.key, { decision: decision.n, option: o.n, question: decision.question });
                }}
                data-control="supuesto-opcion"
                data-actual={o.current || undefined}
              >
                {o.label}
                {o.current && <span className="fq-now"> · {t.current}</span>}
              </button>
            ))}
            <button type="button" className="fi-btn" onClick={() => setChanging(false)} data-control="supuesto-cancelar">
              {t.cancel}
            </button>
          </div>
        ) : (
          can && (
            <div className="fq-acts">
              {decision && (
                <button type="button" className="fi-btn" disabled={busy} onClick={() => setChanging(true)} data-control="supuesto-cambiar">
                  {t.change}
                </button>
              )}
              <button
                type="button"
                className="fi-btn"
                disabled={busy || asked.includes(a.id)}
                onClick={() => {
                  setAsked((x) => [...x, a.id]);
                  pidelePruebas(acts, p.slug, d.key, a);
                }}
                data-control="supuesto-pruebas"
              >
                {t.ask}
              </button>
            </div>
          )
        )}
      </section>
    </div>
  );
};
