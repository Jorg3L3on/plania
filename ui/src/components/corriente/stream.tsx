// PLA-I120 (canvas «Plania · Todos rediseño», approved 2026-12-21; its table, canvas «Plania · Tabla de proyectos», «Las
// vías», approved 2026-12-23): Todos, every project on one page. The headline says who works and what waits on the owner.
// One panel holds the active projects, one row each, with a line per thing: where it stands on its seven stages, and its
// one action (via.tsx); a line opens in place. Amber waits on him, violet is being worked on, red is overdue, green is
// what was done today. Over the table, one kind at a time. Paused projects sit in one strip. What each row holds is
// lib/todos.ts; this file only draws it. A phone (todos.css) gets the same lines, stacked.
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { OrgProject } from "@/lib/api";
import { words } from "@/lib/i18n";
import { NEW_PROJECT_CONTROL, STREAM_WORDS } from "@/lib/stream-words";
import { kindsOf, onlyKind, type TodoKind, type TodoRow, type Todos } from "@/lib/todos";
import { TODOS_WORDS } from "@/lib/todos-words";
import type { CorrienteActs } from "./acts";
import { Ancla } from "./ancla";
import { Btn, Logo } from "./parts";
import { CnIcon, CnRh } from "./cn-icons";
import { CnState } from "./cn-states";
import type { PendLinks } from "./pendiente";
import { Linea, type Abierta, type Hands, type StreamLinks } from "./via";

// The night look draws the plus as an icon; the words keep their «+» for the places that still print it.
const plusless = (s: string) => s.replace(/^\+\s*/, "");

/** The list of what was done today, open beside its count. */
type Hecho = { slug: string; anchor: HTMLElement };

const Play = ({ label, title, disabled, onClick, ...rest }: { label: string; title: string; disabled?: boolean; onClick: () => void } & Record<`data-${string}`, string | undefined>) => (
  <button type="button" className="tds-play" aria-label={label} title={title} disabled={disabled} onClick={onClick} {...rest}>
    <CnIcon name="play" size={15} />
  </button>
);

const Landed = ({ row, on, onOpen }: { row: TodoRow; on: boolean; onOpen: (h: Hecho) => void }) => {
  const w = words(TODOS_WORDS);
  const n = row.landed.length;
  if (!n)
    return (
      <span className="tds-none" aria-label={w.noneToday}>
        0
      </span>
    );
  return (
    <button type="button" className={`tds-landed${on ? " on" : ""}`} aria-label={w.doneTodayAria(n, row.title)} aria-haspopup="dialog" aria-expanded={on} onClick={(e) => onOpen({ slug: row.slug, anchor: e.currentTarget })} data-landed={row.slug}>
      <CnIcon name="check" size={14} />
      {n}
    </button>
  );
};

const Idle = ({ row, links }: { row: TodoRow; links: StreamLinks }) =>
  row.idle ? (
    <p className="tds-idle" data-idle={row.slug}>
      {row.idle.text}
      {row.idle.action && (
        <Link className="cor-inline" to={links.reason(row.slug, row.idle.action.href)} data-idle-action={row.slug}>
          {row.idle.action.label}
        </Link>
      )}
    </p>
  ) : null;

const Row = ({ row, p, hands, hecho, onHecho }: { row: TodoRow; p: OrgProject | undefined; hands: Hands; hecho: boolean; onHecho: (h: Hecho) => void }) => {
  const w = words(TODOS_WORDS);
  return (
    <div className="tds-row" data-row={row.slug} data-items={row.items.length}>
      <Link className="tds-name" to={hands.links.project(row.slug)}>
        <Logo slug={row.slug} title={row.title} />
        <span>
          <b>{row.title}</b>
          <span>
            {row.items.length ? w.onWay(row.items.length) : w.noWork}
            {row.landed.length > 0 && <span className="tds-name-hoy"> · {w.doneTodayN(row.landed.length)}</span>}
          </span>
        </span>
        <CnIcon name="next" size={18} />
      </Link>
      <div className="tds-cosas">
        {row.shown.length > 0 && (
          <ul>
            {row.shown.map((i) => (
              <Linea key={i.id} p={p} slug={row.slug} title={row.title} item={i} hands={hands} />
            ))}
          </ul>
        )}
        {row.hidden > 0 && (
          <Link className="cor-inline tds-more" to={hands.links.list(row.slug)} data-more={row.hidden}>
            {w.seeMore(row.hidden)}
            <CnIcon name="next" size={14} />
          </Link>
        )}
        {!row.items.length && !row.idle && <p className="tds-idle">{w.nothing}</p>}
        <Idle row={row} links={hands.links} />
      </div>
      <div className="tds-today">
        <Landed row={row} on={hecho} onOpen={onHecho} />
      </div>
    </div>
  );
};

/** One kind at a time: what waits on him, what is being worked on… Pressing the chosen one shows everything again. */
const Tipos = ({ kinds, only, onOnly }: { kinds: { kind: TodoKind; n: number }[]; only: TodoKind | null; onOnly: (k: TodoKind | null) => void }) => {
  const w = words(TODOS_WORDS);
  if (!kinds.length) return null;
  return (
    <div className="tds-tipos" role="group" aria-label={w.onlyShow}>
      {kinds.map(({ kind, n }) => (
        <button key={kind} type="button" className={kind} aria-pressed={only === kind} onClick={() => onOnly(only === kind ? null : kind)} data-only={kind}>
          <i aria-hidden />
          {w.kindN[kind](n)}
          <span>{n}</span>
        </button>
      ))}
    </div>
  );
};

const PausedRow = ({ row, links, onResume, resuming }: { row: TodoRow; links: StreamLinks; onResume: (slug: string) => void; resuming: string | null }) => {
  const w = words(TODOS_WORDS);
  const you = row.items.filter((i) => i.kind === "you");
  const one = you[0];
  return (
    <div className={`tds-off${one ? " you" : ""}`} data-paused={row.slug}>
      <Link className="tds-off-t" to={links.project(row.slug)}>
        <Logo slug={row.slug} title={row.title} />
        <span>
          <b>{row.title}</b>
          {one ? (
            <span className="tds-off-y" title={one.hint ?? undefined}>
              <CnRh size={7} />
              <span>{you.length > 1 ? w.waitsN(you.length) : one.title}</span>
            </span>
          ) : (
            <span>{w.openCount(row.open)}</span>
          )}
        </span>
      </Link>
      {one && (
        <Link className="tds-act" to={you.length > 1 ? links.project(row.slug) : links.open(row.slug, one)} aria-label={w.actionFor(w.act.revisar, you.length > 1 ? row.title : one.title)}>
          {w.act.revisar}
        </Link>
      )}
      <Play label={w.resumeProject(row.title)} title={w.resume} disabled={resuming === row.slug} onClick={() => onResume(row.slug)} data-resume={row.slug} />
    </div>
  );
};

const clock = (iso: string, timeZone?: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone }).format(new Date(iso));

export const Stream = ({
  todos,
  projects,
  timeZone,
  acts,
  links,
  pendLinks,
  onResume,
  onNew,
  onGoal,
  resuming,
  stopped,
  maquina,
  guia,
  bienvenida = false,
}: {
  todos: Todos;
  projects: OrgProject[];
  timeZone?: string;
  acts: CorrienteActs;
  links: StreamLinks;
  pendLinks: PendLinks;
  onResume: (slug: string) => void;
  onNew?: () => void;
  onGoal: (slug: string) => void;
  resuming: string | null;
  /** The company is stopped: its one button resumes it. */
  stopped?: { busy: boolean; onResume: () => void } | null;
  /** La máquina's strip, on the right of the headline (on a phone, after the projects). */
  maquina?: ReactNode;
  /** The first-delivery guide, first in the page. It keeps its place in the tree whatever the page shows under it, so its
   *  wizard stays open while the first project lands. */
  guia?: ReactNode;
  /** No project yet and the guide leads: it is the whole page. */
  bienvenida?: boolean;
}) => {
  const w = words(TODOS_WORDS);
  const sw = words(STREAM_WORDS);
  const [abierta, setAbierta] = useState<Abierta | null>(null);
  const [borradores, setBorradores] = useState<Record<string, string>>({});
  const [chosen, setChosen] = useState<TodoKind | null>(null);
  const [hecho, setHecho] = useState<Hecho | null>(null);
  const { active, paused, headline } = todos;
  if (bienvenida || (!active.length && !paused.length && onNew))
    return (
      // The same key as the page below: the guide (and its open wizard) stays the same element when the first project lands.
      <div key="todos" className="tds-page">
        {guia}
        {/* ProyectosVacio: no project yet and no guide is one centred state with the page's one white button. */}
        {!bienvenida && (
          <div className="cn-page-state cn-empty-co">
            <CnState
              icon="folder"
              title={sw.noProjects}
              text={sw.noProjectsWhy}
              actions={
                <Btn kind="primary" className="big" onClick={onNew} data-control={NEW_PROJECT_CONTROL}>
                  <CnIcon name="plus" size={15} />
                  {plusless(sw.newProject)}
                </Btn>
              }
            />
          </div>
        )}
      </div>
    );
  const hands: Hands = { acts, links, pendLinks, onGoal, abierta, onAbrir: setAbierta, borradores, onBorrador: (id, text) => setBorradores((b) => ({ ...b, [id]: text })) };
  const kinds = kindsOf(active);
  // The last thing of the chosen kind can leave while he looks: the table shows everything again.
  const only = kinds.some((k) => k.kind === chosen) ? chosen : null;
  const abrirHecho = (h: Hecho) => setHecho((was) => (was?.anchor === h.anchor ? null : h));
  const pausedYou = paused.reduce((n, r) => n + r.items.filter((i) => i.kind === "you").length, 0);
  const openRow = hecho ? active.find((r) => r.slug === hecho.slug) : undefined;
  const strip = paused.map((r) => <PausedRow key={r.slug} row={r} links={links} onResume={onResume} resuming={resuming} />);
  return (
    <>
      <div key="todos" className="tds-page" data-todos={active.length}>
        {guia}
        <section className="tds-hero" aria-label={sw.now}>
          <div>
            <h1 data-headline>
              {headline.now}
              {headline.you && (
                <>
                  {" "}
                  <Link to={links.toca}>{headline.you}</Link>
                </>
              )}
            </h1>
            {headline.why && <p>{headline.why}</p>}
          </div>
          {(stopped || maquina) && (
            <div className="tds-side">
              {stopped && (
                <Btn kind="primary" className="big" disabled={stopped.busy} onClick={stopped.onResume} data-control="reanudar-compania">
                  <CnIcon name="play" size={15} />
                  {stopped.busy ? sw.resuming : w.resumeCompany}
                </Btn>
              )}
              {maquina}
            </div>
          )}
        </section>

        <section className="tds-sec" aria-label={sw.streamAria}>
          <div className="tds-sec-h">
            <h2>{w.active}</h2>
            <span>{active.length}</span>
            <Tipos kinds={kinds} only={only} onOnly={(k) => (setChosen(k), setAbierta(null))} />
            {onNew && (
              <Btn kind="quiet" small onClick={onNew} data-control={NEW_PROJECT_CONTROL}>
                <CnIcon name="plus" size={15} />
                {plusless(sw.newProject)}
              </Btn>
            )}
          </div>
          {active.length === 0 ? (
            <p className="tds-panel tds-idle tds-alone">{w.allPaused}</p>
          ) : (
            <div className="tds-panel tds-tabla">
              <div className="tds-cols" aria-hidden>
                <div>
                  <span>{w.whatsNext}</span>
                  <span>{w.road}</span>
                </div>
                <span>{w.doneToday}</span>
              </div>
              {onlyKind(active, only).map((r) => (
                <Row key={r.slug} row={r} p={projects.find((p) => p.slug === r.slug)} hands={hands} hecho={hecho?.slug === r.slug} onHecho={abrirHecho} />
              ))}
            </div>
          )}
        </section>

        {paused.length > 0 && (
          <>
            <section className="tds-sec tds-wide" aria-label={w.paused}>
              <div className="tds-sec-h">
                <h2>{w.paused}</h2>
                <span>{paused.length}</span>
              </div>
              <div className={`tds-panel tds-strip${paused.length === 1 ? " one" : ""}`}>{strip}</div>
            </section>
            <details className="tds-fold">
              <summary>
                <b>{w.paused}</b>
                <span>{paused.length}</span>
                {pausedYou > 0 && <span className="tds-fold-y">{w.waitsN(pausedYou)}</span>}
                <span className="tds-fold-l" aria-hidden>
                  {paused.slice(0, 5).map((r) => (
                    <Logo key={r.slug} slug={r.slug} title={r.title} />
                  ))}
                </span>
                <CnIcon name="down" size={18} />
              </summary>
              <div className="tds-panel tds-strip">{strip}</div>
            </details>
          </>
        )}
      </div>
      {hecho && openRow && openRow.landed.length > 0 && (
        <Ancla anchor={hecho.anchor} label={w.doneTodayIn(openRow.title)} className="tds-done" onClose={() => setHecho(null)}>
          <div className="tds-pop-top">
            <Logo slug={openRow.slug} title={openRow.title} />
            <h2>{w.doneTodayIn(openRow.title)}</h2>
          </div>
          <ul>
            {openRow.landed.map((t) => (
              <li key={t.key}>
                <Link to={links.step(openRow.slug, t.key)}>
                  <CnIcon name="check" size={15} />
                  <span>{t.title}</span>
                  <time dateTime={t.at}>{clock(t.at, timeZone)}</time>
                  <CnIcon name="next" size={15} />
                </Link>
              </li>
            ))}
          </ul>
        </Ancla>
      )}
    </>
  );
};
