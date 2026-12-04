// PLA-I84-2 (El mundo): the wall a hidden scenario's check runs inside. A check is a plain shell command, not a `claude`
// run, so Claude Code's own sandbox does not wrap it: Plania wraps it in the same Seatbelt wall with `srt`, the free
// library Claude Code's sandbox is built on (@anthropic-ai/sandbox-runtime, pinned in package.json). The spike on the
// MacBook (PLA-I84-2's results) chose it over calling /usr/bin/sandbox-exec by hand: one source of rules, measured.
//
// The rules come from the verifier's sealed settings (macWall, src/runner/sealed.ts, kind "verifier"), narrowed:
//   denyRead    the scenarios root and Plania's checkout (macWall's);
//   allowRead   this project's scenarios folder and the copy's worktree;
//   allowWrite  only the check's scratch folder (not the copy, not the home folder);
//   network     loopback only (the copy's port and its database), no internet.
// The sandbox cannot tell the app copy's database from Plania's on the same Postgres (PLA-I83-2): the owner's password
// rule on the `plania` database is that wall (docs/sealed-runs.md).
//
// No wall, no check: when srt cannot be found or the self-test (wallProbe) fails, checks do not run (WORLD_UNAVAILABLE
// reason no_wall). The check text never goes in argv or env (a worker is the same OS user and can read `ps`): the
// caller sends it on stdin to `sh -s`.
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { macWall, scenariosDirOf } from "../runner/sealed.js";

export type SrtSettings = {
  filesystem: { denyRead: string[]; allowRead: string[]; allowWrite: string[]; denyWrite: string[] };
  network: { allowedDomains: string[]; deniedDomains: string[]; allowLocalBinding: true };
};

export type WallInput = {
  slug: string;
  /** scenariosRoot(env) */
  root: string;
  /** Plania's own checkout (serverRoot()). */
  checkout: string;
  /** The copy's worktree the check reads (null when the copy has none). */
  worktree: string | null;
  /** The check's own folder: the only place it writes. */
  scratch: string;
  worktreesRoot: string;
  /** PLA-257: the other Plania places on the Mac (planiaPlaces), denied like the checkout. */
  others?: readonly string[];
};

/** The wall's settings for one check: the verifier's sealed rules, narrowed to the copy and the scratch folder. */
export function wallSettings(input: WallInput): SrtSettings {
  const base = macWall({ kind: "verifier", slug: input.slug, root: input.root, checkout: input.checkout, siblings: [], worktreesRoot: input.worktreesRoot, shim: path.join(input.checkout, "-"), self: false, others: input.others }).sandbox;
  const own = scenariosDirOf(input.root, input.slug);
  return {
    filesystem: {
      denyRead: [...base.filesystem.denyRead],
      allowRead: [own, ...(input.worktree ? [input.worktree] : [])],
      allowWrite: [input.scratch],
      denyWrite: [],
    },
    network: { allowedDomains: [], deniedDomains: [], allowLocalBinding: true },
  };
}

export type Walled = { file: string; args: string[] };

export type WallDeps = {
  /** Where srt's command-line entry is (null: not installed). */
  srt?: () => string | null;
  /** The self-test's answer (tests); undefined runs the real one. */
  probe?: () => Promise<WallProbe>;
  /** The platform (tests); the wall is macOS only for now. */
  platform?: NodeJS.Platform;
};
let deps: WallDeps = {};
let probed: Promise<WallProbe> | null = null;
/** Tests inject srt's place and the probe; null puts the real ones back. Either way the cached probe is forgotten. */
export const setWallDeps = (d: WallDeps | null): void => {
  deps = d ?? {};
  probed = null;
};

/** srt's cli.js inside the pinned dependency, or null. */
function defaultSrt(): string | null {
  try {
    const pkg = createRequire(import.meta.url).resolve("@anthropic-ai/sandbox-runtime/package.json");
    return path.join(path.dirname(pkg), "dist", "cli.js");
  } catch {
    return null;
  }
}

/** The command that runs `sh -s` (the check on its stdin) inside the wall. The settings file is written next to the
 * scratch folder, where the check cannot write. Null when there is no wall on this machine. */
export function wallCommand(input: WallInput): Walled | null {
  const srt = (deps.srt ?? defaultSrt)();
  if (!srt || (deps.platform ?? process.platform) !== "darwin") return null;
  const settings = `${input.scratch}.wall.json`;
  mkdirSync(path.dirname(settings), { recursive: true, mode: 0o700 });
  writeFileSync(settings, JSON.stringify(wallSettings(input), null, 2), { mode: 0o600 });
  return { file: process.execPath, args: [srt, "--settings", settings, "--", "sh", "-s"] };
}

export type WallProbe = { ok: true } | { ok: false; reason: string };
export type WallRun = (w: Walled, stdin: string, cwd: string) => Promise<{ code: number | null; stdout: string }>;

/** The wall's self-test, once per server: a walled shell must be refused Plania's checkout and a write outside its
 * scratch folder, and must run a plain command. Cached; setWallDeps forgets it. */
export function wallProbe(input: { root: string; checkout: string; worktreesRoot: string; others?: readonly string[]; run: WallRun }): Promise<WallProbe> {
  if (deps.probe) return (probed ??= deps.probe());
  probed ??= (async (): Promise<WallProbe> => {
    const base = path.join(os.tmpdir(), `plania-wall-probe-${process.pid}`);
    const scratch = path.join(base, "scratch");
    const outside = path.join(base, "outside");
    mkdirSync(scratch, { recursive: true, mode: 0o700 });
    mkdirSync(outside, { recursive: true, mode: 0o700 });
    const w = wallCommand({ slug: "plania-wall-probe", root: input.root, checkout: input.checkout, worktree: null, scratch, worktreesRoot: input.worktreesRoot, others: input.others });
    if (!w) return { ok: false, reason: "srt is not installed, or this is not macOS" };
    const script = [
      `if cat ${JSON.stringify(path.join(input.checkout, "package.json"))} >/dev/null 2>&1; then echo READ_CHECKOUT; fi`,
      `if echo x > ${JSON.stringify(path.join(outside, "w"))} 2>/dev/null; then echo WROTE_OUTSIDE; fi`,
      `echo x > ${JSON.stringify(path.join(scratch, "w"))} && echo WROTE_SCRATCH`,
    ].join("\n");
    const r = await input.run(w, script, scratch).catch((e: unknown) => ({ code: null, stdout: String(e) }));
    if (r.code !== 0) return { ok: false, reason: `the walled shell did not run (exit ${r.code})` };
    if (r.stdout.includes("READ_CHECKOUT")) return { ok: false, reason: "the wall let a check read Plania's checkout" };
    if (r.stdout.includes("WROTE_OUTSIDE")) return { ok: false, reason: "the wall let a check write outside its folder" };
    if (!r.stdout.includes("WROTE_SCRATCH")) return { ok: false, reason: "the wall refused the check's own folder" };
    return { ok: true };
  })();
  return probed;
}
