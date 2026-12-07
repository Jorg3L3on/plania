// PLA-I92-2: the QA lane never ends silently. On a project with no QA seat (checks only) a lane wrote verify.started and
// then nothing; the screen said «QA no pudo terminar». A lane that ends in error now writes qa.error with its reason and
// the step, the card shows that reason, and the server log has a [qa] line at each lane start and end.
// PLA-I92-1: a step that fails because the checkout vanished (`spawn /bin/sh ENOENT`) ends the lane as a missing folder.
// PLA-I92-12: one run of the checks per commit: when finish recorded a full passing verify.local on the lane's commit,
// the lane does not run the list again; a moved head, a skipped, failed or flaky finish verify runs it as before.
// Every process is fake (git, the verify commands); throwaway DB; nothing reaches a real repo.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { makeDb } = await import("../src/db/client.js");
const writes = await import("../src/mcp/writes.js");
const { setProject } = await import("../src/mcp/project.js");
const { findProject } = await import("../src/mcp/queries.js");
const qa = await import("../src/runner/qa.js");
const { worktreePathFor } = await import("../src/runner/worktree.js");
const { projectEtapas, etapaOf } = await import("../src/api/etapa.js");

type Json = Record<string, any>;
let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
const scratch = mkdtempSync(path.join(tmpdir(), "plania-i92-qa-"));
const ROOT = path.join(scratch, "worktrees");
const REPO = path.join(scratch, "repo");
const A = { actor: { agent: "test-agent", session_id: "s-i92-qa" } };
const SHA1 = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
const SHA0 = "0f0e0d0c0b0a09080706050403020100ffeeddcc";

const repo = { head: SHA1, branch: "plania/zig-1" };
const git = async (args: string[]) => {
  if (args[0] === "rev-parse" && args[1] === "--abbrev-ref") return { code: 0, stdout: `${repo.branch}\n`, stderr: "" };
  if (args[0] === "rev-parse" && args[1] === "HEAD") return { code: 0, stdout: `${repo.head}\n`, stderr: "" };
  return { code: 0, stdout: "", stderr: "" };
};
let onExec: (command: string, cwd: string) => { code: number | null; stdout: string; stderr: string } = () => ({ code: 0, stdout: "", stderr: "" });
const execCalls: string[] = [];
const exec = async (command: string, opts: { cwd: string }) => (execCalls.push(command), onExec(command, opts.cwd));
const qaDeps = () => ({ exec, git, env: { HOME: scratch, PATH: "/usr/bin:/bin" }, appEnv: () => new Map<string, string>(), load: () => 0, worktreeRoot: ROOT, freePort: async () => 4455, probadorBusy: () => false }) as never;
const zid = async () => (await raw.query(`select id from projects where slug = 'zigzag'`)).rows[0].id as string;
const lane = async (key: string) => (await raw.query(`select * from qa_lanes where task_key = $1 order by created_at desc limit 1`, [key])).rows[0];
const eventsOf = async (key: string, type: string) => (await raw.query(`select payload from events where task_key = $1 and type = $2 order by id`, [key, type])).rows.map((r) => r.payload as Json);
async function tick() {
  await qa.sweepQa(db, new Date(), qaDeps());
  await qa.waitForQa();
}

let prNumber = 40;
// A delivery: the ticket In review with its PR at head; its checkout folder exists.
async function deliver(title: string, head: string): Promise<string> {
  const key = ((await writes.createTask(db, { project: "zigzag", title, scope: "s", checks: ["c"], work_type: "code", status: "Ready" } as never, A)) as Json).key as string;
  const url = `https://github.com/o/zigzag/pull/${++prNumber}`;
  await raw.query(`update tasks set status = 'In review', status_changed_at = now(), pr_url = $2, branch = $3 where key = $1`, [key, url, `plania/${key.toLowerCase()}`]);
  await raw.query(
    `insert into pull_requests (project_id, repo, number, url, task_id, state, head_sha, head_branch, base_branch, ci_state)
     values ($1, 'o/zigzag', $2, $3, (select id from tasks where key = $4), 'open', $5, $6, 'sandbox', 'none')`,
    [await zid(), prNumber, url, key, head, `plania/${key.toLowerCase()}`],
  );
  repo.head = head;
  repo.branch = `plania/${key.toLowerCase()}`;
  mkdirSync(worktreePathFor(ROOT, "zigzag", key), { recursive: true });
  return key;
}
// What finish writes after a full passing run of the list (src/mcp/agent-surface.ts).
async function finishVerified(key: string, type: "verify.local" | "verify.failed", payload: Json): Promise<void> {
  await raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload) values ($1, (select id from tasks where key = $2), $2, $3, $4, $5)`, [
    await zid(),
    key,
    type,
    JSON.stringify({ agent: "taller", session_id: "s" }),
    JSON.stringify(payload),
  ]);
}
const passed = (head: string, extra: Json = {}) => ({ duration_s: 300, checks: [{ name: "types", duration_s: 40 }, { name: "test", duration_s: 260 }], head, clean: true, commands: ["tsc", "pnpm test"], ...extra });

before(async () => {
  raw = await resetTestDb();
  ({ db, close: closeDb } = makeDb());
  mkdirSync(REPO, { recursive: true });
  const p = await findProject(db, "zigzag");
  await setProject(db, { project: "zigzag", version: p.version, settings: { qa: { verify: [{ name: "types", command: "tsc" }, { name: "test", command: "pnpm test" }] } } } as never, A);
  await raw.query(`update projects set settings = settings || $2::jsonb where slug = $1`, ["zigzag", JSON.stringify({ local: { repo_path: REPO } })]);
  await raw.query(`update projects set runs_paused = false where slug = 'zigzag'`);
  await raw.query(`update runner_settings set company_paused = false`);
  assert.equal(await qa.qaAgentOf(db, await findProject(db, "zigzag")), null, "no QA seat: a checks-only lane");
});
beforeEach(async () => {
  await qa.waitForQa();
  qa.resetQaForTests();
  await raw.query(`update qa_lanes set status = 'error', hold = 'closed between tests', ended_at = now() where status in ('queued', 'checking', 'reviewing')`);
  execCalls.length = 0;
  onExec = () => ({ code: 0, stdout: "", stderr: "" });
});
after(async () => {
  await qa.waitForQa();
  await closeDb?.();
  await raw?.end();
  rmSync(scratch, { recursive: true, force: true });
});

test("PLA-I92-2 #1 #3: a lane that ends in error writes qa.error with its reason and step, the card shows the reason, and the log has [qa] start and end lines", async () => {
  const key = await deliver("Entrega cuya carpeta desaparece", SHA1);
  const wt = worktreePathFor(ROOT, "zigzag", key);
  // PLA-I92-1: «test» starts after the folder was removed under it.
  onExec = (command) => {
    if (command !== "pnpm test") return { code: 0, stdout: "", stderr: "" };
    rmSync(wt, { recursive: true, force: true });
    return { code: null, stdout: "", stderr: "spawn /bin/sh ENOENT" };
  };
  const logged: string[] = [];
  const log = console.log;
  console.log = (...a: unknown[]) => void logged.push(a.map(String).join(" "));
  try {
    await tick();
  } finally {
    console.log = log;
  }
  const l = await lane(key);
  assert.equal(l.status, "error");
  assert.equal(l.hold, "La carpeta de trabajo ya no existe", "a missing folder, not a failing check");
  assert.equal(l.returned, false, "not sent back to Taller");
  const [ev] = await eventsOf(key, "qa.error");
  assert.deepEqual([ev!.step, ev!.reason, ev!.lane_id, ev!.commit], ["verify", "La carpeta de trabajo ya no existe", l.id, SHA1]);
  assert.ok(logged.some((x) => x.startsWith(`[qa] lane start ${key}`) && x.includes("(checks only)")), logged.join("\n"));
  assert.ok(logged.some((x) => x.startsWith(`[qa] lane end ${key} error at verify: La carpeta de trabajo ya no existe`)), logged.join("\n"));

  // The delivery card (the board's stage line) says why, in plain Spanish.
  const card = (await projectEtapas(db, await findProject(db, "zigzag"))).byTicket.get(key)!;
  assert.equal(card.etapa.etapa, "te_toca");
  assert.equal(card.etapa.reason, "QA no pudo terminar (La carpeta de trabajo ya no existe): revísala tú.");
  assert.doesNotMatch(card.etapa.reason!, /ENOENT|[A-Z]{2,}-\d/);
});

test("PLA-I92-2: every early end says why too (no worktree), and the pure card keeps the old line when there is no reason", async () => {
  const key = await deliver("Entrega sin copia", SHA1);
  rmSync(worktreePathFor(ROOT, "zigzag", key), { recursive: true, force: true });
  rmSync(REPO, { recursive: true, force: true });
  try {
    await tick();
  } finally {
    mkdirSync(REPO, { recursive: true });
  }
  const [ev] = await eventsOf(key, "qa.error");
  assert.equal(ev!.step, "worktree");
  assert.equal(ev!.reason, "Sin copia de trabajo (no repo)");
  const now = new Date();
  const facts = (hold: string | null) =>
    ({
      status: "In review",
      statusChangedAt: now,
      owner: null,
      lease: null,
      run: null,
      qa: { applies: true, lane: { status: "error", returned: false, attempt: 1, commit: SHA1, createdAt: now, startedAt: now, endedAt: now, hold } },
      pr: { state: "open", ci: "success", head: SHA1, mergedAt: null },
      waitsOn: [],
      held: null,
      blockedNote: null,
      delivery: null,
    }) as never;
  assert.equal(etapaOf(facts(null), now)!.reason, "QA no pudo terminar: revísala tú.");
  assert.equal(etapaOf(facts("Sin copia de trabajo (no repo)"), now)!.reason, "QA no pudo terminar (Sin copia de trabajo (no repo)): revísala tú.");
});

test("PLA-I92-12 #1: a lane on a commit whose finish ran the full list and passed skips the list and records the reuse", async () => {
  const key = await deliver("Entrega ya comprobada", SHA1);
  await finishVerified(key, "verify.local", passed(SHA1));
  await tick();
  assert.deepEqual(execCalls, [], "the list did not run a third time");
  let l = await lane(key);
  assert.equal(l.status, "reviewing");
  assert.deepEqual(
    l.verify.map((v: Json) => [v.name, v.ok, v.reused]),
    [
      ["types", true, true],
      ["test", true, true],
    ],
  );
  const [reused] = await eventsOf(key, "verify.reused");
  assert.equal(reused!.text, "comprobaciones de la entrega reutilizadas (commit a1b2c3d)");
  assert.equal(reused!.commit, SHA1);
  // Checks only: the next tick decides on the reused checks.
  await tick();
  l = await lane(key);
  assert.equal(l.status, "pass");
  const cite = (await raw.query(`select cite from results where task_id = (select id from tasks where key = $1) and kind = 'test' order by created_at desc limit 1`, [key])).rows[0].cite as string;
  assert.match(cite, /^QA · comprobaciones de la entrega reutilizadas \(commit a1b2c3d\) · types ok · test ok$/);
  assert.equal((await eventsOf(key, "verify.done"))[0]!.reused, true);
});

test("PLA-I92-12 #2: a moved head, a skipped, failed or flaky finish verify, a list that grew, or a run on a dirty worktree makes the lane run the list", async () => {
  const cases: { title: string; setup: (key: string) => Promise<void> }[] = [
    { title: "Cabeza movida", setup: (k) => finishVerified(k, "verify.local", passed(SHA0)) },
    { title: "Sin verify en finish", setup: async () => undefined },
    { title: "Finish falló después", setup: async (k) => (await finishVerified(k, "verify.local", passed(SHA1)), await finishVerified(k, "verify.failed", { name: "test", command: "pnpm test", head: SHA1 })) },
    { title: "Pasó inestable", setup: (k) => finishVerified(k, "verify.local", passed(SHA1, { checks: [{ name: "types", duration_s: 1 }, { name: "test", duration_s: 9, flaky: true }] })) },
    { title: "Lista parcial", setup: (k) => finishVerified(k, "verify.local", passed(SHA1, { commands: ["tsc"] })) },
    { title: "Verify de antes de I92", setup: (k) => finishVerified(k, "verify.local", { duration_s: 3, checks: [{ name: "types", duration_s: 1 }] }) },
    // PLA-I92-12 (review): checks that ran on uncommitted edits, or an event from before the clean flag, are not reused.
    { title: "Árbol con cambios", setup: (k) => finishVerified(k, "verify.local", passed(SHA1, { clean: false })) },
    { title: "Sin bandera de limpio", setup: (k) => finishVerified(k, "verify.local", { duration_s: 300, checks: [{ name: "types", duration_s: 40 }, { name: "test", duration_s: 260 }], head: SHA1, commands: ["tsc", "pnpm test"] }) },
  ];
  for (const c of cases) {
    execCalls.length = 0;
    const key = await deliver(c.title, SHA1);
    await c.setup(key);
    await tick();
    assert.deepEqual(execCalls, ["tsc", "pnpm test"], c.title);
    assert.deepEqual(await eventsOf(key, "verify.reused"), [], c.title);
    assert.ok((await lane(key)).verify.every((v: Json) => !v.reused), c.title);
    await tick();
  }
});
