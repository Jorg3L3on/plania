// PLA-I125-6: the second round. The owner asked for changes, whoever built it delivered again, and Plania tested every
// asked thing in the room of the new version. The card shows only what is different from what he already saw:
//   - what he sent to be fixed, by name or by pointing at its step;
//   - what turned out different on its own, better or worse, and whatever is still not right;
//   - with his own words and no name, the things of the steps delivered again since.
// The keys of the asked things never change (pedido.ts), so two versions are compared one by one.
import { and, desc, eq, inArray, isNotNull, lt } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { events, tasks } from "../../db/schema.js";
import { ownerReviews, REVIEW_EV } from "../../runner/review-marks.js";
import { STEP_COMMITS_EVENT } from "../../runner/one-branch.js";
import { sameCommit } from "../version.js";
import { VERDICT_EV, verdictAt } from "./leer.js";
import type { Item, Verdict } from "./tipos.js";

export type Vuelta = {
  /** Which time he is asked: 2 after one answer. */
  n: number;
  /** When he last answered, and the version he was looking at. */
  at: string;
  commit: string | null;
  /** The keys of what he sent to be fixed. */
  asked: string[];
  /** The keys of what the card shows. */
  changed: string[];
  /** What he said was fine as it is, and is still the same: not asked about again. */
  waived: string[];
};

type Fixes = { question_id: string; commit: string; steps: { step: string; items: { key: string }[]; marks?: number }[] };

/** Null on a first review, after an approval, and while the version is still the one he answered about. */
export async function vueltaOf(db: Db, initiativeId: string, commit: string | null, now: Pick<Item, "key" | "step" | "state" | "sentence">[]): Promise<Vuelta | null> {
  const said = await ownerReviews(db, initiativeId);
  const last = said[0];
  if (!last || last.approved) return null;
  const marks = await db
    .select({ type: events.type, payload: events.payload })
    .from(events)
    .where(and(eq(events.taskId, initiativeId), inArray(events.type, [REVIEW_EV.fixes, REVIEW_EV.waived])));
  const mine = marks.filter((m) => (m.payload as { question_id?: string }).question_id === last.id);
  const fixes = mine.find((m) => m.type === REVIEW_EV.fixes)?.payload as Fixes | undefined;
  const fine = mine.filter((m) => m.type === REVIEW_EV.waived).map((m) => m.payload as { item: string; commit: string });
  const before = await seenAt(db, initiativeId, last.at, fixes?.commit ?? fine[0]?.commit ?? null);
  if (sameCommit(before?.commit ?? fixes?.commit, commit)) return null;

  const was = new Map((before?.items ?? []).map((i) => [i.key, i]));
  const same = (i: (typeof now)[number]) => was.get(i.key)?.state === i.state && was.get(i.key)?.sentence === i.sentence;
  const asked = new Set((fixes?.steps ?? []).flatMap((s) => s.items.map((i) => i.key)));
  // What he pointed at has no name in the list: its step's things are where the change is.
  const whole = new Set(fixes ? fixes.steps.filter((s) => s.marks || !s.items.length).map((s) => s.step) : await againSince(db, initiativeId, last.at));
  const waived = now.filter((i) => i.state !== "there" && fine.some((f) => f.item === i.key) && same(i)).map((i) => i.key);
  const changed = now.filter((i) => !waived.includes(i.key) && (i.state !== "there" || asked.has(i.key) || whole.has(i.step) || !same(i))).map((i) => i.key);
  return { n: said.length + 1, at: last.at.toISOString(), commit: before?.commit ?? fixes?.commit ?? null, asked: [...asked], changed, waived };
}

/** The result he was looking at: of the version his answer names, else the last one before he answered. */
async function seenAt(db: Db, initiativeId: string, at: Date, commit: string | null): Promise<Verdict | null> {
  if (commit) return verdictAt(db, initiativeId, commit);
  const [e] = await db.select({ payload: events.payload }).from(events).where(and(eq(events.taskId, initiativeId), eq(events.type, VERDICT_EV), lt(events.createdAt, at))).orderBy(desc(events.id)).limit(1);
  return (e?.payload as Verdict | undefined) ?? null;
}

/** The steps delivered again after his answer. */
async function againSince(db: Db, initiativeId: string, at: Date): Promise<string[]> {
  const rows = await db
    .select({ key: tasks.key, at: events.createdAt })
    .from(events)
    .innerJoin(tasks, eq(tasks.id, events.taskId))
    .where(and(eq(tasks.parentId, initiativeId), eq(events.type, STEP_COMMITS_EVENT), isNotNull(events.createdAt)));
  return [...new Set(rows.filter((r) => r.at > at).map((r) => r.key))];
}
