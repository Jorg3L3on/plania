// PLA-I84-1 (El mundo, the fork's PLA-I3-8): the MCP tools for behaviours, hidden scenarios and a change's world (src/world/, docs/world.md).
// All are additions; none changes an existing tool. Who may do what is decided here from the connection's own token
// (callerOf), never from the actor a caller sends:
//   propose_behaviour        any agent, recording the owner's own words; it stays proposed until the owner approves it.
//   list_behaviours          anyone; a scenario's steps and check only for a verifier run and the owner's screen.
//   write_scenario           a verifier run only (VERIFIER_ONLY otherwise).
//   record_scenario_result   a verifier run only, against the change's old or new version.
//   open_world / close_world anyone working the change: one version at a time on Plania's own copies; they hold no
//                            hidden scenario.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { Identity } from "../auth/tokens.js";
import type { Db } from "../db/client.js";
import { callerOf, listBehaviours, proposeBehaviour, recordScenarioResult, writeScenario, SCENARIO_CHECK_MAX, SCENARIO_STEP_MAX, SCENARIO_STEPS_MAX, BEHAVIOUR_TEXT_MAX, RESULT_NOTE_MAX } from "../world/records.js";
import { changeVersions, closeWorld, openWorld } from "../world/world.js";
import { checkOldInBackground } from "../world/checks.js";
import { findProject, requireTask } from "./queries.js";
import type { Ctx } from "./tx.js";

type ActorIn = { agent?: string; session_id: string; machine?: string; model?: string };
type WriteCtx = (tool: string, input: { actor: ActorIn; request_id?: string; verbose?: boolean }, identity: Identity | undefined) => Ctx;

export const registerWorldTools = (
  server: McpServer,
  host: {
    db: Db;
    identity: Identity | undefined;
    writeCtx: WriteCtx;
    actor: z.ZodType;
    request_id: z.ZodType;
    run: (fn: () => Promise<unknown>) => Promise<CallToolResult>;
    readOnly: { readOnlyHint: true; openWorldHint: false };
    write: { readOnlyHint: false; destructiveHint: false; openWorldHint: false };
  },
): void => {
  const { db, identity, writeCtx, actor, request_id, run, readOnly, write } = host;
  const project = z.string().min(1).describe("Project slug, e.g. tienda");
  const key = z.string().min(1).describe("Human key, e.g. TND-01-F2");
  const caller = () => callerOf(db, { identity });

  server.registerTool(
    "propose_behaviour",
    {
      description: [
        "Record one behaviour the owner described for a ticket, in his own words («Cuando yo… veo…»), on a project with the world on (settings.world.on; WORLD_OFF otherwise).",
        "It stays proposed until the owner approves it on his screen; an agent never approves one, and never invents one: write only what he said.",
        "Approved behaviours become hidden scenarios that the verifier writes before any build starts and that a change must pass to reach In review.",
      ].join(" "),
      inputSchema: { project, actor, request_id, key, text: z.string().min(1).max(BEHAVIOUR_TEXT_MAX).describe("The owner's words") },
      annotations: write,
    },
    (raw) =>
      run(() => {
        const input = raw as { project: string; key: string; text: string; actor: ActorIn; request_id?: string };
        return proposeBehaviour(db, input, writeCtx("propose_behaviour", input, identity));
      }),
  );

  server.registerTool(
    "list_behaviours",
    {
      description: [
        "A ticket's behaviours (the owner's words) and where each stands: waiting_owner (proposed), waiting_scenarios, unproven, failing (a hidden scenario failed on the change), not_proof (its scenarios pass on the old version too), proven, retired.",
        "A worker never sees a scenario's steps or check, only which behaviour failed: build the behaviour as the owner describes it. The verifier run (the QA lane) also gets each scenario, its check and its results (Plania's own runs, with their last lines, and its own notes). WORLD_OFF on a project without the world.",
      ].join(" "),
      inputSchema: { project, key },
      annotations: readOnly,
    },
    (input) => run(async () => listBehaviours(db, input as { project: string; key: string }, await caller(), changeVersions)),
  );

  server.registerTool(
    "write_scenario",
    {
      description: [
        "Verifier runs only (the QA lane's run, by its own token; VERIFIER_ONLY for anyone else): write one hidden scenario for an approved behaviour of the ticket (BEHAVIOUR_NOT_APPROVED otherwise), before the build starts.",
        `steps: the intent, 1 to ${SCENARIO_STEPS_MAX} plain lines. check: one fixed shell command that exits 0 when the behaviour holds; Plania runs it itself, walled, from a scratch folder, with PLANIA_WORLD_URL (the app), PLANIA_WORLD_CHECKOUT (the copy's code), PLANIA_WORLD_VERSION and the copy's database variable: on the old version right after it is written, on both inside finish. Neither ever reaches a worker. A scenario is never changed: write a new one.`,
      ].join(" "),
      inputSchema: {
        project,
        actor,
        request_id,
        key,
        behaviour_id: z.string().min(1),
        steps: z.array(z.string().min(1).max(SCENARIO_STEP_MAX)).min(1).max(SCENARIO_STEPS_MAX),
        check: z.string().min(1).max(SCENARIO_CHECK_MAX),
      },
      annotations: write,
    },
    (raw) =>
      run(async () => {
        const input = raw as { project: string; key: string; behaviour_id: string; steps: string[]; check: string; actor: ActorIn; request_id?: string };
        const written = await writeScenario(db, input, await caller(), writeCtx("write_scenario", input, identity));
        // PLA-I84-2: Plania runs the new check on the old version at once, in the background.
        const p = await findProject(db, input.project);
        const t = await requireTask(db, p.id, written.key);
        checkOldInBackground(db, p, t);
        return written;
      }),
  );

  server.registerTool(
    "record_scenario_result",
    {
      description: [
        "Verifier runs only (VERIFIER_ONLY for anyone else): report one run of a scenario's check you made by hand. It is kept as a note (counted: false); Plania's own run of the check is the proof. version old: the commit the change branched from (the merge base of its branch and the start branch); new: the head of the ticket's branch. commit must be that version's (SCENARIO_WRONG_VERSION).",
        "Proof is Plania's own runs: a scenario that failed on old and passed on new, at the change's current versions; one Plania finds passing on old is answered rejected: passes_on_old and never counts. A ticket with approved behaviours reaches In review only when each has a proven scenario (SCENARIO_NOT_PROOF).",
      ].join(" "),
      inputSchema: {
        project,
        actor,
        request_id,
        scenario_id: z.string().min(1),
        version: z.enum(["old", "new"]),
        commit: z.string().min(7).max(40),
        passed: z.boolean(),
        note: z.string().max(RESULT_NOTE_MAX).optional().describe("What the check printed, briefly; hidden like the scenario"),
      },
      annotations: write,
    },
    (raw) =>
      run(async () => {
        const input = raw as { project: string; scenario_id: string; version: "old" | "new"; commit: string; passed: boolean; note?: string; actor: ActorIn; request_id?: string };
        return recordScenarioResult(db, input, await caller(), writeCtx("record_scenario_result", input, identity), changeVersions);
      }),
  );

  server.registerTool(
    "open_world",
    {
      description: [
        "Serve one version of the change on this machine, on Plania's own copies: version old (the commit the change branched from, the merge base) on the project's start copy pinned to it, or new (default; its branch head) on the delivery copy, or the initiative's copy when the ticket builds on its initiative's branch. One version at a time, and one world copy on the whole machine: open old, then new.",
        "Each copy has its own database filled with invented people (the app's own data only when the owner turned on real data); never the app's database, never the owner's checkout. WORLD_OFF without the world; WORLD_UNAVAILABLE (detail reason) when it cannot be served now. Call close_world when done.",
      ].join(" "),
      inputSchema: { project, actor, request_id, key, version: z.enum(["old", "new"]).optional().describe("old or new (default new)") },
      annotations: write,
    },
    (raw) =>
      run(async () => {
        const input = raw as { project: string; key: string; version?: "old" | "new"; actor: ActorIn; request_id?: string };
        writeCtx("open_world", input, identity);
        return openWorld(db, input);
      }),
  );

  server.registerTool(
    "close_world",
    {
      description: "Turn the change's world copy off and release it, so the machine's one world copy is free again; the owner's start copy goes back to its branch head when it was on. Worktrees and databases stay with the copy system. WORLD_OFF without the world.",
      inputSchema: { project, actor, request_id, key },
      annotations: write,
    },
    (raw) =>
      run(async () => {
        const input = raw as { project: string; key: string; actor: ActorIn; request_id?: string };
        writeCtx("close_world", input, identity);
        return closeWorld(db, input);
      }),
  );
};
