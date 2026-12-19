// PLA-I102-1 (PLA-IDEA46): an idea's Resumen. PLA-I117 (canvas «La idea en una hoja: una cosa a la vez») made it one
// thing at a time. The center holds the turn as the page's one card (the idea's own bar: Constrúyelo, answers,
// Restaurar, Despertar), what the stage is finding, the deck of what was taken for granted (ficha-mesa-baraja.tsx) and
// the bar to ask Research. The right column holds his request and its pictures, «La idea en una hoja» (each part from
// the stage that delivers it, or one line saying who writes it now or when it comes) with Research's paths under the
// proposal, and the sources folded at the foot. No tabs. Data: lib/ficha-mesa.ts.
import { Enlazado } from "./ficha-texto";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { words } from "@/lib/i18n";
import { FICHA_MESA_WORDS } from "@/lib/ficha-mesa-words";
import { FICHA_RIEL_WORDS } from "@/lib/ficha-riel-words";
import { mesaOf, type Mesa, type OptionChip, type SheetPart } from "@/lib/ficha-mesa";
import { FICHA_FUENTES_WORDS } from "@/lib/ficha-fuentes-words";
import { sourcesOf } from "@/lib/ficha-fuentes";
import type { FichaPageProps } from "./ficha-page";
import { hideBroken } from "./ficha-page";
// PLA-I102-2..5: each tool lives in its own file.
// PLA-I117-5: No cuadra and Supuestos are one deck under the turn now.
import { Baraja } from "./ficha-mesa-baraja";
import { EnMesa } from "./ficha-mesa-contexto";
import { Cites, FuentesCol } from "./ficha-mesa-fuentes";
import { Investigar } from "./ficha-mesa-investigar";
import { Llegando } from "./ficha-mesa-llegando";

const say = () => words(FICHA_MESA_WORDS);

const Part = ({ part, go, props, after = null }: { part: SheetPart; go: FichaPageProps["go"]; props: FichaPageProps; after?: ReactNode }) => {
  const t = say();
  const stopName = words(FICHA_RIEL_WORDS).stops[part.stop];
  const body: ReactNode[] = [];
  if (part.text) body.push(<p key="t" className="fm-txt">{part.lead && <b className="fm-lead">{part.lead} </b>}<Enlazado text={part.text} /></p>);
  if (part.inout)
    body.push(
      <div key="io" className="fm-io">
        {part.inout.goes.length > 0 && (
          <div className="fm-io-col">
            <span className="fi-mono fm-io-t in">{t.goesIn}</span>
            <ul>{part.inout.goes.map((g, i) => <li key={i}><Enlazado text={g} /></li>)}</ul>
            {part.inout.more > 0 && (
              <button type="button" className="fm-see fm-more" onClick={() => go(part.stop)} data-control="mesa-ver-mas-pasos">
                {t.andMore(part.inout.more, stopName)} ›
              </button>
            )}
          </div>
        )}
        {part.inout.out && (
          <div className="fm-io-col">
            <span className="fi-mono fm-io-t out">{t.staysOut}</span>
            <p className="fm-txt"><Enlazado text={part.inout.out} /></p>
          </div>
        )}
      </div>,
    );
  if (part.frames?.length)
    body.push(
      <div key="f" className="fm-frames">
        {part.frames.map((f) => (
          <button key={f.id} type="button" className="fm-frame" title={f.name} onClick={() => go("diseno")} data-control="mesa-marco">
            <img src={f.url} alt={f.name} loading="lazy" onError={hideBroken} />
          </button>
        ))}
        {(part.framesMore ?? 0) > 0 && (
          <button type="button" className="fm-see fm-more" onClick={() => go("diseno")} data-control="mesa-ver-mas-marcos">
            {t.andMore(part.framesMore!, stopName)} ›
          </button>
        )}
      </div>,
    );
  if (part.chips && part.chips.length > 1 && part.text)
    body.push(
      <div key="c" className="fm-chips" aria-hidden>
        {part.chips.map((c) => (
          <span key={c.n} className={`fm-chip${c.followed ? " followed" : c.rec ? " rec" : ""}`} title={c.title}>
            {c.letter}
          </span>
        ))}
      </div>,
    );
  return (
    <section className={`fm-part${part.wait ? " waits" : ""}`} data-parte={part.key}>
      <h4 className="fi-mono fm-cap">
        <span className="fm-cap-t">
          {part.label}
          <Cites props={props} part={part.key} />
        </span>
        {!part.wait && (
          <button type="button" className="fm-see" onClick={() => go(part.stop)} data-control={`mesa-ver-${part.key}`}>
            {t.readStop(stopName)}
          </button>
        )}
      </h4>
      {part.wait ? <p className="fm-wait" data-espera>{part.wait}</p> : body}
      {after}
    </section>
  );
};

const Opciones = ({ m, props }: { m: Mesa; props: FichaPageProps }) => {
  const t = say();
  const { acts, p, d } = props;
  const [sure, setSure] = useState<number | null>(null);
  const busy = acts.busy === `pedido-${d.key}:respuesta`;
  const asked = d.stops.find((s) => s.stop === "investigacion")?.answer;
  const pickedNow = asked?.verdict === "opcion" ? m.options.find((o) => o.n === asked.option) : null;
  if (!m.options.length) return <p className="fm-wait">{t.optionsNone}</p>;
  const row = (o: OptionChip) => (
    <li key={o.n} className={`fm-opt${o.followed ? " followed" : o.rec ? " rec" : ""}`} data-opcion={o.n}>
      <span className="fm-opt-l">{o.letter}</span>
      <div className="fm-opt-b">
        <div className="fm-opt-t">
          <b className="fm-opt-name">{o.title}</b>
          {o.followed && <span className="fi-chip ok">{t.followed}</span>}
          {o.rec && !o.followed && <span className="fi-chip live">{t.recommended}</span>}
        </div>
        {o.text && <p className="fm-opt-x"><Enlazado text={o.text} /></p>}
        {m.canPick && !o.followed && (sure === o.n ? (
          <div className="fm-sure" role="group" aria-label={t.pickSure(o.letter)}>
            <span>{t.pickSure(o.letter)}</span>
            <button type="button" className="fi-btn primary" disabled={busy} onClick={() => { setSure(null); acts.respuesta(p.slug, d.key, { stop: "investigacion", verdict: "opcion", option: o.n }); }} data-control="mesa-opcion-si">
              {t.pickYes}
            </button>
            <button type="button" className="fi-btn" onClick={() => setSure(null)} data-control="mesa-opcion-no">
              {t.pickNo}
            </button>
          </div>
        ) : (
          <button type="button" className="fi-btn fm-pick" disabled={busy} onClick={() => setSure(o.n)} data-control="mesa-opcion">
            {t.pick}
          </button>
        ))}
      </div>
    </li>
  );
  return (
    <>
      <p className="fm-lead-line">{pickedNow ? t.picked(pickedNow.letter) : t.optionsLead}</p>
      <ul className="fm-opts">{m.options.map(row)}</ul>
    </>
  );
};

/** PLA-I117-6: the bar under the deck to ask Research (the old Investigar tab). Folded it is one line; a touch opens
 *  the whole of it: the question box, what was left unknown and every question with its state. */
const Preguntar = ({ props }: { props: FichaPageProps }) => {
  const t = say();
  const { d } = props;
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLElement>(null);
  // Opened from the bar, the question box takes the focus.
  useEffect(() => {
    if (open) box.current?.querySelector<HTMLElement>("textarea, .fm2-x")?.focus();
  }, [open]);
  const n = d.consultas?.length ?? 0;
  if (!open)
    return (
      <button type="button" className="fm2-ask" onClick={() => setOpen(true)} aria-expanded={false} aria-controls={`fm2-ask-${d.key}`} data-control="mesa-preguntar">
        <span className="fm2-ask-ph">{t.askPh}</span>
        {n > 0 && <span className="fi-mono fm2-ask-n">{t.askedN(n)}</span>}
        <span className="fm2-ask-go" aria-hidden>
          ↑
        </span>
      </button>
    );
  return (
    <section ref={box} className="fm2-card fm2-ask-open" id={`fm2-ask-${d.key}`} aria-label={t.askTitle} data-preguntar>
      <div className="fm2-card-eye">
        <span className="fi-mono">{t.askTitle}</span>
        <button type="button" className="fi-btn fm2-x" onClick={() => setOpen(false)} aria-label={t.askClose} data-control="mesa-preguntar-cerrar">
          ✕
        </button>
      </div>
      <Investigar props={props} />
    </section>
  );
};

/** PLA-I117-6: «De dónde sale» folded at the foot of the sheet, with its count; open, the groups and «+ Agregar». */
const Fuentes = ({ props }: { props: FichaPageProps }) => {
  const f = words(FICHA_FUENTES_WORDS);
  const { d } = props;
  if (d.sources === undefined) return null;
  return (
    <details className="fm2-fuentes" data-fuentes>
      <summary className="fm2-fuentes-s" data-control="mesa-fuentes">
        <span className="fm2-fuentes-t">{f.title}</span>
        <span className="fi-mono">{f.count(sourcesOf(d).length)}</span>
        {!sourcesOf(d).length && <span className="fm2-fuentes-none">{f.none}</span>}
      </summary>
      <FuentesCol props={props} />
    </details>
  );
};

export const MesaPage = (props: FichaPageProps & { bar: ReactNode }) => {
  const { d, go, bar } = props;
  const t = say();
  const m = mesaOf(d);
  const [paths, setPaths] = useState(false);
  return (
    <>
      {props.head(t.title, { eye: m.byline })}
      <div className="fm2" data-mesa={d.key}>
        {/* PLA-I117-4: the turn is the page's one card (the old «Ahora» bar, same words and buttons); under it what the
            stage is finding while it works, what was taken for granted, and the bar to ask Research. */}
        <div className="fm2-main">
          <div className="fm2-turn" aria-label={t.turn}>
            <EnMesa.Provider value>{bar}</EnMesa.Provider>
          </div>
          <Llegando props={props} />
          <Baraja props={props} />
          <Preguntar props={props} />
        </div>
        <aside className="fm2-side">
          <section className="fm2-src" aria-label={m.quote.from}>
            <h4 className="fi-mono fm-cap">{m.quote.from}</h4>
            <blockquote className="fm-quote">
              <Enlazado text={t.quoted(m.quote.text)} />
            </blockquote>
            {m.quote.pictures.length > 0 && (
              <div className="fm-pics">
                {m.quote.pictures.slice(0, 4).map((x) => (
                  <a key={x.id} href={x.url} target="_blank" rel="noreferrer" className="fm-pic" data-control="mesa-imagen">
                    <img src={x.url} alt="" loading="lazy" onError={hideBroken} />
                  </a>
                ))}
              </div>
            )}
            <div className="fm2-src-foot">
              {m.quote.images > 0 && <span className="fi-mono">{t.pictures(m.quote.images)}</span>}
              <button type="button" className="fm-see" onClick={() => go("buzon")} data-control="mesa-ver-pedido">
                {t.readAsked}
              </button>
            </div>
          </section>
          <article className="fm-sheet" aria-label={t.title}>
            {m.sheet.map((x) => (
              <Part
                key={x.key}
                part={x}
                go={go}
                props={props}
                after={
                  x.key === "proposal" && m.options.length > 1 ? (
                    <>
                      <button type="button" className="fm-see fm2-paths" aria-expanded={paths} onClick={() => setPaths(!paths)} data-control="mesa-caminos">
                        {paths ? t.pathsHide : `${t.paths} ›`}
                      </button>
                      {paths && (
                        <div className="fm2-opciones" data-tool="opciones">
                          <Opciones m={m} props={props} />
                        </div>
                      )}
                    </>
                  ) : null
                }
              />
            ))}
          </article>
          <Fuentes props={props} />
        </aside>
      </div>
    </>
  );
};
