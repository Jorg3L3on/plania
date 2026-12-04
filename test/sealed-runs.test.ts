// PLA-I83-7 (Trabajo encerrado): the pure rules of a sealed run on the Mac; the runner cases follow, set up as in
// test/runner.test.ts.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, statSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { deniedBy } from "../src/runner/deny.js";
import { assertMacWall, ensureScenariosDir, macWall, parseSealedSettings, scenarioSiblings, scenariosDirOf, scenariosRoot, sealedFolderProblem, sealedKindOf, sealedModeOf, sealedSignInProblem } from "../src/runner/sealed.js";

const ROOT = "/Users/x/.plania/scenarios";
const CHECKOUT = "/Users/x/plania";
const wall = (kind: "worker" | "verifier", extra: Partial<Parameters<typeof macWall>[0]> = {}) =>
  macWall({ kind, slug: "tienda", root: ROOT, checkout: CHECKOUT, siblings: ["agenda", "tienda", "zeta"], worktreesRoot: "/Users/x/wt", shim: `${CHECKOUT}/src/runner/heavy-shim.mjs`, self: false, home: "/Users/x", ...extra });

test("I83-7: who is sealed (off, verifiers, all; never a question or a trial)", () => {
  const run = (role: string, o: { consulta?: boolean; trial?: boolean } = {}) => ({ role, consulta: !!o.consulta, trial: !!o.trial });
  assert.equal(sealedKindOf(null, run("qa")), null);
  assert.equal(sealedKindOf({}, run("taller")), null);
  assert.equal(sealedKindOf({ sealed: { runs: "off" } }, run("qa")), null);
  assert.equal(sealedKindOf({ sealed: { runs: "verifiers" } }, run("qa")), "verifier");
  assert.equal(sealedKindOf({ sealed: { runs: "verifiers" } }, run("taller")), null);
  assert.equal(sealedKindOf({ sealed: { runs: "all" } }, run("qa")), "verifier");
  assert.equal(sealedKindOf({ sealed: { runs: "all" } }, run("taller")), "worker");
  assert.equal(sealedKindOf({ sealed: { runs: "all" } }, run("po")), "worker");
  assert.equal(sealedKindOf({ sealed: { runs: "all" } }, run("po", { consulta: true })), null);
  assert.equal(sealedKindOf({ sealed: { runs: "all" } }, run("taller", { trial: true })), null);
  assert.equal(sealedModeOf({ sealed: { runs: "nope" as never } }), "off");
});

test("I83-7: parseSealedSettings takes runs only", () => {
  assert.deepEqual(parseSealedSettings({ runs: "all" }), { ok: true, settings: { runs: "all" } });
  assert.deepEqual(parseSealedSettings({}), { ok: true, settings: {} });
  assert.deepEqual(parseSealedSettings({ runs: "always" }), { ok: false, field: "settings.sealed.runs", hint: "off, verifiers, all" });
  assert.deepEqual(parseSealedSettings({ image: "x" }), { ok: false, field: "settings.sealed.image", hint: "runs" });
  assert.deepEqual(parseSealedSettings({ network: "x" }), { ok: false, field: "settings.sealed.network", hint: "runs" });
  assert.equal(parseSealedSettings("all").ok, false);
  assert.equal(parseSealedSettings([]).ok, false);
});

test("I83-7: the scenarios folder and a project's folder in it", () => {
  assert.equal(scenariosRoot({}, "/Users/x"), ROOT);
  assert.equal(scenariosRoot({ PLANIA_SCENARIOS_DIR: "/tmp/s" }, "/Users/x"), "/tmp/s");
  assert.equal(scenariosDirOf(ROOT, "tienda"), `${ROOT}/tienda`);
  for (const bad of ["..", "../x", "a/b", "", "Tienda", "-x"]) assert.throws(() => scenariosDirOf(ROOT, bad), /not a project slug/);
});

test("I83-7 check 8: a worker's wall denies the scenarios folder and Plania's checkout to the shell and to Read/Grep/Glob", () => {
  const w = wall("worker");
  assert.deepEqual(w.sandbox.filesystem.denyRead, [ROOT, CHECKOUT]);
  assert.deepEqual(w.sandbox.filesystem.allowRead, [`${CHECKOUT}/src/runner/heavy-shim.mjs`]);
  assert.ok(w.sandbox.filesystem.allowWrite.includes("/Users/x/wt/.plania-heavy/slots"));
  assert.ok(w.sandbox.filesystem.allowWrite.includes("/Users/x/.npm"));
  assert.equal(w.sandbox.enabled, true);
  assert.equal(w.sandbox.failIfUnavailable, true);
  assert.equal(w.sandbox.allowUnsandboxedCommands, false);
  assert.equal(w.sandbox.network.allowLocalBinding, true);
  assert.ok(!("excludedCommands" in w.sandbox));
  for (const [t, c] of [["Read", `${ROOT}/tienda/a.md`], ["Grep", `${ROOT}/agenda`], ["Glob", ROOT], ["Write", `${ROOT}/tienda/b.md`], ["Read", `${CHECKOUT}/.env`], ["Bash", "cat ~/.plania/scenarios/tienda/a.md"]] as const) {
    assert.notEqual(deniedBy(t, c, w.deny), null, `${t} ${c}`);
  }
  assert.equal(deniedBy("Read", "/Users/x/wt/tienda/PLA-1/src/a.ts", w.deny), null);
  // A run of Plania itself reaches its checkout's .git (its worktrees share it), and nothing else of the checkout.
  const self = wall("worker", { self: true });
  assert.deepEqual(self.sandbox.filesystem.allowRead, [`${CHECKOUT}/src/runner/heavy-shim.mjs`, `${CHECKOUT}/.git`]);
});

test("I83-7 check 8: a verifier reads its own project's folder and no other", () => {
  const v = wall("verifier");
  assert.deepEqual(v.sandbox.filesystem.denyRead, [ROOT, CHECKOUT]);
  assert.deepEqual(
    v.sandbox.filesystem.allowRead.filter((p) => p.startsWith(ROOT)),
    [`${ROOT}/tienda`],
  );
  assert.equal(deniedBy("Read", `${ROOT}/tienda/escenario.md`, v.deny), null);
  assert.equal(deniedBy("Bash", "cat ~/.plania/scenarios/tienda/escenario.md", v.deny), null);
  for (const p of [`${ROOT}/agenda/a.md`, `${ROOT}/zeta/b.md`, `${CHECKOUT}/.env`]) assert.notEqual(deniedBy("Read", p, v.deny), null, p);
  assert.notEqual(deniedBy("Write", `${ROOT}/tienda/x.md`, v.deny), null);
});

test("I83-7: assertMacWall refuses a worker that may read inside the scenarios folder", () => {
  const w = wall("worker");
  assert.throws(() => assertMacWall("worker", { ...w.sandbox, filesystem: { ...w.sandbox.filesystem, allowRead: [`${ROOT}/tienda`] } }, ROOT, null), /may not read/);
  assert.throws(() => assertMacWall("verifier", { ...w.sandbox, filesystem: { ...w.sandbox.filesystem, allowRead: [`${ROOT}/agenda`] } }, ROOT, `${ROOT}/tienda`), /may not read/);
  assert.throws(() => assertMacWall("worker", { ...w.sandbox, filesystem: { ...w.sandbox.filesystem, denyRead: [CHECKOUT] } }, ROOT, null), /not denied/);
  assert.doesNotThrow(() => assertMacWall("worker", w.sandbox, ROOT, null));
});

test("I83-7: sign-in by subscription only, and the run's folder outside the hidden ones", () => {
  assert.equal(sealedSignInProblem({}), null);
  assert.equal(sealedSignInProblem({ CLAUDE_CODE_OAUTH_TOKEN: "x" }), null);
  assert.match(sealedSignInProblem({ ANTHROPIC_API_KEY: "k" })!, /subscription/);
  assert.match(sealedSignInProblem({ CLAUDE_CODE_USE_BEDROCK: "1" })!, /subscription/);
  assert.match(sealedSignInProblem({ CLAUDE_CODE_USE_VERTEX: "1" })!, /subscription/);
  assert.equal(sealedFolderProblem("/Users/x/wt/tienda/PLA-1", ROOT, CHECKOUT), null);
  assert.match(sealedFolderProblem(`${ROOT}/tienda`, ROOT, CHECKOUT)!, /hidden folder/);
  assert.match(sealedFolderProblem(`${CHECKOUT}/sub`, ROOT, CHECKOUT)!, /hidden folder/);
  assert.equal(sealedFolderProblem("/Users/x/plania-wt", ROOT, CHECKOUT), null);
});

test("I83-7: the scenarios folder is made mode 700, and the other projects are listed", () => {
  const base = mkdtempSync(path.join(tmpdir(), "sealed-"));
  try {
    const root = path.join(base, "scenarios");
    mkdirSync(path.join(root, "agenda"), { recursive: true });
    chmodSync(root, 0o755);
    const dir = ensureScenariosDir(root, "tienda");
    assert.equal(dir, path.join(root, "tienda"));
    assert.equal(statSync(root).mode & 0o777, 0o700);
    assert.equal(statSync(dir).mode & 0o777, 0o700);
    mkdirSync(path.join(root, "Not A Slug"));
    assert.deepEqual(scenarioSiblings(root, "tienda"), ["agenda"]);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
