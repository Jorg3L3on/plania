// PLA-I76-1: each run gets its own Plania token, made when it starts and revoked when it ends. Before, every run got
// the runner's one long-lived token in its environment, so a run that printed or committed it handed out write access
// to Plania for good. A run token names its run (run:<id>), carries the runner's scopes (read, write: never ops), is
// left out of the screen's token list, and stops working the moment its run is over.
import { randomBytes } from "node:crypto";
import { and, eq, inArray, isNotNull, isNull, like, lt, notInArray, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { agentRuns, agentTokens } from "../db/schema.js";
import type { Q } from "../mcp/tx.js";
import { hashToken, TOKEN_PREFIX } from "./tokens.js";

export const RUN_TOKEN_PREFIX = "run:";
export const RUN_TOKEN_AGENT = "plania-runner";
const RUN_SCOPES = ["read", "write"];
// PLA-I103-4 (H-4): a question (Preguntar) run reads and answers. Its token carries read and answer, never write, so
// the server refuses any plan write it reaches by any path (SCOPE_FORBIDDEN), whatever its tool list says.
export type RunScope = "answer";
const ANSWER_SCOPES = ["read", "answer"];
const LIVE = ["starting", "running"] as const;

export const runTokenName = (runId: string): string => `${RUN_TOKEN_PREFIX}${runId}`;
export const runIdOfTokenName = (name: string): string | null => (name.startsWith(RUN_TOKEN_PREFIX) ? name.slice(RUN_TOKEN_PREFIX.length) || null : null);

/** A fresh token for one run. The secret is returned once and kept nowhere but the run's environment.
 * PLA-I97-3: machine is the host the run runs on, so the token fills actor.machine: register_footprint and
 * release_footprint refused 21 run calls in a month because a run token had none.
 * PLA-I103-4: answerOnly is a question run's token (read and answer). */
export async function issueRunToken(db: Q, runId: string, machine?: string | null, opts: { answerOnly?: boolean } = {}): Promise<string> {
  const secret = `${TOKEN_PREFIX}${randomBytes(30).toString("base64url")}`;
  await db.insert(agentTokens).values({
    name: runTokenName(runId),
    agent: RUN_TOKEN_AGENT,
    machine: machine?.trim() || null,
    scopes: opts.answerOnly ? ANSWER_SCOPES : RUN_SCOPES,
    tokenHash: hashToken(secret),
    prefix: secret.slice(0, TOKEN_PREFIX.length + 6),
    createdBy: { agent: "plania", session_id: "plania-runner" },
  });
  return secret;
}

/** The run is over: its token stops working now. */
export async function revokeRunToken(db: Q, runId: string): Promise<void> {
  await db
    .update(agentTokens)
    .set({ revokedAt: sql`now()`, revokedReason: "run ended" })
    .where(and(eq(agentTokens.name, runTokenName(runId)), isNull(agentTokens.revokedAt)));
}

/**
 * Every live run token whose run is no longer starting or running is revoked (a server that stopped mid-run, a run
 * ended by a path that did not revoke). Revoked run tokens older than 30 days are deleted. Returns how many it revoked.
 */
export async function sweepRunTokens(db: Db, now = new Date()): Promise<number> {
  const live = (await db.select({ id: agentRuns.id }).from(agentRuns).where(inArray(agentRuns.status, [...LIVE]))).map((r) => runTokenName(r.id));
  const stale = await db
    .update(agentTokens)
    .set({ revokedAt: sql`now()`, revokedReason: "run ended" })
    .where(and(like(agentTokens.name, `${RUN_TOKEN_PREFIX}%`), isNull(agentTokens.revokedAt), ...(live.length ? [notInArray(agentTokens.name, live)] : [])))
    .returning({ id: agentTokens.id });
  await db
    .delete(agentTokens)
    .where(and(like(agentTokens.name, `${RUN_TOKEN_PREFIX}%`), isNotNull(agentTokens.revokedAt), lt(agentTokens.revokedAt, new Date(now.getTime() - 30 * 86_400_000))));
  return stale.length;
}
