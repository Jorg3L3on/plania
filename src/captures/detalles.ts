// PLA-I125-6: how one photo was taken, for whoever programs («Detalles», canvas «Fotos V2», board 19), and the camera's
// own page in Ajustes (board 18): what it could not photograph, each with its reason and its owner, and the last
// rehearsal of Plania's camera. Read only; the screen says it in words (ui/src/lib/camara.ts).
//   detallesDe(db, slug, id)   one photo; null when it is not of this project
//   camaraDe(db, slug)         the project's camera; null when the project is unknown
import { desc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { captureRooms, projects, tasks } from "../db/schema.js";
import { lastRehearsal } from "../jobs/ensayo.js";
import { ownerOf, type FailureOwner, type FailureReason } from "./reasons.js";
import { startedFrom } from "./room-data.js";
import { lastShots, stillsById } from "./store.js";
import { sameCommit } from "./version.js";

export type Detalles = {
  id: string;
  page: string;
  path: string;
  taken_at: string;
  commit: string | null;
  /** The commit was read from the folder the app ran in, made for that commit alone. */
  confirmed: boolean;
  /** Taken with changes nobody had delivered yet, or handed in by whoever builds: proof of no version. */
  dirty: boolean;
  given: boolean;
  state: string | null;
  /** undefined: the photo is from before this was kept; null: signed out. */
  account?: string | null;
  /** The fingerprint of the data it was taken on; null: not one of its own. */
  data: string | null;
  size: { viewport: string; width: number | null; height: number | null; whole: boolean | null; full: number | null };
  error: string | null;
  reason: FailureReason | null;
  owner: FailureOwner | null;
  page_errors: string[];
  failed_requests: { url: string; status: number | null; error: string | null }[];
  bars: number | null;
  timings: { what: "room" | "sign_in" | "open" | "ready" | "photo"; ms: number }[];
  /** Takes the same photo again, on a clean copy of the same version. null: a photo that cannot be taken again. */
  command: string | null;
};

export async function detallesDe(db: Db, slug: string, id: string): Promise<Detalles | null> {
  const [r] = await stillsById(db, [id]);
  const [p] = await db.select({ id: projects.id }).from(projects).where(eq(projects.slug, slug)).limit(1);
  if (!r || !p || r.projectId !== p.id) return null;
  const [room] = r.roomId ? await db.select().from(captureRooms).where(eq(captureRooms.id, r.roomId)).limit(1) : [];
  const proof = r.proof;
  const t = proof?.timings;
  return {
    id: r.id,
    page: r.pageLabel,
    path: r.path,
    taken_at: r.takenAt.toISOString(),
    commit: r.commit,
    confirmed: !!room && sameCommit(room.commit, r.commit),
    dirty: r.dirty,
    given: !!proof?.given,
    state: proof?.state ?? null,
    ...(proof?.account !== undefined ? { account: proof.account } : {}),
    data: startedFrom(room?.data),
    size: { viewport: r.viewport, width: r.width, height: r.height, whole: proof?.whole ?? null, full: proof?.full_height ?? null },
    error: r.error,
    reason: r.reason,
    owner: r.reason ? ownerOf(r.reason) : null,
    page_errors: proof?.console_errors ?? [],
    failed_requests: proof?.failed_requests ?? [],
    bars: proof?.bars ?? null,
    timings: (
      [
        ["room", room?.timings.total],
        ["sign_in", t?.sign_in],
        ["open", t?.open],
        ["ready", t?.ready],
        ["photo", t?.photo],
      ] as const
    ).flatMap(([what, ms]) => (typeof ms === "number" ? [{ what, ms }] : [])),
    command: r.commit && !r.dirty && !proof?.given ? `pnpm capture ${slug} --still ${r.id}` : null,
  };
}

/** One screen the camera could not photograph the last time it tried. reason null: from before reasons were kept. */
export type SinFoto = { page: string; path: string; viewports: string[]; reason: FailureReason | null; owner: FailureOwner | null; at: string };
export type CamaraRead = {
  /** Project has settings to start its app; without them there is no camera to speak of. */
  settings: boolean;
  /** The last time it photographed, or tried to. */
  at: string | null;
  /** Screens and sizes whose last photo came out. */
  ok: number;
  /** Milliseconds between the first and last photo of the last pass. */
  took: number | null;
  failed: SinFoto[];
  /** The last copy of an initiative that did not even start: none of its screens was tried. */
  rooms: { initiative: string; reason: FailureReason; owner: FailureOwner; at: string }[];
  rehearsal: { at: string; ok: boolean; total: number; passed: number; error: boolean; failed: { name: string; owner: FailureOwner | null }[] } | null;
};

export async function camaraDe(db: Db, slug: string): Promise<CamaraRead | null> {
  const [p] = await db.select().from(projects).where(eq(projects.slug, slug)).limit(1);
  if (!p) return null;
  const shots = await lastShots(db, p.id);
  const failed = new Map<string, SinFoto>();
  for (const s of shots) {
    if (s.status === "ok") continue;
    const k = `${s.page_key}\n${s.path}\n${s.reason ?? ""}`;
    const had = failed.get(k);
    if (had) had.viewports.push(s.viewport);
    else failed.set(k, { page: s.page_label, path: s.path, viewports: [s.viewport], reason: s.reason, owner: s.reason ? ownerOf(s.reason) : null, at: new Date(s.taken_at).toISOString() });
  }
  // The newest copy of each initiative: one that failed was never reached by the camera.
  const rooms = await db
    .selectDistinctOn([captureRooms.taskId], { task: captureRooms.taskId, state: captureRooms.state, reason: captureRooms.reason, at: captureRooms.createdAt })
    .from(captureRooms)
    .where(eq(captureRooms.projectId, p.id))
    .orderBy(captureRooms.taskId, desc(captureRooms.createdAt));
  const down = rooms.filter((r) => r.state === "failed" && r.reason);
  const titles = new Map((down.length ? await db.select({ id: tasks.id, title: tasks.title }).from(tasks).where(inArray(tasks.id, down.map((r) => r.task))) : []).map((t) => [t.id, t.title]));
  const night = await lastRehearsal(db);
  const newest = shots.reduce<(typeof shots)[number] | null>((a, s) => (!a || new Date(s.taken_at) > new Date(a.taken_at) ? s : a), null);
  return {
    settings: !!p.settings.capture,
    at: newest ? new Date(newest.taken_at).toISOString() : null,
    ok: shots.filter((s) => s.status === "ok").length,
    took: newest?.took ?? null,
    failed: [...failed.values()].sort((a, b) => b.at.localeCompare(a.at)),
    rooms: down.map((r) => ({ initiative: titles.get(r.task) ?? "", reason: r.reason!, owner: ownerOf(r.reason!), at: r.at.toISOString() })).sort((a, b) => b.at.localeCompare(a.at)),
    rehearsal: night
      ? {
          at: night.at,
          ok: night.ok,
          total: night.cases.length,
          passed: night.cases.filter((c) => c.ok).length,
          error: !!night.error,
          failed: night.cases.filter((c) => !c.ok).map((c) => ({ name: c.name, owner: c.reason ? ownerOf(c.reason as FailureReason) : null })),
        }
      : null,
  };
}
