// PLA-I90-2 (PLA-IDEA42): the Panel's orbits. Three rings around a core, each open thing a glyph on its ring, a comet
// tail behind what moved today, and what waits on the owner docked at «Tú» with a line back to where it was. Drawn on a
// fixed stage (STAGE) and scaled to the box, so the geometry is the accepted canvas's at any size. The rules and the
// places are lib/orbitas.ts; this file only draws them.
import { useLayoutEffect, useState, type CSSProperties, type KeyboardEvent } from "react";
import { RADIUS, RINGS, arcPath, polar, type Orbitas, type Punto } from "@/lib/orbitas";
import { ORBITAS } from "@/lib/orbitas-words";
import { words } from "@/lib/i18n";
import { Glifo, subOf } from "./glifo";

/** The stage, in px: the rings' centre and «Tú» with its slots, relative to the centre. */
export const STAGE = { w: 900, h: 700, cx: 440, cy: 352 } as const;
const TU: readonly [number, number] = [392, -278];
const SLOTS: readonly (readonly [number, number])[] = [
  [310, -212],
  [346, -116],
  [356, -22],
];
/** Where a glyph's name sits, and how wide it may be (stage px; past it the name ends in «…»). */
export type LabelAt = { at: "below" | "left" | "right" | "above"; w: number };

/** Which glyphs keep their name, and where: the most important first (picked, waiting on the owner, stopped, new,
 *  moving, then the bigger things before the smaller), each under its glyph, else beside it (the outer side first),
 *  else above, shortened if the full name fits nowhere; never over another name, a glyph, the core or a ring name,
 *  and never off the stage. The rest say it to a screen reader, on focus and in the card. `k`: how much the names
 *  grow so they stay readable when the stage shrinks. */
const RANK: Record<Punto["estado"], number> = { owner: 1, stopped: 2, new: 3, moving: 4, queued: 5, idea: 6 };
const SHORT = 11;
export function labelsOf(walk: Punto[], selected: string | null, k = 1, names: readonly (readonly [number, number])[] = RINGS.map((r) => at(RADIUS[r], 180))): Map<string, LabelAt> {
  type Box = [number, number, number, number];
  const hit = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  const glyphs: { id: string; box: Box }[] = walk.map((p) => {
    const [x, y] = placeOf(p);
    const r = p.size / 2 + 2;
    return { id: p.id, box: [x - r, y - r, x + r, y + r] };
  });
  // The core, «Tú» and the ring names are never covered.
  const core = 59 + 8;
  const [tx, ty] = rel(TU);
  const placed: Box[] = [
    [STAGE.cx - core, STAGE.cy - core, STAGE.cx + core, STAGE.cy + core],
    [tx - 40, ty - 40, tx + 40, ty + 40],
    ...names.map(([x, y]): Box => [x - 44 * Math.min(k, 1.6), y - 12, x + 44 * Math.min(k, 1.6), y + 12]),
  ];
  const shown = new Map<string, LabelAt>();
  const rank = (p: Punto) => (p.id === selected ? -1 : p.slot !== null ? 0 : RANK[p.estado]);
  const order = [...walk].sort((a, b) => rank(a) - rank(b) || b.size - a.size);
  for (const p of order) {
    const [x, y] = placeOf(p);
    const name = p.folded ? 6 : p.title.length;
    const sub = subOf(p).length;
    const h = (sub ? 31 : 17) * k;
    const r = p.size / 2;
    const sides: LabelAt["at"][] = p.slot !== null ? ["left", "below", "above"] : x >= STAGE.cx ? ["below", "right", "left", "above"] : ["below", "left", "right", "above"];
    const widths = [Math.max(sub * 7, Math.min(170, name * 6.9)) * k, Math.max(sub * 7, Math.min(name, SHORT) * 6.9) * k];
    let got: { box: Box; at: LabelAt } | null = null;
    for (const w of widths) {
      for (const at of sides) {
        const box: Box =
          at === "below" ? [x - w / 2, y + r + 6, x + w / 2, y + r + 6 + h]
          : at === "above" ? [x - w / 2, y - r - 6 - h, x + w / 2, y - r - 6]
          : at === "left" ? [x - r - 8 - w, y - h / 2, x - r - 8, y + h / 2]
          : [x + r + 8, y - h / 2, x + r + 8 + w, y + h / 2];
        const out = box[0] < 0 || box[1] < 0 || box[2] > STAGE.w || box[3] > STAGE.h;
        if (out || placed.some((b) => hit(box, b)) || glyphs.some((g) => g.id !== p.id && hit(box, g.box))) continue;
        got = { box, at: { at, w } };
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

const at = (r: number, a: number) => polar(STAGE.cx, STAGE.cy, r, a);
const rel = ([dx, dy]: readonly [number, number]) => [STAGE.cx + dx, STAGE.cy + dy] as const;

/** Where a ring's name sits: at the bottom of the ring, or the nearest place beside it that no glyph covers. */
export function ringNameAt(o: Orbitas, ring: Punto["ring"]): number {
  const here = o.puntos.filter((p) => p.ring === ring);
  const free = (a: number) => here.every((p) => Math.abs((((p.angle - a) % 360) + 540) % 360 - 180) * (Math.PI / 180) * RADIUS[ring] > p.size / 2 + 40);
  return [180, 200, 160, 220, 140, 240, 120].find(free) ?? 180;
}

/** Where each glyph is drawn: on its ring, or at its slot by «Tú». */
export function placeOf(p: Punto): readonly [number, number] {
  if (p.slot !== null) return rel(SLOTS[p.slot] ?? SLOTS[0]!);
  return at(RADIUS[p.ring], p.angle);
}

/** The comet tail behind a glyph, in three fading parts, ending short of the glyph. */
function tailOf(p: Punto): [string, string, string, string] | null {
  if (!p.trail || p.slot !== null) return null;
  const r = RADIUS[p.ring];
  const end = p.angle - ((p.size / 2 + 4) / r) * (180 / Math.PI);
  const start = end - p.trail;
  const third = (end - start) / 3;
  const arc = (a: number, b: number) => arcPath(STAGE.cx, STAGE.cy, r, a, b);
  return [arc(start, start + third), arc(start + third, start + 2 * third), arc(start + 2 * third, end), arc(start, end)];
}

/** The order the arrow keys walk: «Tú» first, then each ring from the centre out, clockwise. */
export const walkOf = (o: Orbitas): Punto[] => [...o.dock, ...RINGS.flatMap((r) => o.puntos.filter((p) => p.ring === r).sort((a, b) => a.angle - b.angle))];

export function Sistema({ o, selected, onSelect, paused, scale = 1 }: { o: Orbitas; selected: string | null; onSelect: (id: string) => void; paused: boolean; scale?: number }) {
  const w = words(ORBITAS);
  const walk = walkOf(o);
  const sel = walk.find((p) => p.id === selected) ?? null;
  const tails = o.puntos.map(tailOf).filter((t): t is NonNullable<typeof t> => !!t);
  const tu = rel(TU);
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
  // Names, ring names and the core's word grow as the stage shrinks, so they read at 12 px or more on the page.
  const k = Math.min(2.2, Math.max(1, 1 / scale));
  const names = RINGS.map((r) => at(RADIUS[r], ringNameAt(o, r)));
  const named = labelsOf(walk, selected, k, names);
  const empty = walk.length === 0;
  const style = { width: STAGE.w, height: STAGE.h, transform: `scale(${scale})`, "--ob-k": k } as CSSProperties;
  return (
    <div className={paused ? "ob-sys paused" : "ob-sys"} role="group" aria-label={w.system} style={style}>
      <div className="ob-glow" aria-hidden="true" style={{ left: STAGE.cx, top: STAGE.cy }} />
      {RINGS.map((r) => (
        <div key={r} className={`ob-ring ${r}`} aria-hidden="true" style={{ left: STAGE.cx, top: STAGE.cy, width: RADIUS[r] * 2, height: RADIUS[r] * 2 }} />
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
        {o.dock.map((p) => {
          const g = at(RADIUS[p.ring], p.angle);
          const s = placeOf(p);
          return (
            <g key={p.id}>
              <circle cx={g[0]} cy={g[1]} r={5} className="ghost" />
              <path d={`M${g[0]} ${g[1]} L${s[0]} ${s[1]}`} className="dock" />
              <path d={`M${s[0]} ${s[1]} L${tu[0]} ${tu[1]}`} className="dock to" />
            </g>
          );
        })}
      </svg>

      <div className="ob-core" style={{ left: STAGE.cx, top: STAGE.cy }}>
        <b>{o.core}</b>
        <span>{w.core(paused)}</span>
      </div>
      {!paused && !empty && <i className="ob-pulse" aria-hidden="true" style={{ left: STAGE.cx, top: STAGE.cy }} />}

      {o.dock.length > 0 && (
        <div className="ob-tu" style={{ left: tu[0], top: tu[1] }} aria-label={o.dockMore ? `${w.tu}: ${w.dockMore(o.dockMore)}` : w.tu} role="img">
          <i aria-hidden="true" />
          <span>{w.tu}</span>
          {o.dockMore > 0 && <em>+{o.dockMore}</em>}
        </div>
      )}

      {sel && (() => {
        const [x, y] = placeOf(sel);
        return <i className="ob-ret" aria-hidden="true" style={{ left: x, top: y, width: sel.size + 18, height: sel.size + 18 }} />;
      })()}

      {walk.map((p) => {
        const [x, y] = placeOf(p);
        return <Glifo key={p.id} p={p} x={x} y={y} selected={p.id === selected} label={named.get(p.id) ?? null} onPick={onSelect} onKey={onKey} />;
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
