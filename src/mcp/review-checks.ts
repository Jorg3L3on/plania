// PLA-I104-3: propose_check. The project's PO proposes a check («revisión») for a lesson that keeps coming back, after
// the owner pressed «Volverla revisión» (src/runner/review-proposals.ts). It lands as a proposal the owner approves,
// edits, postpones or declines on the screen. Nothing on MCP approves a check, turns one on or off, or retires one.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { Identity } from "../auth/tokens.js";
import type { Db } from "../db/client.js";
import type { Actor } from "../db/schema.js";
import { agentOfCtx } from "../runner/events.js";
import { proposeCheck, type ProposeInput } from "../runner/review-proposals.js";

export const registerReviewCheckTools = (
  server: McpServer,
  host: {
    db: Db;
    identity: Identity | undefined;
    actor: z.ZodType;
    request_id: z.ZodType;
    run: (fn: () => Promise<unknown>) => Promise<CallToolResult>;
    write: { readOnlyHint: false; destructiveHint: false; openWorldHint: false };
  },
): void => {
  const { db, identity, actor, request_id, run, write } = host;
  server.registerTool(
    "propose_check",
    {
      description: [
        "Propose one check for a lesson that keeps coming back, for the owner to approve, edit, postpone or decline on the screen. Only that project's product owner may (REVIEW_CHECK_NOT_PO).",
        "lesson: the lesson's id from the request (an active lesson of this project, else LESSON_NOT_FOUND or REVIEW_CHECK_STATE). name: 3-120 characters, what the check guards. what: what it checks, in plain words the owner reads. runs_on: product_test (an ordinary test in the product that Taller writes in a normal step; recommend it when the product has tests; test_file may name where it should live), plania_step (a one-line read-only command Plania runs in the step's folder on every finish: exit 0 passes, anything else catches; needs command) or photo (holds only the automatic accept). message: what the agent is told when caught: what is wrong, then the fix. why: one plain line on why you propose it. timeout_s: 5-1800, default 300.",
        "A bad field is REVIEW_CHECK_INVALID (detail: field): no secrets anywhere; a command that deletes, pushes, installs or calls the network is refused. Proposing again for the same lesson replaces your open proposal; a lesson whose check is already on is REVIEW_CHECK_STATE.",
        "The check always lands as proposed. Nothing on MCP approves, edits, turns on or off, or retires a check: an agent that tries is REVIEW_CHECK_OWNER_ONLY.",
      ].join(" "),
      inputSchema: {
        actor,
        request_id,
        project: z.string().min(1),
        lesson: z.string().min(1).max(60),
        name: z.string().min(1).max(200),
        what: z.string().min(1).max(1200),
        runs_on: z.enum(["product_test", "plania_step", "photo"]),
        message: z.string().min(1).max(1200),
        command: z.string().max(800).optional(),
        test_file: z.string().max(400).optional(),
        why: z.string().max(1200).optional(),
        timeout_s: z.number().int().optional(),
      },
      annotations: write,
    },
    (raw) =>
      run(async () => {
        const input = raw as ProposeInput & { actor: Actor };
        const who = { ...input.actor, agent: identity?.agent ?? input.actor.agent } as Actor;
        const by = await agentOfCtx(db, { actor: who, runSession: identity?.runSession });
        const c = await proposeCheck(db, input, by);
        return { check: { id: c.id, state: c.state, name: c.name, runs_on: c.runsOn } };
      }),
  );
};
