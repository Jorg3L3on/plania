// PLA-I108, the join of its lanes: what one lane decides is read by the others.
//   b  «Al final»: the product owner approves a step on the verification of its delivered commit (PLA-I108-8), never on
//      what was on record: still running waits, failed or missing never approves, a pass approves; and nobody accepts a
//      step whose commit is still being checked;
//   c  the owner's final card of an initiative on one branch carries its single before and after (PLA-I108-3) with its
//      state (none, tomando, lista, stale), and the screen draws it;
//   d  a step of an initiative on one branch records no photo hold: its pictures come with the initiative.
// Throwaway database; gh and git are fakes. No real GitHub, no real git, no browser.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import type pg from "pg";
import { resetTestDb, useOwnerCode, useTestEnv } from "./helpers.js";
import * as ui from "../ui/src/lib/al-final.js";
import { setLanguageForTests as setLanguage } from "../ui/src/lib/i18n.js";

useTestEnv();
await useOwnerCode();
const { makeDb } = await import("../src/db/client.js");
const writes = await import("../src/mcp/writes.js");
const { releaseGh } = await import("../src/mcp/release-ship.js");
const one = await import("../src/runner/one-branch.js");
const { resolveThread } = await import("../src/runner/threads.js");
const { setAskingDeps } = await import("../src/asking/facts.js");
const atEnd = await import("../src/asking/at-end.js");
const { AUTO_ACCEPT_WORDS, sweepAutoAccept, kickAutoAccept, autoAcceptSettled, markAlone, clearAloneCacheForTests } = await import("../src/api/auto-accept.js");
const { decisionsRead } = await import("../src/api/company-decisions.js");
const { threadAction } = await import("../src/api/thread-actions.js");
const { sweepLandings } = await import("../src/api/landing.js");
const { finalBeforeAfter } = await import("../src/api/module-review.js");
const { recordVerification, requestVerification, setVerification, verificationOf } = await import("../src/runner/verification.js");
const { commitChecks, VERIFICATION_WORDS } = await import("../src/runner/verification-hold.js");
const { INITIATIVE_PHOTOS_EVENT } = await import("../src/captures/initiative-pass.js");
const { CLOSE_EV } = await import("../src/runner/close-ready.js");

type Json = Record<string, any>;
let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
const realGh = releaseGh.run;
const sha = (c: string) => c.repeat(40);
const AT_END = { screen: "at_end", behaviour: "at_end", internal: "at_end", research: "at_end" } as const;
const LIST = [{ name: "test", command: "pnpm test" }];
const ROOT = path.resolve(import.meta.dirname, "..");
const src = (f: string) => readFileSync(path.join(ROOT, f), "utf8");

const diffs = new Map<string, string[]>();
const fakeGit = async (args: string[]) => {
  if (args[0] === "fetch") return { code: 0, stdout: "", stderr: "" };
  if (args[0] === "diff") {
    const spec = args.slice(args.findIndex((a) => !a.startsWith("-") && a !== "diff"));
    const key = spec.length === 2 ? `${spec[0]}..${spec[1]}` : spec[0]!.replace(/^origin\/sandbox\.\.\./, "base...");
    const files = diffs.get(key);
    if (!files) return { code: 1, stdout: "", stderr: `no diff for ${key}` };
    return { code: 0, stdout: args.includes("--name-only") ? files.join("\n") : "", stderr: "" };
  }
  return { code: 1, stdout: "", stderr: "not faked" };
};

before(async () => {
  raw = await resetTestDb();
  // verde: every free kind at «Al final», a review per step, and a verify list the verification lane runs.
  // fotos: the same without a list, on a project Plania photographs.
  await raw.query(
    `insert into projects (slug, title, key_prefix, runs_paused, settings) values ('verde','Verde','VRD', false, $1::jsonb), ('fotos','Fotos','FOT', false, $2::jsonb)`,
    [
      JSON.stringify({ github: { repo: "acme/verde" }, qa: { enabled: false, verify: LIST }, velocidad: { revision: "por_paso" }, asking: { levels: AT_END } }),
      JSON.stringify({ github: { repo: "acme/fotos" }, qa: { enabled: false }, velocidad: { revision: "por_paso" }, asking: { levels: AT_END }, capture: { base_url: "http://localhost:3000", pages: [] } }),
    ],
  );
  await raw.query(
    `insert into agents (slug, name, role, kind, adapter, project_id, role_template)
     select 'po-' || slug, 'PO', 'product-owner', 'bot', 'claude_code', id, 'product-owner' from projects
     union all select 'taller-' || slug, 'Taller', 'taller', 'coder', 'claude_code', id, 'taller' from projects`,
  );
  ({ db, close: closeDb } = makeDb());
  for (const slug of ["verde", "fotos"]) await resolveThread(db, slug);
  setAskingDeps({ git: fakeGit as never });
  releaseGh.run = async (args: string[]) => {
    const json = args[args.indexOf("--json") + 1] ?? "";
    const url = `https://github.com/${args[args.indexOf("--repo") + 1]}/pull/${args[2]}`;
    if (args[1] === "view" && json.startsWith("baseRefName")) return { ok: true, stdout: JSON.stringify({ baseRefName: "sandbox", state: "OPEN", headRefOid: sha("9"), url }), stderr: "" };
    if (args[1] === "view" && json.startsWith("mergeable")) return { ok: true, stdout: JSON.stringify({ mergeable: "MERGEABLE", state: "OPEN" }), stderr: "" };
    if (args[1] === "view" && json.startsWith("mergeCommit")) return { ok: true, stdout: JSON.stringify({ mergeCommit: { oid: sha("f") }, url }), stderr: "" };
    if (args[1] === "merge") return { ok: true, stdout: "", stderr: "" };
    return { ok: false, stdout: "", stderr: `unexpected gh ${args.join(" ")}` };
  };
});
after(async () => {
  releaseGh.run = realGh;
  setAskingDeps(null);
  await closeDb?.();
  await raw?.end();
});

const ev = (key: string, type: string, payload: Json, agent = "plania") =>
  raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload) select project_id, id, key, $2, $4::jsonb, $3::jsonb from tasks where key = $1`, [key, type, JSON.stringify(payload), JSON.stringify({ agent, session_id: "s" })]);
const idOf = async (key: string) => (await raw.query(`select id from tasks where key = $1`, [key])).rows[0].id as string;
const pidOf = async (slug: string) => (await raw.query(`select id from projects where slug = $1`, [slug])).rows[0].id as string;
const eventsOf = async (key: string, type: string) => (await raw.query(`select payload from events where task_key = $1 and type = $2 order by id`, [key, type])).rows.map((r) => r.payload as Json);
const acceptedBy = async (key: string) => (await eventsOf(key, one.STEP_ACCEPTED_EVENT)).map((e) => e.by as string);

async function initiative(project: string, title: string, n: number, pr: number) {
  const url = `https://github.com/acme/${project}/pull/${pr}`;
  const branch = `plania/${project}-${pr}`;
  const actor = { actor: { agent: `po-${project}`, session_id: "po-join" } };
  const i = ((await writes.createTask(db, { project, kind: "initiative", title } as never, actor)) as Json).key as string;
  const steps: string[] = [];
  for (let k = 1; k <= n; k++) steps.push(((await writes.createTask(db, { project, title: `${title} paso ${k}`, parent_key: i, phase: k, scope: "s", checks: ["c"], work_type: "code" } as never, actor)) as Json).key as string);
  await raw.query(`update tasks set status = 'Active', branch = $2, pr_url = $3 where key = $1`, [i, branch, url]);
  await ev(i, one.ONE_BRANCH_EVENT, { branch, from: null, step_id: null });
  await raw.query(
    `insert into pull_requests (project_id, repo, number, url, title, task_id, state, ci_state, head_sha, head_branch, base_branch, changed_files) select project_id, $2, $3, $4, 'pr', id, 'open', 'none', $5, $6, 'sandbox', 3 from tasks where key = $1`,
    [i, `acme/${project}`, pr, url, sha("9"), branch],
  );
  return { i, steps, url, branch, pr, project };
}
type Ini = Awaited<ReturnType<typeof initiative>>;

/** What finish writes for a step on one branch, Taller's delivery in the project thread, and a passing result of the
 *  builder's own on `resultAt` (the delivered commit unless said). Returns the delivery message's id. */
async function deliver(ini: Ini, key: string, to: string, files: string[], resultAt: string | null = to): Promise<string> {
  const id = await idOf(key);
  const range = await one.nextStepRange(db, id, { initiativeId: await idOf(ini.i), branch: ini.branch }, to);
  if (range) await ev(key, one.STEP_COMMITS_EVENT, range, `taller-${ini.project}`);
  diffs.set(range?.from ? `${range.from}..${to}` : `base...${to}`, files);
  diffs.set(`base...origin/${ini.branch}`, [...new Set([...(diffs.get(`base...origin/${ini.branch}`) ?? []), ...files])]);
  await raw.query(`update tasks set status = 'In review', status_changed_at = now(), pr_url = $2, branch = $3, owner = null, lease_until = null, cambio = 'se_ve' where key = $1`, [key, ini.url, ini.branch]);
  await raw.query(`update checks set done = true, done_at = now() where task_id = $1`, [id]);
  if (resultAt)
    await raw.query(
      `insert into results (task_id, kind, verdict, cite, counts, commit, branch, actor) select id, 'test', 'pass', 'pnpm test', '{"pass":12,"fail":0}'::jsonb, $2, $3, $4::jsonb from tasks where key = $1`,
      [key, resultAt, ini.branch, JSON.stringify({ agent: `taller-${ini.project}` })],
    );
  const thread = (await raw.query(`select id from threads where kind = 'project' and project_id = (select id from projects where slug = $1)`, [ini.project])).rows[0].id;
  const title = (await raw.query(`select title from tasks where key = $1`, [key])).rows[0].title;
  return (await raw.query(`insert into thread_messages (thread_id, author_agent, author_role, body, links) values ($1, $2, 'taller', 'Listo para revisar.', $3::jsonb) returning id`, [thread, `taller-${ini.project}`, JSON.stringify([{ kind: "ticket", ref: key, title }, { kind: "pr", ref: ini.url, title: "PR" }])])).rows[0].id as string;
}

async function cards(project: string): Promise<Json[]> {
  clearAloneCacheForTests();
  const all = await decisionsRead(db);
  await markAlone(db, all, { git: fakeGit as never });
  return all.filter((d) => d.project === project && d.state === null) as Json[];
}
const laneCheck = (ok: boolean) => [{ name: "test", command: "pnpm test", ok, exit_code: ok ? 0 : 1, duration_s: 3, tail: ok ? "" : "1 failing" }];

test("b: the product owner approves a step on the verification of its delivered commit: missing never approves, running waits, failed never approves, a pass approves", async () => {
  const w = AUTO_ACCEPT_WORDS.es;
  const pid = await pidOf("verde");
  const ini = await initiative("verde", "Carrito", 2, 80);
  const step = ini.steps[0]!;
  const t = (await db.query.tasks.findFirst({ where: (x, { eq }) => eq(x.key, step) }))!;
  const p = (await db.query.projects.findFirst({ where: (x, { eq }) => eq(x.slug, "verde") }))!;
  // The builder's own passing result is on the delivered commit: what «green» used to be read from.
  const msg = await deliver(ini, step, sha("1"), ["src/app/carrito/page.tsx"]);

  // No verification of that commit although the delivery has a list the lane runs: never approved on the record.
  assert.equal(await commitChecks(db, p, t, sha("1"), { git: fakeGit as never }), "missing");
  let pass = await sweepAutoAccept(db);
  assert.deepEqual(pass.accepted, []);
  assert.deepEqual(pass.held.map((h) => h.reason), [w.checksMissing]);
  assert.deepEqual(await acceptedBy(step), []);

  // Queued, then running: it waits. No card for the owner, nothing approved, and the accept itself refuses the commit.
  const asked = await requestVerification(db, { projectId: pid, commit: sha("1"), scope: "step", items: LIST, task: { id: t.id, key: step }, branch: ini.branch });
  assert.equal(asked.state, "queued");
  for (const status of ["queued", "running"] as const) {
    await setVerification(db, asked.id!, { status });
    assert.equal(await commitChecks(db, p, t, sha("1")), "running");
    pass = await sweepAutoAccept(db);
    assert.deepEqual([pass.accepted, pass.held], [[], []], `${status}: not offered to anyone`);
    assert.deepEqual((await cards("verde")).filter((d) => d.ref === step), [], "no card while its checks run");
    const direct = (await threadAction(db, await resolveThread(db, "verde"), { message_id: msg, action: "aceptar" }, "po")) as Json;
    assert.deepEqual([direct.error, direct.hint], ["CHECKS_NOT_PASSED", VERIFICATION_WORDS.es.running]);
  }
  assert.deepEqual(await acceptedBy(step), []);

  // Failed and still In review (the lane could not send it back): the card holds, nobody approves it.
  await setVerification(db, asked.id!, { status: "fail", source: "lane", checks: laneCheck(false), output: "1 failing", endedAt: new Date() });
  assert.equal(await commitChecks(db, p, t, sha("1")), "failed");
  assert.equal(await atEnd.stepChecks({ evidence: { verdict: "pass", kind: "test", cite: "x", pass: 12, fail: 0, at: "" }, verify: null, checks: null } as never, async () => true, async () => "failed"), "failed", "the builder's own pass does not outvote the lane");
  pass = await sweepAutoAccept(db);
  assert.deepEqual(pass.accepted, []);
  assert.deepEqual(pass.held.map((h) => h.reason), [VERIFICATION_WORDS.es.failed("test")]);
  assert.equal(((await threadAction(db, await resolveThread(db, "verde"), { message_id: msg, action: "aceptar" }, "po")) as Json).error, "CHECKS_NOT_PASSED");
  assert.deepEqual(await acceptedBy(step), []);

  // The machine could not run them: an error is not green either.
  await setVerification(db, asked.id!, { status: "error", hold: "no pude preparar una copia limpia", checks: [] });
  assert.equal(await commitChecks(db, p, t, sha("1")), "failed");
  assert.deepEqual((await sweepAutoAccept(db)).accepted, []);

  // The commit passes: approved, in the product owner's name.
  await recordVerification(db, { projectId: pid, commit: sha("1"), scope: "step", source: "lane", ok: true, items: LIST, checks: laneCheck(true), task: { id: t.id, key: step }, branch: ini.branch });
  assert.equal((await verificationOf(db, pid, sha("1"))).state, "pass");
  pass = await sweepAutoAccept(db);
  assert.deepEqual(pass.accepted, [step]);
  assert.deepEqual(await acceptedBy(step), ["po"]);

  // Step 2: the builder's result on record is of an older commit; the lane's pass on the delivered commit is the pass
  // on the last commit.
  const second = ini.steps[1]!;
  const t2 = (await db.query.tasks.findFirst({ where: (x, { eq }) => eq(x.key, second) }))!;
  await deliver(ini, second, sha("2"), ["src/app/carrito/total.tsx"], sha("0"));
  await recordVerification(db, { projectId: pid, commit: sha("2"), scope: "step", source: "lane", ok: true, items: LIST, checks: laneCheck(true), task: { id: t2.id, key: second }, branch: ini.branch });
  pass = await sweepAutoAccept(db);
  assert.deepEqual(pass.accepted, [second]);
  assert.deepEqual(await acceptedBy(second), ["po"]);
});

test("PLA-348: a step on one branch whose own commit passed is approved while the pull request's checks run again for a sibling; a failed run of theirs still holds", async () => {
  const pid = await pidOf("verde");
  const ini = await initiative("verde", "Lista de deseos", 3, 84);
  const [a, b, c] = ini.steps as [string, string, string];
  const task = async (key: string) => (await db.query.tasks.findFirst({ where: (x, { eq }) => eq(x.key, key) }))!;
  const lanePass = async (key: string, commit: string) => recordVerification(db, { projectId: pid, commit, scope: "step", source: "lane", ok: true, items: LIST, checks: laneCheck(true), task: { id: (await task(key)).id, key }, branch: ini.branch });
  // The pull request is checked at the branch's newest commit (a sibling's), and that run is still going.
  await raw.query(`update pull_requests set ci_state = 'pending' where number = $1 and repo = 'acme/verde'`, [ini.pr]);

  // Its own commit has not passed yet: it waits, as before.
  await deliver(ini, a, sha("c"), ["src/app/deseos/page.tsx"]);
  let pass = await sweepAutoAccept(db);
  assert.deepEqual(pass.accepted, []);
  const holdsBefore = (await eventsOf(a, atEnd.AT_END_EV.held)).length;
  // Its own commit passed in the lane: approved now, not when the sibling's run ends.
  await lanePass(a, sha("c"));
  pass = await sweepAutoAccept(db);
  assert.deepEqual([pass.accepted, pass.held], [[a], []]);
  assert.deepEqual(await acceptedBy(a), ["po"]);
  assert.equal((await eventsOf(a, atEnd.AT_END_EV.held)).length, holdsBefore, "no hold was written for a wait that was not its own");

  // The rule, alone: only a step on one branch with a pass of its own skips the wait.
  const ticket = { evidence: { verdict: "pass", kind: "test", cite: "x", pass: 3, fail: 0, at: "" }, verify: null, checks: { ci: "pending" } } as never;
  assert.equal(await atEnd.stepChecks(ticket, async () => false, async () => "pass", { oneBranch: true }), "green");
  assert.equal(await atEnd.stepChecks(ticket, async () => false, async () => "pass"), "running", "a pull request of its own waits for its checks");
  assert.equal(await atEnd.stepChecks(ticket, async () => true, async () => "running", { oneBranch: true }), "running");
  assert.equal(await atEnd.stepChecks(ticket, async () => true, async () => "unasked", { oneBranch: true }), "running", "no lane result: the pull request's checks are the only ones");

  // Two sweeps asked for at once (the heartbeat's and the one a passed verification asks for) approve it once.
  await deliver(ini, b, sha("d"), ["src/app/deseos/total.tsx"]);
  await lanePass(b, sha("d"));
  kickAutoAccept(db);
  const both = await Promise.all([sweepAutoAccept(db), sweepAutoAccept(db)]);
  await autoAcceptSettled();
  assert.deepEqual(await acceptedBy(b), ["po"], JSON.stringify(both));

  // The pull request's checks failed: that still holds a step, whatever the lane said of its commit.
  await raw.query(`update pull_requests set ci_state = 'failure' where number = $1 and repo = 'acme/verde'`, [ini.pr]);
  await deliver(ini, c, sha("e"), ["src/app/deseos/vacio.tsx"]);
  await lanePass(c, sha("e"));
  pass = await sweepAutoAccept(db);
  assert.deepEqual(pass.accepted, []);
  assert.equal(pass.held.length, 1);
  assert.deepEqual(await acceptedBy(c), []);
});

test("b: where the lane is not asked (no list, or the project keeps its checks inside finish) the read is the one it was", async () => {
  const p = (await db.query.projects.findFirst({ where: (x, { eq }) => eq(x.slug, "fotos") }))!;
  const ini = await initiative("fotos", "Sin lista", 1, 81);
  const t = (await db.query.tasks.findFirst({ where: (x, { eq }) => eq(x.key, ini.steps[0]!) }))!;
  assert.equal(await commitChecks(db, p, t, sha("7"), { git: fakeGit as never }), "unasked");
  const inFinish = { ...p, settings: { ...p.settings, qa: { verify: LIST, verify_on_finish: true } } };
  assert.equal(await commitChecks(db, inFinish as never, t, sha("7"), { git: fakeGit as never }), "unasked");
  const ticket = { evidence: { verdict: "pass", kind: "test", cite: "x", pass: 3, fail: 0, at: "" }, verify: null, checks: null } as never;
  assert.equal(await atEnd.stepChecks(ticket, async () => true, async () => "unasked"), "green");
  assert.equal(await atEnd.stepChecks(ticket, async () => false, async () => "unasked"), "missing");
  assert.equal(await atEnd.stepChecks(ticket, async () => false, async () => "pass"), "green");
  assert.equal(await atEnd.stepChecks(ticket, async () => true, async () => "running"), "running");
  assert.equal(await atEnd.stepChecks(ticket, async () => true, async () => "missing"), "missing");
});

test("d: a step of an initiative on one branch records no photo hold, with or without its marker, and with a photo check on", async () => {
  const pid = await pidOf("fotos");
  const ini = await initiative("fotos", "Galería", 1, 82);
  const step = ini.steps[0]!;
  await deliver(ini, step, sha("3"), ["src/app/galeria/page.tsx"]);
  // It shows a screen (a muestra) on a project Plania photographs, and its marker is not written yet (probador null):
  // read as any delivery it would wait for pictures of its own.
  await raw.query(`update tasks set muestra = $2::jsonb, probador = null where key = $1`, [step, JSON.stringify({ frase: "La galería", vistas: [{ key: "galeria", label: "Galería", path: "/galeria" }], pasos: [] })]);
  // And the owner has a photo check on: for any other delivery it holds the automatic accept.
  await raw.query(`insert into review_checks (project_id, name, what, runs_on, message, state, approved_at) values ($1, 'Mira el botón', 'El botón se ve entero.', 'photo', 'Mira el botón', 'active', now())`, [pid]);
  const [card] = (await cards("fotos")).filter((d) => d.ref === step);
  assert.ok(card, "the delivery is read");
  assert.deepEqual([card.photos_note ?? null, card.photos_pending ?? false], [null, false]);
  const pass = await sweepAutoAccept(db);
  assert.deepEqual(pass.accepted, [step], JSON.stringify(pass.held));
  assert.deepEqual(await eventsOf(step, atEnd.AT_END_EV.held), [], "no hold was recorded on the step");
  assert.deepEqual(await acceptedBy(step), ["po"]);
  await raw.query(`delete from review_checks where project_id = $1`, [pid]);
});

test("c: the owner's final card of an initiative on one branch carries its single before and after, in each of its states", async () => {
  const ini = await initiative("fotos", "Portada nueva", 2, 83);
  await deliver(ini, ini.steps[0]!, sha("a"), ["src/app/page.tsx"]);
  await deliver(ini, ini.steps[1]!, sha("b"), ["src/app/hero.tsx"]);
  assert.equal((await sweepAutoAccept(db)).accepted.length, 2);
  assert.equal((await sweepLandings(db)).find((o) => o.key === ini.i)?.outcome, "asked");
  const card = async () => (await cards("fotos")).find((d) => d.ref === ini.i && d.kind === "question")!;
  const first = await card();
  assert.ok(first?.final, "the owner's one card");
  const qid = String(first.id).replace(/^q-/, "");

  // none: no pass and none on its way. The card says so instead of drawing an empty pair; no reel of step pictures.
  assert.deepEqual([first.fotos?.state, first.fotos?.vistas, first.reel ?? null], ["none", [], null]);
  let ba = await finalBeforeAfter(db, [qid]);
  assert.deepEqual([ba.fotos.get(qid)?.key, ba.reels.has(qid)], [ini.i, false]);

  // tomando: the close is running.
  await ev(ini.i, CLOSE_EV.started, {});
  assert.equal((await card()).fotos.state, "tomando");

  // lista: the one pass, with the initiative's views and the steps that asked for each.
  const views = [
    { key: "portada", label: "Portada", path: "/", estado: null, steps: [ini.steps[0], ini.steps[1]] },
    { key: "precios", label: "Precios", path: "/precios", estado: null, steps: [ini.steps[1]] },
  ];
  await ev(ini.i, INITIATIVE_PHOTOS_EVENT, { commit: sha("b"), branch: ini.branch, before: { branch: "sandbox", commit: sha("0") }, views, ok: 4, failed: 0, nuevas: ["precios"], still_ids: [], error: null, run_ids: { antes: null, despues: null } });
  const lista = (await card()).fotos as Json;
  assert.deepEqual([lista.state, lista.stale, lista.commit, lista.vistas.map((v: Json) => v.key)], ["lista", false, sha("b"), ["portada", "precios"]]);
  assert.deepEqual(lista.vistas[1].steps, [ini.steps[1]]);
  assert.ok(lista.vistas[0].desktop && lista.vistas[0].phone, "El Probador's pair shape: both sides at each size");

  // stale: a step was delivered again after the pass.
  await raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload, created_at) select project_id, id, key, 'task.status', '{"agent":"taller-fotos","session_id":"s"}'::jsonb, '{"from":"Ready","to":"In review"}'::jsonb, now() + interval '1 minute' from tasks where key = $1`, [ini.steps[1]]);
  ba = await finalBeforeAfter(db, [qid]);
  assert.deepEqual([ba.fotos.get(qid)?.state, ba.fotos.get(qid)?.stale], ["lista", true]);
});

test("c: the screen draws the one before and after: its four states in plain Spanish, on the card, above the answer", () => {
  setLanguage("es");
  const vista = (key: string, kind: ui.FotosVista["kind"]) => ({ key, label: key, kind });
  assert.equal(ui.fotosView(null), null, "a card of another kind of initiative draws what it drew");
  assert.deepEqual(ui.fotosView({ state: "none", stale: false, error: null, vistas: [] }), { state: "none", line: "Esta iniciativa no tiene fotos del antes y el después: ningún paso dijo qué pantalla mostrar.", note: null, vistas: [], first: null });
  const tomando = ui.fotosView({ state: "tomando", stale: false, error: null, vistas: [] })!;
  assert.equal(tomando.state, "tomando");
  assert.match(tomando.line, /^Plania está tomando las fotos/);
  const set = [vista("inicio", "igual"), vista("carrito", "cambio"), vista("deseos", "nueva")];
  const lista = ui.fotosView({ state: "lista", stale: false, error: null, vistas: set })!;
  assert.deepEqual([lista.state, lista.line, lista.note, lista.first], ["lista", "3 pantallas de la iniciativa completa: 1 nueva, 1 cambió.", null, "deseos"]);
  assert.equal(ui.fotosView({ state: "lista", stale: false, error: null, vistas: [vista("inicio", "igual")] })!.line, "1 pantalla de la iniciativa completa.");
  assert.equal(ui.fotosView({ state: "lista", stale: false, error: "timeout", vistas: set })!.note, "Alguna foto no salió. Lo demás está completo.");
  const stale = ui.fotosView({ state: "lista", stale: true, error: null, vistas: set })!;
  assert.deepEqual([stale.state, stale.note], ["stale", "Estas fotos son de antes del último cambio. Plania las vuelve a tomar cuando termine de comprobarlo."]);
  const again = ui.fotosView({ state: "tomando", stale: true, error: null, vistas: set })!;
  assert.deepEqual([again.state, again.note], ["stale", "Estas fotos son de antes del último cambio. Plania está tomando las nuevas."]);
  // Nothing of the machine in the owner's words.
  const said = Object.values(ui.AL_FINAL_WORDS.es).filter((v): v is string => typeof v === "string").join(" ");
  assert.doesNotMatch(said, /sandbox|gate|commit|\bPR\b|rama/i);
  setLanguage("en");
  assert.match(ui.fotosView({ state: "tomando", stale: false, error: null, vistas: [] })!.line, /^Plania is taking the before and after pictures/);
  setLanguage("es");

  const card = src("ui/src/components/corriente/pendiente.tsx");
  assert.match(card, /\{d\.kind === "question" && d\.fotos && <FotosFinal f=\{d\.fotos\} \/>\}/);
  assert.ok(card.indexOf("<FotosFinal") < card.indexOf("<Options d={d}"), "the pictures come before the answer");
  const fotos = src("ui/src/components/corriente/fotos-final.tsx");
  // El Probador's own frame, both sides.
  assert.match(fotos, /import \{ Frame \} from "\.\/par";/);
  assert.match(fotos, /<Frame v=\{v\} width="desktop" side=\{side\} hi=\{false\} \/>/);
  assert.match(fotos, /data-fotos=\{view\.state\}/);
  assert.match(src("ui/src/components/corriente/entrega.tsx"), /import \{ Frame, type Pin \} from "\.\/par";/);
  // The CSS is in index.css, above the block that has to stay last, and no card gets a stripe on its left edge.
  const css = src("ui/src/index.css");
  const mine = css.slice(css.indexOf("/* PLA-I108 (join): the initiative's single before and after"), css.indexOf("/* PLA-I105-4: the builder's own photos"));
  assert.match(mine, /\.cor-fotos-par \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  assert.doesNotMatch(mine, /border-left/);
});
