// PLA-I86-7 (fork PLA-I3-18): Producto, the map of the owner's product (GET /api/screen/producto, docs/screen.md
// "Producto: el mapa"). The map is a read, never a record: no table, column, route or tool sets a part's colour, count
// or name. Each read derives them from what the world already stores:
//   part       an initiative, or a ticket with no initiative, that holds approved behaviours of a project with the world
//              on. Its name is that initiative's (or ticket's) own title, cleaned of keys, branches and paths (mapLine).
//   goal       one of the project's goals (not dropped), over the behaviours of the initiatives linked to it.
//   marca      the project's brand record (an active logo). Nothing tests it yet, so it is always amber.
//   behaviour  green («funciona») only when a live scenario of it is proven by Plania's own results (PLA-I84-2: never
//              a verifier's report, never an error) on the commit its ticket's branch is at now; red («se rompió»)
//              when a live scenario's latest Plania result on the new version failed; amber («sin revisar»)
//              otherwise: no scenario, no result, not proof yet, the branch moved on after the proof, the branch's head
//              is not known (PLA-I86-7: amber, not green as in the fork), or the owner's walk needs review.
//   colour     a part's worst behaviour's; amber with no behaviour. count: green of approved. date: its last clip's
//              that Plania took itself.
//   changes    what happened in the last seven days: behaviours approved, proven, broken or fixed.
// "Counting" is the walk rules' (src/world/walk-rules.ts) over isPlaniaResult (src/world/records.ts). Steps, checks,
// result notes and commits are never read into the answer: what leaves is the owner's words, colours, counts and dates.
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { behaviours as behavioursT, goals as goalsT, projectLogos, projects as projectsT, scenarioClips, scenarioResults, scenarios as scenariosT, tasks as tasksT, walks as walksT, type BehaviourRow, type ScenarioClip, type ScenarioResultRow, type ScenarioRow, type Task, type WalkRow } from "../db/schema.js";
import { branchHead } from "../mcp/branches.js";
import { ST } from "../state/status.js";
import { isPlaniaResult, proofOf, sameCommit } from "../world/records.js";
import { worldOn } from "../world/settings.js";
import { projectPeople } from "../world/simulated.js";
import { countingResults, supersededIds, walkOfScenario } from "../world/walk-rules.js";
import { mapLine, worstColor, type MapBehaviourFacts, type MapChangeFacts, type MapColor, type MapRead, type MapReason, type PartFacts } from "../../ui/src/lib/producto.js";

export const WEEK_MS = 7 * 86_400_000;
const WONT_DO = ST.wontDo;

const latestOf = (rows: ScenarioResultRow[], version: "old" | "new") => rows.filter((r) => r.version === version).sort((a, b) => b.at.getTime() - a.at.getTime())[0];

export type BehaviourInput = {
  behaviour: Pick<BehaviourRow, "id" | "text" | "approvedAt">;
  scenarios: Pick<ScenarioRow, "id">[];
  results: ScenarioResultRow[];
  walks: WalkRow[]; // the ticket's saved walks
  head: string | null; // the ticket's branch head as the poller last saw it; null when unknown
};

/** One scenario's results that count on the map: Plania's own, then the walk rules. */
const mineOf = (i: BehaviourInput, scenarioId: string) =>
  countingResults(
    i.results.filter((r) => r.scenarioId === scenarioId && isPlaniaResult(r)),
    walkOfScenario(i.walks, scenarioId),
  );

/** One behaviour's place on the map, from Plania's counting results only. Pure. */
export function behaviourOnMap(i: BehaviourInput): { color: MapColor; reason: MapReason } {
  const superseded = supersededIds(i.walks);
  const live = i.scenarios.filter((s) => !superseded.has(s.id));
  if (!live.length) return { color: "ambar", reason: "no_scenario" };
  let review = false;
  let any = false;
  let proven = false;
  let current = false;
  let headless = false;
  for (const s of live) {
    const w = walkOfScenario(i.walks, s.id);
    const mine = mineOf(i, s.id);
    if (mine.length) any = true;
    if (w?.review === "needs_review") {
      review = true;
      continue;
    }
    const now = latestOf(mine, "new");
    if (now && !now.passed) return { color: "rojo", reason: "broken" };
    if (now && proofOf(mine) === "proven") {
      proven = true;
      if (!i.head) headless = true;
      else if (sameCommit(now.commit, i.head)) current = true;
    }
  }
  if (current) return { color: "verde", reason: "works" };
  if (headless) return { color: "ambar", reason: "no_head" };
  if (proven) return { color: "ambar", reason: "stale" };
  if (review) return { color: "ambar", reason: "needs_review" };
  return { color: "ambar", reason: any ? "unproven" : "no_result" };
}

/** What happened to one behaviour since `since`: approved, and each scenario's turns on the new version. Pure. */
export function behaviourChanges(i: BehaviourInput, since: Date): MapChangeFacts[] {
  const out: MapChangeFacts[] = [];
  const text = i.behaviour.text;
  if (i.behaviour.approvedAt && i.behaviour.approvedAt >= since) out.push({ behaviour_id: i.behaviour.id, text, kind: "approved", at: i.behaviour.approvedAt.toISOString() });
  const superseded = supersededIds(i.walks);
  let last: MapChangeFacts | null = null;
  for (const s of i.scenarios.filter((x) => !superseded.has(x.id))) {
    const mine = mineOf(i, s.id).sort((a, b) => a.at.getTime() - b.at.getTime());
    let prev: ScenarioResultRow | undefined;
    for (const r of mine.filter((x) => x.version === "new")) {
      let kind: MapChangeFacts["kind"] | null = null;
      if (r.passed && prev && !prev.passed) kind = "fixed";
      else if (!r.passed && prev?.passed) kind = "broken";
      else if (r.passed && !prev && mine.some((o) => o.version === "old" && !o.passed && o.at <= r.at)) kind = "proven";
      if (kind && r.at >= since && (!last || r.at.toISOString() > last.at)) last = { behaviour_id: i.behaviour.id, text, kind, at: r.at.toISOString() };
      prev = r;
    }
  }
  if (last) out.push(last);
  return out;
}

type Placed = { facts: MapBehaviourFacts; changes: MapChangeFacts[]; behaviourId: string };

/** A part's tile from its behaviours: worst colour, green of all, the latest clip Plania took. Pure. */
export function partOf(id: string, kind: PartFacts["kind"], name: string, placed: Placed[], clips: Pick<ScenarioClip, "behaviourId" | "createdAt" | "source">[]): PartFacts {
  const ids = new Set(placed.map((p) => p.behaviourId));
  const last = clips.filter((c) => c.source === "plania" && ids.has(c.behaviourId)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  return {
    id,
    kind,
    name: mapLine(name),
    color: worstColor(placed.map((p) => p.facts.color)),
    green: placed.filter((p) => p.facts.color === "verde").length,
    total: placed.length,
    last_clip_at: last?.createdAt.toISOString() ?? null,
    behaviours: placed.map((p) => p.facts),
    changes: placed.flatMap((p) => p.changes),
  };
}

/** The map: for each project with the world on, its parts, goals and brand, derived on every read. */
export async function productMap(db: Db, now = new Date()): Promise<MapRead> {
  const since = new Date(now.getTime() - WEEK_MS);
  // worldOn (src/world/settings.ts) is the one definition of «the world is on»; the filter stays in JS.
  const projects = (await db.select().from(projectsT).orderBy(asc(projectsT.slug))).filter((p) => worldOn(p.settings as never));
  const out: MapRead = { now: now.toISOString(), projects: [] };
  for (const p of projects) {
    const behaviours = await db.select().from(behavioursT).where(and(eq(behavioursT.projectId, p.id), eq(behavioursT.state, "approved"))).orderBy(asc(behavioursT.createdAt));
    const taskIds = [...new Set(behaviours.map((b) => b.taskId))];
    const tasks = new Map<string, Task>();
    for (const t of taskIds.length ? await db.select().from(tasksT).where(inArray(tasksT.id, taskIds)) : []) tasks.set(t.id, t);
    const parentIds = [...new Set([...tasks.values()].map((t) => t.parentId).filter((x): x is string => !!x && !tasks.has(x)))];
    for (const t of parentIds.length ? await db.select().from(tasksT).where(inArray(tasksT.id, parentIds)) : []) tasks.set(t.id, t);
    const scenarios = await db.select().from(scenariosT).where(eq(scenariosT.projectId, p.id));
    const results = await db.select().from(scenarioResults).where(eq(scenarioResults.projectId, p.id));
    const walks = await db.select().from(walksT).where(and(eq(walksT.projectId, p.id), eq(walksT.state, "saved")));
    const clips = await db.select({ behaviourId: scenarioClips.behaviourId, createdAt: scenarioClips.createdAt, source: scenarioClips.source }).from(scenarioClips).where(eq(scenarioClips.projectId, p.id));
    const heads = new Map<string, string | null>();

    const byRoot = new Map<string, Placed[]>();
    const byGoal = new Map<string, Placed[]>();
    for (const b of behaviours) {
      const t = tasks.get(b.taskId);
      if (!t || t.status === WONT_DO) continue;
      const root = t.parentId ? (tasks.get(t.parentId) ?? t) : t;
      if (root.status === WONT_DO) continue;
      if (t.branch && !heads.has(t.branch)) heads.set(t.branch, await branchHead(db, p.id, t.branch));
      const input: BehaviourInput = {
        behaviour: b,
        scenarios: scenarios.filter((s) => s.behaviourId === b.id),
        results: results.filter((x) => x.taskId === b.taskId),
        walks: walks.filter((w) => w.taskId === b.taskId),
        head: t.branch ? (heads.get(t.branch) ?? null) : null,
      };
      const placed: Placed = { facts: { id: b.id, text: mapLine(b.text), ...behaviourOnMap(input) }, changes: behaviourChanges({ ...input, behaviour: { ...b, text: mapLine(b.text) } }, since), behaviourId: b.id };
      byRoot.set(root.id, [...(byRoot.get(root.id) ?? []), placed]);
      if (root.goalId) byGoal.set(root.goalId, [...(byGoal.get(root.goalId) ?? []), placed]);
    }

    // PLA-I86-8: the simulated users' number per part, beside the colour, never in it.
    const people = await projectPeople(db, p.id);
    const withPeople = (part: PartFacts): PartFacts => ({ ...part, people: people.get(part.id) ?? null });
    const parts: PartFacts[] = [...byRoot.entries()].map(([id, placed]) => withPeople(partOf(id, "part", tasks.get(id)!.title, placed, clips)));
    const goals = await db.select().from(goalsT).where(and(eq(goalsT.projectId, p.id), ne(goalsT.status, "dropped"))).orderBy(asc(goalsT.position));
    for (const g of goals) parts.push(withPeople(partOf(g.id, "goal", g.title, byGoal.get(g.id) ?? [], clips)));
    const [logo] = await db.select({ id: projectLogos.id }).from(projectLogos).where(and(eq(projectLogos.projectId, p.id), eq(projectLogos.active, true))).limit(1);
    if (logo) parts.push(partOf(`marca-${p.id}`, "marca", "", [], clips));
    if (parts.length) out.projects.push({ slug: p.slug, title: mapLine(p.title), parts });
  }
  return out;
}
