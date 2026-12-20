// PLA-I90-2 (PLA-IDEA42): the Panel's orbits. Three rings around a core, each open thing a glyph on its ring, a comet
// tail behind what moved today. What waits on the owner stays where its work is, in amber with a slow halo; «Te toca»
// in the column is where it is acted on, and the two light each other up (`hot`). Drawn on a fixed stage (STAGE) and
// scaled to the box, so the geometry is the accepted canvas's at any size. The rules and the places are
// lib/orbitas.ts; this file only draws them.
import { useLayoutEffect, useState, type CSSProperties, type KeyboardEvent } from "react";
import { RADIUS, RINGS, circlePath, corePath, edgeOf, type Orbitas, type Paso, type Punto } from "@/lib/orbitas";
import { ORBITAS } from "@/lib/orbitas-words";
import { words } from "@/lib/i18n";
import { COLOR, Glifo, subOf } from "./glifo";

/** The stage, in px, the rings' centre, and how much the rings are stretched across (`sx`) and down (`sy`); 1 and 1
 *  are circles. */
export type Stage = { w: number; h: number; cx: number; cy: number; sx: number; sy: number };
export const STAGE: Stage = { w: 820, h: 700, cx: 410, cy: 352, sx: 1, sy: 1 };
/** Room beside and above the outer ring for the names, in stage px. */
const MARGIN_X = 118;
const MARGIN_Y = 58;
/** Steps of 0.05, so a resize does not move every name on each pixel. */
const step = (v: number, max: number) => Math.round(Math.min(max, Math.max(1, v || 1)) * 20) / 20;
/** PLA-I90-5 polish: the stage for a map of this shape (width / height). A wide window draws the rings as ellipses
 *  that fill it, up to 1.85 times wider than tall; a tall one (a phone) stretches them down, up to twice as tall, so the
 *  names have room above and below each other instead of crowding a small circle. */
export function stageFor(aspect: number): Stage {
  const sx = step(((aspect * STAGE.h) / 2 - MARGIN_X) / RADIUS.idea, 1.85);
  const sy = sx > 1 ? 1 : step((STAGE.w / (aspect || 1) / 2 - MARGIN_Y) / RADIUS.idea, 2);
  const w = Math.round(2 * (RADIUS.idea * sx + MARGIN_X));
  const h = Math.round(2 * (RADIUS.idea * sy + MARGIN_Y)) + 4;
  return { w, h, cx: w / 2, cy: h / 2 + 2, sx, sy };
}

/** Panel redesign (Movil): a phone's map is a narrow, tall box. The stage above keeps 118 px for names beside the
 *  outer ring, which there leaves the rings at a third of their size and the words unreadable. A phone instead draws
 *  the rings as tall ellipses that fill its box, narrower than they are tall (`sx` down to PHONE_SX_MIN), with the names
 *  placed inside the stage by the same rules, at a scale up to PHONE_SCALE (on a 390 px phone an «Ahora» glyph about 30 px, the
 *  core about 90). Only the stage's shape and margins change; the places and the name rules are the same. */
export const PHONE_W = 560;
const PHONE_SCALE = 0.85;
/** Beside the outer ring: room for half a ring name. Above it: room for the row of «Cómo leerlo» and «Te toca». */
const PHONE_MX = 40;
const PHONE_MT = 14 + 56 / PHONE_SCALE;
const PHONE_MB = 14;
/** No narrower: a glyph at 3 or 9 o'clock on «Ahora» (radius 118 × sx, 42 px) must clear the 128 px core. */
const PHONE_SX_MIN = 0.75;
export function stageForPhone(w: number, h: number): Stage {
  const sx = Math.round(Math.min(1, Math.max(PHONE_SX_MIN, (w / PHONE_SCALE / 2 - PHONE_MX) / RADIUS.idea)) * 20) / 20;
  const sy = step((h / PHONE_SCALE - 4 - PHONE_MT - PHONE_MB) / 2 / RADIUS.idea, 2);
  const sw = Math.round(2 * (RADIUS.idea * sx + PHONE_MX));
  const sh = Math.round(2 * RADIUS.idea * sy + PHONE_MT + PHONE_MB) + 4;
  return { w: sw, h: sh, cx: sw / 2, cy: PHONE_MT + RADIUS.idea * sy + 2, sx, sy };
}

/** Where a glyph's name sits, and how wide it may be (stage px; past it the name ends in «…»). */
export type LabelAt = { at: "below" | "left" | "right" | "above"; w: number };

/** At rest only this many names show (the picked thing, then what moves, is stopped or is new), unless the project
 *  has so few things that all fit; the rest show on hover, on focus, from «Te toca», or all with «Nombres». */
/** The `hot` value that lights every glyph waiting on the owner at once. */
export const OWNER_HOT = "@owner";

export const REST_NAMES = 4;
const FEW = 5;
const RANK: Record<Punto["estado"], number> = { stopped: 1, moving: 2, new: 3, owner: 4, queued: 5, idea: 6 };
const SHORT = 11;
type Box = [number, number, number, number];
const hit = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/** A point on a ring of radius `r` (its height; its width is `r * sx`) at `a` degrees clockwise from 12 o'clock. */
const at = (g: Stage, r: number, a: number): readonly [number, number] => [g.cx + r * g.sx * Math.sin((a * Math.PI) / 180), g.cy - r * g.sy * Math.cos((a * Math.PI) / 180)];
/** The arc of a ring from `a0` to `a1` (clockwise), as an SVG path. */
function arcOf(g: Stage, r: number, a0: number, a1: number): string {
  const [x0, y0] = at(g, r, a0);
  const [x1, y1] = at(g, r, a1);
  const f = (v: number) => Math.round(v * 100) / 100;
  return `M${f(x0)} ${f(y0)} A${f(r * g.sx)} ${f(r * g.sy)} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${f(x1)} ${f(y1)}`;
}

/** Where each glyph is drawn: on its ring, at the angle of how far it is. */
export const placeOf = (p: Punto, g: Stage = STAGE): readonly [number, number] => at(g, RADIUS[p.ring], p.angle);

/** The box a name takes on one side of its glyph. */
function boxOf(p: Punto, side: LabelAt["at"], w: number, k: number, g: Stage): Box {
  const [x, y] = placeOf(p, g);
  const r = p.size / 2;
  const h = (subOf(p) ? 34 : 19) * k;
  return side === "below" ? [x - w / 2, y + r + 6, x + w / 2, y + r + 6 + h]
    : side === "above" ? [x - w / 2, y - r - 6 - h, x + w / 2, y - r - 6]
    : side === "left" ? [x - r - 8 - w, y - h / 2, x - r - 8, y + h / 2]
    : [x + r + 8, y - h / 2, x + r + 8 + w, y + h / 2];
}
/** PLA-I90-5 polish: one rule for where a name goes: away from the centre. On the sides of a ring it sits beside the
 *  glyph on the outer side (left-aligned on the right half, right-aligned on the left); at the top and bottom, above
 *  or below. The other sides are only the fallback when that place is taken. */
const sidesOf = (p: Punto, g: Stage): LabelAt["at"][] => {
  const [x, y] = placeOf(p, g);
  const r = RADIUS[p.ring];
  const nx = (x - g.cx) / (r * g.sx);
  const out: LabelAt["at"] = nx >= 0 ? "right" : "left";
  const inn: LabelAt["at"] = nx >= 0 ? "left" : "right";
  const vert: LabelAt["at"] = y >= g.cy ? "below" : "above";
  const vInn: LabelAt["at"] = y >= g.cy ? "above" : "below";
  return Math.abs(nx) > 0.5 ? [out, vert, vInn, inn] : [vert, out, inn, vInn];
};
const widthsOf = (p: Punto, k: number) => {
  // A cluster says «19 más»: its digits and a word.
  const name = p.folded ? String(p.folded.length).length + 5 : p.title.length;
  const sub = subOf(p).length + 2;
  return [Math.max(sub * 7, Math.min(210, name * 7.3)) * k, Math.max(sub * 7, Math.min(name, SHORT) * 7.3) * k];
};
const inside = (b: Box, g: Stage) => b[0] >= 0 && b[1] >= 0 && b[2] <= g.w && b[3] <= g.h;

/** Which names show at rest, and where: the most important first, each under its glyph, else beside it (the outer
 *  side first), else above, shortened if the full name fits nowhere; never over another name, a glyph, the core or a
 *  ring name, and never off the stage. `all`: every glyph is a candidate («Nombres»). `k`: how much names grow so
 *  they stay readable when the stage shrinks. */
export function labelsOf(walk: Punto[], selected: string | null, k = 1, names: readonly (readonly [number, number])[] = [], all = false, g: Stage = STAGE): Map<string, LabelAt> {
  const glyphs = walk.map((p) => {
    const [x, y] = placeOf(p, g);
    const r = p.size / 2 + 2;
    return { id: p.id, box: [x - r, y - r, x + r, y + r] as Box };
  });
  const core = 64 + 8;
  const placed: Box[] = [[g.cx - core, g.cy - core, g.cx + core, g.cy + core], ...names.map(([x, y]): Box => {
    // The ring name's chip as drawn (its text grows with k up to 1.6), plus a gap so a name never sits against it.
    const hw = 56 * Math.min(k, 1.6) + 8;
    const hh = 9 * Math.min(k, 1.6) + 8;
    return [x - hw, y - hh, x + hw, y + hh];
  })];
  const rank = (p: Punto) => (p.id === selected ? -1 : RANK[p.estado]);
  const ranked = [...walk].sort((a, b) => rank(a) - rank(b) || b.size - a.size);
  const candidates = all || walk.length <= FEW ? ranked : ranked.filter((p) => p.id === selected || p.estado === "moving" || p.estado === "stopped" || p.estado === "new").slice(0, REST_NAMES);
  const shown = new Map<string, LabelAt>();
  for (const p of candidates) {
    let got: { box: Box; at: LabelAt } | null = null;
    for (const w of widthsOf(p, k)) {
      for (const side of sidesOf(p, g)) {
        const box = boxOf(p, side, w, k, g);
        // A little air around each name, so two never touch.
        const air = 4 * k;
        const roomy: Box = [box[0] - air, box[1] - air, box[2] + air, box[3] + air];
        if (!inside(box, g) || placed.some((b) => hit(roomy, b)) || glyphs.some((q) => q.id !== p.id && hit(box, q.box))) continue;
        got = { box, at: { at: side, w } };
        break;
      }
      if (got) break;
    }
    if (!got) continue;
    placed.push(got.box);
    shown.set(p.id, got.at);
  }
  return shown;
}

/** A name shown on hover or focus: full width, the first side that stays on the stage; it floats above the rest. */
export function peekOf(p: Punto, k = 1, g: Stage = STAGE): LabelAt {
  const w = widthsOf(p, k)[0]!;
  const side = sidesOf(p, g).find((s) => inside(boxOf(p, s, w, k, g), g)) ?? "below";
  return { at: side, w };
}

export function useBox(el: HTMLElement | null): { w: number; h: number } {
  const [box, setBox] = useState<{ w: number; h: number }>({ w: STAGE.w, h: STAGE.h });
  useLayoutEffect(() => {
    if (!el) return;
    const read = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight);
      if (w > 0 && h > 0) setBox((b) => (b.w === w && b.h === h ? b : { w, h }));
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return box;
}

/** How much room a ring's name has at angle `a`: its distance to the nearest glyph or name (-Infinity on a tail). */
function ringRoom(o: Orbitas, ring: Punto["ring"], a: number, k: number, names: Box[], g: Stage): number {
  // PLA-I90-5: clear of every glyph, not only its own ring's, and of the names already placed (names come first).
  const half = 56 * Math.min(k, 1.6) + 8;
  const tall = 12 * Math.min(k, 1.6) + 4;
  const r = RADIUS[ring];
  // A tail runs along its ring behind the glyph: the name never sits on it.
  const pad = (half / r) * (180 / Math.PI);
  const onTail = o.puntos.some((p) => p.ring === ring && p.trail > 0 && (((p.angle - a) % 360) + 360) % 360 < p.trail + pad + (p.size / 2 / r) * (180 / Math.PI));
  if (onTail) return -Infinity;
  const [x, y] = at(g, r, a);
  return Math.min(
    Infinity,
    ...o.puntos.map((p) => {
      const [px, py] = placeOf(p, g);
      const dx = Math.max(0, Math.abs(px - x) - half);
      const dy = Math.max(0, Math.abs(py - y) - tall);
      return Math.hypot(dx, dy) - p.size / 2;
    }),
    ...names.map((b) => Math.hypot(Math.max(0, b[0] - (x + half), x - half - b[2]), Math.max(0, b[1] - (y + tall), y - tall - b[3]))),
  );
}

/** PLA-I90-5 polish: where the three rings' names sit. On one axis, like a ruler: at 12 o'clock when it is free on
 *  every ring, else the nearest angle free on all three; only when none is, each ring's own nearest free place. */
export function ringNamesAt(o: Orbitas, k = 1, names: Box[] = [], g: Stage = STAGE, pad = 0): Record<Punto["ring"], number> {
  const tries = Array.from({ length: 37 }, (_, i) => (360 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 10) % 360);
  // A name's chip as drawn; three on one axis must also clear each other (on a tall phone stage, at 3 o'clock the
  // rings are close together across and the chips stacked into one row).
  const chip = (r: Punto["ring"], a: number): Box => {
    const [x, y] = at(g, RADIUS[r], a);
    const hw = 56 * Math.min(k, 1.6) + 4;
    const hh = 10 * Math.min(k, 1.6) + 3;
    return [x - hw, y - hh, x + hw, y + hh];
  };
  const apart = (a: number) => !hit(chip("now", a), chip("next", a)) && !hit(chip("next", a), chip("idea", a)) && !hit(chip("now", a), chip("idea", a));
  // Panel redesign: and whole on the map, clear of its faded edge (`pad`, stage px). On a computer the margins beside
  // the rings are wider than any chip; on a phone's narrow stage a chip at 3 or 9 o'clock would hang off the edge.
  const inside = (r: Punto["ring"], a: number) => {
    const [x0, y0, x1, y1] = chip(r, a);
    return x0 >= pad && y0 >= pad && x1 <= g.w - pad && y1 <= g.h - pad;
  };
  const shared = tries.find((a) => apart(a) && RINGS.every((r) => inside(r, a) && ringRoom(o, r, a, k, names, g) > 6));
  if (shared !== undefined) return { now: shared, next: shared, idea: shared };
  const taken: Box[] = [...names];
  const own = (r: Punto["ring"]) => {
    let best = 0;
    let bestRoom = -Infinity;
    for (const a of tries) {
      if (!inside(r, a)) continue;
      const m = ringRoom(o, r, a, k, taken, g);
      if (m > 6) {
        best = a;
        break;
      }
      if (m > bestRoom) [best, bestRoom] = [a, m];
    }
    taken.push(chip(r, best));
    return best;
  };
  return { now: own("now"), next: own("next"), idea: own("idea") };
}

type Tail = { d: string; from: readonly [number, number]; to: readonly [number, number] };
function tailOf(p: Punto, g: Stage, all: Punto[]): Tail | null {
  if (!p.trail) return null;
  const r = RADIUS[p.ring];
  const deg = (px: number) => (px / r) * (180 / Math.PI);
  const end = p.angle - deg(p.size / 2 + 4);
  // PLA-I90-5 polish: it stops short of the glyph behind it on the ring, so it never reads as a line between two things.
  const behind = all
    .filter((q) => q !== p && q.ring === p.ring)
    .map((q) => ({ q, gap: (((p.angle - q.angle) % 360) + 360) % 360 }))
    .sort((a, b) => a.gap - b.gap)[0];
  const room = behind ? behind.gap - deg(p.size / 2 + 4) - deg(behind.q.size / 2 + 14) : p.trail;
  const len = Math.min(p.trail, room);
  if (len < 4) return null;
  return { d: arcOf(g, r, end - len, end), from: at(g, r, end - len), to: at(g, r, end) };
}

/** The order the arrow keys walk: each ring from the centre out, clockwise. */
export const walkOf = (o: Orbitas): Punto[] => RINGS.flatMap((r) => o.puntos.filter((p) => p.ring === r).sort((a, b) => a.angle - b.angle));

export function Sistema({
  o,
  selected,
  onSelect,
  paused,
  scale = 1,
  hot = null,
  onHot,
  g = STAGE,
  onToca,
}: {
  o: Orbitas;
  selected: string | null;
  onSelect: (id: string) => void;
  paused: boolean;
  scale?: number;
  /** The glyph lit from outside (a «Te toca» row pointed at) or by the pointer here: its name shows, the rest dim. */
  hot?: string | null;
  onHot?: (id: string | null) => void;
  /** The stage's shape for this map (stageFor). */
  g?: Stage;
  /** PLA-I90-5 polish: the core's amber half opens «Te toca». */
  onToca?: () => void;
}) {
  const w = words(ORBITAS);
  const walk = walkOf(o);
  const sel = walk.find((p) => p.id === selected) ?? null;
  const tails = o.puntos.map((p) => tailOf(p, g, o.puntos)).filter((t): t is Tail => !!t);
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, id: string) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step || walk.length < 2) return;
    e.preventDefault();
    const i = walk.findIndex((p) => p.id === id);
    const next = walk[(i + step + walk.length) % walk.length]!;
    onSelect(next.id);
    const root = e.currentTarget.closest(".ob-sys");
    (root?.querySelector(`[data-id="${CSS.escape(next.id)}"]`) as HTMLElement | null)?.focus();
  };
  // Names, ring names and the core's word keep their size on the page as the stage shrinks or is zoomed in: they read
  // at 12 px or more, and zooming makes the glyphs bigger and the room between them wider, not the words.
  const k = Math.min(2.2, Math.max(0.45, 1 / scale));
  // PLA-I90-5: names first (the moving thing's name matters more than where «Ideas» sits), then each ring's name in the
  // room they leave. Every name that fits shows: a map you have to hover to read is not read.
  const named = labelsOf(walk, selected, k, [], true, g);
  const nameBoxes = [...named].map(([id, l]) => boxOf(walk.find((p) => p.id === id)!, l.at, l.w, k, g));
  const angles = ringNamesAt(o, k, nameBoxes, g, 24 / scale);
  // How many things each ring holds, clusters counted by what is inside them.
  const per = (r: Punto["ring"]) => o.puntos.filter((p) => p.ring === r).reduce((n, p) => n + (p.folded ? p.folded.length : 1), 0);
  const names = RINGS.map((r) => at(g, RADIUS[r], angles[r]));
  const hotP = hot ? (walk.find((p) => p.id === hot) ?? null) : null;
  // PLA-I90-5: pointing at «Te toca» lights every glyph that waits on the owner.
  const allOwner = hot === OWNER_HOT;
  const style = { width: g.w, height: g.h, transform: `scale(${scale})`, "--ob-k": k } as CSSProperties;
  const ring = (r: Punto["ring"], extra = 0): CSSProperties => ({ left: g.cx, top: g.cy, width: (RADIUS[r] * g.sx + extra) * 2, height: (RADIUS[r] * g.sy + extra) * 2 });
  return (
    <div className={["ob-sys", paused && "paused", (hotP || allOwner) && "has-hot"].filter(Boolean).join(" ")} role="group" aria-label={w.system} style={style} onMouseLeave={() => onHot?.(null)}>
      <div className="ob-glow" aria-hidden="true" style={ring("next", 40)} />
      {RINGS.map((r) => (
        <div key={r} className={`ob-ring ${r} ${hotP?.ring === r ? "hot" : ""}`} aria-hidden="true" style={ring(r)} />
      ))}
      {RINGS.map((r, i) => (
        <span key={r} className={`ob-rn ${r}`} aria-hidden="true" style={{ left: names[i]![0], top: names[i]![1] }}>
          {w.rings[r]}
          {per(r) > 0 && <em>{per(r)}</em>}
        </span>
      ))}

      <svg className="ob-lines" aria-hidden="true" width={g.w} height={g.h}>
        {/* Each tail fades in from nothing to its glyph. */}
        <defs>
          {tails.map((t, i) => (
            <linearGradient key={i} id={`ob-tail-${i}`} gradientUnits="userSpaceOnUse" x1={t.from[0]} y1={t.from[1]} x2={t.to[0]} y2={t.to[1]}>
              <stop offset="0" stopColor="#a78bfa" stopOpacity="0" />
              <stop offset="1" stopColor="#a78bfa" stopOpacity="1" />
            </linearGradient>
          ))}
        </defs>
        {tails.map((t, i) => (
          <g key={i} stroke={`url(#ob-tail-${i})`}>
            <path d={t.d} className="tl soft" />
            <path d={t.d} className="tl line" />
          </g>
        ))}
      </svg>

      {/* PLA-I90-5 polish: the core answers the owner's question first: what waits on him (amber, opens «Te toca»),
          then what is under way. Paused or empty, it says so in its place. */}
      <div className={["ob-core", paused ? "paused" : walk.length === 0 ? "empty" : o.toca.length ? "toca" : "calm"].join(" ")} style={{ left: g.cx, top: g.cy }}>
        {paused ? (
          <>
            <b className="w">{w.corePaused}</b>
            <span>{w.corePausedSub}</span>
          </>
        ) : walk.length === 0 ? (
          <>
            <b className="w">{w.coreEmpty}</b>
            <span>{w.coreEmptySub}</span>
          </>
        ) : o.toca.length ? (
          <>
            <button type="button" className="ob-core-toca" onClick={onToca} onMouseEnter={() => onHot?.(OWNER_HOT)} onMouseLeave={() => onHot?.(null)} onFocus={() => onHot?.(OWNER_HOT)} onBlur={() => onHot?.(null)} aria-label={w.tocaPillAria(o.toca.length)} data-control="orbitas-nucleo-toca">
              <b>{o.toca.length}</b>
              <span>{w.coreToca(o.toca.length)}</span>
            </button>
            <i aria-hidden="true" />
            <span className="mv">{w.coreMoving(o.core)}</span>
          </>
        ) : (
          <>
            <b>{o.core}</b>
            <span>{w.coreCalm}</span>
          </>
        )}
      </div>

      {sel && (() => {
        const [x, y] = placeOf(sel, g);
        return <i className="ob-ret" aria-hidden="true" style={{ left: x, top: y, width: sel.size + 18, height: sel.size + 18 }} />;
      })()}

      {walk.map((p, i) => {
        const [x, y] = placeOf(p, g);
        const isHot = p.id === hot || (allOwner && p.estado === "owner");
        // A name that found no room floats above the rest for the one pointed at or picked.
        const float = (p.id === hot || p.id === selected) && !named.has(p.id);
        const label = float ? peekOf(p, k, g) : (named.get(p.id) ?? null);
        return (
          <Glifo
            key={p.id}
            p={p}
            x={x}
            y={y}
            i={i}
            selected={p.id === selected}
            hot={isHot}
            peek={float}
            label={label}
            onPick={onSelect}
            onKey={onKey}
            onHot={onHot}
            paused={paused}
          />
        );
      })}
    </div>
  );
}

/** A small glyph for the legend, drawn like the real ones: its edge in three steps (one done in its state's colour, the
 *  current one white, the last dim), dashed for an idea, a dot for what is stopped, a spark for what is new. */
function Mini({ estado }: { estado: Punto["estado"] }) {
  const c = COLOR[estado];
  const s = 18;
  const stroke = 2.8;
  const dashed = estado === "idea";
  const pasos: Paso[] = estado === "new" ? [{ title: "", s: "now" }, { title: "", s: "next" }, { title: "", s: "next" }] : [{ title: "", s: "done" }, { title: "", s: "now" }, { title: "", s: "next" }];
  const edge = dashed ? { done: "", now: "", next: circlePath(s / 2, s / 2, s / 2 - stroke / 2 - 1) } : edgeOf(pasos, s, stroke);
  return (
    <svg className={`ob-mini ${estado}`} width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden="true">
      <path d={edge.next} fill="none" stroke={dashed ? "rgba(255,255,255,.3)" : "rgba(255,255,255,.14)"} strokeWidth={stroke} strokeDasharray={dashed ? "2 4.5" : undefined} strokeLinecap="round" />
      <path d={edge.done} fill="none" stroke={c} strokeWidth={stroke} strokeLinecap="round" />
      <path d={edge.now} fill="none" stroke="#fff" strokeWidth={stroke} strokeLinecap="round" />
      {estado === "stopped" && <circle cx={s / 2} cy={s / 2} r={s * 0.28} fill={c} />}
      {estado === "new" && <path d={corePath("new", s)} fill="#fff" />}
    </svg>
  );
}

/** What the map means: where a thing is (its ring) and how it is (its colour), with the real shapes. */
export function Leyenda() {
  const w = words(ORBITAS);
  return (
    <div className="ob-legend">
      <section>
        <h3>{w.legendWhere}</h3>
        <ul>
          {RINGS.map((r) => (
            <li key={r}>
              <i className={`ob-legend-ring ${r}`} aria-hidden="true" />
              <span>
                <b>{w.rings[r]}</b>: {w.legendRings[r]}
              </span>
            </li>
          ))}
        </ul>
        <p>{w.legendCloser}</p>
      </section>
      <section>
        <h3>{w.legendHow}</h3>
        <ul>
          {(["owner", "moving", "stopped", "queued", "idea", "new"] as const).map((e) => (
            <li key={e}>
              <Mini estado={e} />
              <span>{w.legendStates[e]}</span>
            </li>
          ))}
        </ul>
        <p>{w.legendEdge}</p>
      </section>
    </div>
  );
}
