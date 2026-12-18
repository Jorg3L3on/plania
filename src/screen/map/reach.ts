// PLA-I110-5: the screens a set of files reaches, from the project's current app map: every screen whose files (its
// page, layouts and everything they import, PLA-I110-2) hold one of them. The GIN index on app_map_screens.files
// answers it (files && $1). The agents' app_map tool and a step's finish read it; the Mapa door never paints it.
import { and, asc, eq, sql } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { appMapScreens, appMaps } from "../../db/schema.js";

export type ReachedScreen = {
  /** The screen's address, as the app declares it (/listas/[id]). */
  route: string;
  /** The key of the part it is in. */
  part: string;
  /** The file that declares it. */
  file: string;
  /** Which of the given files this screen carries. */
  files: string[];
};

/** Repo-relative, as the map stores them: no leading "./" or "/". */
const norm = (f: string): string => f.trim().replace(/^\.?\/+/, "");

/**
 * The screens of the project's current map that carry any of these repo-relative files, by route. Empty when no file
 * reaches a screen, and when the map was never read (or the app has no screens).
 */
export async function screensReached(db: Db, projectId: string, files: string[]): Promise<ReachedScreen[]> {
  const want = [...new Set(files.map(norm).filter(Boolean))];
  if (!want.length) return [];
  const rows = await db
    .select({ route: appMapScreens.route, part: appMapScreens.partKey, file: appMapScreens.file, files: appMapScreens.files })
    .from(appMapScreens)
    .innerJoin(appMaps, eq(appMaps.id, appMapScreens.mapId))
    .where(and(eq(appMaps.projectId, projectId), sql`${appMapScreens.files} && ${sql.param(want)}::text[]`))
    .orderBy(asc(appMapScreens.route));
  const wanted = new Set(want);
  return rows.map((r) => ({ route: r.route, part: r.part, file: r.file, files: r.files.filter((f) => wanted.has(f)) }));
}
