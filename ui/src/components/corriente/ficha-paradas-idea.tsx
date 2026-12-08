// PLA-I94-4 (PLA-IDEA44, canvas pass 2): the idea's six stops as pages of the initiative ficha. Buzón (his words, who
// asked, what the PO understood and what came next), Entendido (Problema, Para quién, Por qué ahora and his decisions
// as segmented controls), Investigación (what Research learned, what is unknown, the options with «Se hizo» and
// «Recomendó»), Diseño (the chosen approach, Artist's frames opening large, «Cambió en el camino»), Plan (the steps
// with «Listo cuando», risks, size and migration) and Lista (his yes and three numbers). Data: lib/ficha-paradas.ts.
import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import type { IdeaDecision, IdeaDetail, IdeaFrame, PedidoStop } from "@/lib/api";
import { seatName } from "@/lib/corriente";
import { words } from "@/lib/i18n";
import { DECISIONES_WORDS } from "@/lib/decisiones-words";
import {
  approachOf,
  buzonView,
  changedLine,
  changedOnTheWay,
  decisionsLayout,
  decisionsMode,
  entendidoCells,
  framesLayout,
  listaView,
  optionsOf,
  plain,
  planView,
  researchView,
  stopEye,
  stopOf,
} from "@/lib/ficha-paradas";
import type { FichaPageProps } from "./ficha-page";
import { decisionWords, forwardOf } from "./decisiones";
import { Btn } from "./parts";
import { Clamp, Empty, docLink, say } from "./ficha-paradas-parts";
import { hideBroken } from "./ficha-page";

/** The head of an idea stop's page, and the one line when the stop has not delivered yet. */
function stopHead(props: FichaPageProps, stop: PedidoStop, title: string, extra?: string | null) {
  return props.head(title, { eye: stopEye(props.d, stop, props.fmt, extra), doc: docLink(props, stop) });
}
const notDelivered = (props: FichaPageProps, stop: PedidoStop, title: string) =>
  stopOf(props.d, stop)?.delivered ? null : (
    <>
      {stopHead(props, stop, title)}
      <Empty>{say().notYet}</Empty>
    </>
  );

// ---- Buzón

export const BuzonPage = (props: FichaPageProps) => {
  const { d, riel, compact } = props;
  const t = say();
  const title = d.pedido ? t.buzonTitle : t.buzonTitleAgent(seatName(d.who));
  const none = notDelivered(props, "buzon", title);
  if (none) return none;
  const v = buzonView(d, riel.construyelo);
  return (
    <>
      {stopHead(props, "buzon", title)}
      <div className="fp-body" data-parada="buzon">
        <section className="fp-card fp-quote">
          <b className={`fp-av${v.owner ? " you" : ""}`} aria-hidden>
            {v.ini}
          </b>
          <div className="fp-quote-t">
            <Clamp className="fp-quote-text" lines={compact ? 3 : 4} text={t.quote(v.quote)} />
            <div className="fp-chips">
              {v.chips.map((c) => (
                <span key={c.text} className={`fi-chip${c.tone === "done" ? " done" : ""}`}>
                  {c.tone === "done" && <i className="fi-dt" aria-hidden />}
                  {c.text}
                </span>
              ))}
            </div>
          </div>
        </section>
        {(v.understood || v.after) && (
          <div className="fp-two">
            {v.understood && (
              <section className="fp-card">
                <h4 className="fi-mono fp-cap">{t.understood}</h4>
                <Clamp className="fp-txt" lines={compact ? 4 : 5} text={v.understood} />
              </section>
            )}
            {v.after && (
              <section className="fp-card">
                <h4 className="fi-mono fp-cap">{t.afterwards}</h4>
                <Clamp className="fp-txt" lines={compact ? 4 : 5} text={v.after} />
              </section>
            )}
          </div>
        )}
      </div>
    </>
  );
};

// ---- Entendido

/** His decisions as segmented controls. Read only once it is built (as the old ficha: only an open idea changes them);
 *  open, marking another option shows what happens and sends it back with his note, exactly as Decisiones does. */
const Decisions = ({ d, acts, slug, compact }: { d: IdeaDetail; acts: FichaPageProps["acts"]; slug: string; compact: boolean }) => {
  const t = say();
  const mode = decisionsMode(d);
  const [dec, setDec] = useState<Record<number, number>>({});
  const [why, setWhy] = useState<Record<number, string>>({});
  // A sent change shows on the next read: what he marked and typed clears then.
  const trail = d.trail.length;
  useEffect(() => {
    setDec({});
    setWhy({});
  }, [trail]);
  if (mode === "none") return null;
  const list = d.decisions!;
  const edit = mode === "edit";
  const busy = acts.busy === `pedido-${d.key}:decision`;
  const forward = forwardOf(d.stage);
  const dw = words(DECISIONES_WORDS);
  const one = (q: IdeaDecision) => {
    const marked = dec[q.n] ?? q.chosen;
    const line = decisionWords(q, marked, forward);
    const send = () => acts.decision(slug, d.key, { decision: q.n, option: marked, question: q.question, ...(line.act === "change" && why[q.n]?.trim() ? { text: why[q.n]!.trim() } : {}) });
    return (
      <div key={q.n} className="fp-card fp-dec" data-decision={q.n} data-state={q.state}>
        <Clamp className="fp-dec-q" lines={compact || list.length > 3 ? 1 : 2} text={plain(q.question)} />
        <div className="fp-seg" role="radiogroup" aria-label={plain(q.question)} aria-readonly={!edit || undefined}>
          {optionsOf(q, marked).map((o) => (
            <button
              key={o.n}
              type="button"
              role="radio"
              aria-checked={o.on}
              className={`fp-seg-b${o.on ? " on" : ""}`}
              disabled={!edit || busy}
              title={o.rec ? `${o.label} · ${t.recommendedTag}` : o.label}
              onClick={() => setDec({ ...dec, [q.n]: o.n })}
              data-option={o.n}
            >
              {o.label}
            </button>
          ))}
        </div>
        {edit && line.act === "change" && (
          <form
            className="fp-dec-change"
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) send();
            }}
          >
            <span className="fp-dec-line">{line.line}</span>
            <input className="cor-input fp-dec-why" maxLength={1000} value={why[q.n] ?? ""} aria-label={dw.whyLabel} placeholder={dw.whyPlaceholder} onChange={(e) => setWhy({ ...why, [q.n]: e.target.value })} />
            <Btn kind="primary" small type="submit" disabled={busy} data-control="idea-decision-cambiar">
              {line.label}
            </Btn>
          </form>
        )}
      </div>
    );
  };
  return (
    <section className="fp-decs" data-decisiones={list.length} data-modo={mode} aria-label={t.decisionsN(list.length)}>
      <div className="fp-decs-h">
        <h4 className="fp-h">{t.decisionsN(list.length)}</h4>
        <span className="fp-muted">{edit ? t.decisionsEdit : t.decisionsRead}</span>
      </div>
      <div className={`fp-decs-list ${decisionsLayout(list.length)}`}>{list.map(one)}</div>
    </section>
  );
};

export const EntendidoPage = (props: FichaPageProps) => {
  const { d, compact, acts, p } = props;
  const t = say();
  const none = notDelivered(props, "entendido", t.entendidoTitle);
  if (none) return none;
  const cells = entendidoCells(d);
  const quote = cells.length ? null : buzonView(d, null).understood;
  const nDec = d.decisions?.length ?? 0;
  return (
    <>
      {stopHead(props, "entendido", t.entendidoTitle)}
      <div className="fp-body" data-parada="entendido">
        {cells.length > 0 && (
          <div className="fp-cells" style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}>
            {cells.map((c) => (
              <section key={c.key} className="fp-card fp-cell" data-cell={c.key}>
                <h4 className="fi-mono fp-cap">{c.label}</h4>
                <Clamp className="fp-txt" lines={compact || nDec > 3 ? 2 : 3} text={c.text} />
              </section>
            ))}
          </div>
        )}
        {quote && (
          <section className="fp-card">
            <Clamp className="fp-txt" lines={3} text={quote} />
          </section>
        )}
        <Decisions d={d} acts={acts} slug={p.slug} compact={compact} />
        {!cells.length && !quote && !nDec && <Empty>{t.nothing}</Empty>}
      </div>
    </>
  );
};

// ---- Investigación

export const InvestigacionPage = (props: FichaPageProps) => {
  const { d, compact } = props;
  const t = say();
  const v = researchView(d, compact);
  const none = notDelivered(props, "investigacion", v.title);
  if (none) return none;
  const side = v.learned.length > 0 || v.unknown.length > 0;
  return (
    <>
      {stopHead(props, "investigacion", v.title)}
      <div className="fp-body" data-parada="investigacion">
        {v.empty ? (
          <Empty>{t.noResearch}</Empty>
        ) : (
          <div className="fp-res">
            {side && (
              <section className="fp-card fp-learn">
                {v.learned.length > 0 && (
                  <>
                    <h4 className="fp-h">{t.learned}</h4>
                    <ul className="fp-dots">
                      {v.learned.map((x) => (
                        <li key={x} className="fp-dot">
                          <Clamp lines={2} text={x} />
                        </li>
                      ))}
                    </ul>
                    {v.learnedMore > 0 && <span className="fp-more">{t.moreInDoc(v.learnedMore)}</span>}
                  </>
                )}
                {v.unknown.length > 0 && (
                  <>
                    <h4 className="fp-h">{t.unknown}</h4>
                    <ul className="fp-dots grey">
                      {v.unknown.map((x) => (
                        <li key={x} className="fp-dot">
                          <Clamp lines={2} text={x} />
                        </li>
                      ))}
                    </ul>
                    {v.unknownMore > 0 && <span className="fp-more">{t.moreInDoc(v.unknownMore)}</span>}
                  </>
                )}
              </section>
            )}
            {v.options.length > 0 && (
              <div className="fp-opts" style={{ gridTemplateColumns: `repeat(${side ? Math.min(2, v.options.length) : Math.min(4, v.options.length)}, minmax(0, 1fr))` }}>
                {v.options.map((o) => (
                  <section key={o.n} className={`fp-card fp-opt${o.tone ? ` ${o.tone}` : ""}`} data-option={o.n} data-tags={o.tags.map((x) => x.label).join(",") || undefined}>
                    <div className="fp-opt-h">
                      <span className="fi-mono fi-num">{t.option(o.n)}</span>
                      {o.tags.map((x) => (
                        <span key={x.label} className={`fi-chip ${x.tone}`}>
                          {x.label}
                        </span>
                      ))}
                    </div>
                    <Clamp className="fp-opt-t" lines={2} text={o.title} />
                    <Clamp className="fp-txt" lines={compact ? 3 : 4} text={o.text} />
                  </section>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
};

// ---- Diseño

/** A frame large: its name, what it does and why, arrows between frames. Esc closes it first (the ficha's own Esc
 *  waits while an aria-modal dialog is open), and the focus goes back to the tile that opened it. */
const Lightbox = ({ frames, at, onAt, onClose }: { frames: IdeaFrame[]; at: number; onAt: (i: number) => void; onClose: () => void }) => {
  const t = say();
  const box = useRef<HTMLDivElement>(null);
  const f = frames[at]!;
  const n = frames.length;
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => back?.focus?.();
  }, []);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "Tab") {
        // aria-modal: Tab and Shift+Tab stay inside the lightbox while it is open.
        const all = [...(box.current?.querySelectorAll<HTMLElement>("button:not([disabled]), [href], input, [tabindex]:not([tabindex='-1'])") ?? [])];
        if (!all.length) return;
        const i = all.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        const j = i < 0 ? (e.shiftKey ? all.length - 1 : 0) : (i + (e.shiftKey ? -1 : 1) + all.length) % all.length;
        all[j]!.focus();
      } else if (e.key === "ArrowRight") onAt((at + 1) % n);
      else if (e.key === "ArrowLeft") onAt((at - 1 + n) % n);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [at, n, onAt, onClose]);
  return createPortal(
    <div className="cor-portal">
      <div className="fp-lb" role="dialog" aria-modal="true" aria-label={t.frameNamed(f.frame, f.name)} tabIndex={-1} ref={box} data-lightbox onClick={(e) => e.target === e.currentTarget && onClose()}>
        <div className="fp-lb-box">
          <div className="fp-lb-bar">
            <b className="fp-lb-name">{t.frameNamed(f.frame, f.name)}</b>
            <span className="fp-muted fi-num">{t.frameOf(at + 1, n)}</span>
            <button type="button" className="fi-btn sq" aria-label={t.prev} onClick={() => onAt((at - 1 + n) % n)} disabled={n < 2}>
              ‹
            </button>
            <button type="button" className="fi-btn sq" aria-label={t.next} onClick={() => onAt((at + 1) % n)} disabled={n < 2}>
              ›
            </button>
            <button type="button" className="fi-btn" onClick={onClose} data-control="ficha-cerrar-marco">
              {t.close} <kbd className="fi-kbd">Esc</kbd>
            </button>
          </div>
          <div className="fp-lb-stage">
            <img className="fp-lb-img" onError={hideBroken} src={f.url} alt={t.frameNamed(f.frame, f.name)} draggable={false} style={{ aspectRatio: `${f.width || 16} / ${f.height || 10}`, width: `min(100%, calc((100svh - 230px) * ${f.width || 16} / ${f.height || 10}))` }} />
          </div>
          {(f.hace || f.porque) && (
            <dl className="fp-lb-notes">
              {f.hace && (
                <div className="fp-lb-note">
                  <dt className="fi-mono">{t.does}</dt>
                  <dd className="fp-lb-dd">{plain(f.hace)}</dd>
                </div>
              )}
              {f.porque && (
                <div className="fp-lb-note">
                  <dt className="fi-mono">{t.why}</dt>
                  <dd className="fp-lb-dd">{plain(f.porque)}</dd>
                </div>
              )}
            </dl>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export const DisenoPage = (props: FichaPageProps) => {
  const { d, compact } = props;
  const t = say();
  const [open, setOpen] = useState<number | null>(null);
  const n = d.frames.length;
  const title = n ? t.disenoTitle(n) : t.disenoNoFrames;
  const none = notDelivered(props, "diseno", title);
  if (none) return none;
  const approach = approachOf(d);
  const lay = framesLayout(n, compact);
  const changed = changedOnTheWay(d);
  return (
    <>
      {stopHead(props, "diseno", title)}
      <div className="fp-body" data-parada="diseno">
        {approach && (
          <section className="fp-card fp-approach">
            <Clamp className="fp-txt" lines={2} text={`${t.chosen} ${approach}`} />
          </section>
        )}
        {n > 0 ? (
          <div className="fp-frames" style={{ gridTemplateColumns: `repeat(${lay.cols}, minmax(0, 1fr))` }} data-marcos={n}>
            {d.frames.slice(0, lay.shown).map((f, i) => (
              <button key={f.id} type="button" className="fp-frame" onClick={() => setOpen(i)} title={f.hace ? `${f.name} · ${plain(f.hace)}` : f.name} data-control="ficha-marco" data-frame={f.frame}>
                <span className="fp-frame-img">
                  <img className="fp-frame-pic" src={f.url} alt="" loading="lazy" draggable={false} onError={hideBroken} />
                </span>
                <span className="fp-frame-name">{f.name}</span>
              </button>
            ))}
            {lay.more > 0 && (
              <button type="button" className="fp-frame fp-frame-more" onClick={() => setOpen(lay.shown)} data-control="ficha-marcos-mas">
                {t.more(lay.more)}
              </button>
            )}
            {lay.hint && <span className="fp-frame fp-frame-hint">{t.tapHint}</span>}
          </div>
        ) : (
          <Empty>{t.noFrames}</Empty>
        )}
        {changed && (
          <p className="fp-changed" data-cambio={changed.kind}>
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden className="fp-changed-ic">
              <path d="M2 4h8l-2-2M12 10H4l2 2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <Clamp lines={2} text={`${t.changed} ${changedLine(changed)}`} />
          </p>
        )}
      </div>
      {open !== null && n > 0 && <Lightbox frames={d.frames} at={Math.min(open, n - 1)} onAt={setOpen} onClose={() => setOpen(null)} />}
    </>
  );
};

// ---- Plan

export const PlanPage = (props: FichaPageProps) => {
  const { d, compact } = props;
  const t = say();
  const v = planView(d, compact);
  const none = notDelivered(props, "plan", v.title);
  if (none) return none;
  const version = stopOf(d, "plan")?.doc?.version ?? null;
  const L = v.layout;
  return (
    <>
      {stopHead(props, "plan", v.title, version && version > 1 ? t.version(version) : null)}
      <div className="fp-body" data-parada="plan">
        {!v.steps.length && !v.risks.length ? (
          <Empty>{t.noPlan}</Empty>
        ) : (
          <div className="fp-plan">
            <ol className={`fp-steps c${L.cols}${L.clamp ? "" : " tight"}`} style={{ gridTemplateColumns: `repeat(${L.cols}, minmax(0, 1fr))` }} data-pasos={v.steps.length}>
              {v.steps.map((s) => (
                <li key={s.n} className="fp-card fp-step" title={s.done ? `${s.title}\n${t.doneWhen} ${s.done}` : s.title}>
                  <b className="fp-num fi-num" aria-hidden>
                    {s.n}
                  </b>
                  <span className="fp-step-t">
                    <span className="fp-step-title">{s.title}</span>
                    {L.clamp > 0 && s.done && (
                      <span className={`fp-clamp fp-l${L.clamp} fp-step-done`}>
                        <span className="fp-muted">{t.doneWhen}</span> {s.done}
                      </span>
                    )}
                  </span>
                  {s.chip && L.cols < 3 && <span className={`fi-chip ${s.chip.tone}`}>{s.chip.text}</span>}
                </li>
              ))}
            </ol>
            <section className="fp-card fp-risks">
              <h4 className="fp-h">{t.risks}</h4>
              {v.risks.length ? (
                <ul className="fp-dots red">
                  {v.risks.map((x) => (
                    <li key={x} className="fp-dot">
                      <Clamp lines={2} text={x} />
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="fp-muted">{t.noRisks}</span>
              )}
              {v.risksMore > 0 && <span className="fp-more">{t.moreInDoc(v.risksMore)}</span>}
              <i className="fp-rule" aria-hidden />
              <div className="fp-kv">
                <span>{t.size}</span>
                <b className="fp-kv-v">{v.size}</b>
              </div>
              <div className="fp-kv" data-migra={v.migrates || undefined}>
                <span>{t.migration}</span>
                <b className="fp-kv-v">{v.migration}</b>
              </div>
            </section>
          </div>
        )}
      </div>
    </>
  );
};

// ---- Lista

export const ListaPage = (props: FichaPageProps) => {
  const { d, riel } = props;
  const t = say();
  const v = listaView(d, riel);
  const yes = riel.camino.find((c) => c.id === "lista");
  return (
    <>
      {props.head(v.title, { eye: [yes?.name ?? null, riel.construyelo ? t.yesEye : null, riel.construyelo].filter(Boolean).join(" · ") || null })}
      <div className="fp-body" data-parada="lista">
        <section className="fp-card fp-yes">
          <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden className="fp-yes-ic">
            <circle cx="17" cy="17" r="16" className="fp-yes-bg" />
            <path d="M10 17.5 15 22.5 24.5 12" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div className="fp-yes-t">
            <div className="fp-yes-title">{v.yes}</div>
            {v.line && <div className="fp-txt">{v.line}</div>}
          </div>
        </section>
        {v.stats.length > 0 && (
          <div className="fp-stats" style={{ gridTemplateColumns: `repeat(${v.stats.length}, minmax(0, 1fr))` }}>
            {v.stats.map((s) => (
              <section key={s.label} className="fp-card fp-stat">
                <h4 className="fi-mono fp-cap">{s.label}</h4>
                <div className="fp-stat-v fi-num">{s.value}</div>
              </section>
            ))}
          </div>
        )}
      </div>
    </>
  );
};
