// PLA-I90-3 (PLA-IDEA42): the column beside the Panel's orbits. «Te toca» only when something waits on the owner, one
// row per thing with its own lever (the list's Palanca, so every button is a call that already exists); the thing
// picked on the orbits with its steps and its lever; and what went out. Plain words: no keys, no agent names.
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
  salieron = true,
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
  /** «Salieron» in the column (false when the Panel shows it beside the orbits). */
  salieron?: boolean;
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

      {salieron && <Salieron o={o} now={now} />}
    </aside>
  );
}

/** The glyph id of a thing (a thing listed twice gets a suffix in the model; the first is the one shown). */
/** What went out: the count, eight weekly bars and the last two. */
export function Salieron({ o, now, className = "" }: { o: Orbitas; now: number; className?: string }) {
  const w = words(ORBITAS);
  return (
  <section className={`ob-card out ${className}`} aria-labelledby="ob-out-h">
    <div className="ob-outn">
      <h2 id="ob-out-h" className="ob-eye green">{w.salieron}</h2>
      <b>{o.salieron.count}</b>
    </div>
    <div className="ob-bars" role="img" aria-label={`${w.weeks}: ${o.salieron.weeks.join(", ")}`}>
      {o.salieron.weeks.map((n, i) => {
        const max = Math.max(1, ...o.salieron.weeks);
        return <i key={i} className={i === 7 ? "now" : ""} style={{ height: `${Math.max(8, (n / max) * 100)}%` }} />;
      })}
    </div>
    <ul className="ob-last">
      {o.salieron.last.map((x, i) => (
        <li key={i}>
          {x.title}
          {x.at ? ` · ${ago(x.at, now)}` : ""}
        </li>
      ))}
    </ul>
  </section>
  );
}

/** The glyph a thing is drawn as: its own, or the «+N» cluster it is folded into. */
const drawnOf = (o: Orbitas, c: Cosa): string | null => o.puntos.find((p) => p.cosa === c || p.folded?.includes(c))?.id ?? null;
const idOf = (o: Orbitas, c: Cosa): string => [...o.byId.values()].find((p) => p.cosa === c)?.id ?? c.key;

function Picked({ p, o, now, links, actOf, onSelect, tocaRows }: { p: Punto; o: Orbitas; now: number; tocaRows: number; links: ColumnaLinks; actOf?: (c: Cosa, primary: boolean) => ReactNode; onSelect: (id: string) => void }) {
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
