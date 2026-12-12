// PLA-I102-1 (PLA-IDEA46, canvas «A's frame with B's desk»): an idea's Resumen, the desk. His request (or the agent's
// proposal) and its pictures on the left, «La idea en una hoja» in the middle (each part from the stage that delivers
// it, or one line saying who writes it now or when it comes; never an empty panel), and the tools to shape the idea on
// the right: Opciones, Research's paths, where switching one asks the PO to redo the design and the plan. The bar under
// it is the idea's own (Constrúyelo, answers, Restaurar, Despertar). Data: lib/ficha-mesa.ts.
import { Enlazado } from "./ficha-texto";
import { useState, type ReactNode } from "react";
import { words } from "@/lib/i18n";
import { FICHA_MESA_WORDS } from "@/lib/ficha-mesa-words";
import { FICHA_RIEL_WORDS } from "@/lib/ficha-riel-words";
import { mesaOf, type Mesa, type OptionChip, type SheetPart, type ToolId } from "@/lib/ficha-mesa";
import type { FichaPageProps } from "./ficha-page";
import { hideBroken } from "./ficha-page";
// PLA-I102-2..5: each tool lives in its own file.
import { NoCuadra, Supuestos } from "./ficha-mesa-cuadra";
import { Cites, FuentesCol } from "./ficha-mesa-fuentes";
import { Investigar } from "./ficha-mesa-investigar";
import { Llegando } from "./ficha-mesa-llegando";

const say = () => words(FICHA_MESA_WORDS);

const Part = ({ part, go, props }: { part: SheetPart; go: FichaPageProps["go"]; props: FichaPageProps }) => {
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

/** The tools' tabs: one open at a time; each later tool (PLA-I102-2..5) adds its own here. */
export const Herramientas = ({ m, props, extra = {} }: { m: Mesa; props: FichaPageProps; extra?: Partial<Record<string, ReactNode>> }) => {
  const t = say();
  // Opens on No cuadra while the stages disagree, else on Opciones.
  const [on, setOn] = useState<ToolId | string>(m.tools.find((x) => x.badge)?.id ?? "opciones");
  const tab = m.tools.find((x) => x.id === on) ?? m.tools[0]!;
  return (
    <aside className="fm-tools" aria-label={t.tools}>
      <div className="fm-tabs" role="tablist">
        {m.tools.map((x) => (
          <button key={x.id} type="button" role="tab" aria-selected={x.id === tab.id} className={`fm-tab${x.id === tab.id ? " on" : ""}${x.badge ? " badge" : ""}`} onClick={() => setOn(x.id)} data-control={`mesa-tab-${x.id}`}>
            {x.label}
            {x.count !== null && <span className="fi-mono fi-num fm-tab-n">{x.count}</span>}
          </button>
        ))}
      </div>
      <div className="fm-tool" role="tabpanel" data-tool={tab.id}>
        {tab.id === "opciones" ? <Opciones m={m} props={props} /> : tab.id === "nocuadra" ? <NoCuadra props={props} /> : tab.id === "supuestos" ? <Supuestos props={props} /> : tab.id === "investigar" ? <Investigar props={props} /> : extra[tab.id]}
      </div>
    </aside>
  );
};

export const MesaPage = (props: FichaPageProps & { bar: ReactNode }) => {
  const { d, go, bar } = props;
  const t = say();
  const m = mesaOf(d);
  return (
    <>
      {props.head(t.title, { eye: m.byline })}
      {/* PLA-I106-4: the turn (the PO's question, «Constrúyelo», who works now) comes before the desk. */}
      {bar}
      <div className="fm" data-mesa={d.key}>
        <section className="fm-src" aria-label={m.quote.from}>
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
          {m.quote.images > 0 && <span className="fi-mono">{t.pictures(m.quote.images)}</span>}
          <FuentesCol props={props} />
          <button type="button" className="fm-see" onClick={() => go("buzon")} data-control="mesa-ver-pedido">
            {t.readAsked}
          </button>
        </section>
        <article className="fm-sheet" aria-label={t.title}>
          <Llegando props={props} />
          {m.sheet.map((x) => (
            <Part key={x.key} part={x} go={go} props={props} />
          ))}
        </article>
        <Herramientas m={m} props={props} />
      </div>
    </>
  );
};
