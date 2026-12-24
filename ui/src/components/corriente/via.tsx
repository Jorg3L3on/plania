// One thing of Todos on its own line (canvas «Plania · Tabla de proyectos», direction B «Las vías», approved
// 2026-12-23): its name, a track of seven stops with where it stands lit, and its one action. A press opens the line in
// place: the track large, with what was done at each stop behind it, and the answer or the goal it waits for. What a
// thing is, and which stops it went through, is lib/todos.ts; this file only draws it.
import { useEffect, useId, useRef, type CSSProperties, type KeyboardEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Link } from "react-router";
import type { OrgProject } from "@/lib/api";
import { COLUMNS, columnName, type Column } from "@/lib/corriente-stream";
import { words } from "@/lib/i18n";
import { actOf, type TodoItem, type TodoKind } from "@/lib/todos";
import { TODOS_WORDS } from "@/lib/todos-words";
import type { CorrienteActs } from "./acts";
import { CnIcon, CnRh } from "./cn-icons";
import { FijarMeta } from "./fijar-meta";
import { busyKey } from "./palanca";
import type { PendLinks } from "./pendiente";
import { Responder } from "./responder";

export type StreamLinks = {
  project: (slug: string) => string;
  /** The project's list, where everything of a long row is. */
  list: (slug: string) => string;
  /** Where a thing opens (its ficha, its step, the teammate). */
  thing: (slug: string, item: TodoItem) => string;
  /** Where its action is taken, when that is not one press here. */
  open: (slug: string, item: TodoItem) => string;
  idea: (slug: string, key: string) => string;
  step: (slug: string, key: string) => string;
  /** An action of the server's "why nobody works" (a path, or a #hash this screen handles). */
  reason: (slug: string, href: string) => string;
  toca: string;
};

/** The one line that is open, and whether its field takes the focus (its button was pressed, not its name). */
export type Abierta = { id: string; campo: boolean };
export type Hands = {
  acts: CorrienteActs;
  links: StreamLinks;
  pendLinks: PendLinks;
  onGoal: (slug: string) => void;
  abierta: Abierta | null;
  onAbrir: (a: Abierta | null) => void;
  /** What he typed and has not sent, by thing: closing a line does not lose it. */
  borradores: Record<string, string>;
  onBorrador: (id: string, text: string) => void;
};

/** Runs what one press does: today's calls (acts.ts), nothing new. */
export function runTodo(slug: string, item: TodoItem, acts: CorrienteActs): void {
  const l = item.cosa?.palanca;
  if (!l) return;
  if (l.kind === "construir") acts.pedido(slug, l.key, "construir");
  else if (l.kind === "empezar") acts.empezar(slug, l.key);
  else if (l.kind === "despertar") acts.despertar(slug, l.key);
  else if (l.kind === "reenviar") acts.resend(slug, l.key);
  else if (l.kind === "entregar") acts.entregar(slug, l.key);
  else if (l.kind === "cerrar" && l.version != null) acts.cerrar(slug, l.key, l.version);
  else if (l.kind === "jugada" && l.action.kind === "start") acts.start(slug, l.action.agent, false, l.action.key ?? null);
  else if (l.kind === "jugada" && l.action.kind === "plan") acts.plan(slug, l.action.text);
}

/** The one action of something that waits on him: a press, its own line opened, or the place where it is reviewed. */
const YouAction = ({ slug, item, on, hands }: { slug: string; item: TodoItem; on: boolean; hands: Hands }) => {
  const w = words(TODOS_WORDS);
  const act = actOf(item);
  const label = w.actionFor(act.word, item.title);
  if (act.kind === "open")
    return (
      <Link className="tds-act" to={hands.links.open(slug, item)} aria-label={label} data-act="open">
        {act.word}
      </Link>
    );
  if (act.kind !== "call")
    // Open, the line carries the button beside its field.
    return on ? null : (
      <button type="button" className="tds-act" aria-label={label} aria-expanded={false} onClick={() => hands.onAbrir({ id: item.id, campo: true })} data-act={act.kind}>
        {act.word}
      </button>
    );
  const l = item.cosa?.palanca ?? null;
  const busy = !!l && hands.acts.busy === busyKey(slug, l);
  return (
    <button type="button" className="tds-act" aria-label={label} disabled={busy} onClick={() => runTodo(slug, item, hands.acts)} data-act={l?.kind}>
      {busy ? "…" : act.word}
    </button>
  );
};

/** Start a ready step now; when nobody can take it now, put it first. */
const StartNow = ({ slug, item, acts }: { slug: string; item: TodoItem; acts: CorrienteActs }) => {
  const w = words(TODOS_WORDS);
  if (!item.start) return null;
  const { key, agent } = item.start;
  const word = agent ? w.start : w.first;
  return (
    <button type="button" className="tds-act callada" aria-label={w.actionFor(word, item.title)} disabled={acts.busy === (agent ? `${slug}:start` : `next-${key}`)} onClick={() => (agent ? acts.start(slug, agent, false, key) : acts.pickNext(slug, key))} data-start={key}>
      <CnIcon name="play" size={13} />
      {word}
    </button>
  );
};

/** What the lit stop shows, so its kind never depends on the colour alone. */
const SENAL: Record<TodoKind, string> = {
  you: "M12 5.5l6.5 6.5-6.5 6.5L5.5 12z",
  agent: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  late: "M12 5.5V13M12 17.8v.1",
  ready: "M9 6.5v11l8.5-5.5z",
  wait: "M7 12h10",
};

const pos = (c: Column) => COLUMNS.indexOf(c);
type Parada = "aqui" | "hecha" | "saltada" | "falta";
const paradaDe = (item: TodoItem, c: Column): Parada => (c === item.col ? "aqui" : item.done.includes(c) ? "hecha" : item.skipped.includes(c) ? "saltada" : "falta");

const Punto = ({ item, c }: { item: TodoItem; c: Column }) => (
  <i className="tds-punto">
    {c === item.col && (
      <svg viewBox="0 0 24 24" aria-hidden>
        <path d={SENAL[item.kind]} />
      </svg>
    )}
  </i>
);

/** Where the lit part of a track starts and ends, for its styles. */
const tramoDe = (item: TodoItem) => ({ "--desde": Math.min(pos(item.col), ...[...item.done, ...item.skipped].map(pos)), "--hasta": pos(item.col) }) as CSSProperties;
const enParada = (c: Column) => ({ "--i": pos(c) }) as CSSProperties;

/** The track of a closed line. It says the stage where the thing stands and, under the mouse, the name of each stop. The
 *  line's button is the control for the keyboard and a screen reader; a press here does the same. */
const Via = ({ item, onPress }: { item: TodoItem; onPress: () => void }) => (
  <div className="tds-via" style={tramoDe(item)} onClick={onPress} aria-hidden>
    <i className="tds-riel" />
    {COLUMNS.map((c) => (
      <span key={c} className={`tds-parada ${paradaDe(item, c)}`} style={enParada(c)}>
        <b>{columnName(c)}</b>
        <Punto item={item} c={c} />
      </span>
    ))}
  </div>
);

const IDEA_COLS: ReadonlySet<Column> = new Set(["idea", "investigacion", "diseno", "plan"]);

/** The open line's track: every stop with its name, and the way to what was done at the ones behind it. */
const Recorrido = ({ slug, item, links }: { slug: string; item: TodoItem; links: StreamLinks }) => {
  const w = words(TODOS_WORDS);
  return (
    <ol className="tds-recorrido" style={tramoDe(item)} aria-label={w.road} data-hecho={w.seeDone}>
      {COLUMNS.map((c) => {
        const como = paradaDe(item, c);
        return (
          <li key={c} className={`tds-parada ${como}`} style={enParada(c)} aria-current={como === "aqui" ? "step" : undefined} data-skip={como === "saltada" ? c : undefined}>
            <Punto item={item} c={c} />
            <b>{columnName(c)}</b>
            {como === "hecha" ? (
              <Link to={IDEA_COLS.has(c) && item.idea ? links.idea(slug, item.idea) : links.thing(slug, item)} aria-label={w.stagePast(columnName(c))} data-past={c}>
                <span>{w.seeDone}</span>
              </Link>
            ) : (
              <span>{como === "aqui" ? w.kindHere[item.kind] : como === "saltada" ? w.skippedHere : c === item.next ? w.follows : null}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
};

const ABRE = { duration: 0.26, ease: [0.22, 1, 0.36, 1] as const };

export const Linea = ({ p, slug, title, item, hands }: { p: OrgProject | undefined; slug: string; title: string; item: TodoItem; hands: Hands }) => {
  const w = words(TODOS_WORDS);
  const id = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const quieto = useReducedMotion();
  const on = hands.abierta?.id === item.id;
  // Read when the movement ends: a line that is closing must not pull the page to itself.
  const sigue = useRef(on);
  sigue.current = on;
  const campo = on && !!hands.abierta?.campo;
  const act = item.kind === "you" ? actOf(item).kind : null;
  const answers = act === "answer" || act === "goal";
  const press = () => hands.onAbrir(on ? null : { id: item.id, campo: false });
  const close = () => {
    const at = document.activeElement;
    hands.onAbrir(null);
    // Back to the line, unless he is already somewhere else.
    if (!at || at === document.body || at.closest("[data-item]")?.getAttribute("data-item") === item.id) toggle.current?.focus({ preventScroll: true });
  };
  // Its button left with the press: the focus goes to the field, or to the card when it has none.
  useEffect(() => {
    if (campo) (panel.current?.querySelector<HTMLElement>("[data-campo]") ?? panel.current)?.focus({ preventScroll: true });
  }, [campo]);
  // An answer given on its card leaves nothing to wait for: the line closes, as it does after its own field.
  const waited = useRef(answers);
  useEffect(() => {
    if (waited.current && !answers && on) close();
    waited.current = answers;
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !on || e.defaultPrevented) return;
    e.preventDefault();
    close();
  };
  const form = { p: p!, text: hands.borradores[item.id] ?? "", onText: (text: string) => hands.onBorrador(item.id, text), onDone: () => (hands.onBorrador(item.id, ""), close()) };
  const more = !answers && item.hint && item.hint !== item.title && item.hint !== item.sub ? item.hint : null;
  return (
    <li className={`tds-linea ${item.kind}${on ? " on" : ""}`} onKeyDown={onKey} data-item={item.id} data-kind={item.kind}>
      <div className="tds-cab">
        <button ref={toggle} type="button" className="tds-cosa" aria-expanded={on} aria-controls={on ? id : undefined} onClick={press}>
          <b>{item.title}</b>
          <span className="tds-sub">
            {item.kind === "you" ? <CnRh size={7} /> : <i aria-hidden />}
            <span>{item.sub}</span>
          </span>
          <span className="sr-only">{w.standsAt(columnName(item.col))}</span>
        </button>
        <Via item={item} onPress={press} />
        <div className="tds-hacer">{item.kind === "you" ? <YouAction slug={slug} item={item} on={on} hands={hands} /> : <StartNow slug={slug} item={item} acts={hands.acts} />}</div>
        <CnIcon name="down" size={18} />
      </div>
      <AnimatePresence initial={false}>
        {on && (
          <motion.div
            key="abierta"
            ref={panel}
            id={id}
            className="tds-abre"
            tabIndex={-1}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={ABRE}
            onAnimationComplete={() => sigue.current && panel.current?.scrollIntoView({ block: "nearest", behavior: quieto ? "auto" : "smooth" })}
          >
            <div>
              <Recorrido slug={slug} item={item} links={hands.links} />
              {more && <p>{more}</p>}
              {p && act === "goal" && <FijarMeta {...form} onMore={() => hands.onGoal(slug)} />}
              {p && act === "answer" && <Responder {...form} item={item} acts={hands.acts} links={hands.pendLinks} />}
              <Link className="cor-inline" to={act === "answer" ? hands.links.open(slug, item) : hands.links.thing(slug, item)}>
                {w.openIn(title)}
                <CnIcon name="next" size={14} />
              </Link>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
};
