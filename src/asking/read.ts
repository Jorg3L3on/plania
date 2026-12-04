// PLA-I86-10 (fork PLA-I3-15): the owner's data for «Cuándo me pregunta» (src/api/asking.ts serves it, cookie only),
// and his two writes: the switch of a kind's level, and «Ya lo vi» on a change that went in by itself. The words are in
// ui/src/lib/cuando-pregunta.ts.
import { and, asc, eq, gte, lt, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { levelLandings, tasks, type LevelLanding, type Project } from "../db/schema.js";
import { findProject } from "../mcp/queries.js";
import { setProject } from "../mcp/project.js";
import { writeTx, type Ctx } from "../mcp/tx.js";
import { worldOn } from "../world/settings.js";
import { clipsRead, type ClipView } from "./clips.js";
import { ASK_LEVELS, FIXED_KINDS, OFFER_AFTER, SAMPLE_RATE, WORK_KINDS, isFixed, storedLevel, type AskLevel, type WorkKind } from "./levels.js";
import { offersOf } from "./offers.js";
import { priceOf, type KindPrice } from "./price.js";

export type KindRead = {
  kind: WorkKind;
  fixed: boolean;
  level: AskLevel; // what holds for a sure change of this kind
  stored: AskLevel; // what is stored; differs from level when it is ignored
  ignored: "fixed_kind" | "world_off" | null;
  // The levels the owner may switch to now: a fixed kind none; on_failure only with the world on.
  choices: AskLevel[];
  streak: number;
  needed: number;
  offer: AskLevel | null;
  price: KindPrice;
};
export type AskingRead = { project: string; version: number; world_on: boolean; offer_after: number; sample_rate: number; fixed: readonly string[]; kinds: KindRead[]; unknown_runs: number };

export async function askingRead(db: Db, slug: string): Promise<AskingRead> {
  const p = await findProject(db, slug);
  const world = worldOn(p.settings);
  const [offers, price] = await Promise.all([offersOf(db, p), priceOf(db, p)]);
  const kinds = WORK_KINDS.map((kind): KindRead => {
    const stored = storedLevel(p.settings, kind);
    const fixed = isFixed(kind);
    const level: AskLevel = fixed ? "always" : stored === "on_failure" && !world ? "at_end" : stored;
    const o = offers.find((x) => x.kind === kind)!;
    return {
      kind,
      fixed,
      level,
      stored,
      ignored: fixed && stored !== "always" ? "fixed_kind" : level !== stored ? "world_off" : null,
      choices: fixed ? [] : ASK_LEVELS.filter((l) => l !== "on_failure" || world),
      streak: o.streak,
      needed: o.needed,
      offer: o.offer,
      price: price.kinds.find((x) => x.kind === kind)!,
    };
  });
  return { project: p.slug, version: p.version, world_on: world, offer_after: OFFER_AFTER, sample_rate: SAMPLE_RATE, fixed: FIXED_KINDS, kinds, unknown_runs: price.unknown_runs };
}

export type SwitchRefusal = { error: "UNKNOWN_KIND" | "INVALID_LEVEL" | "FIXED_KIND" | "NEEDS_WORLD"; status: 400 | 409; hint: string };

/** The owner's switch from the screen (ctx is the cookie's). Goes through set_project, which checks it again. */
export async function switchLevel(db: Db, slug: string, kind: string, level: string, ctx: Ctx): Promise<AskingRead | SwitchRefusal> {
  if (!(WORK_KINDS as readonly string[]).includes(kind)) return { error: "UNKNOWN_KIND", status: 400, hint: `a kind of work: ${WORK_KINDS.join(", ")}` };
  if (!(ASK_LEVELS as readonly string[]).includes(level)) return { error: "INVALID_LEVEL", status: 400, hint: ASK_LEVELS.join(", ") };
  if (isFixed(kind) && level !== "always") return { error: "FIXED_KIND", status: 409, hint: "payments, deleting data, sign-in and releases always ask" };
  const p = await findProject(db, slug);
  if (level === "on_failure" && !worldOn(p.settings)) return { error: "NEEDS_WORLD", status: 409, hint: "on_failure needs the world on for this project (settings.world.on)" };
  const levels = { ...(p.settings.asking?.levels ?? {}), [kind]: level };
  await setProject(db, { project: slug, version: p.version, settings: { asking: { ...(p.settings.asking ?? {}), levels } } }, ctx);
  return askingRead(db, slug);
}

// ---- What landed by itself: the sample, one by one, and the day's reel.

const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** The server's local day [start, end) for "YYYY-MM-DD"; null when it is not a date. */
export function dayRange(day: string): { start: Date; end: Date } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  const start = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (dayOf(start) !== day) return null;
  return { start, end: new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1) };
}

export type LandedView = { id: string; key: string; title: string; kind: string; pr_url: string; merge_sha: string | null; landed_at: string; sampled: boolean; seen_at: string | null; clips: ClipView[] };

async function views(db: Db, p: Project, rows: LevelLanding[]): Promise<LandedView[]> {
  const out: LandedView[] = [];
  for (const x of rows) {
    const [t] = await db.select({ key: tasks.key, title: tasks.title }).from(tasks).where(eq(tasks.id, x.taskId)).limit(1);
    const clips = t ? (await clipsRead(db, { project: p.slug, key: t.key })).clips : [];
    out.push({ id: x.id, key: x.taskKey, title: t?.title ?? x.taskKey, kind: x.kind, pr_url: x.prUrl, merge_sha: x.mergeSha, landed_at: x.landedAt.toISOString(), sampled: x.sampled, seen_at: x.seenAt?.toISOString() ?? null, clips });
  }
  return out;
}

/** The sample still to show the owner, oldest first: each one reaches him by itself until he has looked. */
export async function sampleRead(db: Db, slug: string): Promise<{ project: string; changes: LandedView[] }> {
  const p = await findProject(db, slug);
  const rows = await db
    .select()
    .from(levelLandings)
    .where(and(eq(levelLandings.projectId, p.id), eq(levelLandings.sampled, true), sql`${levelLandings.seenAt} is null`))
    .orderBy(asc(levelLandings.landedAt));
  return { project: p.slug, changes: await views(db, p, rows) };
}

/** The day's reel: what landed by itself that day and was not drawn for the sample, with its clips. */
export async function reelRead(db: Db, slug: string, day: string | null, now = new Date()): Promise<{ project: string; day: string; changes: LandedView[] } | null> {
  const d = day ?? dayOf(now);
  const range = dayRange(d);
  if (!range) return null;
  const p = await findProject(db, slug);
  const rows = await db
    .select()
    .from(levelLandings)
    .where(and(eq(levelLandings.projectId, p.id), eq(levelLandings.sampled, false), gte(levelLandings.landedAt, range.start), lt(levelLandings.landedAt, range.end)))
    .orderBy(asc(levelLandings.landedAt));
  return { project: p.slug, day: d, changes: await views(db, p, rows) };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The owner has looked at one sampled change. False when it is not one of this project's sampled changes. */
export async function markSeen(db: Db, slug: string, id: string, ctx: Ctx): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const p = await findProject(db, slug);
  const [row] = await db.select().from(levelLandings).where(and(eq(levelLandings.id, id), eq(levelLandings.projectId, p.id))).limit(1);
  if (!row || !row.sampled) return false;
  if (row.seenAt) return true;
  await writeTx(db, p, { ...ctx, tool: "screen.asking_seen" }, async (tx, emit) => {
    // The server's clock, read once by the database inside the write.
    await tx.update(levelLandings).set({ seenAt: sql`now()` }).where(and(eq(levelLandings.id, id), sql`${levelLandings.seenAt} is null`));
    await emit("asking.seen", { id: row.taskId, key: row.taskKey }, { landing: row.id });
  });
  return true;
}
