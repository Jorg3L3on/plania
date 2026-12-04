// PLA-I3-7, PLA-I83-7 (Trabajo encerrado): a per-project setting (settings.sealed) that walls a run in on the Mac.
// docs/sealed-runs.md is the how-to; ADR 0010 holds the decision.
//
//   runs  off (default): every run as before. verifiers: the QA lane's review runs (role qa) are sealed. all: every
//         run of the project's work lane too (Taller, PO, Artist...). A question from Preguntar and a skill trial never
//         are: they read the owner's checkout or a throwaway copy, and hold no product secret.
//
// The wall is the one PLA-I83-2 measured under `claude -p` with the runner's flags: Claude Code's own sandbox
// (Seatbelt) in the run's --settings file, so no process the run's shell starts can read the hidden scenarios folder
// (~/.plania/scenarios) or Plania's checkout (its .env holds Plania's keys), plus permission deny rules
// (src/runner/deny.ts sealedDenyRules) for Claude's own Read and Edit tools. A verifier (the QA review) may read its
// own project's folder, ~/.plania/scenarios/<slug>/, and no other.
//
// Not walled (docs/sealed-runs.md): hooks and MCP servers run outside the sandbox (so a sealed run carries no
// Conexiones), loopback ports are reachable (the live database is held by the deny rules and, once the owner sets it,
// by the password rule), and the macOS keychain. A sealed run signs in with the subscription only.
import { chmodSync, mkdirSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { rulePath, sealedRules } from "./deny.js";
import { claudeSignIn } from "./run-env.js";

export const SEALED_MODES = ["off", "verifiers", "all"] as const;
export type SealedMode = (typeof SEALED_MODES)[number];
export type SealedSettings = { runs?: SealedMode };
/** verifier: the QA lane (role qa). worker: every other run of the work lane. */
export type SealedKind = "verifier" | "worker";

type Parsed = { ok: true; settings: SealedSettings } | { ok: false; field: string; hint: string };

/** set_project's check of settings.sealed. */
export function parseSealedSettings(v: unknown): Parsed {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return { ok: false, field: "settings.sealed", hint: "an object: {runs}" };
  const o = v as Record<string, unknown>;
  for (const k of Object.keys(o)) if (k !== "runs") return { ok: false, field: `settings.sealed.${k}`, hint: "runs" };
  const out: SealedSettings = {};
  if (o.runs !== undefined) {
    if (!(SEALED_MODES as readonly unknown[]).includes(o.runs)) return { ok: false, field: "settings.sealed.runs", hint: SEALED_MODES.join(", ") };
    out.runs = o.runs as SealedMode;
  }
  return { ok: true, settings: out };
}

export function sealedModeOf(settings: { sealed?: SealedSettings } | null | undefined): SealedMode {
  const r = settings?.sealed?.runs;
  return r && (SEALED_MODES as readonly string[]).includes(r) ? r : "off";
}

/** Whether this run is sealed, and as what. null: as before.
 *  PLA-I86-1: a function seat's run is walled by its function: the verifier as the verifier (it reads its project's
 *  scenarios), the worker, planner and tender as a worker (they never read them). Its role (runs_as) is not asked. */
export function sealedKindOf(settings: { sealed?: SealedSettings } | null | undefined, run: { role: string; consulta: boolean; trial: boolean; fn?: string | null }): SealedKind | null {
  const mode = sealedModeOf(settings);
  if (mode === "off" || run.consulta || run.trial) return null;
  if (run.fn ? run.fn === "verifier" : run.role === "qa") return "verifier";
  return mode === "all" ? "worker" : null;
}

/** The hidden scenarios folder: PLANIA_SCENARIOS_DIR (tests; no PLANIA_* variable reaches a run), else
 * ~/.plania/scenarios. */
export const scenariosRoot = (env: NodeJS.ProcessEnv, home: string = os.homedir()): string =>
  path.resolve(env.PLANIA_SCENARIOS_DIR?.trim() || path.join(home, ".plania", "scenarios"));

const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;
/** One project's folder of hidden scenarios. Throws on a slug that could leave the root. */
export function scenariosDirOf(root: string, slug: string): string {
  if (!SLUG.test(slug)) throw new Error(`not a project slug: ${JSON.stringify(slug)}`);
  return path.join(root, slug);
}

/** The domains a sealed run's shell may reach (PLA-I83-2: enough for git, GitHub and npm packages). */
export const SEALED_DOMAINS = ["github.com", "api.github.com", "codeload.github.com", "registry.npmjs.org"] as const;

export type MacSandbox = {
  enabled: true;
  failIfUnavailable: true;
  allowUnsandboxedCommands: false;
  filesystem: { denyRead: string[]; allowRead: string[]; allowWrite: string[] };
  network: { allowLocalBinding: true; allowedDomains: string[] };
};

/** The package managers' caches a run writes to (PLA-I83-2: npm failed with EPERM on ~/.npm without them). */
export const packageCaches = (home: string): string[] => [path.join(home, ".npm"), path.join(home, "Library", "pnpm"), path.join(home, "Library", "Caches", "pnpm"), path.join(home, ".cache")];

const under = (p: string, dir: string): boolean => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);

/** The wall's rule this side can check: no allowRead under the scenarios root, except a verifier's own folder.
 * Throws when broken. */
export function assertMacWall(kind: SealedKind, sandbox: MacSandbox, root: string, own: string | null): void {
  for (const p of sandbox.filesystem.allowRead) {
    if (!under(p, root)) continue;
    if (kind === "verifier" && own && p === own) continue;
    throw new Error(`a ${kind} run may not read ${p} inside the scenarios folder`);
  }
  if (!sandbox.filesystem.denyRead.includes(root)) throw new Error("the scenarios folder is not denied");
}

export type MacWallInput = {
  kind: SealedKind;
  slug: string;
  /** scenariosRoot(env) */
  root: string;
  /** Plania's own checkout (serverRoot()). */
  checkout: string;
  /** The other projects' folders under root at start (scenarioSiblings). */
  siblings: readonly string[];
  /** The runner's worktrees folder: the heavy-work queue's slots live under it. */
  worktreesRoot: string;
  /** The heavy-work shim every npm/pnpm of a Taller run goes through (inside the checkout). */
  shim: string;
  /** The project is Plania itself: its worktrees share the checkout's .git. */
  self: boolean;
  home?: string;
};

/** The sandbox block and the deny rules of a sealed run (PLA-I83-2's measured settings). */
export function macWall(input: MacWallInput): { sandbox: MacSandbox; deny: string[] } {
  const home = input.home ?? os.homedir();
  const { root, checkout } = input;
  const own = input.kind === "verifier" ? scenariosDirOf(root, input.slug) : null;
  const allowRead = [...(under(input.shim, checkout) ? [input.shim] : []), ...(input.self ? [path.join(checkout, ".git")] : []), ...(own ? [own] : [])];
  const allowWrite = [path.join(input.worktreesRoot, ".plania-heavy", "slots"), ...packageCaches(home), ...(input.self ? [path.join(checkout, ".git")] : [])];
  const sandbox: MacSandbox = {
    enabled: true,
    failIfUnavailable: true,
    allowUnsandboxedCommands: false,
    filesystem: { denyRead: [root, checkout], allowRead, allowWrite },
    network: { allowLocalBinding: true, allowedDomains: [...SEALED_DOMAINS] },
  };
  assertMacWall(input.kind, sandbox, root, own);
  // A deny rule always beats an allow rule, so a verifier's rules name each other project's folder instead of the root.
  const deny =
    input.kind === "worker"
      ? sealedRules(root, checkout)
      : [
          ...input.siblings.filter((s) => s !== input.slug).flatMap((s) => [`Read(${rulePath(path.join(root, s))}/**)`]),
          `Edit(${rulePath(root)}/**)`,
          ...sealedRules(root, checkout).filter((r) => r.includes(rulePath(checkout))),
        ];
  return { sandbox, deny };
}

/** null when a sealed run may start with this sign-in; the subscription only (CLAUDE_CODE_OAUTH_TOKEN from
 * `claude setup-token` is one), never an API key, Bedrock, Vertex or Foundry. */
export const sealedSignInProblem = (env: NodeJS.ProcessEnv): string | null => (claudeSignIn(env) === "plan" ? null : "sealed run needs the subscription sign-in");

/** null when the run's folder is outside every hidden folder. */
export const sealedFolderProblem = (cwd: string, root: string, checkout: string): string | null =>
  under(path.resolve(cwd), root) || under(path.resolve(cwd), checkout) ? "sealed run folder is inside a hidden folder" : null;

/** Makes the project's scenarios folder, the root and it mode 700 (mkdir's mode is masked and skips folders that
 * already exist). */
export function ensureScenariosDir(root: string, slug: string): string {
  const dir = scenariosDirOf(root, slug);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(root, 0o700);
  chmodSync(dir, 0o700);
  return dir;
}

/** The other projects' folders under the root (only folders whose name is a slug). */
export function scenarioSiblings(root: string, slug: string): string[] {
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== slug && SLUG.test(d.name))
    .map((d) => d.name)
    .sort();
}
