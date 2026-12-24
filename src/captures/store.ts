// PLA-I46-6: the capture store. Plania's evidence attachments are links only (results.attachments), so stills
// get the smallest local store that fits: PNG files under PLANIA_CAPTURES_DIR (default ~/plania-captures),
// one folder per project, each file named by its sha256 (the same image twice is one file); the rows in
// capture_stills say what each one is (page, viewport, commit, branch, ticket, time). Never in an app repo.
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { and, desc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import type { Q } from "../mcp/tx.js";
import type { FailureReason } from "./reasons.js";
import { initiativeHeadSeen, stepHeadSeen } from "./version.js";
import { captureStills, projects, tasks, type Actor, type CaptureStill, type StillProof } from "../db/schema.js";
import { VIEWPORT_NAMES, VIEWPORTS, type CaptureSettings, type ViewportName } from "./settings.js";

// Untied stills (no ticket) kept per page and viewport; stills tied to a ticket stay as its evidence.
export const KEEP_UNTIED = 5;
// Error rows older than this go; the latest error of a page and viewport always stays.
const ERROR_DAYS = 30;
const FILE = /^[0-9a-f]{64}\.png$/;

export function capturesDir(): string {
  return process.env.PLANIA_CAPTURES_DIR || path.join(homedir(), "plania-captures");
}

function projectDir(slug: string): string {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Error(`bad project slug ${slug}`);
  return path.join(capturesDir(), slug);
}

// Writes the PNG once (content-addressed) and returns its file name.
export function putFile(slug: string, png: Buffer): string {
  const name = `${createHash("sha256").update(png).digest("hex")}.png`;
  const dir = projectDir(slug);
  mkdirSync(dir, { recursive: true });
  const target = path.join(dir, name);
  if (!existsSync(target)) {
    const tmp = path.join(dir, `.${name}.${randomUUID()}.tmp`);
    writeFileSync(tmp, png);
    renameSync(tmp, target);
  }
  return name;
}

export function readFile(slug: string, file: string): Buffer | null {
  if (!FILE.test(file)) return null;
  const p = path.join(projectDir(slug), file);
  return existsSync(p) ? readFileSync(p) : null;
}

export type StillInput = {
  projectId: string;
  taskId: string | null;
  runId: string;
  pageKey: string;
  pageLabel: string;
  path: string;
  viewport: string; // desktop | phone | a name from settings.capture.viewports (PLA-I105-1)
  width: number;
  height: number | null;
  // PLA-I125-1: a new still always names its commit; recordStill refuses one that does not. The type stays open because
  // a capture reads it from the checkout, where git may not answer.
  commit: string | null;
  branch: string | null;
  roomId?: string | null; // PLA-I125-1: the room it was taken in
  actor: Actor;
  side?: "mira" | null; // PLA-I105-1: mira, a builder's look (PLA-I109-4: no before/after pairs any more)
  missing?: boolean;
  dirty?: boolean; // PLA-I105-1
  reason?: FailureReason | null; // PLA-I125-1: why it failed; never kept on a good still
  proof?: StillProof | null; // PLA-I125-1: what the camera saw
} & ({ ok: true; png: Buffer; url: string | null; part?: { x: number; y: number; w: number; h: number } | null } | { ok: false; error: string; url: string | null });

/** PLA-I125-1: a photo of an unknown version can never be proof of anything, so it is not kept. */
export class StillWithoutCommit extends Error {
  constructor(page: string) {
    super(`a still of ${page} names no commit: the checkout it was taken in has none that git can read`);
  }
}

const PROOF_MAX = 20;
/** The camera's record as it is kept: bounded, and no address with its query, which may carry a session or a key. */
const keptProof = (p: StillProof): StillProof => {
  const bare = (u: string) => u.replace(/[?#].*$/s, "").slice(0, 500);
  return {
    url: bare(p.url),
    http_status: p.http_status,
    console_errors: p.console_errors.slice(0, PROOF_MAX).map((e) => e.slice(0, 500)),
    failed_requests: p.failed_requests.slice(0, PROOF_MAX).map((r) => ({ url: bare(r.url), status: r.status, error: r.error?.slice(0, 300) ?? null })),
    // PLA-I125-6: what «Detalles» says of it, when the camera said it.
    ...(p.account !== undefined ? { account: p.account?.slice(0, 200) ?? null } : {}),
    ...(p.state !== undefined ? { state: p.state?.slice(0, 200) ?? null } : {}),
    ...(p.whole !== undefined ? { whole: p.whole } : {}),
    ...(p.full_height !== undefined ? { full_height: p.full_height } : {}),
    ...(p.bars !== undefined ? { bars: p.bars } : {}),
    ...(p.timings ? { timings: p.timings } : {}),
    ...(p.given ? { given: true as const } : {}),
  };
};

export async function recordStill(db: Db, slug: string, s: StillInput): Promise<CaptureStill> {
  const commit = s.commit?.trim() || null;
  if (!commit) throw new StillWithoutCommit(s.path);
  const file = s.ok ? putFile(slug, s.png) : null;
  const [row] = await db
    .insert(captureStills)
    .values({
      projectId: s.projectId,
      taskId: s.taskId,
      runId: s.runId,
      pageKey: s.pageKey,
      pageLabel: s.pageLabel,
      path: s.path,
      viewport: s.viewport,
      width: s.width,
      height: s.height,
      status: s.ok ? "ok" : "error",
      error: s.ok ? null : s.error.slice(0, 2000),
      file,
      bytes: s.ok ? s.png.length : null,
      url: s.url,
      commit,
      branch: s.branch,
      roomId: s.roomId ?? null,
      actor: s.actor,
      side: s.side ?? null,
      missing: Boolean(s.missing),
      dirty: Boolean(s.dirty),
      part: s.ok ? (s.part ?? null) : null,
      reason: s.ok ? null : (s.reason ?? null),
      proof: s.proof ? keptProof(s.proof) : null,
    })
    .returning();
  return row!;
}

// Drops old untied stills and old errors, then the files no row points at.
export async function prune(db: Db, projectId: string, slug: string): Promise<{ rows: number; files: number }> {
  const gone = await db.execute<{ id: string }>(sql`
    delete from capture_stills c using (
      select id,
        row_number() over (partition by page_key, viewport, status order by taken_at desc) as n,
        status, task_id, taken_at
      from capture_stills where project_id = ${projectId}
    ) r
    where c.id = r.id and (
      (r.status = 'ok' and r.task_id is null and r.n > ${KEEP_UNTIED})
      or (r.status = 'error' and r.n > 1 and r.taken_at < now() - make_interval(days => ${ERROR_DAYS}))
    )
    returning c.id`);
  const kept = new Set(
    (await db.selectDistinct({ file: captureStills.file }).from(captureStills).where(eq(captureStills.projectId, projectId))).map((r) => r.file),
  );
  let files = 0;
  const dir = projectDir(slug);
  if (existsSync(dir)) {
    for (const f of readdirSync(dir)) {
      if (FILE.test(f) && !kept.has(f)) {
        rmSync(path.join(dir, f), { force: true });
        files++;
      }
    }
  }
  return { rows: gone.rows.length, files };
}

// ---- The API read (GET /api/projects/:slug/captures)

export type Still = {
  id: string;
  image_url: string; // the PNG, behind the screen session
  width: number;
  height: number | null;
  url: string | null;
  commit: string | null;
  branch: string | null;
  task_key: string | null;
  taken_at: string;
};
export type StillError = { message: string; commit: string | null; task_key: string | null; taken_at: string };
export type Shot = { still: Still | null; error: StillError | null };
export type CapturePageRead = { key: string; label: string; path: string; session: boolean } & Record<ViewportName, Shot>;
export type CapturesRead = {
  project: string;
  configured: boolean;
  start: { command: string; port: number; url: string } | null;
  viewports: Record<ViewportName, { width: number; height: number }>;
  pages: CapturePageRead[];
  // The newest good still of any page, and when the last run (good or not) happened.
  last_ok_at: string | null;
  last_run_at: string | null;
};

const iso = (d: Date) => d.toISOString();

export function imageUrl(slug: string, id: string): string {
  return `/api/projects/${slug}/captures/${id}.png`;
}

// For each page and viewport: the newest good still, and the newest error if it is newer than that still.
// The project's own are of the test copy: a room's photo is of an initiative nobody has accepted yet. task_key narrows it to
// one ticket's stills of what it delivered, and what failed since with no commit known; while nothing says what it
// delivered, to its newest ones, which name their commit (PLA-I125-7).
export async function latestStills(db: Db, slug: string, opts: { taskKey?: string } = {}): Promise<CapturesRead | null> {
  const [p] = await db.select().from(projects).where(eq(projects.slug, slug));
  if (!p) return null;
  const settings: CaptureSettings | undefined = p.settings.capture;
  let taskId: string | undefined;
  let head: string | null = null;
  let since = new Date(0);
  if (opts.taskKey) {
    const [t] = await db.select({ id: tasks.id, kind: tasks.kind }).from(tasks).where(and(eq(tasks.projectId, p.id), eq(tasks.key, opts.taskKey)));
    if (!t) return null;
    taskId = t.id;
    const seen = t.kind === "initiative" ? await initiativeHeadSeen(db, t.id) : await stepHeadSeen(db, t);
    head = seen?.sha ?? null;
    since = seen?.at ?? since;
  }
  const rows = await db.execute<{
    id: string;
    page_key: string;
    page_label: string;
    path: string;
    viewport: ViewportName;
    status: "ok" | "error";
    error: string | null;
    width: number;
    height: number | null;
    url: string | null;
    commit: string | null;
    branch: string | null;
    task_key: string | null;
    taken_at: Date;
  }>(sql`
    select distinct on (c.page_key, c.viewport, c.status)
      c.id, c.page_key, c.page_label, c.path, c.viewport, c.status, c.error, c.width, c.height, c.url,
      c.commit, c.branch, t.key as task_key, c.taken_at
    from capture_stills c left join tasks t on t.id = c.task_id
    where c.project_id = ${p.id} ${taskId ? sql`and c.task_id = ${taskId} and (c.side is null or c.side <> 'mira') ${head ? sql`and ((c.status = 'error' and c.commit is null and c.taken_at >= ${since.toISOString()}::timestamptz)
      or (length(c.commit) >= 7 and (starts_with(${head}, lower(c.commit)) or (length(${head}) >= 7 and starts_with(lower(c.commit), ${head})))))` : sql``}` : sql`and c.side is null and c.room_id is null`}
    order by c.page_key, c.viewport, c.status, c.taken_at desc`);
  const at = (r: { taken_at: Date | string }) => new Date(r.taken_at);
  const pages = new Map<string, CapturePageRead>();
  const blank = (): Shot => ({ still: null, error: null });
  for (const pg of settings?.pages ?? []) {
    pages.set(pg.key, { key: pg.key, label: pg.label, path: pg.path, session: Boolean(pg.session), desktop: blank(), phone: blank() });
  }
  let lastOk: Date | null = null;
  let lastRun: Date | null = null;
  const errors: typeof rows.rows = [];
  for (const r of rows.rows) {
    // A page taken out of the settings is no longer shown; without settings every page with rows is.
    if (!pages.has(r.page_key)) {
      if (settings) continue;
      pages.set(r.page_key, { key: r.page_key, label: r.page_label, path: r.path, session: false, desktop: blank(), phone: blank() });
    }
    if (!lastRun || at(r) > lastRun) lastRun = at(r);
    if (r.status === "error") {
      errors.push(r);
      continue;
    }
    if (!lastOk || at(r) > lastOk) lastOk = at(r);
    pages.get(r.page_key)![r.viewport].still = {
      id: r.id,
      image_url: imageUrl(slug, r.id),
      width: r.width,
      height: r.height,
      url: r.url,
      commit: r.commit,
      branch: r.branch,
      task_key: r.task_key,
      taken_at: iso(at(r)),
    };
  }
  for (const r of errors) {
    const shot = pages.get(r.page_key)![r.viewport];
    if (shot.still && new Date(shot.still.taken_at) >= at(r)) continue; // fixed since
    shot.error = { message: r.error ?? "", commit: r.commit, task_key: r.task_key, taken_at: iso(at(r)) };
  }
  return {
    project: slug,
    configured: Boolean(settings),
    start: settings ? { command: settings.start_command, port: settings.port, url: `http://localhost:${settings.port}` } : null,
    viewports: Object.fromEntries(VIEWPORT_NAMES.map((v) => [v, { width: VIEWPORTS[v].width, height: VIEWPORTS[v].height }])) as CapturesRead["viewports"],
    pages: [...pages.values()],
    last_ok_at: lastOk ? iso(lastOk) : null,
    last_run_at: lastRun ? iso(lastRun) : null,
  };
}

// One still's file, for the image route. Null when the id is unknown, of another project, or an error row.
export async function stillFile(db: Db, slug: string, id: string): Promise<Buffer | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [r] = await db
    .select({ file: captureStills.file })
    .from(captureStills)
    .innerJoin(projects, eq(projects.id, captureStills.projectId))
    .where(and(eq(captureStills.id, id), eq(projects.slug, slug), eq(captureStills.status, "ok")));
  return r?.file ? readFile(slug, r.file) : null;
}

// The rows one run wrote, newest first (for the CLI's report and the tests).
export async function runRows(db: Db, runId: string): Promise<CaptureStill[]> {
  return db.select().from(captureStills).where(eq(captureStills.runId, runId)).orderBy(desc(captureStills.takenAt));
}

// ---- PLA-I125-1: every other read of the stills. The store hands over rows; which of them a card shows is decided in
// src/captures/proof.ts, and what a delivery must have is decided by its own rules (once.ts, access.ts, codigo-real.ts).

/** These tickets' stills that came out, newest first. clean: only those taken with nothing uncommitted. */
export async function stillsOfTasks(db: Q, taskIds: string[], o: { clean?: boolean } = {}): Promise<CaptureStill[]> {
  if (!taskIds.length) return [];
  return db
    .select()
    .from(captureStills)
    .where(and(inArray(captureStills.taskId, taskIds), eq(captureStills.status, "ok"), ...(o.clean ? [eq(captureStills.dirty, false)] : [])))
    .orderBy(desc(captureStills.takenAt), desc(captureStills.id));
}

/** PLA-I125-6: not a picture somebody handed in (look's from_file), which proves nothing about a commit. */
const notGiven = sql`coalesce(${captureStills.proof}->>'given', '') <> 'true'`;

/** A ticket's looks (side «mira»), newest first. clean: only the ones Plania's camera took with nothing uncommitted. */
export async function looksOf(db: Q, taskId: string, o: { clean?: boolean } = {}): Promise<CaptureStill[]> {
  return db
    .select()
    .from(captureStills)
    .where(and(eq(captureStills.taskId, taskId), eq(captureStills.side, "mira"), ...(o.clean ? [eq(captureStills.status, "ok"), eq(captureStills.dirty, false), notGiven] : [])))
    .orderBy(desc(captureStills.takenAt), desc(captureStills.id));
}

/** PLA-I125-6: the last try at each screen and size of a project, whether it came out or not: Plania's own passes, not
 *  what a builder photographed while still working. took: how long the pass it belongs to lasted. */
export type LastShot = { page_key: string; page_label: string; path: string; viewport: string; status: "ok" | "error"; reason: CaptureStill["reason"]; taken_at: Date; took: number };
export async function lastShots(db: Q, projectId: string): Promise<LastShot[]> {
  const rows = await db.execute<LastShot>(sql`
    select distinct on (c.page_key, c.path, c.viewport) c.page_key, c.page_label, c.path, c.viewport, c.status, c.reason, c.taken_at,
      (select (extract(epoch from max(o.taken_at) - min(o.taken_at)) * 1000)::int from capture_stills o where o.run_id = c.run_id) as took
    from capture_stills c
    where c.project_id = ${projectId} and (c.room_id is not null or c.side is null) and c.page_key not like 'marca-%'
      and c.taken_at > now() - make_interval(days => ${ERROR_DAYS})
    order by c.page_key, c.path, c.viewport, c.taken_at desc, c.id desc`);
  return rows.rows;
}

/** Stills by their ids. */
export async function stillsById(db: Q, ids: string[]): Promise<CaptureStill[]> {
  return ids.length ? db.select().from(captureStills).where(inArray(captureStills.id, ids)) : [];
}

/** The other clean photos of one page and size in the project, newest first: what the page looked like at other commits. */
export async function samePageStills(db: Q, a: { projectId: string; path: string; viewport: string; not: string }): Promise<CaptureStill[]> {
  return db
    .select()
    .from(captureStills)
    .where(and(eq(captureStills.projectId, a.projectId), eq(captureStills.path, a.path), eq(captureStills.viewport, a.viewport), eq(captureStills.status, "ok"), eq(captureStills.dirty, false), isNotNull(captureStills.commit), ne(captureStills.id, a.not)))
    .orderBy(desc(captureStills.takenAt))
    .limit(20);
}

/** The addresses the project's good photos were asked at and landed on, the newest first (the Mapa looks one up). */
export async function photographedPaths(db: Q, projectId: string): Promise<{ path: string; url: string | null }[]> {
  const r = await db.execute<{ path: string; url: string | null }>(sql`
    select path, url from capture_stills where project_id = ${projectId} and status = 'ok'
    group by path, url order by max(taken_at) desc`);
  return r.rows;
}

/** By address, the newest plain desktop still: a good one, or a failed one of the Mapa's own passes (key mapa-…). */
export async function mapStills(db: Q, projectId: string): Promise<{ id: string; path: string; url: string | null; taken_at: Date | string; status: string; error: string | null }[]> {
  const r = await db.execute<{ id: string; path: string; url: string | null; taken_at: Date | string; status: string; error: string | null }>(sql`
    select distinct on (path) id, path, url, taken_at, status, error from capture_stills
    where project_id = ${projectId} and viewport = 'desktop' and side is null and not dirty
      and (status = 'ok' or page_key like 'mapa-%')
    order by path, taken_at desc`);
  return r.rows;
}

/** Ties the stills of one capture to the room they were taken in. Only those of the room's own commit. */
export async function tieToRoom(tx: Q, room: { id: string; commit: string }, runId: string): Promise<number> {
  const rows = await tx
    .update(captureStills)
    .set({ roomId: room.id })
    .where(and(eq(captureStills.runId, runId), eq(sql`lower(${captureStills.commit})`, room.commit)))
    .returning({ id: captureStills.id });
  return rows.length;
}
