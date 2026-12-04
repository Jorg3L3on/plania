// PLA-I84-1 (El mundo, the fork's PLA-I3-8): the order "a verifier writes the hidden scenarios before any worker starts", as a state
// condition admission checks (src/runner/runner.ts admit) and the loop's model states (src/runner/loop/model.ts,
// rule scenarios-first). It does not read or change the wake table.
//
// A worker run on a ticket of a project with the world on is held (held code scenarios) while the ticket has an approved
// behaviour with no scenario. The verifier (the QA lane's seat, role qa) is queued for the ticket then, unless one was
// already queued since the newest approval, so a held worker never waits on nothing and a verifier that ended without
// writing is not queued again for the same approval (its card says so; the owner decides).
import { and, count, eq, gte } from "drizzle-orm";
import { agentRuns, behaviours, tasks, type AgentRun, type Project } from "../db/schema.js";
import type { Q } from "../mcp/tx.js";
import { serviceAgent } from "../runner/events.js";
import { insertRun } from "../runner/queue.js";
import { scenariosPending } from "./records.js";
import { worldOn } from "./settings.js";

// Roles that never wait: the verifier itself, and the planner and assistant, who do not build.
const NEVER_HELD = new Set(["qa", "product-owner", "asistente"]);

export const SCENARIOS_REASON = "Hidden scenarios first: write one for each behaviour the owner approved on this ticket, before the build starts (PLA-I84-1).";

/** The project's verifier seat: the runner's QA agent for the project (a team member of role qa, else a company one;
 * upstream's serviceAgent, the same pick the QA lane uses). Null when there is none. */
export const verifierAgent = (tx: Q, project: Pick<Project, "id" | "slug">) => serviceAgent(tx, "qa", project);

/** Whether admission holds this run for the hidden scenarios; queues the verifier when it does. Inside the admission
 * write. False for every run of a project without the world, and for every ticket without approved behaviours. */
export async function worldHolds(tx: Q, project: Pick<Project, "id" | "slug" | "settings">, run: Pick<AgentRun, "lane" | "taskKey" | "trigger" | "role">): Promise<boolean> {
  if (!worldOn(project.settings) || run.lane !== "work" || !run.taskKey || run.trigger === "trial" || NEVER_HELD.has(run.role)) return false;
  const [t] = await tx.select().from(tasks).where(and(eq(tasks.projectId, project.id), eq(tasks.key, run.taskKey))).limit(1);
  if (!t || !(await scenariosPending(tx, project, t.id))) return false;
  const verifier = await verifierAgent(tx, project);
  if (verifier) {
    const approved = await tx.select().from(behaviours).where(and(eq(behaviours.taskId, t.id), eq(behaviours.state, "approved")));
    const since = approved.reduce((m, b) => Math.max(m, (b.approvedAt ?? b.createdAt).getTime()), 0);
    const [asked] = await tx
      .select({ n: count() })
      .from(agentRuns)
      .where(and(eq(agentRuns.agentId, verifier.id), eq(agentRuns.projectId, project.id), eq(agentRuns.workKey, `task:${t.key}`), gte(agentRuns.queuedAt, new Date(since))));
    if (!asked?.n) {
      await insertRun(tx, { agent: verifier, project, role: "qa", taskKey: t.key, trigger: "qa", reason: SCENARIOS_REASON, summary: "queued: hidden scenarios", queuedAt: new Date() });
    }
  }
  return true;
}
