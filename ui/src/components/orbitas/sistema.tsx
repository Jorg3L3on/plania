// PLA-I90-2 (PLA-IDEA42): the Panel's orbits. Three rings around a core, each open thing a glyph on its ring, a comet
// tail behind what moved today. What waits on the owner stays where its work is, in amber with a slow halo; «Te toca»
// in the column is where it is acted on, and the two light each other up (`hot`). Drawn on a fixed stage (STAGE) and
// scaled to the box, so the geometry is the accepted canvas's at any size. The rules and the places are
// lib/orbitas.ts; this file only draws them.
import { useLayoutEffect, useState, type CSSProperties, type KeyboardEvent } from "react";
import { RADIUS, RINGS, arcPath, polar, type Orbitas, type Punto } from "@/lib/orbitas";
import { ORBITAS } from "@/lib/orbitas-words";
import { words } from "@/lib/i18n";
import { Glifo, subOf } from "./glifo";

/** The stage, in px, and the rings' centre. */
export const STAGE = { w: 820, h: 700, cx: 410, cy: 352 } as const;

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

const at = (r: number, a: number) => polar(STAGE.cx, STAGE.cy, r, a);

/** Where each glyph is drawn: on its ring, at the angle of how far it is. */
export const placeOf = (p: Punto): readonly [number, number] => at(RADIUS[p.ring], p.angle);

/** The box a name takes on one side of its glyph. */
function boxOf(p: Punto, side: LabelAt["at"], w: number, k: number): Box {
  const [x, y] = placeOf(p);
  const r = p.size / 2;
  const h = (subOf(p) ? 31 : 17) * k;
  return side === "below" ? [x - w / 2, y + r + 6, x + w / 2, y + r + 6 + h]
    : side === "above" ? [x - w / 2, y - r - 6 - h, x + w / 2, y - r - 6]
    : side === "left" ? [x - r - 8 - w, y - h / 2, x - r - 8, y + h / 2]
    : [x + r + 8, y - h / 2, x + r + 8 + w, y + h / 2];
}
const sidesOf = (p: Punto): LabelAt["at"][] => (placeOf(p)[0] >= STAGE.cx ? ["below", "right", "left", "above"] : ["below", "left", "right", "above"]);
const widthsOf = (p: Punto, k: number) => {
  const name = p.folded ? 6 : p.title.length;
  const sub = subOf(p).length;
  return [Math.max(sub * 7, Math.min(170, name * 6.9)) * k, Math.max(sub * 7, Math.min(name, SHORT) * 6.9) * k];
};
const inside = (b: Box) => b[0] >= 0 && b[1] >= 0 && b[2] <= STAGE.w && b[3] <= STAGE.h;

/** Which names show at rest, and where: the most important first, each under its glyph, else beside it (the outer
 *  side first), else above, shortened if the full name fits nowhere; never over another name, a glyph, the core or a
 *  ring name, and never off the stage. `all`: every glyph is a candidate («Nombres»). `k`: how much names grow so
 *  they stay readable when the stage shrinks. */
export function labelsOf(walk: Punto[], selected: string | null, k = 1, names: readonly (readonly [number, number])[] = [], all = false): Map<string, LabelAt> {
  const glyphs = walk.map((p) => {
    const [x, y] = placeOf(p);
    const r = p.size / 2 + 2;
    return { id: p.id, box: [x - r, y - r, x + r, y + r] as Box };
  });
  const core = 59 + 8;
  const placed: Box[] = [[STAGE.cx - core, STAGE.cy - core, STAGE.cx + core, STAGE.cy + core], ...names.map(([x, y]): Box => {
    // The ring name's chip as drawn (its text grows with k up to 1.6), plus a gap so a name never sits against it.
    const hw = 46 * Math.min(k, 1.6) + 8;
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
      for (const side of sidesOf(p)) {
        const box = boxOf(p, side, w, k);
        if (!inside(box) || placed.some((b) => hit(box, b)) || glyphs.some((g) => g.id !== p.id && hit(box, g.box))) continue;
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
export function peekOf(p: Punto, k = 1): LabelAt {
  const w = widthsOf(p, k)[0]!;
  const side = sidesOf(p).find((s) => inside(boxOf(p, s, w, k))) ?? "below";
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

/** Where a ring's name sits: at the bottom of the ring, or the nearest place beside it that no glyph covers. */
export function ringNameAt(o: Orbitas, ring: Punto["ring"], k = 1, names: Box[] = []): number {
  // PLA-I90-5: clear of every glyph, not only its own ring's (a crowded inner ring reached over the chip). Near the
  // bottom first; when no place is free, the one with the most room.
  const half = 46 * Math.min(k, 1.6) + 8;
  const tall = 12 * Math.min(k, 1.6) + 4;
  const r = RADIUS[ring];
  // A tail runs along its ring behind the glyph: the chip never sits on it.
  const pad = (half / r) * (180 / Math.PI);
  const onTail = (a: number) =>
    o.puntos.some((p) => p.ring === ring && p.trail > 0 && (((p.angle - a) % 360) + 360) % 360 < p.trail + pad + (p.size / 2 / r) * (180 / Math.PI));
  const room = (a: number) => {
    if (onTail(a)) return -Infinity;
    const [x, y] = at(r, a);
    return Math.min(
      Infinity,
      ...o.puntos.map((p) => {
        const [px, py] = placeOf(p);
        const dx = Math.max(0, Math.abs(px - x) - half);
        const dy = Math.max(0, Math.abs(py - y) - tall);
        return Math.hypot(dx, dy) - p.size / 2;
      }),
      // The names already placed: the chip keeps clear of them too (names come first; a ring's name can move).
      ...names.map((b) => Math.hypot(Math.max(0, b[0] - (x + half), x - half - b[2]), Math.max(0, b[1] - (y + tall), y - tall - b[3]))),
    );
  };
  const tries = Array.from({ length: 19 }, (_, i) => 180 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 10);
  let best = 180;
  let bestRoom = -Infinity;
  for (const a of tries) {
    const m = room(a);
    if (m > 6) return a;
    if (m > bestRoom) [best, bestRoom] = [a, m];
  }
  return best;
}

/** The comet tail behind a glyph, in three fading parts, ending short of the glyph. */
function tailOf(p: Punto): [string, string, string, string] | null {
  if (!p.trail) return null;
  const r = RADIUS[p.ring];
  const end = p.angle - ((p.size / 2 + 4) / r) * (180 / Math.PI);
  const start = end - p.trail;
  const third = (end - start) / 3;
  const arc = (a: number, b: number) => arcPath(STAGE.cx, STAGE.cy, r, a, b);
  return [arc(start, start + third), arc(start + third, start + 2 * third), arc(start + 2 * third, end), arc(start, end)];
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
  allNames = false,
}: {
  o: Orbitas;
  selected: string | null;
  onSelect: (id: string) => void;
  paused: boolean;
  scale?: number;
  /** The glyph lit from outside (a «Te toca» row pointed at) or by the pointer here: its name shows, the rest dim. */
  hot?: string | null;
  onHot?: (id: string | null) => void;
  /** «Nombres»: every name that fits shows at rest. */
  allNames?: boolean;
}) {
  const w = words(ORBITAS);
  const walk = walkOf(o);
  const sel = walk.find((p) => p.id === selected) ?? null;
  const tails = o.puntos.map(tailOf).filter((t): t is NonNullable<typeof t> => !!t);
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
  // room they leave.
  const named = labelsOf(walk, selected, k, [], allNames);
  const nameBoxes = [...named].map(([id, l]) => boxOf(walk.find((p) => p.id === id)!, l.at, l.w, k));
  const names = RINGS.map((r) => at(RADIUS[r], ringNameAt(o, r, k, nameBoxes)));
  const hotP = hot ? (walk.find((p) => p.id === hot) ?? null) : null;
  // PLA-I90-5: pointing at «Te toca» lights every glyph that waits on the owner.
  const allOwner = hot === OWNER_HOT;
  const empty = walk.length === 0;
  const style = { width: STAGE.w, height: STAGE.h, transform: `scale(${scale})`, "--ob-k": k } as CSSProperties;
  return (
    <div className={["ob-sys", paused && "paused", (hotP || allOwner) && "has-hot"].filter(Boolean).join(" ")} role="group" aria-label={w.system} style={style} onMouseLeave={() => onHot?.(null)}>
      <div className="ob-glow" aria-hidden="true" style={{ left: STAGE.cx, top: STAGE.cy }} />
      {RINGS.map((r) => (
        <div key={r} className={`ob-ring ${r} ${hotP?.ring === r ? "hot" : ""}`} aria-hidden="true" style={{ left: STAGE.cx, top: STAGE.cy, width: RADIUS[r] * 2, height: RADIUS[r] * 2 }} />
      ))}
      <div className="ob-ticks" aria-hidden="true" style={{ left: STAGE.cx, top: STAGE.cy, width: RADIUS.now * 2 + 12, height: RADIUS.now * 2 + 12 }} />
      {RINGS.map((r, i) => (
        <span key={r} className={`ob-rn ${r}`} aria-hidden="true" style={{ left: names[i]![0], top: names[i]![1] }}>
          {w.rings[r]}
        </span>
      ))}

      <svg className="ob-lines" aria-hidden="true" width={STAGE.w} height={STAGE.h}>
        {tails.map((t, i) => (
          <g key={i}>
            <path d={t[0]} className="tl a" />
            <path d={t[1]} className="tl b" />
            <path d={t[2]} className="tl c" />
            <path d={t[3]} className="tl dots" />
          </g>
        ))}
      </svg>

      <div className="ob-core" style={{ left: STAGE.cx, top: STAGE.cy }}>
        <b>{o.core}</b>
        <span>{w.core(paused)}</span>
      </div>
      {!paused && !empty && <i className="ob-pulse" aria-hidden="true" style={{ left: STAGE.cx, top: STAGE.cy }} />}

      {sel && (() => {
        const [x, y] = placeOf(sel);
        return <i className="ob-ret" aria-hidden="true" style={{ left: x, top: y, width: sel.size + 18, height: sel.size + 18 }} />;
      })()}

      {walk.map((p, i) => {
        const [x, y] = placeOf(p);
        // The picked thing always says its name: floating above the rest when it found no free room.
        const isHot = p.id === hot || (allOwner && p.estado === "owner");
        // Lit from «Te toca» (all of them at once) they only glow; a name floats for the one pointed at or picked.
        const float = (p.id === hot || p.id === selected) && !named.has(p.id);
        const label = float ? peekOf(p, k) : (named.get(p.id) ?? null);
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
          />
        );
      })}
    </div>
  );
}

/** What the glyphs mean, beside the orbits (outside the scaled stage, so it reads at its own size). */
export function Leyenda() {
  const w = words(ORBITAS);
  return (
    <ul className="ob-legend" aria-label={w.legendName}>
      <li><i className="sz" aria-hidden="true" />{w.legend.size}</li>
      <li><i className="st" aria-hidden="true" />{w.legend.steps}</li>
      <li><i className="tr" aria-hidden="true" />{w.legend.trail}</li>
      <li><i className="yo" aria-hidden="true" />{w.legend.you}</li>
    </ul>
  );
}
