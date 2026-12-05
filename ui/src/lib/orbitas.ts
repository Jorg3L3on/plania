// PLA-I90-1 (PLA-IDEA42): a project's Panel draws its open things as glyphs in orbit around a core. Three rings: the
// inner one is what is being built, tested or waits on the owner's approval («Ahora»), the middle one what is planned
// or waits its turn («Siguiente»), the outer one requests and ideas still being thought («Ideas»). Closer to the centre
// is closer to going out. The angle on a ring is how far the thing is inside that ring (12 o'clock = just entered,
// clockwise). What waits on the owner leaves its orbit and docks at «Tú».
// Pure, so the tests call it without a browser. The things come from lib/cosas.ts, the read the list (Todo) uses, so
// the Panel and the list can never disagree on what is open.
import type { Cosa, Cosas, Hecha, TramoTono } from "./cosas";
import { paradaName } from "./cosas";
import { getLanguage, type Language } from "./i18n.js";

export const RINGS = ["now", "next", "idea"] as const;
export type Ring = (typeof RINGS)[number];
/** Ring radii in px at the accepted size (the system drawn in a 960×744 box at a 1440 px window). */
export const RADIUS: Record<Ring, number> = { now: 118, next: 206, idea: 292 };

/** What a glyph says by its colour: someone works it, it waits on the owner, nobody moves it, it waits its turn, an
 *  idea nobody works yet, a request just made. */
export type Estado = "moving" | "owner" | "stopped" | "queued" | "idea" | "new";
/** The shape at a glyph's centre: what kind of thing it is. */
export type Forma = "initiative" | "step" | "idea" | "new";
export type PasoState = "done" | "now" | "next";
export type Paso = { title: string; s: PasoState };

export type Punto = {
  /** Unique among the glyphs (a cluster is `+<ring>`). */
  id: string;
  title: string;
  /** The thing itself; null on a cluster. */
  cosa: Cosa | null;
  ring: Ring;
  /** Degrees clockwise from 12 o'clock, 0 to 360. For a docked thing, where its ghost stays on the ring. */
  angle: number;
  /** Diameter in px. */
  size: number;
  forma: Forma;
  estado: Estado;
  /** The glyph's edge: one segment per step. */
  pasos: Paso[];
  done: number;
  total: number;
  /** The newest movement known (the thing's own `since` or its newest step's). */
  movedAt: string | null;
  /** Comet tail in degrees: it moved in the last 24 hours (longer the more recent); 0 when it did not. */
  trail: number;
  /** Whole days a stopped thing has stood still; null on anything else. */
  stoppedDays: number | null;
  /** Its place at «Tú» (0, 1, 2) when it waits on the owner; null otherwise. */
  slot: number | null;
  /** The things folded into a cluster («+N»). */
  folded: Cosa[] | null;
};

export type Frase = {
  main: "empty" | "paused" | "moving" | "still";
  moving: number;
  owner: number;
  stopped: number;
};

export type Orbitas = {
  /** The glyphs on the rings (clusters included), docked things excluded. */
  puntos: Punto[];
  /** What waits on the owner, docked at «Tú», in the list's own order (Todo's «Te toca» group). */
  dock: Punto[];
  /** Owner things past the dock's slots: counted at «Tú», listed in «Te toca». */
  dockMore: number;
  /** Every thing that waits on the owner, in the list's order. */
  toca: Cosa[];
  counts: { moving: number; owner: number; stopped: number; queued: number; ideas: number; total: number };
  frase: Frase;
  /** The number at the core: what is moving now (0 while paused). */
  core: number;
  salieron: { count: number; weeks: number[]; last: { title: string; at: string | null }[] };
  /** The glyph selected when nothing is: the first owner thing, else the first moving one, else the first. */
  first: string | null;
  /** Every open thing as a glyph, folded ones included, by id: what the card shows when one is picked. */
  byId: Map<string, Punto>;
};

export type OrbitasOpts = { now: number; paused: boolean; language?: Language };

/** At most this many glyphs on a ring; past it the rest fold into one «+N» glyph. */
export const RING_CAP = 6;
/** Slots at «Tú»; past them the dock shows a count. */
export const DOCK_SLOTS = 3;
/** Room between two glyphs on a ring beyond their own radii, so their names fit under them. */
export const GAP = 36;
const SIZE_MIN = 28;
const SIZE_MAX = 60;
const DAY = 86_400_000;
/** The idea stops in order, as `Hilo.idea` counts them. */
const IDEA_STAGES = ["buzon", "entendido", "investigacion", "diseno", "plan", "lista"] as const;

// ---- where a thing stands

/** Steps (src/api/etapa.ts) by how far along the inner ring they stand. */
const ETAPA_NOW: Record<string, number> = { lista: 0.1, construyendo: 0.3, devuelto: 0.3, en_qa: 0.55, en_revision: 0.65, te_toca: 0.8, integrado: 0.9, publicado: 0.95, hecho: 0.95 };
const QUIET: ReadonlySet<string> = new Set(["despues", "pospuesto", "en_espera", "bloqueado", "sin_dueno"]);
const TONO_OF: Record<Cosa["grupo"], TramoTono> = { toca: "toca", mueve: "vivo", fila: "fila", quieto: "quieto" };

/** The step that puts the thing in its group, else its first step still open (PLA-I81's rule, kept). */
function stepNow(c: Cosa) {
  const tono = TONO_OF[c.grupo];
  return c.hilo.tramos.find((x) => x.tono === tono) ?? c.hilo.tramos.find((x) => x.tono !== "hecho") ?? null;
}

/** The ring a thing is on. */
export function ringOf(c: Cosa): Ring {
  const lever = c.palanca?.kind;
  if (c.tipo === "publicar" || lever === "cerrar" || lever === "entregar" || lever === "entregas") return "now";
  if (c.hilo.tramos.length === 0) {
    if (c.tipo === "pedido" || c.tipo === "idea") return c.hilo.at === "lista" || c.hilo.at === "valvula" || lever === "construir" ? "next" : "idea";
    // An initiative with no steps yet waits for its plan; a decision or a teammate to start stands where the work is.
    return c.tipo === "iniciativa" ? "next" : "now";
  }
  const t = stepNow(c);
  if (!t) return "now"; // every step landed: it waits to be published or closed
  if (QUIET.has(t.etapa)) return "next";
  // A step that is ready but nobody took it yet waits its turn.
  if (t.etapa === "lista" && c.grupo !== "mueve") return "next";
  return "now";
}

/** The glyph's edge: its steps, or for an idea with none the idea stops it went through. */
export function pasosOf(c: Cosa, language: Language = getLanguage()): Paso[] {
  if (c.hilo.tramos.length) {
    const cur = stepNow(c);
    return c.hilo.tramos.map((t) => ({ title: t.title, s: t.tono === "hecho" ? "done" : t === cur ? "now" : "next" }));
  }
  if (c.tipo === "pedido" || c.tipo === "idea") {
    const at = c.hilo.idea ?? 0;
    return IDEA_STAGES.slice(1).map((p, i) => ({ title: paradaName(p, language), s: i + 1 < at ? "done" : i + 1 === at || (at === 0 && i === 0) ? "now" : "next" }));
  }
  return [{ title: c.title, s: "now" }];
}

const isNew = (c: Cosa) => c.tipo === "pedido" && (c.hilo.idea ?? 0) === 0 && c.grupo !== "quieto";

export function estadoOf(c: Cosa, ring: Ring): Estado {
  if (c.grupo === "toca") return "owner";
  if (isNew(c)) return "new";
  if (c.grupo === "mueve") return "moving";
  // An idea nobody works waits calmly on the outer ring; red is for work that should move and does not.
  if (ring === "idea") return "idea";
  if (c.grupo !== "quieto") return "queued";
  // Parked on purpose (later, postponed) waits its turn in grey; red is for a block, a missing owner or a hold.
  const t = stepNow(c);
  return t && (t.etapa === "despues" || t.etapa === "pospuesto") ? "queued" : "stopped";
}

export function formaOf(c: Cosa): Forma {
  if (isNew(c)) return "new";
  if (c.tipo === "pedido" || c.tipo === "idea") return "idea";
  if (c.tipo === "iniciativa" || c.tipo === "publicar") return "initiative";
  return "step";
}

/** How far inside its ring a thing stands, 0 to 1. */
export function progressOf(c: Cosa, ring: Ring, pasos: Paso[]): number {
  if (ring === "idea") return Math.min(0.95, Math.max(0.05, ((c.hilo.idea ?? 0) + 0.5) / 5));
  if (ring === "next") {
    if (c.hilo.tramos.length === 0) return c.hilo.at === "valvula" ? 0.85 : 0.6;
    const done = pasos.filter((p) => p.s === "done").length;
    return Math.min(0.9, 0.08 + (done / pasos.length) * 0.8);
  }
  const t = stepNow(c);
  if (!t) return 0.95;
  const done = pasos.filter((p) => p.s === "done").length;
  const byStep = (done + 0.5) / Math.max(1, pasos.length);
  return Math.min(0.95, Math.max(ETAPA_NOW[t.etapa] ?? 0.3, byStep * 0.9));
}

export const sizeOf = (steps: number): number => Math.max(SIZE_MIN, Math.min(SIZE_MAX, 24 + steps * 5));

const newest = (c: Cosa): string | null => [c.since, ...c.hilo.tramos.map((t) => t.since ?? null)].filter((x): x is string => !!x).sort().pop() ?? null;

/** Comet tail by how recently it moved: under an hour long, under six medium, under a day short. */
export function trailOf(movedAt: string | null, now: number): number {
  if (!movedAt) return 0;
  const ms = now - new Date(movedAt).getTime();
  if (ms < 0 || ms >= DAY) return 0;
  return ms < 3_600_000 ? 60 : ms < 6 * 3_600_000 ? 40 : 24;
}

// ---- placing them

/** The arc distance two glyphs need between their centres. */
export const needOf = (a: number, b: number): number => (a + b) / 2 + GAP;

/** Spread the glyphs of one ring so no two stand closer than they need, moving each as little as possible. Angles in
 *  degrees; the order around the ring is kept. When the ring is too small for all of them, they are spaced evenly. */
export function spread(items: { angle: number; size: number }[], r: number): void {
  const n = items.length;
  if (n < 2) return;
  const circ = 2 * Math.PI * r;
  const need = (i: number, j: number) => (needOf(items[i]!.size, items[j]!.size) / circ) * 360;
  const total = items.reduce((s, _, i) => s + need(i, (i + 1) % n), 0);
  items.sort((a, b) => a.angle - b.angle);
  if (total >= 360) {
    const start = items[0]!.angle;
    items.forEach((it, i) => (it.angle = (start + (i * 360) / n) % 360));
    return;
  }
  for (let pass = 0; pass < 200; pass++) {
    let moved = false;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = items[i]!.angle;
      let b = items[j]!.angle;
      if (j === 0) b += 360;
      const gap = b - a;
      const want = need(i, j);
      if (gap < want - 0.01) {
        const push = (want - gap) / 2;
        items[i]!.angle = (a - push + 360) % 360;
        items[j]!.angle = (items[j]!.angle + push) % 360;
        moved = true;
      }
    }
    if (!moved) break;
    items.sort((a, b) => a.angle - b.angle);
  }
}

/** Which things of a crowded ring keep their own glyph: moving first, then stopped, queued, ideas; newest first. */
const KEEP: Record<Estado, number> = { owner: 0, moving: 1, new: 2, stopped: 3, queued: 4, idea: 5 };

export function orbitasOf(cosas: Cosas, { now, paused, language = getLanguage() }: OrbitasOpts): Orbitas {
  const all = cosas.grupos.flatMap((g) => g.cosas);
  const used = new Map<string, number>();
  const puntos: Punto[] = all.map((c) => {
    const ring = ringOf(c);
    const pasos = pasosOf(c, language);
    const estado = estadoOf(c, ring);
    const movedAt = newest(c);
    const n = used.get(c.key) ?? 0;
    used.set(c.key, n + 1);
    return {
      id: n ? `${c.key}#${n}` : c.key,
      title: c.title,
      cosa: c,
      ring,
      angle: progressOf(c, ring, pasos) * 360,
      size: sizeOf(c.hilo.tramos.length || (ring === "idea" ? 1 : pasos.length)),
      forma: formaOf(c),
      estado,
      pasos,
      done: pasos.filter((p) => p.s === "done").length,
      total: pasos.length,
      movedAt,
      trail: paused || estado === "idea" || estado === "queued" ? 0 : trailOf(movedAt, now),
      stoppedDays: estado === "stopped" && c.since ? Math.max(0, Math.floor((now - new Date(c.since).getTime()) / DAY)) : null,
      slot: null,
      folded: null,
    };
  });

  const toca = all.filter((c) => c.grupo === "toca");
  const owner = puntos.filter((p) => p.estado === "owner");
  owner.forEach((p, i) => (p.slot = i < DOCK_SLOTS ? i : null));
  const dock = owner.filter((p) => p.slot !== null);
  const orbit: Punto[] = [];
  for (const ring of RINGS) {
    let on = puntos.filter((p) => p.ring === ring && p.estado !== "owner");
    if (on.length > RING_CAP) {
      const ranked = [...on].sort((a, b) => KEEP[a.estado] - KEEP[b.estado] || (b.movedAt ?? "").localeCompare(a.movedAt ?? ""));
      const keep = new Set(ranked.slice(0, RING_CAP - 1));
      const folded = on.filter((p) => !keep.has(p));
      on = on.filter((p) => keep.has(p));
      on.push({
        id: `+${ring}`,
        title: `+${folded.length}`,
        cosa: null,
        ring,
        angle: 345,
        size: SIZE_MIN + 2,
        forma: "idea",
        estado: ring === "idea" ? "idea" : "queued",
        pasos: [],
        done: 0,
        total: folded.length,
        movedAt: null,
        trail: 0,
        stoppedDays: null,
        slot: null,
        folded: folded.map((p) => p.cosa!),
      });
    }
    spread(on, RADIUS[ring]);
    orbit.push(...on);
  }

  const moving = puntos.filter((p) => p.estado === "moving").length;
  const stopped = puntos.filter((p) => p.estado === "stopped").length;
  const counts = {
    moving,
    owner: owner.length,
    stopped,
    queued: puntos.filter((p) => p.estado === "queued").length,
    ideas: puntos.filter((p) => p.estado === "idea" || p.estado === "new").length,
    total: cosas.abiertas,
  };
  const frase: Frase = { main: all.length === 0 ? "empty" : paused ? "paused" : moving > 0 ? "moving" : "still", moving, owner: owner.length, stopped };
  const first = owner[0]?.id ?? puntos.find((p) => p.estado === "moving")?.id ?? orbit[0]?.id ?? null;
  return { puntos: orbit, dock, dockMore: owner.length - dock.length, toca, counts, frase, core: paused ? 0 : moving, salieron: salieronOf(cosas.hecho, now), first, byId: new Map([...puntos, ...orbit].map((p) => [p.id, p])) };
}

/** What went out: the count, how many a week over the last eight (oldest first), and the last two. Loose steps have
 *  only the newest's title, so they count in the total and in the last two, not in the weeks. */
export function salieronOf(hecho: Cosas["hecho"], now: number): Orbitas["salieron"] {
  const weeks = Array.from({ length: 8 }, () => 0);
  for (const h of hecho.iniciativas) {
    if (!h.done_at) continue;
    const ago = Math.floor((now - new Date(h.done_at).getTime()) / (7 * DAY));
    if (ago >= 0 && ago < 8) weeks[7 - ago]!++;
  }
  const sorted = [...hecho.iniciativas].sort((a: Hecha, b: Hecha) => (b.done_at ?? "").localeCompare(a.done_at ?? ""));
  const last = sorted.slice(0, 2).map((h) => ({ title: h.title, at: h.done_at }));
  if (last.length < 2 && hecho.ultimo_suelto) last.push({ title: hecho.ultimo_suelto, at: null });
  return { count: hecho.iniciativas.length + hecho.sueltos, weeks, last };
}

// ---- geometry for the drawing

/** A point at `r` and `angle` (degrees clockwise from 12 o'clock) around (cx, cy). */
export const polar = (cx: number, cy: number, r: number, angle: number): readonly [number, number] => [cx + r * Math.sin((angle * Math.PI) / 180), cy - r * Math.cos((angle * Math.PI) / 180)];

const f = (n: number) => Math.round(n * 10) / 10;

/** An SVG arc from a0 to a1 (degrees, clockwise) on a circle of radius r. */
export function arcPath(cx: number, cy: number, r: number, a0: number, a1: number): string {
  if (a1 - a0 >= 359.99) return circlePath(cx, cy, r);
  const [x0, y0] = polar(cx, cy, r, a0);
  const [x1, y1] = polar(cx, cy, r, a1);
  return `M${f(x0)} ${f(y0)} A${f(r)} ${f(r)} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${f(x1)} ${f(y1)}`;
}

export const circlePath = (cx: number, cy: number, r: number): string => `M${f(cx - r)} ${f(cy)} a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0 a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0`;

/** A glyph's edge split into its steps: the arcs of the done steps, the current one and the rest (style A). */
export function edgeOf(pasos: Paso[], size: number, stroke: number): Record<PasoState, string> {
  const c = size / 2;
  const r = c - stroke / 2 - 1;
  const out: Record<PasoState, string> = { done: "", now: "", next: "" };
  const n = pasos.length;
  if (n === 0) return out;
  if (n === 1) {
    out[pasos[0]!.s] = circlePath(c, c, r);
    return out;
  }
  const gap = n > 6 ? 7 : 12;
  const span = 360 / n;
  pasos.forEach((p, i) => {
    out[p.s] += (out[p.s] ? " " : "") + arcPath(c, c, r, i * span + gap / 2, (i + 1) * span - gap / 2);
  });
  return out;
}

/** The shape at a glyph's centre. */
export function corePath(forma: Forma, size: number): string {
  const c = size / 2;
  const k = size * 0.19;
  if (forma === "step") return `M${f(c)} ${f(c - k * 1.15)} L${f(c + k * 1.15)} ${f(c)} L${f(c)} ${f(c + k * 1.15)} L${f(c - k * 1.15)} ${f(c)} Z`;
  if (forma === "new") {
    const q = k * 1.5;
    return `M${f(c)} ${f(c - q)} Q${f(c)} ${f(c)} ${f(c + q)} ${f(c)} Q${f(c)} ${f(c)} ${f(c)} ${f(c + q)} Q${f(c)} ${f(c)} ${f(c - q)} ${f(c)} Q${f(c)} ${f(c)} ${f(c)} ${f(c - q)} Z`;
  }
  return circlePath(c, c, forma === "idea" ? k * 0.8 : k);
}
