// PLA-I81 (PLA-IDEA40): the project's Panel draws the project as a closed circuit, read clockwise: think on top
// (Buzón … Lista), build on the right (Antes de construir, Construcción), deliver on the bottom (Pruebas, Tu visto
// bueno, Integración, Publicar, Producción), done on the left (Hecho) and back to the owner. This file is the circuit's
// geometry and its rules, pure, so the tests call it without a browser. The things on it come from lib/cosas.ts, the
// same read the list (Todo) uses, so the two can never disagree.

export const STOPS = ["buzon", "entender", "investigar", "disenar", "planear", "lista", "valvula", "obra", "pruebas", "visto", "integracion", "publicar", "produccion", "hecho"] as const;
export type Stop = (typeof STOPS)[number];
/** The stops a lane passes through: each initiative under construction runs on its own lane from Construcción to
 *  Integración (one copy of the project per initiative). */
export const LANE_STOPS = ["obra", "pruebas", "visto"] as const;
export type LaneStop = (typeof LANE_STOPS)[number];
export const MAX_LANES = 3;

// ---- geometry

export type Pt = readonly [number, number];
/** A path as points with the length walked at each one. */
export type Route = { p: Pt[]; cum: number[] };

/** Fixed measures, in px (the accepted canvas, 1000×524 at a 1440 px window). */
export const GEO = {
  /** The loop's left and right edges, from the box's sides. */
  side: 24,
  /** The top line: the stop names sit above it. */
  top: 58,
  /** Room under the bottom line for the stop names and their state. */
  foot: 100,
  radius: 48,
  /** Lane spacing, inward from the main line. */
  lane: 13,
  /** Tokens in line behind a stop. */
  gap: 13,
  /** How many tokens a stop draws before it shows a count instead. */
  cap: 6,
} as const;

const TOP_X = { buzon: 0.15, entender: 0.29, investigar: 0.43, disenar: 0.57, planear: 0.71, lista: 0.85 } as const;
const BOTTOM_X = { pruebas: 0.85, visto: 0.69, integracion: 0.53, publicar: 0.37, produccion: 0.21 } as const;

const quad = (a: Pt, c: Pt, b: Pt, n = 10): Pt[] => {
  const out: Pt[] = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
  }
  return out;
};
const cubic = (a: Pt, c: Pt, e: Pt, b: Pt, n = 12): Pt[] => {
  const out: Pt[] = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push([u * u * u * a[0] + 3 * u * u * t * c[0] + 3 * u * t * t * e[0] + t * t * t * b[0], u * u * u * a[1] + 3 * u * u * t * c[1] + 3 * u * t * t * e[1] + t * t * t * b[1]]);
  }
  return out;
};
const routeOf = (p: Pt[]): Route => {
  const cum = [0];
  for (let i = 1; i < p.length; i++) cum.push(cum[i - 1]! + Math.hypot(p[i]![0] - p[i - 1]![0], p[i]![1] - p[i - 1]![1]));
  return { p, cum };
};

/** How far along a route the point nearest to (x, y) is. */
export function along(r: Route, x: number, y: number): number {
  let best = Infinity;
  let s = 0;
  for (let i = 1; i < r.p.length; i++) {
    const a = r.p[i - 1]!;
    const b = r.p[i]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len)) : 0;
    const d = Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y);
    if (d < best) {
      best = d;
      s = r.cum[i - 1]! + t * (r.cum[i]! - r.cum[i - 1]!);
    }
  }
  return s;
}

/** The point at distance s along a route (clamped to its ends). */
export function pointAt(r: Route, s: number): Pt {
  const end = r.cum[r.cum.length - 1]!;
  const d = Math.max(0, Math.min(end, s));
  let i = 1;
  while (i < r.cum.length - 1 && r.cum[i]! < d) i++;
  const a = r.p[i - 1]!;
  const b = r.p[i]!;
  const span = r.cum[i]! - r.cum[i - 1]! || 1;
  const f = Math.max(0, Math.min(1, (d - r.cum[i - 1]!) / span));
  return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])];
}

const n1 = (v: number) => Math.round(v * 10) / 10;

/** The stretch of a route between two distances, as an SVG path. */
export function stretch(r: Route, from: number, to: number): string {
  const a = Math.min(from, to);
  const b = Math.max(from, to);
  const pts: Pt[] = [pointAt(r, a)];
  for (let i = 0; i < r.p.length; i++) if (r.cum[i]! > a && r.cum[i]! < b) pts.push(r.p[i]!);
  pts.push(pointAt(r, b));
  return pts.map((p, i) => `${i ? "L" : "M"}${n1(p[0])} ${n1(p[1])}`).join("");
}

export type Geo = {
  w: number;
  h: number;
  /** The closed loop. */
  track: string;
  /** One path per lane drawn (0 to MAX_LANES), from the fork after «Antes de construir» to the merge at Integración. */
  lanes: string[];
  /** Where each stop sits on the main line. */
  at: Record<Stop, Pt>;
  /** The owner's mark, on the left side above Hecho. */
  tu: Pt;
  /** Where each lane crosses Construcción, Pruebas and Tu visto bueno. */
  laneAt: Record<LaneStop, Pt>[];
  /** The way a thing travels: route[0] the main line; route[k + 1] through lane k. Each from the Buzón's side to Hecho. */
  routes: Route[];
  /** The distance of every stop along each route. */
  stopS: Record<Stop, number>[];
  /** The loop's inner box, for what is written inside it. */
  inner: { left: number; right: number; top: number; bottom: number };
};

/** The circuit for a box of w × h px, with `lanes` lanes drawn. */
export function geoOf(w: number, h: number, lanes = 0): Geo {
  const n = Math.max(0, Math.min(MAX_LANES, Math.floor(lanes)));
  const x0 = GEO.side;
  const x1 = w - GEO.side;
  const y0 = GEO.top;
  const y1 = Math.max(y0 + 2 * GEO.radius + 40, h - GEO.foot);
  const r = GEO.radius;
  const mid = y1 - y0;
  const at = {} as Record<Stop, Pt>;
  for (const [k, f] of Object.entries(TOP_X)) at[k as Stop] = [n1(w * f), y0];
  for (const [k, f] of Object.entries(BOTTOM_X)) at[k as Stop] = [n1(w * f), y1];
  at.valvula = [x1, n1(y0 + Math.min(94, mid * 0.26))];
  at.obra = [x1, n1(y0 + mid * 0.5)];
  at.hecho = [x0, n1(y0 + mid * 0.72)];
  const tu: Pt = [x0, n1(y0 + mid * 0.25)];
  const track = `M${x0 + r} ${y0}H${x1 - r}Q${x1} ${y0} ${x1} ${y0 + r}V${y1 - r}Q${x1} ${y1} ${x1 - r} ${y1}H${x0 + r}Q${x0} ${y1} ${x0} ${y1 - r}V${y0 + r}Q${x0} ${y0} ${x0 + r} ${y0}Z`;

  // The fork sits a little under the valve; the merge just before Integración.
  const fork: Pt = [x1, n1(at.valvula[1] + 16)];
  const mx = at.integracion[0];
  const head: Pt[] = [[x0 + r, y0], [x1 - r, y0], ...quad([x1 - r, y0], [x1, y0], [x1, y0 + r])];
  const tail: Pt[] = [[x0 + r, y1], ...quad([x0 + r, y1], [x0, y1], [x0, y1 - r]), at.hecho];
  const main = routeOf([...head, [x1, y1 - r], ...quad([x1, y1 - r], [x1, y1], [x1 - r, y1]), ...tail]);
  const routes: Route[] = [main];
  const lanePaths: string[] = [];
  const laneAt: Record<LaneStop, Pt>[] = [];
  for (let k = 0; k < n; k++) {
    const off = GEO.lane * (k + 1);
    const lx = x1 - off;
    const ly = y1 - off;
    const start: Pt = [lx, n1(fork[1] + 28 + 2 * k)];
    const c1: Pt = [x1, n1(fork[1] + 14 + 4 * k)];
    const c2: Pt = [lx, n1(fork[1] + 14 - 4 * k)];
    const corner = Math.max(4, r - off);
    const straight: Pt = [n1(mx + 66 + 8 * k), ly];
    const join: Pt = [n1(mx + 22 - 4 * k), y1];
    const m1: Pt = [n1(mx + 46 + 4 * k), ly];
    const m2: Pt = [n1(mx + 42), y1];
    lanePaths.push(
      `M${fork[0]} ${fork[1]}C${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${start[0]} ${start[1]}V${n1(ly - corner)}Q${lx} ${ly} ${n1(lx - corner)} ${ly}H${straight[0]}C${m1[0]} ${m1[1]} ${m2[0]} ${m2[1]} ${join[0]} ${join[1]}`,
    );
    laneAt.push({ obra: [lx, at.obra[1]], pruebas: [at.pruebas[0], ly], visto: [at.visto[0], ly] });
    routes.push(
      routeOf([
        ...head,
        fork,
        ...cubic(fork, c1, c2, start),
        [lx, ly - corner],
        ...quad([lx, ly - corner], [lx, ly], [lx - corner, ly]),
        straight,
        ...cubic(straight, m1, m2, join),
        ...tail,
      ]),
    );
  }
  const stopS = routes.map((route, i) => {
    const s = {} as Record<Stop, number>;
    for (const k of STOPS) {
      const lane = i > 0 && (LANE_STOPS as readonly string[]).includes(k) ? laneAt[i - 1]![k as LaneStop] : at[k];
      s[k] = along(route, lane[0], lane[1]);
    }
    return s;
  });
  return { w, h, track, lanes: lanePaths, at, tu, laneAt, routes, stopS, inner: { left: x0, right: x1, top: y0, bottom: y1 } };
}
