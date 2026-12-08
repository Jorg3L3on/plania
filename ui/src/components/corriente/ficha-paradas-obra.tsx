// PLA-I94-4 (PLA-IDEA44, canvas pass 2): the initiative's own two stops as pages of its ficha. Construcción: a card
// per step (its state icon, «Listo cuando» from the plan, where its time went and its PR; a click opens the step) and
// the whole build's «Dónde se fue el tiempo». Publicado: what is left to go out, step by step, the deploy, when it
// went out and the due date. Data: lib/ficha-paradas.ts; the icons are the rail's (ficha-riel.tsx).
import { LOCALE } from "@/lib/locale";
import { obraView, pubView, type PubRow } from "@/lib/ficha-paradas";
import { FICHA_RIEL_WORDS } from "@/lib/ficha-riel-words";
import { words } from "@/lib/i18n";
import type { RielIcon } from "@/lib/ficha-riel";
import type { CronoBar } from "@/lib/cronometro";
import type { FichaPageProps } from "./ficha-page";
import { Icon } from "./ficha-riel";
import { Clamp, Empty, say } from "./ficha-paradas-parts";
import { DeployBar, DeployLog } from "./deploy-card";

const Ic = ({ icon }: { icon: RielIcon }) => (
  <span className="fp-ic-box">
    <Icon icon={icon} />
  </span>
);
const Bar = ({ bars, big = false }: { bars: CronoBar[]; big?: boolean }) => (
  <span className={`fp-bar${big ? " big" : ""}`} aria-hidden>
    {bars.map((b) => (
      <i key={b.tramo} className={`fp-t ${b.tramo}`} style={{ width: `${b.pct}%` }} />
    ))}
  </span>
);

export const ObraPage = (props: FichaPageProps) => {
  const { d, compact, go, head } = props;
  const t = say();
  const v = obraView(d, compact);
  const L = v.layout;
  return (
    <>
      {head(v.title, { eye: v.eye, chip: v.chip })}
      <div className="fp-body" data-parada="construccion">
        {v.cards.length ? (
          <div className={`fp-obra ${L.density}`} style={{ gridTemplateColumns: `repeat(${L.cols}, minmax(0, 1fr))` }} data-pasos={v.cards.length}>
            {v.cards.map((c) => (
              <button
                key={c.key}
                type="button"
                className={`fp-card fp-sc ${c.icon}`}
                onClick={() => go(`paso:${c.key}`)}
                title={[`${t.stepN(c.n)} · ${c.title}`, c.done ? `${t.doneWhen} ${c.done}` : null, `${c.time} · ${c.pr}`].filter(Boolean).join("\n")}
                data-control="ficha-paso-tarjeta"
                data-step={c.key}
                data-icon={c.icon}
              >
                <span className="fp-sc-h">
                  <Ic icon={c.icon} />
                  {L.density === "dense" ? (
                    <>
                      <span className="fi-mono fi-num fp-sc-n">{c.n}</span>
                      <span className="fp-clamp fp-l1 fp-sc-t">{c.title}</span>
                    </>
                  ) : (
                    <>
                      <span className="fi-mono fi-num fp-sc-n">{t.stepN(c.n)}</span>
                      <span className="fp-grow" />
                      <span className={`fi-chip ${c.chip.tone}`}>{c.chip.text}</span>
                    </>
                  )}
                </span>
                {L.density !== "dense" && <span className={`fp-clamp fp-l${L.density === "full" ? 2 : 1} fp-sc-t`}>{c.title}</span>}
                {L.density === "full" && c.done && (
                  <span className={`fp-clamp fp-l${compact ? 2 : 3} fp-sc-done`}>
                    <span className="fp-muted">{t.doneWhen}</span> {c.done}
                  </span>
                )}
                <span className="fp-sc-f">
                  <Bar bars={c.bars} />
                  {L.density !== "dense" && (
                    <span className="fp-sc-m fi-num">
                      <span>{c.time}</span>
                      <span className="fp-grow" />
                      <span>{c.pr}</span>
                    </span>
                  )}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <Empty>{t.noSteps}</Empty>
        )}
        {v.total.length > 0 && (
          <section className="fp-card fp-where" aria-label={`${t.whereTime}: ${v.legend}`}>
            <span className="fi-mono fp-where-h">{t.whereTime}</span>
            <Bar bars={v.total} big />
            <Clamp className="fp-where-l fi-num" lines={1} text={v.legend} />
          </section>
        )}
      </div>
    </>
  );
};

/** The steps toward production, in columns; a cut list ends in «+N más», which opens Construcción. */
const Rows = ({ rows, cols, go, more }: { rows: PubRow[]; cols: number; go: FichaPageProps["go"]; more: number }) => (
  <ul className={`fp-rows${cols === 1 ? " one" : ""}`} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
    {rows.map((r) => (
      <li key={r.key} className="fp-row-li">
        <button type="button" className="fp-row" onClick={() => go(`paso:${r.key}`)} title={`${r.n} · ${r.title} · ${r.text}`} data-control="ficha-publicado-paso" data-icon={r.icon}>
          <Ic icon={r.icon} />
          <span className="fi-num fp-row-n">{r.n}</span>
          <span className="fp-clamp fp-l1 fp-row-t">{r.title}</span>
          <span className={`fp-row-s ${r.icon}`}>{r.text}</span>
        </button>
      </li>
    ))}
    {more > 0 && (
      <li className="fp-row-li">
        <button type="button" className="fp-row fp-row-more" onClick={() => go("construccion")} data-control="ficha-publicado-mas">
          {say().more(more)}
        </button>
      </li>
    )}
  </ul>
);

/** A calendar day (YYYY-MM-DD) as the screen writes it: «12 dic». */
const fmtDay = (ymd: string) => new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${ymd}T12:00:00Z`)).replace(".", "");
/** The server's day, in its time zone. */
const dayOf = (now: number, timeZone?: string) => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(new Date(now));

export const PublicadoPage = (props: FichaPageProps) => {
  const { d, compact, go, head, fmt, now, timeZone, p, links } = props;
  // PLA-I74-8 kept: a production build that failed, is building or is being checked shows its bar here («Pedir
  // arreglo», «Ver el arreglo») and, failed, the host's log.
  const b = d.built;
  const dep = b?.deploy && !b.published_at ? b.deploy : null;
  const t = say();
  const v = pubView(d, fmt, fmtDay, dayOf(now, timeZone), compact);
  // Beside a failed build's log: as many step rows as fit under the bar.
  const cap = compact ? 8 : 11;
  const chip = v.state === "done" ? { tone: "ok" as const, text: t.pubTitleDone } : v.state === "failed" ? { tone: "you" as const, text: words(FICHA_RIEL_WORDS).pubFailed } : null;
  return (
    <>
      {head(v.title, { eye: [words(FICHA_RIEL_WORDS).publicado, v.rows.length ? v.count : null, dep && v.due ? v.due.text : null].filter(Boolean).join(" · "), chip })}
      <div className="fp-body" data-parada="publicado">
        {b && dep && <DeployBar slug={p.slug} b={{ ...b, deploy: dep }} paso={links.paso} />}
        {/* PLA-I94-4: with a deploy bar the bar says where it stands (no second card); a failed build's log takes the
            left and scrolls inside its own box, the steps the right, cut to what fits with «+N más». */}
        {!dep && (
          <section className={`fp-card fp-pub ${v.state}`} data-publicado={v.state}>
            <Ic icon={v.icon} />
            <Clamp className="fp-txt fp-pub-line" lines={2} text={v.line} />
            {v.due && (
              <span className={`fi-chip fp-due${v.due.late ? " late" : ""}`} data-vence={v.due.late || undefined}>
                {v.due.text}
              </span>
            )}
          </section>
        )}
        {dep?.state === "error" ? (
          <div className="fp-pubsplit" data-publicado={v.state}>
            <div className="fp-loghost">
              <DeployLog d={dep} />
            </div>
            <Rows rows={v.rows.slice(0, cap)} cols={1} go={go} more={Math.max(0, v.rows.length - cap)} />
          </div>
        ) : v.rows.length ? (
          <Rows rows={v.rows} cols={v.cols} go={go} more={0} />
        ) : (
          <Empty>{t.noSteps}</Empty>
        )}
      </div>
    </>
  );
};
