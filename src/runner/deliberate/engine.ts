// PLA-I3-16 «Pensarlo mejor»: how one draft, the critic or the judge runs. The procedure (procedure.ts) only ever calls
// a ThinkEngine with one ThinkCall; tests hand it a fake one and see exactly what each run was given.
//
// The real one starts a new `claude -p` through the run wrapper every runner run uses (superviseDetached,
// src/runner/wrapper.mjs; PLA-I86-5: no El motor on this Mac), with the environment every run gets (runEnv: on the plan's sign-in, any per-token API key is stripped).
// Each run is a clean context:
//   - a new run id and a new empty temp folder of its own, outside every repo, removed when it ends: no other run's
//     files are there to read, and it has no tool to read them anyway;
//   - no tools at all (--tools "", every tool denied in its settings), no MCP server (an empty --strict-mcp-config);
//   - no session: --no-session-persistence, never --resume or --continue, so nothing it thought carries to another run;
//   - its answer as validated JSON (--json-schema), read from the run's stream.
// PLA-I86-5: the turns budget is Plania's. The wrapper's log is tailed (follow()), and once the run's live turns
// (StreamReader.liveTurns, the count the screen shows) pass THINK_MAX_TURNS it is stopped through the wrapper's process
// group: SIGINT, then SIGTERM and SIGKILL. --max-turns stays as a second layer (it is hidden in `claude --help`).
// Each run also gets the Mac wall's sandbox (src/runner/sealed.ts): no tool is offered, but one rule holds for every run.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { resolveClaudeBin } from "../../lib/claude-bin.js";
import { serverRoot } from "../../self/plania-self.js";
import { sealedRules } from "../deny.js";
import { superviseDetached, type DetachedSpawn, type KillFn, type SuperviseOptions, type Supervised } from "../process.js";
import { runEnv } from "../run-env.js";
import { scenariosRoot } from "../sealed.js";
import { StreamReader, totalOf } from "../stream.js";
import { RUN_TIMEOUT_MS } from "./caps.js";
import type { Step } from "./kit.js";

/** Everything one run is given. Nothing else reaches it. */
export type ThinkCall = { step: Step; label: string; system: string; prompt: string; schema: object };
export type ThinkOutput = { output: unknown; tokens: number | null };
export type ThinkEngine = (call: ThinkCall) => Promise<ThinkOutput>;

export const THINK_MAX_TURNS = 4;

export function thinkArgs(input: { prompt: string; systemPromptPath: string; settingsPath: string; mcpConfigPath: string; schema: object; model?: string | null }): string[] {
  return [
    "-p",
    input.prompt,
    "--append-system-prompt-file",
    input.systemPromptPath,
    "--output-format",
    "stream-json",
    "--verbose",
    "--json-schema",
    JSON.stringify(input.schema),
    "--tools",
    "",
    "--mcp-config",
    input.mcpConfigPath,
    "--strict-mcp-config",
    "--settings",
    input.settingsPath,
    "--max-turns",
    String(THINK_MAX_TURNS),
    "--no-session-persistence",
    ...(input.model ? ["--model", input.model] : []),
  ];
}

export const DENY_ALL = { permissions: { deny: ["Bash", "Edit", "Write", "Read", "Glob", "Grep", "NotebookEdit", "WebFetch", "WebSearch", "Task", "mcp__*"] } };

/** The settings file of one run: every tool denied, and the Mac wall's sandbox with nothing to reach (PLA-I86-5). */
export function thinkSettings(env: NodeJS.ProcessEnv, checkout: string = serverRoot()): object {
  const root = scenariosRoot(env);
  return {
    permissions: { deny: [...DENY_ALL.permissions.deny, ...sealedRules(root, checkout)] },
    sandbox: {
      enabled: true,
      failIfUnavailable: true,
      allowUnsandboxedCommands: false,
      filesystem: { denyRead: [root, checkout], allowRead: [], allowWrite: [] },
      network: { allowedDomains: [] },
    },
  };
}

export type ThinkStart = (o: SuperviseOptions & { runId: string; spawnDetached?: DetachedSpawn; pollMs?: number }) => Supervised;
export type ClaudeThinkDeps = {
  env?: NodeJS.ProcessEnv;
  start?: ThinkStart;
  spawnDetached?: DetachedSpawn;
  kill?: KillFn;
  pollMs?: number;
  tmpDir?: string;
  timeoutMs?: number;
  /** The turns budget; THINK_MAX_TURNS unless a test says otherwise. */
  turns?: number;
};

/** Where every run's folder lives: $TMPDIR/plania-deliberate/<run id>. */
export const thinkRoot = (tmpDir?: string): string => tmpDir ?? path.join(tmpdir(), "plania-deliberate");

// PLA-I86-11 «Parar todo»: every thinking run this process supervises, so the owner's stop can end them. A run stopped
// this way fails its call (`stopped by the owner`); the use is already marked stopped (use.ts stopUses).
const thinking = new Set<Supervised>();
export const OWNER_STOP = "owner";
/** Stops every live thinking run of this process; how many there were. */
export function stopThinking(): number {
  const n = thinking.size;
  for (const sup of thinking) sup.stop(OWNER_STOP);
  return n;
}

/** The real engine: one new tool-less, session-less run per call. */
export function claudeThink(deps: ClaudeThinkDeps = {}): ThinkEngine {
  return async (call) => {
    const env = deps.env ?? process.env;
    const runId = randomUUID();
    const dir = path.join(thinkRoot(deps.tmpDir), runId);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    try {
      const systemPromptPath = path.join(dir, "system.md");
      writeFileSync(systemPromptPath, call.system, { mode: 0o600 });
      const settingsPath = path.join(dir, "settings.json");
      writeFileSync(settingsPath, JSON.stringify(thinkSettings(env)), { mode: 0o600 });
      const mcpConfigPath = path.join(dir, "mcp.json");
      writeFileSync(mcpConfigPath, JSON.stringify({ mcpServers: {} }), { mode: 0o600 });
      const reader = new StreamReader(() => undefined);
      const budget = deps.turns ?? THINK_MAX_TURNS;
      let sup: Supervised | null = null;
      // The wrapper's log can be read before superviseDetached returns: a run already past its budget then is stopped
      // as soon as its handle exists.
      let over = false;
      const onStdout = (chunk: string) => {
        reader.feed(chunk);
        if (reader.liveTurns > budget) {
          over = true;
          sup?.stop("turns");
        }
      };
      sup = (deps.start ?? superviseDetached)({
        runId,
        command: resolveClaudeBin(env),
        args: thinkArgs({ prompt: call.prompt, systemPromptPath, settingsPath, mcpConfigPath, schema: call.schema, model: env.PLANIA_DELIBERATE_MODEL?.trim() || null }),
        cwd: dir,
        env: runEnv(env),
        logPath: path.join(dir, "run.log"),
        timeoutMs: deps.timeoutMs ?? RUN_TIMEOUT_MS,
        graceMs: 5_000,
        kill: deps.kill,
        spawnDetached: deps.spawnDetached,
        pollMs: deps.pollMs,
        onStdout,
      });
      if (over) sup.stop("turns");
      thinking.add(sup);
      let exit;
      try {
        exit = await sup.done;
      } finally {
        thinking.delete(sup);
      }
      if (exit.stoppedBy === OWNER_STOP) throw new Error(`${call.label} stopped by the owner`);
      if (exit.stoppedBy === "turns") throw new Error(`${call.label} went past its ${budget} turns`);
      reader.end();
      const r = reader.result;
      if (exit.timedOut) throw new Error(`${call.label} timed out`);
      if (!r || r.isError) throw new Error(`${call.label} failed: ${r?.subtype ?? exit.code ?? "no result"}`);
      const tokens = r.hasModelUsage ? r.models.reduce((n, m) => n + totalOf(m), 0) : null;
      const output = r.structuredOutput !== undefined ? r.structuredOutput : JSON.parse(r.resultText ?? "null");
      return { output, tokens };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
}
