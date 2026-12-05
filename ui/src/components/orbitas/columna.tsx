// PLA-I90-3 (PLA-IDEA42): the column beside the Panel's orbits. «Te toca» only when something waits on the owner, one
// row per thing with its own lever (the list's Palanca, so every button is a call that already exists); the thing
// picked on the orbits with its steps and its lever (on a phone; the Panel's drawer reuses both parts). Plain words: no keys, no agent names.
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router";
import type { Cosa } from "@/lib/cosas";
import { tipoName } from "@/lib/cosas";
import type { Orbitas, Punto } from "@/lib/orbitas";
import { ORBITAS } from "@/lib/orbitas-words";
import { words } from "@/lib/i18n";
import { ago } from "@/lib/time";
import { COLOR } from "./glifo";

/** Te toca shows this many rows; the rest open in the list. */
export const TOCA_ROWS = 3;

export type ColumnaLinks = {
  /** Where a thing opens (its ficha), coming back to the Panel. */
  open: (c: Cosa) => string;
  /** The list (Todo), for «Te toca» past its rows. */
  todo: string;
};

export function Columna({
  o,
  selected,
  onSelect,
  now,
  links,
  actOf,
  hot = null,
  onHot,
  tocaRows = TOCA_ROWS,
}: {
  o: Orbitas;
  selected: string | null;
  onSelect: (id: string) => void;
  now: number;
  links: ColumnaLinks;
  /** A thing's lever (components/corriente/palanca.tsx). `primary`: the screen's one filled button. */
  actOf?: (c: Cosa, primary: boolean) => ReactNode;
  /** The glyph lit on the orbits; pointing at a row lights its glyph. */
  hot?: string | null;
  onHot?: (id: string | null) => void;
  /** How many «Te toca» rows fit (fewer on a short window); the rest open in the list. */
  tocaRows?: number;
}) {
  const w = words(ORBITAS);
  const p = selected ? (o.byId.get(selected) ?? null) : null;
  const rows = o.toca.slice(0, tocaRows);
  return (
    <aside className="ob-col">
      {o.toca.length > 0 && (
        <section className="ob-card toca" aria-labelledby="ob-toca-h">
          <header>
            <h2 id="ob-toca-h" className="ob-eye amber">{w.toca(o.toca.length)}</h2>
            {o.toca[0]?.since && <span className="ob-eye dim">{w.since(ago(o.toca[0].since, now))}</span>}
          </header>
          <ul>
            {rows.map((c, i) => (
              <li key={`${c.key}-${i}`} className={hot && drawnOf(o, c) === hot ? "hot" : undefined} onMouseEnter={() => onHot?.(drawnOf(o, c))} onMouseLeave={() => onHot?.(null)}>
                <button type="button" className="ob-tt" onClick={() => onSelect(idOf(o, c))} onFocus={() => onHot?.(drawnOf(o, c))} onBlur={() => onHot?.(null)}>
                  <b>{c.title}</b>
                  <span>{c.espera}</span>
                </button>
                {actOf?.(c, i === 0)}
              </li>
            ))}
          </ul>
          {o.toca.length > tocaRows && (
            <Link className="ob-more" to={links.todo}>
              {w.tocaMore(o.toca.length - tocaRows)}
            </Link>
          )}
        </section>
      )}

      {p ? <Picked p={p} now={now} links={links} actOf={actOf} onSelect={onSelect} o={o} tocaRows={tocaRows} /> : o.counts.total > 0 && <p className="ob-card hint">{w.nothingSel}</p>}
    </aside>
  );
}

/** PLA-I90-5: «Te toca» in the Panel's drawer: every thing that waits on the owner, one card each, its title and what
 *  it waits for in full, its lever under them so no title is cut to make room for the buttons. */
export function TocaLista({
  o,
  now,
  onSelect,
  actOf,
  hot = null,
  onHot,
}: {
  o: Orbitas;
  now: number;
  onSelect: (id: string) => void;
  actOf?: (c: Cosa, primary: boolean) => ReactNode;
  hot?: string | null;
  onHot?: (id: string | null) => void;
}) {
  const w = words(ORBITAS);
  if (!o.toca.length) return <p className="ob-card hint">{w.tocaEmpty}</p>;
  return (
    <ol className="ob-tl">
      {o.toca.map((c, i) => {
        const d = drawnOf(o, c);
        return (
          <li key={`${c.key}-${i}`} className={hot && d === hot ? "hot" : undefined} style={{ "--i": i } as CSSProperties} onMouseEnter={() => onHot?.(d)} onMouseLeave={() => onHot?.(null)}>
            <button type="button" className="ob-tt" onClick={() => onSelect(idOf(o, c))} onFocus={() => onHot?.(d)} onBlur={() => onHot?.(null)}>
              <span className="ob-eye dim">
                {tipoName(c.tipo)}
                {c.since ? ` · ${ago(c.since, now)}` : ""}
              </span>
              <b>{c.title}</b>
              <span>{c.espera}</span>
            </button>
            {actOf && <div className="ob-lever">{actOf(c, i === 0)}</div>}
          </li>
        );
      })}
    </ol>
  );
}

/** The glyph a thing is drawn as: its own, or the «+N» cluster it is folded into. */
const drawnOf = (o: Orbitas, c: Cosa): string | null => o.puntos.find((p) => p.cosa === c || p.folded?.includes(c))?.id ?? null;
const idOf = (o: Orbitas, c: Cosa): string => [...o.byId.values()].find((p) => p.cosa === c)?.id ?? c.key;

export function Picked({ p, o, now, links, actOf, onSelect, tocaRows }: { p: Punto; o: Orbitas; now: number; tocaRows: number; links: ColumnaLinks; actOf?: (c: Cosa, primary: boolean) => ReactNode; onSelect: (id: string) => void }) {
  const w = words(ORBITAS);
  const c = p.cosa;
  const color = COLOR[p.estado];
  const chip = { "--c": color } as CSSProperties;
  if (p.folded) {
    return (
      <section className="ob-card pick" aria-labelledby="ob-pick-h">
        <header>
          <span className="ob-eye dim">{w.rings[p.ring]}</span>
          <span className="ob-chip" style={chip}>{w.waiting(p.folded.length)}</span>
        </header>
        <h2 id="ob-pick-h" className="ob-title">{w.more(p.folded.length)}</h2>
        <p className="ob-line">{w.folded}</p>
        <ul className="ob-fold">
          {p.folded.map((f) => (
            <li key={f.key}>
              <button type="button" onClick={() => onSelect(idOf(o, f))}>
                <span>{f.title}</span>
                <em>{tipoName(f.tipo)}</em>
              </button>
            </li>
          ))}
        </ul>
      </section>
    );
  }
  if (!c) return null;
  // The step under way and the one after it; the whole list is in the ficha.
  const nowStep = p.pasos.find((x) => x.s === "now") ?? null;
  const nextStep = p.pasos.find((x) => x.s === "next") ?? null;
  // An owner thing already shows its lever in «Te toca»; the card repeats it only for one past those rows.
  const shownAbove = o.toca.slice(0, tocaRows).includes(c);
  const lever = c.palanca && (p.estado === "stopped" || (p.estado === "owner" && !shownAbove)) ? actOf?.(c, false) : null;
  return (
    <section className="ob-card pick" aria-labelledby="ob-pick-h">
      <header>
        <span className="ob-eye dim">{tipoName(c.tipo)}</span>
        <span className="ob-chip" style={chip}>{p.estado === "stopped" ? w.stoppedFor(p.stoppedDays ?? 0) : w.estados[p.estado]}</span>
      </header>
      <div>
        <h2 id="ob-pick-h" className="ob-title" title={c.full ?? c.title}>{c.title}</h2>
        <p className="ob-line">{c.espera}</p>
      </div>
      {p.total > 1 && (
        <div className="ob-prog">
          <div className="segs" aria-hidden="true">
            {p.pasos.map((s, i) => (
              <i key={i} className={s.s} style={s.s === "now" ? chip : undefined} />
            ))}
          </div>
          <span className="ob-eye dim">{w.ofSteps(p.done, p.total)}</span>
        </div>
      )}
      {p.total > 1 && (nowStep || nextStep) && (
        <dl className="ob-nx">
          {nowStep && (
            <div className="now" style={chip}>
              <dt>{w.stepNow}</dt>
              <dd>{nowStep.title}</dd>
            </div>
          )}
          {nextStep && (
            <div>
              <dt>{w.stepNext}</dt>
              <dd>{nextStep.title}</dd>
            </div>
          )}
        </dl>
      )}
      {lever && <div className="ob-lever">{lever}</div>}
      <footer>
        {p.movedAt ? <span className="ob-eye dim">{w.moved(ago(p.movedAt, now))}</span> : <span />}
        <Link to={links.open(c)} className="ob-open">
          {w.open} →
        </Link>
      </footer>
    </section>
  );
}
