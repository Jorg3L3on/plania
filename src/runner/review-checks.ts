// PLA-I104: what keeps coming back becomes a check («Revisiones» on the screen, Equipo › Revisiones).
// A check is data (review_checks, migration 0099): what it checks in plain words, where it runs (product_test, an
// ordinary test in the product that Taller writes; plania_step, a command Plania runs in finish; photo, which holds
// only the automatic accept), the message the agent gets when caught, and the lesson and seat it came from. Each run
// of a check on a step is a catch row (caught | passed). Only the owner's screen makes a check active.
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { agents, lessons, projects, reviewCatches, reviewChecks, type Project, type ReviewCheck, type ReviewCheckState, type ReviewFix, type ReviewRunsOn } from "../db/schema.js";
import { ToolError } from "../mcp/errors.js";
import type { Q } from "../mcp/tx.js";

export type ReviewCatchView = { id: string; task_key: string | null; outcome: "caught" | "passed"; detail: string | null; not_useful: { by: string; at: string } | null; at: string };
export type ReviewCheckView = {
  id: string;
  name: string;
  what: string;
  runs_on: ReviewRunsOn;
  command: string | null;
  test_file: string | null;
  message: string;
  state: ReviewCheckState;
  timeout_s: number;
  lesson: { id: string; text: string; state: string } | null;
  seat: string | null;
  seat_role: string | null;
  task_key: string | null;
  why: string | null;
  off_reason: "noisy" | "owner" | null;
  fix: ReviewFix | null;
  postponed: boolean;
  counts: { caught: number; passed: number; not_useful: number; caught_month: number };
  last: ReviewCatchView[];
  created_at: string;
  approved_at: string | null;
};

export async function projectBySlug(db: Q, slug: string): Promise<Project> {
  const [p] = await db.select().from(projects).where(eq(projects.slug, slug)).limit(1);
  if (!p) throw new ToolError("PROJECT_NOT_FOUND", { project: slug });
  return p;
}

const MONTH_MS = 30 * 86_400_000;
export const LAST_CATCHES = 8;

export const catchView = (c: typeof reviewCatches.$inferSelect): ReviewCatchView => ({
  id: c.id,
  task_key: c.taskKey,
  outcome: c.outcome,
  detail: c.detail,
  not_useful: c.notUsefulAt ? { by: c.notUsefulBy ?? "owner", at: c.notUsefulAt.toISOString() } : null,
  at: c.createdAt.toISOString(),
});

async function viewsOf(db: Q, rows: ReviewCheck[], now: Date): Promise<ReviewCheckView[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const catches = await db.select().from(reviewCatches).where(inArray(reviewCatches.checkId, ids)).orderBy(desc(reviewCatches.createdAt));
  const lessonIds = rows.map((r) => r.lessonId).filter((x): x is string => !!x);
  const ls = lessonIds.length ? await db.select({ id: lessons.id, text: lessons.text, state: lessons.state }).from(lessons).where(inArray(lessons.id, lessonIds)) : [];
  const seatIds = rows.map((r) => r.agentId).filter((x): x is string => !!x);
  const seats = seatIds.length ? await db.select({ id: agents.id, slug: agents.slug, role: agents.roleTemplate }).from(agents).where(inArray(agents.id, seatIds)) : [];
  return rows.map((r) => {
    const mine = catches.filter((c) => c.checkId === r.id);
    const l = ls.find((x) => x.id === r.lessonId);
    return {
      id: r.id,
      name: r.name,
      what: r.what,
      runs_on: r.runsOn,
      command: r.command,
      test_file: r.testFile,
      message: r.message,
      state: r.state,
      timeout_s: r.timeoutS,
      lesson: l ? { id: l.id, text: l.text, state: l.state } : null,
      seat: seats.find((s) => s.id === r.agentId)?.slug ?? null,
      seat_role: seats.find((s) => s.id === r.agentId)?.role ?? null,
      task_key: r.taskKey,
      why: r.why ?? null,
      off_reason: r.offReason ?? null,
      fix: r.fix ?? null,
      postponed: !!r.postponedAt,
      counts: {
        caught: mine.filter((c) => c.outcome === "caught").length,
        passed: mine.filter((c) => c.outcome === "passed").length,
        not_useful: mine.filter((c) => c.notUsefulAt).length,
        caught_month: mine.filter((c) => c.outcome === "caught" && now.getTime() - c.createdAt.getTime() < MONTH_MS).length,
      },
      last: mine.filter((c) => c.outcome === "caught").slice(0, LAST_CATCHES).map(catchView),
      created_at: r.createdAt.toISOString(),
      approved_at: r.approvedAt?.toISOString() ?? null,
    };
  });
}

/** Every check of one project, newest first within each state; retired ones last. */
export async function checksOf(db: Q, slug: string, now: Date = new Date()): Promise<ReviewCheckView[]> {
  const p = await projectBySlug(db, slug);
  const rows = await db.select().from(reviewChecks).where(eq(reviewChecks.projectId, p.id)).orderBy(asc(reviewChecks.createdAt));
  const order: Record<ReviewCheckState, number> = { proposed: 0, active: 1, off: 2, retired: 3 };
  return (await viewsOf(db, rows, now)).sort((a, b) => order[a.state] - order[b.state]);
}

/** One check, only under the project it belongs to: another project's id is REVIEW_CHECK_NOT_FOUND. */
export async function checkRow(db: Q, slug: string, id: string): Promise<{ p: Project; c: ReviewCheck }> {
  const p = await projectBySlug(db, slug);
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ToolError("REVIEW_CHECK_NOT_FOUND", { check: id });
  const [c] = await db.select().from(reviewChecks).where(and(eq(reviewChecks.id, id), eq(reviewChecks.projectId, p.id))).limit(1);
  if (!c) throw new ToolError("REVIEW_CHECK_NOT_FOUND", { check: id });
  return { p, c };
}

export async function checkOf(db: Q, slug: string, id: string, now: Date = new Date()): Promise<ReviewCheckView> {
  const { c } = await checkRow(db, slug, id);
  return (await viewsOf(db, [c], now))[0]!;
}
