// PLA-I86-11 (fork PLA-I3-17) «Parar todo» (docs/screen.md): the owner's one button that stops everything, from the new
// screen's header. One press:
//   1. pauses the company (runner_settings.company_paused, the same switch Compañía's kill switch writes), so the loop
//      queues nothing, no run starts, and the automatic accept and the asking levels' landing sweep do nothing
//      (both skip while the company is paused): nothing that was not accepted lands. An already paused company keeps
//      the time it was paused at. A delivery already accepted stays accepted; the owner's own Aceptar is still his.
//   2. stops every live run of every lane (work, consulta, sketch) through the runner's stop path (stopRun: a run this
//      process supervises gets its signal chain, one another process supervises is asked through stop_requested);
//   3. ends every queued run (status stopped, with the reason), so nothing starts when the company is resumed unless
//      the loop wants it again;
//   4. stops the night missions at work (src/runner/night stopNight): each ends as the owner's stop, final, and the
//      Mac's caffeinate hold is released; while the company is paused the night tick starts nothing;
//   5. ends every «Pensarlo mejor» use still queued or running (src/runner/deliberate/use.ts stopUses) and stops its
//      thinking runs: the use fails with reason «stopped» and shows nothing. «Reanudar» restarts neither;
//   6. lists what it stopped as facts (who, on what, in which project: names and titles, never keys or branches); the
//      words are ui/src/lib/pantalla.ts stopLines, the same the screen shows.
// There is no El motor on the Mac (00-macbook M2): no engine step and no containers. The app copies Plania started for
// the world, sketches and the night are not shut here: whether they should be is the owner's open question on the
// mockup (PLA-I86-6); the safe default is to leave them to their own teardowns. Every outside call is injectable
// (tests never stop a real process).
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { agentRuns, agents, projects, runnerSettings, tasks, type AgentRun } from "../db/schema.js";
import { installLanguage } from "../language.js";
import { loadSettings } from "../runner/limits.js";
import { stopLive, stopRun } from "../runner/runner.js";
import { stopNight } from "../runner/night/index.js";
import { stopUses } from "../runner/deliberate/use.js";
import { stopLines, type StoppedItem } from "../../ui/src/lib/pantalla.js";

export type StopAllDeps = {
  stopRun?: (runId: string, reason: string) => boolean;
  stopLive?: (filter: () => boolean, reason: string) => number;
  /** PLA-I86-4's night shift: stop every mission at work and say which (title and project). Default stopNight. */
  missions?: (db: Db, now: Date) => Promise<{ what: string; project: string }[]>;
  /** PLA-I86-5's «Pensarlo mejor»: end every use still queued or running and say which. Default stopUses. */
  thinking?: (db: Db) => Promise<{ what: string; project: string }[]>;
  env?: NodeJS.ProcessEnv;
  now?: () => Date;
};

export const STOP_ALL_REASON = "Parar todo";
const LIVE = ["starting", "running"];

export type StopAllOut = { paused: true; already: boolean; stopped: StoppedItem[]; lines: string[] };

export async function stopEverything(db: Db, deps: StopAllDeps = {}): Promise<StopAllOut> {
  const now = deps.now?.() ?? new Date();
  const wasPaused = (await loadSettings(db)).companyPaused;

  // 1. The company switch first, so nothing new starts while the rest is stopped.
  await db
    .update(runnerSettings)
    .set(wasPaused ? { companyPaused: true, updatedAt: sql`now()` } : { companyPaused: true, companyPausedAt: now, updatedAt: sql`now()` })
    .where(eq(runnerSettings.id, 1));

  const runs = await db.select().from(agentRuns).where(inArray(agentRuns.status, ["queued", ...LIVE]));
  const names = await namesOf(db, runs);
  const stopped: StoppedItem[] = [];

  // 2. Live runs, every lane.
  const stop = deps.stopRun ?? stopRun;
  for (const run of runs.filter((x) => LIVE.includes(x.status))) {
    stop(run.id, STOP_ALL_REASON);
    stopped.push({ kind: "run", ...names(run) });
  }
  // Anything this process supervises that no row named (a run between its row and its start).
  (deps.stopLive ?? ((f, reason) => stopLive(f, reason)))(() => true, STOP_ALL_REASON);

  // 3. Queued runs end here, in one statement; a run that started meanwhile is left to step 2's stop.
  const queued = runs.filter((x) => x.status === "queued");
  if (queued.length) {
    const ended = await db
      .update(agentRuns)
      .set({ status: "stopped", stopReason: STOP_ALL_REASON, endedAt: now })
      .where(and(inArray(agentRuns.id, queued.map((x) => x.id)), eq(agentRuns.status, "queued")))
      .returning({ id: agentRuns.id });
    const gone = new Set(ended.map((x) => x.id));
    for (const run of queued) if (gone.has(run.id)) stopped.push({ kind: "queued", ...names(run) });
  }

  // 4. Night missions at work (PLA-I86-4): stopped as the owner's, the Mac let sleep; no new one starts while paused.
  for (const m of await (deps.missions ?? stopNight)(db, now)) stopped.push({ kind: "mission", ...m });
  // 5. «Pensarlo mejor» (PLA-I86-5): every open use ends stopped, its thinking runs too; nothing half-judged is shown.
  for (const t of await (deps.thinking ?? stopUses)(db)) stopped.push({ kind: "thinking", ...t });

  const already = wasPaused && stopped.length === 0;
  return { paused: true, already, stopped, lines: stopLines({ stopped }, installLanguage(deps.env ?? process.env)) };
}

// Who (the agent's display name) and on what (the ticket's title), for each run; never its key or branch.
async function namesOf(db: Db, runs: AgentRun[]): Promise<(run: AgentRun) => { who: string | null; what: string | null; project: string }> {
  const agentIds = [...new Set(runs.map((x) => x.agentId))];
  const projectIds = [...new Set(runs.map((x) => x.projectId))];
  const names = new Map(agentIds.length ? (await db.select({ id: agents.id, name: agents.name }).from(agents).where(inArray(agents.id, agentIds))).map((a) => [a.id, a.name]) : []);
  const titles = new Map(projectIds.length ? (await db.select({ id: projects.id, title: projects.title }).from(projects).where(inArray(projects.id, projectIds))).map((p) => [p.id, p.title]) : []);
  const keys = [...new Set(runs.map((x) => x.taskKey).filter((k): k is string => !!k))];
  const tickets = new Map(
    keys.length && projectIds.length
      ? (await db.select({ projectId: tasks.projectId, key: tasks.key, title: tasks.title }).from(tasks).where(and(inArray(tasks.projectId, projectIds), inArray(tasks.key, keys)))).map((t) => [`${t.projectId}:${t.key}`, t.title])
      : [],
  );
  return (run) => ({
    who: names.get(run.agentId) ?? null,
    what: run.taskKey ? (tickets.get(`${run.projectId}:${run.taskKey}`) ?? null) : null,
    project: titles.get(run.projectId) ?? "",
  });
}
