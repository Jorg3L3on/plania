// PLA-I90 (PLA-IDEA42): a project's Panel, its entry, centred on the work and not on the agents. One sentence on
// top, the open things in orbit (components/orbitas/sistema.tsx), the column beside them (what waits on the owner,
// the thing picked, what went out), and the same Pedir bar at the foot as every other door. Every thing comes from
// the list's own read (lib/cosas.ts), so the Panel and the list (Todo) never disagree; the rules are lib/orbitas.ts.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import type { Decision, OrgProject } from "@/lib/api";
import { machineWaits } from "@/lib/a-la-vez";
import type { Tab } from "@/lib/corriente";
import { cosasOf, type Cosa, type Cosas } from "@/lib/cosas";
import { words } from "@/lib/i18n";
import { RINGS, orbitasOf, type Orbitas } from "@/lib/orbitas";
import { ORBITAS } from "@/lib/orbitas-words";
import { Columna, Salieron } from "../orbitas/columna";
import { COLOR, subOf } from "../orbitas/glifo";
import { Leyenda, REST_NAMES, STAGE, Sistema, useBox } from "../orbitas/sistema";
import { useFicha } from "./listas";

/** A window too narrow or too short for the orbits (a phone, a small tablet, a phone on its side): the Panel is the
 *  sentence, «Te toca» and a list by ring there. */
export const NARROW = "(max-width: 1023px), (max-height: 599px)";
function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(NARROW).matches);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const m = window.matchMedia(NARROW);
    const on = () => setNarrow(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return narrow;
}

export type PanelLinks = {
  /** A door of the project (the list, Hecho, Equipo, Máquinas, Despliegue). */
  door: (t: Tab) => string;
  /** Where a thing opens (its ficha, its step, its delivery), coming back to the Panel. */
  open: (c: Cosa) => string;
};

/** What changes in the project's own snapshot when a thing moves: the reads that the live stream does not refresh by
 *  itself (the ideas' stops, the steps done) are read again when it does. */
const markOf = (p: OrgProject): string =>
  [
    ...(p.pedidos ?? []).map((x) => `${x.key}:${x.stop}:${x.state ?? ""}`),
    ...(p.tablero?.initiatives ?? []).flatMap((i) => i.tickets.map((t) => `${t.key}:${t.etapa.etapa}`)),
    ...(p.tablero?.loose ?? []).map((t) => `${t.key}:${t.etapa.etapa}`),
    p.tablero?.loose_done ?? 0,
    p.tablero?.done_initiatives?.length ?? 0,
  ].join("|");

/** Room the sentence and the legend need beside the orbits, and the sentence's height above them, in px. */
const SIDE_ROOM = 220;
/** Where «Nombres» is remembered on this device. */
const NAMES_KEY = "plania.orbitas.nombres";
const HEAD_H = 84;
/** Below this height of the orbits' area (a 720 px window) «Te toca» lists two rows, so the column fits. */
const SHORT_H = 500;

/** The sentence on top: what is under way, what waits on the owner (amber), what is stopped (red), and, PLA-I82-1,
 *  when the machine and not the project holds work. */
function Head({ p, o, paused }: { p: OrgProject; o: Orbitas; paused: boolean }) {
  const w = words(ORBITAS);
  const f = w.frase(o.frase, p.title);
  const waits = paused ? 0 : machineWaits(p.runner);
  return (
    <header className="ob-head">
      <h1 className="ob-frase" data-frase>
        {f.main}
        {f.owner && <em>{f.owner}</em>}
        {f.stopped && <i>{f.stopped}</i>}
      </h1>
      <p className="ob-sub">
        {w.sub[o.frase.main]}
        {waits > 0 && <span data-machine> {w.machine(waits, p.runner?.machine?.short ?? null)}</span>}
      </p>
    </header>
  );
}

export const Panel = ({
  p,
  decisions,
  companyPaused = false,
  now,
  links,
  actOf,
  bottom,
}: {
  p: OrgProject;
  decisions: Decision[];
  companyPaused?: boolean;
  /** The minute's clock (lib/use-minute). */
  now: number;
  timeZone?: string;
  links: PanelLinks;
  /** A thing's lever: the list's own (components/corriente/palanca.tsx). `primary`: the screen's one white button. */
  actOf?: (c: Cosa, primary: boolean, cosas: Cosas) => ReactNode;
  bottom?: (cosas: Cosas) => ReactNode;
}) => {
  const w = words(ORBITAS);
  const client = useQueryClient();
  const f = useFicha(p.slug);
  const cosas = useMemo(() => cosasOf({ p, decisions, ficha: f.data ?? null, companyPaused }), [p, decisions, f.data, companyPaused]);
  const paused = p.paused || companyPaused;
  const o = useMemo(() => orbitasOf(cosas, { now, paused }), [cosas, now, paused]);
  const [howTo, setHowTo] = useState(false);
  const mark = markOf(p);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    void client.invalidateQueries({ queryKey: ["company-ficha", p.slug] });
  }, [mark, p.slug, client]);

  // The thing picked lives in the address (sel=), so a reload or a way back keeps it. With none, the first thing that
  // moves: what waits on the owner is already in «Te toca» above, so the card never repeats it.
  const [params, setParams] = useSearchParams();
  const asked = params.get("sel");
  const selected = asked && o.byId.has(asked) ? asked : (o.puntos.find((x) => x.estado === "moving" && !x.folded)?.id ?? null);
  const onSelect = (id: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id) next.set("sel", id);
        else next.delete("sel");
        return next;
      },
      { replace: true },
    );
  // Esc closes «Cómo leerlo» first.
  useEffect(() => {
    if (!howTo) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      setHowTo(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [howTo]);
  // Esc lets go of a thing picked by hand first; only then is it the page's (out of the project).
  useEffect(() => {
    if (!asked) return;
    const onKey = (e: KeyboardEvent) => {
      // Never while the owner types (a change request inside a row, the Pedir bar): Esc is that field's.
      const el = e.target instanceof HTMLElement ? e.target : null;
      if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("[role=dialog]")) return;
      e.preventDefault();
      onSelect(null);
    };
    // Capture: this runs before the page's own Esc (which steps out of the project) and marks the key as used.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);

  const narrow = useNarrow();
  // The glyph lit by the pointer here or from a «Te toca» row; and «Nombres», remembered on this device.
  const [hot, setHot] = useState<string | null>(null);
  const [allNames, setAllNames] = useState(() => typeof localStorage !== "undefined" && localStorage.getItem(NAMES_KEY) === "1");
  const toggleNames = () =>
    setAllNames((v) => {
      try {
        localStorage.setItem(NAMES_KEY, v ? "0" : "1");
      } catch {
        // A browser that refuses storage keeps the choice for this visit only.
      }
      return !v;
    });
  // The sentence and the legend sit in the stage's empty left corners when the orbits leave room for them there (a
  // wide window); otherwise the sentence goes above the orbits and the legend is left out.
  const [leftEl, leftRef] = useState<HTMLElement | null>(null);
  const left = useBox(leftEl);
  const beside = left.w - STAGE.w * Math.min(1, left.h / STAGE.h) >= SIDE_ROOM;
  const scale = Math.max(0.4, Math.min((left.w - 18) / STAGE.w, (left.h - (beside ? 0 : HEAD_H)) / STAGE.h));
  const col = (
    <Columna
      o={o}
      selected={selected}
      onSelect={onSelect}
      now={now}
      links={{ open: links.open, todo: links.door("todo") }}
      actOf={actOf ? (c, primary) => actOf(c, primary && !paused, cosas) : undefined}
      hot={hot}
      onHot={setHot}
      salieron={narrow || !beside}
      tocaRows={!narrow && left.h < SHORT_H ? 2 : undefined}
    />
  );

  // PLA-I90-4: on a phone the orbits do not fit; the order of the rings does. The sentence, «Te toca» and the card
  // first, then every thing listed under its ring, from the centre out.
  if (narrow)
    return (
      <div className="ob-panel phone" role="group" data-panel={p.slug} data-layout="lista" aria-label={w.aria(p.title)}>
        <div className="ob-scroll">
          <Head p={p} o={o} paused={paused} />
          {col}
          <nav className="ob-rings" aria-label={w.system}>
            {RINGS.map((r) => {
              const here = o.puntos.filter((x) => x.ring === r).sort((a, b) => a.angle - b.angle);
              if (!here.length) return null;
              return (
                <section key={r} aria-label={w.rings[r]}>
                  <h2 className="ob-eye dim">{w.rings[r]}</h2>
                  {here.map((x) => (
                    <button key={x.id} type="button" className="ob-row" aria-pressed={x.id === selected} onClick={() => onSelect(x.id)} data-id={x.id}>
                      <i aria-hidden="true" style={{ background: COLOR[x.estado] }} />
                      <b>{x.folded ? w.more(x.folded.length) : x.title}</b>
                      <span>{subOf(x, w) || w.estados[x.estado]}</span>
                    </button>
                  ))}
                </section>
              );
            })}
          </nav>
        </div>
        {bottom?.(cosas)}
      </div>
    );

  return (
    <div className={paused ? "ob-panel paused" : "ob-panel"} role="group" data-panel={p.slug} aria-label={w.aria(p.title)}>
      <div className="ob-main">
        <div className={beside ? "ob-left beside" : "ob-left"} ref={leftRef}>
          {!beside && <Head p={p} o={o} paused={paused} />}
          <div className="ob-box" data-abiertas={o.counts.total}>
            <div className="ob-stage" style={{ width: STAGE.w * scale, height: STAGE.h * scale }}>
              <Sistema o={o} selected={selected} onSelect={onSelect} paused={paused} scale={scale} hot={hot} onHot={setHot} allNames={allNames} />
            </div>
            {o.counts.total > 0 && (
              <div className="ob-tools">
                <button type="button" className="ob-tool" aria-expanded={howTo} aria-controls="ob-howto" onClick={() => setHowTo((v) => !v)} data-control="orbitas-leyenda">
                  {w.howTo}
                </button>
                {o.puntos.length > REST_NAMES && (
                  <button type="button" className="ob-tool ob-names" aria-pressed={allNames} title={w.namesHint} onClick={toggleNames} data-control="orbitas-nombres">
                    <i aria-hidden="true" />
                    {w.names}
                  </button>
                )}
                {howTo && (
                  <div id="ob-howto" className="ob-howto">
                    <Leyenda />
                  </div>
                )}
              </div>
            )}
          </div>
          {beside && <Head p={p} o={o} paused={paused} />}
          {beside && <Salieron o={o} now={now} className="side" />}
        </div>
        {col}
      </div>
      {bottom?.(cosas)}
    </div>
  );
};
