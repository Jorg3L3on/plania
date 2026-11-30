// PLA-I78: Pruebas (CI) that tells the truth. The GitHub reads (checks per PR base, direct pushes, security settings,
// root files, workflow health, failing steps) against a fake GitHub shaped like a real project's, and the pure screen
// logic: proof per branch, the recommendation, where a tick lands, the security rows, the package manager, unused
// workflows, accepted risks, superseded failures. No database, no network.
import assert from "node:assert/strict";
import { describe, test } from "node:test";

const { discoverGithub, readSecurity } = await import("../src/camino/github.js");
const EX = (await import(new URL("../ui/src/lib/camino-exigir.ts", import.meta.url).href)) as typeof import("../ui/src/lib/camino-exigir.js");

type Json = any;
const ok = (data: unknown, status = 200, headers: Record<string, string> = {}) => ({ status, headers: { get: (n: string) => headers[n.toLowerCase()] ?? null }, json: async () => data });
const no = (status: number, data: unknown = {}) => ({ status, headers: { get: () => null }, json: async () => data });
const NOW = new Date("2026-11-29T12:00:00Z");
const sha = (n: number) => n.toString(16).padStart(40, "0");
const MAIN = "f".repeat(40);
const SB = "e".repeat(40);

// Ten PRs into sandbox and seven into main (the three oldest from before CI existed). verify on every PR head;
// Vercel only reports on main's own commits, after a merge.
const pulls = [
  ...Array.from({ length: 10 }, (_, i) => ({ number: 100 - i, state: "closed", created_at: `2026-11-${String(28 - i).padStart(2, "0")}T00:00:00Z`, merged_at: `2026-11-${String(28 - i).padStart(2, "0")}T01:00:00Z`, head: { sha: sha(100 - i), ref: `plania/zig-${100 - i}` }, base: { ref: "sandbox" } })),
  ...Array.from({ length: 7 }, (_, i) => ({ number: 50 - i, state: i === 0 ? "open" : "closed", created_at: `2026-11-${String(27 - i * 3).padStart(2, "0")}T00:00:00Z`, merged_at: i === 0 ? null : `2026-11-${String(27 - i * 3).padStart(2, "0")}T02:00:00Z`, head: { sha: sha(50 - i), ref: "sandbox" }, base: { ref: "main" } })),
];
const preCi = new Set([sha(44), sha(45), sha(46)]);
function fakeGithub(over: { alerts?: number; fixes?: Json; admin?: boolean; scopes?: string; alertsList?: Json[] } = {}) {
  const calls: string[] = [];
  return {
    calls,
    api: {
      source: "test",
      call: async (_m: string, p: string) => {
        calls.push(p);
        const R = "/repos/acme/zigzag";
        if (p === "/user") return ok({ login: "acme" }, 200, { "x-oauth-scopes": over.scopes ?? "repo, workflow" });
        if (p.startsWith("/user/repos")) return ok([]);
        if (p === R) return ok({ full_name: "acme/zigzag", private: false, default_branch: "main", html_url: "https://github.com/acme/zigzag", permissions: { admin: over.admin ?? true, push: true }, security_and_analysis: { dependabot_security_updates: { status: "disabled" } } });
        if (p.startsWith(`${R}/branches`)) return ok([{ name: "main", commit: { sha: MAIN }, protected: false }, { name: "sandbox", commit: { sha: SB }, protected: false }]);
        if (p.startsWith(`${R}/compare/`)) return ok({ ahead_by: 0, behind_by: 0 });
        if (p.startsWith(`${R}/rulesets?`)) return ok([{ id: 3, name: "plania-main", enforcement: "active", target: "branch" }]);
        if (p.startsWith(`${R}/rulesets/3`)) return ok({ id: 3, name: "plania-main", enforcement: "active", target: "branch", conditions: { ref_name: { include: ["refs/heads/main"] } }, rules: [{ type: "pull_request", parameters: { required_approving_review_count: 0 } }, { type: "deletion" }, { type: "non_fast_forward" }], bypass_actors: [] });
        if (p.startsWith(`${R}/actions/workflows/1/runs?status=success`)) return ok({ total_count: 90 });
        if (p.startsWith(`${R}/actions/workflows/2/runs?status=success`)) return ok({ total_count: 0 });
        if (p.startsWith(`${R}/actions/workflows/1/runs`)) return ok({ total_count: 98, workflow_runs: [{ conclusion: "success", updated_at: "2026-11-28T00:00:00Z", created_at: "2026-11-28T00:00:00Z", event: "pull_request", html_url: "u1" }] });
        if (p.startsWith(`${R}/actions/workflows/2/runs`)) return ok({ total_count: 2, workflow_runs: [{ conclusion: "failure", updated_at: "2026-11-04T00:00:00Z", created_at: "2026-11-04T00:00:00Z", event: "workflow_dispatch", html_url: "u2" }] });
        if (p.startsWith(`${R}/actions/workflows`)) return ok({ workflows: [{ id: 1, name: "CI", path: ".github/workflows/ci.yml", state: "active" }, { id: 2, name: "Production migrations", path: ".github/workflows/migrate-production.yml", state: "active" }, { id: 3, name: "Dependabot Updates", path: "dynamic/dependabot/dependabot-updates", state: "active" }] });
        if (p.startsWith(`${R}/contents/.github/workflows/ci.yml`)) return ok({ content: Buffer.from("name: CI\non:\n  pull_request:\n    branches: [sandbox, main]\njobs:\n  verify:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm ci\n").toString("base64"), sha: "w1" });
        if (p.startsWith(`${R}/contents/.github/dependabot.yml`)) return ok({ content: Buffer.from("version: 2\nupdates:\n  - package-ecosystem: npm\n    directory: /\n    schedule:\n      interval: weekly\n    open-pull-requests-limit: 0\n").toString("base64"), sha: "d1", path: ".github/dependabot.yml" });
        if (p.startsWith(`${R}/contents/?ref=`)) return ok([{ name: "package.json", type: "file" }, { name: "package-lock.json", type: "file" }, { name: "src", type: "dir" }]);
        if (p.startsWith(`${R}/contents/`)) return no(404);
        if (p.startsWith(`${R}/actions/runs?`))
          return ok({
            workflow_runs: [
              { id: 9, name: "CI", head_branch: "plania/zig-i42-1", event: "pull_request", status: "completed", conclusion: "failure", head_sha: sha(9), created_at: "2026-11-20T00:00:00Z", updated_at: "2026-11-20T00:05:00Z", run_attempt: 1, html_url: "r9", workflow_id: 1, pull_requests: [{ number: 657, base: { ref: "sandbox" } }] },
            ],
          });
        if (p.startsWith(`${R}/actions/runs/9/jobs`)) return ok({ jobs: [{ name: "verify", conclusion: "failure", steps: [{ name: "Typecheck", conclusion: "success" }, { name: "Production build", conclusion: "failure" }] }] });
        if (p.startsWith(`${R}/pulls?`)) return ok(pulls);
        const cr = /\/commits\/([0-9a-f]{40})\/check-runs/.exec(p);
        if (cr) {
          if (cr[1] === MAIN) return ok({ check_runs: [] });
          if (preCi.has(cr[1]!)) return ok({ check_runs: [] });
          return ok({ check_runs: [{ name: "verify", app: { slug: "github-actions" }, status: "completed", conclusion: cr[1] === sha(97) ? "failure" : "success", completed_at: "2026-11-27T00:00:00Z", started_at: null }] });
        }
        const st = /\/commits\/([0-9a-f]{40})\/status/.exec(p);
        if (st) return ok({ statuses: st[1] === MAIN ? [{ context: "Vercel", state: "success", updated_at: "2026-11-28T00:00:00Z" }] : [] });
        if (p.startsWith(`${R}/activity?ref=refs%2Fheads%2Fsandbox`)) return ok([{ timestamp: "2026-11-11T10:00:00Z", activity_type: "push", after: sha(7), actor: { login: "acme" } }]);
        if (p.startsWith(`${R}/activity`)) return ok([]);
        if (p === `${R}/vulnerability-alerts`) return over.alerts === 204 ? no(204) : no(over.alerts ?? 404, { message: "Vulnerability alerts are disabled." });
        if (p === `${R}/automated-security-fixes`) return over.fixes === undefined ? ok({ enabled: false, paused: false }) : over.fixes;
        if (p.startsWith(`${R}/dependabot/alerts`)) return ok(over.alertsList ?? []);
        if (p.startsWith(`${R}/commits?`)) return ok([]);
        return no(404);
      },
    },
  };
}

const readOf = (gh: Json, over: Json = {}): Json => ({
  slug: "zigzag",
  title: "Zigzag",
  version: 1,
  config: { model: "integ", branches: { published: "main", integration: "sandbox", work_pattern: "plania/<clave>" }, rules: {}, merge: {}, required_checks: {}, commits: {}, deps: { on: false, interval: "weekly", target: null, group: false, auto_patch: false }, envs: [], connections: {}, source: {}, ...(over.config ?? {}) },
  settings: { repo: "acme/zigzag", folder: "/x", no_code: false, release: null, capture: false, vercel: false },
  discovery: { checked_at: NOW.toISOString(), took_ms: 1, github: gh, mac: { folder: null, postgres: null, env_example: null, scripts: ["lint", "test", "dev", "db:seed"], folders: null, migrations: null, pm: "pnpm", ...(over.mac ?? {}) } },
  checked_at: NOW.toISOString(),
  checking: false,
  plania: { envs: [], note_stale: false, keys_store: "keychain" },
  proposals: [],
  history: [],
});

describe("PLA-I78-1: checks are offered per PR base, with proof", () => {
  test("discovery groups PR head checks by base and keeps Vercel as seen only on main's own commits", async () => {
    const { api } = fakeGithub();
    const g: Json = await discoverGithub(api, "acme/zigzag", ["main", "sandbox"], NOW);
    assert.ok(g.ok);
    const sb = g.pr_checks.find((x: Json) => x.base === "sandbox");
    assert.equal(sb.prs.length, 10);
    assert.ok(sb.prs.every((p: Json) => "verify" in p.checks));
    assert.ok(sb.prs.every((p: Json) => !("Vercel" in p.checks)));
    const vercel = g.checks.find((c: Json) => c.name === "Vercel");
    assert.deepEqual(vercel.branches, ["main"], "seen on main's head only");
    assert.ok(!g.checks.some((c: Json) => c.branches.some((b: string) => b.startsWith("pr:"))), "the internal per-PR marks never leak into branches");
  });

  test("proof: verify 10/10 into sandbox and 4/4 into main since CI exists; Vercel after merge only, greyed", async () => {
    const { api } = fakeGithub();
    const g: Json = await discoverGithub(api, "acme/zigzag", ["main", "sandbox"], NOW);
    const v = EX.proofOf(g, "verify", "sandbox");
    assert.deepEqual([v.seen, v.of, v.state, v.red], [10, 10, "ok", 1]);
    const vm = EX.proofOf(g, "verify", "main");
    assert.deepEqual([vm.seen, vm.of, vm.state], [4, 4, "ok"], "PRs from before CI existed do not count against it");
    const vc = EX.proofOf(g, "Vercel", "main");
    assert.equal(vc.state, "after_merge");
    assert.ok(!EX.requirable(vc));
    assert.equal(EX.proofOf(g, "Vercel", "sandbox").state, "never");
  });

  test("few PRs and a check missing on some are not requirable; an old read falls back to the branch's own commits", () => {
    const base = (prs: Json[]) => ({ checks: [{ name: "t", app: null, branches: ["main"], last_at: "" }], pr_checks: [{ base: "main", prs }] }) as Json;
    const pr = (has: boolean) => ({ number: 1, head: "x", state: "closed", created_at: "", merged_at: "", checks: has ? { t: "ok" } : {} });
    assert.equal(EX.proofOf(base([pr(true), pr(true)]), "t", "main").state, "few");
    const partial = EX.proofOf(base([pr(true), pr(false), pr(true), pr(true)]), "t", "main");
    assert.deepEqual([partial.seen, partial.of, partial.state], [3, 4, "partial"]);
    const old = EX.proofOf({ checks: [{ name: "t", app: null, branches: ["main"], last_at: "" }] } as Json, "t", "main");
    assert.ok(old.state === "old_read" && EX.requirable(old));
  });

  test("the recommendation proposes verify for sandbox and main, never Vercel, in one sentence", async () => {
    const { api } = fakeGithub();
    const g: Json = await discoverGithub(api, "acme/zigzag", ["main", "sandbox"], NOW);
    const rec = EX.recommendRequired(readOf(g), ["sandbox", "main"]);
    assert.deepEqual(rec, { sandbox: ["verify"], main: ["verify"] });
    assert.deepEqual(EX.recommendGroups(rec), [{ names: ["verify"], bases: ["sandbox", "main"] }]);
    const W = (await import(new URL("../ui/src/lib/camino-pruebas-words.ts", import.meta.url).href)).pruebasWords("es");
    assert.equal(W.recRequire(W.quoted(["verify"]), ["sandbox", "main"]), "Exigir «verify» para entrar a sandbox y a main");
  });
});

describe("PLA-I78-2: each tick says what rule it touches and what a new one brings", () => {
  test("main lands on the existing plania-main; sandbox creates plania-sandbox; a private free repo is Plania's own", async () => {
    const { api } = fakeGithub();
    const g: Json = await discoverGithub(api, "acme/zigzag", ["main", "sandbox"], NOW);
    const r = readOf(g);
    assert.deepEqual(EX.landingOf(r, "main"), { kind: "existing", name: "plania-main" });
    assert.deepEqual(EX.landingOf(r, "sandbox"), { kind: "new", name: "plania-sandbox" });
    assert.deepEqual(EX.landingOf(readOf({ ...g, rules: { available: false, reason: "plan", list: [] } }), "sandbox"), { kind: "plania_only" });
  });

  test("a new ruleset lists PR-only, no-delete and the checks; the extras can be switched off and the body follows", async () => {
    const { rulesetBody } = await import("../src/camino/changes.js");
    assert.deepEqual(EX.newRules({ on: true, pr: true, nodel: true, agents: false }, ["verify"]).map((x) => [x.id, x.on, x.optional]), [["pr", true, true], ["nodel", true, true], ["checks", true, false]]);
    const body = rulesetBody("sandbox", { on: true, pr: false, nodel: true, agents: false }, ["verify"]);
    assert.deepEqual(body.rules.map((x: Json) => x.type), ["deletion", "non_fast_forward", "required_status_checks"]);
    assert.deepEqual(body.bypass_actors, [], "nobody bypasses it");
  });

  test("recent direct pushes to the branch are named; the existing ruleset's rules read in words", async () => {
    const { api } = fakeGithub();
    const g: Json = await discoverGithub(api, "acme/zigzag", ["main", "sandbox"], NOW);
    const r = readOf(g);
    assert.deepEqual(EX.refusedPushes(r, "sandbox").map((x: Json) => [x.actor, x.sha.slice(-1)]), [["acme", "7"]]);
    assert.deepEqual(EX.refusedPushes(r, "main"), []);
    const rs = g.rules.list.find((x: Json) => x.name === "plania-main");
    assert.deepEqual(EX.ruleWords(rs).map((x) => x.id), ["pr", "approvals", "nodel", "noforce", "nobypass"]);
  });
});
