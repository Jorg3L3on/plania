// PLA-I2-9: Plania working on Plania. When a project's repo is the running server's own checkout, its runs and its
// test copies must never touch the live server's database, and a copy must never run the live server's jobs.
// Everything that decides "this project is Plania itself" goes through isSelfProject(), which compares repos on
// disk, never a slug.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { userInfo } from "node:os";
import path from "node:path";

/** The running server's own checkout (or release folder). */
export const serverRoot = (): string => path.resolve(import.meta.dirname, "../..");

const real = (p: string): string => {
  try {
    return realpathSync.native(p);
  } catch {
    return path.resolve(p);
  }
};
// Windows and macOS folders are case-insensitive; Linux is not.
const norm = (p: string, platform: NodeJS.Platform): string => {
  const r = real(p).replace(/[\\/]+$/, "");
  return platform === "linux" ? r : r.toLowerCase();
};

/** The git folder a checkout shares with its worktrees: <repo>/.git for the main checkout and every linked worktree. */
export function gitCommonDir(dir: string): string | null {
  const dotGit = path.join(dir, ".git");
  if (!existsSync(dotGit)) return null;
  try {
    if (statSync(dotGit).isDirectory()) return dotGit;
    // A linked worktree: ".git" is a file "gitdir: <repo>/.git/worktrees/<name>".
    const m = /^gitdir:\s*(.+)\s*$/m.exec(readFileSync(dotGit, "utf8"));
    if (!m) return null;
    const gitdir = path.resolve(dir, m[1]!.trim());
    const common = path.join(gitdir, "commondir");
    if (existsSync(common)) return path.resolve(gitdir, readFileSync(common, "utf8").trim());
    return gitdir;
  } catch {
    return null;
  }
}

/** True when the project's repo is the running server's own checkout, or another worktree of the same repo. */
export function isSelfProject(repo: string | null | undefined, root: string = serverRoot(), platform: NodeJS.Platform = process.platform): boolean {
  if (!repo || !existsSync(repo)) return false;
  if (norm(repo, platform) === norm(root, platform)) return true;
  const a = gitCommonDir(repo);
  const b = gitCommonDir(root);
  return !!a && !!b && norm(a, platform) === norm(b, platform);
}

// ---- the live database

const LOCAL = new Set(["localhost", "127.0.0.1", "::1", "[::1]", ""]);
type Pg = { host: string; port: string; name: string };
function pgOf(url: string | null | undefined): Pg | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (!/^postgres(ql)?:$/.test(u.protocol)) return null;
    // A socket path in ?host= is the same server as localhost for this check.
    const host = (u.searchParams.get("host") ? "" : u.hostname).toLowerCase();
    return { host: LOCAL.has(host) ? "local" : host, port: u.port || "5432", name: decodeURIComponent(u.pathname.replace(/^\//, "")) };
  } catch {
    return null;
  }
}

/** True when url points at the same database as live (same server and name). */
export function sameDatabase(url: string | null | undefined, live: string | null | undefined): boolean {
  const a = pgOf(url);
  const b = pgOf(live);
  return !!a && !!b && a.host === b.host && a.port === b.port && a.name === b.name;
}

/** The live database's name, or null when the URL is missing or not Postgres. */
export const liveDatabaseName = (live: string | null | undefined): string | null => pgOf(live)?.name || null;

// ---- a test copy of Plania

export type CopySuffix = "_prueba" | "_entrega" | "_antes" | `_ini_${string}` | `_sala_${string}`;

/** The copy's own database URL: the live server's, on <live name><suffix>. Null when the live URL is unusable. */
export function copyDatabaseUrl(live: string | null | undefined, suffix: CopySuffix): { url: string; name: string } | null {
  const p = pgOf(live);
  if (!p || !/^[a-z_][a-z0-9_]{0,50}$/.test(p.name)) return null;
  const u = new URL(live!);
  const name = `${p.name}${suffix}`;
  u.pathname = `/${name}`;
  return { url: u.toString(), name };
}

/** What a test copy of Plania runs with, on top of its env file: its own database, no jobs, no runs. DATABASE_URL
 * first (copyDatabase() in prueba.ts reads the first value). */
export function selfCopyEnv(copyUrl: string, port: number): Record<string, string> {
  return {
    DATABASE_URL: copyUrl,
    PLANIA_JOBS: "0",
    PLANIA_EVENT_WAKES: "0",
    // Without its token the copy's runner starts nothing.
    PLANIA_RUNNER_TOKEN: "",
    PLANIA_BRIEF_TOKEN: "",
    PLANIA_PORT: String(port),
  };
}

/** The env file text with each override set (every line that sets it, or added at the end). Other lines stay. */
export function rewriteEnvText(text: string, overrides: Record<string, string>): string {
  const want = new Map(Object.entries(overrides));
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/).map((line) => {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (!m || !want.has(m[1]!)) return line;
    seen.add(m[1]!);
    return `${m[1]}=${want.get(m[1]!)}`;
  });
  while (lines.length && lines.at(-1) === "") lines.pop();
  const left = [...want].filter(([k]) => !seen.has(k));
  if (left.length) lines.push("# PLA-I2-9: a test copy of Plania: its own database, no jobs, no runs.", ...left.map(([k, v]) => `${k}=${v}`));
  return `${lines.join("\n")}\n`;
}

// ---- a run of the Plania project

/** The throwaway database a checkout's tests build (test/helpers.ts): plania_test_<first 6 of the sha256 of its root>. */
export const testDatabaseName = (root: string): string => `plania_test_${createHash("sha256").update(path.resolve(root)).digest("hex").slice(0, 6)}`;

/**
 * PLA-I103-16 (H-17): what a run of the Plania project starts with, so that no default leads to the live database.
 * Before, such a run had no DATABASE_URL at all and stayed off the live database only through deny rules and prompt
 * text: anything that looked for "the database" (an env file it copied, a script's default) could find the live one.
 * Now every name the repo and a Postgres client read for it names the run folder's own test database, the one its
 * tests build and drop, on the local server, with no password: DATABASE_URL and the PG* defaults (a bare psql, a
 * client made with no options). The process environment wins over env files, so a copied .env changes nothing.
 * A dev server started from the run runs no jobs and wakes nobody. Null when that database would be the live one.
 */
export function selfRunEnv(live: string | null | undefined, cwd: string, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): Record<string, string> | null {
  const name = testDatabaseName(cwd);
  let user = env.PLANIA_TEST_PGUSER?.trim() || (platform === "win32" ? "postgres" : "");
  if (!user) {
    try {
      user = userInfo().username;
    } catch {
      user = "postgres";
    }
  }
  const url = `postgres://${encodeURIComponent(user)}@localhost:5432/${name}`;
  if (sameDatabase(url, live)) return null;
  return { DATABASE_URL: url, PGHOST: "localhost", PGPORT: "5432", PGUSER: user, PGDATABASE: name, PLANIA_JOBS: "0", PLANIA_EVENT_WAKES: "0" };
}

/** One sentence when a run of the Plania project would reach the live database, else null: any variable of the run
 * pointing at it, or an env file in the run's folder that does. */
export function selfRunProblem(runEnv: NodeJS.ProcessEnv, cwd: string | null, live: string | null | undefined): string | null {
  if (!live) return null;
  for (const [k, v] of Object.entries(runEnv)) if (sameDatabase(v, live)) return `the run's ${k} points at the live database`;
  if (cwd) {
    for (const f of [".env", ".env.local", ".env.development"]) {
      const p = path.join(cwd, f);
      if (!existsSync(p)) continue;
      try {
        for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
          const m = /^\s*(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*=\s*['"]?([^'"\s]+)/.exec(line);
          if (m && sameDatabase(m[1], live)) return `${f} in the run's folder points at the live database`;
        }
      } catch {
        // unreadable: nothing the run can read either
      }
    }
  }
  return null;
}
