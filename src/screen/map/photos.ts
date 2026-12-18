// PLA-I110-3: each screen's latest photo for the Mapa door. Plania's stills (capture_stills) are taken by page path, not
// by screen: a still belongs to a screen when its path (or the URL it ended on) matches the screen's route, a value in
// the route ([id], :id, [...rest]) matching any word. The newest good desktop still of the test copy wins; a delivery's
// before/after pair and a builder's own look are left out (side is null for the plain ones).
import { sql } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { imageUrl } from "../../captures/store.js";
import type { MapaPhoto } from "../../../ui/src/lib/mapa.js";

/** The route as a pattern of whole paths: «/producto/[id]» matches «/producto/42», never «/producto». */
export function routePattern(route: string): RegExp {
  const parts = route
    .split("/")
    .filter(Boolean)
    .filter((s) => !/^\(.*\)$/.test(s)) // route groups add no word to the path
    .map((s) => (/^\[\[?\.\.\..*\]\]?$/.test(s) || s === "*" ? ".+" : /^\[.*\]$/.test(s) || s.startsWith(":") ? "[^/]+" : s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  return new RegExp(`^/${parts.join("/")}/?$`);
}

const pathOf = (p: string | null): string | null => {
  if (!p) return null;
  try {
    return new URL(p, "http://x").pathname;
  } catch {
    return null;
  }
};

/** By route, the newest good desktop still whose path matches it; a route with no still is absent. */
export async function mapPhotos(db: Db, projectId: string, slug: string, routes: string[]): Promise<Record<string, MapaPhoto>> {
  if (!routes.length) return {};
  const rows = await db.execute<{ id: string; path: string; url: string | null; taken_at: Date | string }>(sql`
    select distinct on (path) id, path, url, taken_at from capture_stills
    where project_id = ${projectId} and status = 'ok' and viewport = 'desktop' and side is null and not dirty
    order by path, taken_at desc`);
  // Fixed routes first, so «/producto/nuevo» takes its own still before «/producto/[id]» does.
  const pats = routes.map((r) => ({ r, re: routePattern(r), fixed: !/[[:*]/.test(r) }));
  const out: Record<string, MapaPhoto> = {};
  for (const row of rows.rows) {
    const at = new Date(row.taken_at).toISOString();
    for (const p of [pathOf(row.path), pathOf(row.url)]) {
      if (!p) continue;
      const m = pats.find((x) => x.fixed && x.re.test(p)) ?? pats.find((x) => x.re.test(p));
      if (!m) continue;
      if (!out[m.r] || out[m.r]!.takenAt < at) out[m.r] = { url: imageUrl(slug, row.id), takenAt: at };
      break;
    }
  }
  return out;
}
