// PLA-I99-4: one QA walk by an agent at the close. Once the close's checks and photos pass, Plania queues exactly one QA
// run for the whole initiative (the project's seat, or the shared one), with the goal, each step's Done when and the
// photo set. Its findings are stored with step, what and where; a failing verdict sends the named step back; the
// module review card shows the photo set and the findings. A step of an initiative gets no agent review of its own
// unless the always-asks rules flag it. The runner is injected (queueQa, runResult); git and the commands are fake.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { makeDb } = await import("../src/db/client.js");
const writes = await import("../src/mcp/writes.js");
const { setProject } = await import("../src/mcp/project.js");
const { findProject } = await import("../src/mcp/queries.js");
const close = { ...(await import("../src/runner/close.js")), ...(await import("../src/runner/close-ready.js")) };
const closeQa = await import("../src/runner/close-qa.js");
const qa = await import("../src/runner/qa.js");
const { moduleCloses } = await import("../src/api/module-review.js");
const { worktreePathFor } = await import("../src/runner/worktree.js");
const cierre = await import("../ui/src/lib/cierre.js");
(globalThis as { React?: unknown }).React = React;
const pendiente = (await import(new URL("../ui/src/components/corriente/pendiente.tsx", import.meta.url).href)) as Record<string, any>;

type Json = Record<string, any>;
let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
const scratch = mkdtempSync(path.join(tmpdir(), "plania-i99-4-"));
const ROOT = path.join(scratch, "worktrees");
const REPO = path.join(scratch, "repo");
const A = { actor: { agent: "test-agent", session_id: "s-i99-4" } };
const HEAD = "e1e2e3e4e5e6e7e8e9e0f1f2f3f4f5f6f7f8f9f0";

const repo = { branch: "plania/zig-x" };
const git = async (args: string[]) => {
  if (args[0] === "rev-parse" && args[1] === "--abbrev-ref") return { code: 0, stdout: `${repo.branch}\n`, stderr: "" };
  if (args[0] === "rev-parse" && args[1] === "HEAD") return { code: 0, stdout: `${HEAD}\n`, stderr: "" };
  // PLA-I125-7: the files the change touches, and how many lines each has at its commit.
  if (args[0] === "diff") return { code: broken ? 128 : 0, stdout: broken ? "" : Object.keys(CHANGED).join("\0"), stderr: "" };
  if (args[0] === "fetch" && offline && args[2] === repo.branch) return { code: 128, stdout: "", stderr: "fatal: unable to access" };
  // As git does: without -z a name with an accent comes quoted and escaped.
  if (args[0] === "log" && args.includes("--no-merges")) {
    logs += 1;
    const z = args.includes("-z");
    const quoted = (f: string) => (/[^ -~]/.test(f) ? `"${[...Buffer.from(f)].map((c) => (c > 126 ? `\\${c.toString(8)}` : String.fromCharCode(c))).join("")}"` : f);
    return { code: 0, stdout: (TOUCHED[args.at(-1)!] ?? []).map((f) => (z ? f : quoted(f))).join(z ? "\0" : "\n"), stderr: "" };
  }
  if (args[0] === "merge") await duringFetch?.();
  if (args[0] === "merge-base") return { code: older.has(args[2]!) ? 0 : 1, stdout: "", stderr: "" };
  if (args[0] === "grep") { const f = args.at(-1)!.replace(":(literal)", ""); return { code: 0, stdout: `${args.at(-3)}:${f}:${CHANGED[f]}\n`, stderr: "" }; }
  return { code: 0, stdout: "", stderr: "" };
};
const CHANGED: Record<string, number> = { "src/agenda/form.tsx": 40, "src/agenda/save.ts": 20, "app/(citas)/[id]/page.tsx": 9 };
// Each delivered range («from..to») and the files its commits touched; and whether git can compare the change.
const TOUCHED: Record<string, string[]> = {};
let broken = false;
let offline = false;
let logs = 0;
// What happens while the close fetches, and the commits its read is on top of.
let duringFetch: (() => Promise<unknown>) | null = null;
const older = new Set<string>();
// The injected runner: queueQa records every run it is asked for; runResult answers what the test says.
const queued: { qa: string; key: string }[] = [];
const runs = new Map<string, { status: string; text: string | null }>();
let held: string | null = null;
const deps = () =>
  ({
    exec: async () => ({ code: 0, stdout: "", stderr: "" }),
    git,
    env: { HOME: scratch, PATH: "/usr/bin:/bin" },
    appEnv: () => new Map<string, string>(),
    load: () => 0,
    worktreeRoot: ROOT,
    probadorBusy: () => false,
    wait: true,
    queueQa: async (input: { qa: { slug: string }; key: string }) => {
      if (held) return { held };
      queued.push({ qa: input.qa.slug, key: input.key });
      const runId = `0000000${queued.length}-0000-4000-8000-000000000000`;
      runs.set(runId, { status: "queued", text: null });
      return { runId };
    },
    runResult: async (id: string) => runs.get(id) ?? null,
  }) as never;
const sweep = (minutes = 0) => close.sweepCloses(db, new Date(Date.now() + minutes * 60_000), deps());
const eventsOf = async (key: string, type: string) => (await raw.query(`select payload from events where task_key = $1 and type = $2 order by id`, [key, type])).rows.map((r) => r.payload as Json);
const statusOf = async (key: string) => (await raw.query(`select status from tasks where key = $1`, [key])).rows[0].status as string;
const idOf = async (key: string) => (await raw.query(`select id from tasks where key = $1`, [key])).rows[0].id as string;
const lastRun = () => [...runs.keys()].at(-1)!;
const report = (r: Json) => "Walked it.\n```close-report\n" + JSON.stringify(r) + "\n```";

let n = 0;
async function initiative(steps: number): Promise<{ key: string; steps: string[] }> {
  n += 1;
  const i = (await writes.createTask(db, { project: "zigzag", kind: "initiative", title: `Agenda ${n}`, scope: "PRD", summary: "Reservar una cita en un minuto", next_action: "na" } as never, A)) as Json;
  await raw.query(`update tasks set status = 'Active' where key = $1`, [i.key]);
  const keys: string[] = [];
  for (let s = 1; s <= steps; s++) keys.push(((await writes.createTask(db, { project: "zigzag", title: `Paso ${s} de la agenda ${n}`, scope: "s", checks: [`Se ve el paso ${s}`], work_type: "code", status: "Ready", parent_key: i.key, phase: s } as never, A)) as Json).key);
  mkdirSync(worktreePathFor(ROOT, "zigzag", i.key), { recursive: true });
  for (const k of keys) {
    await raw.query(`update tasks set status = 'In review', status_changed_at = now(), branch = $2 where key = $1`, [k, `plania/${k.toLowerCase()}`]);
    await raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload) select project_id, id, key, 'task.status', $2, $3 from tasks where key = $1`, [k, JSON.stringify({ agent: "taller", session_id: "t" }), JSON.stringify({ from: "In progress", to: "In review" })]);
  }
  repo.branch = `plania/${keys.at(-1)!.toLowerCase()}`;
  return { key: i.key, steps: keys };
}

before(async () => {
  raw = await resetTestDb();
  ({ db, close: closeDb } = makeDb());
  mkdirSync(REPO, { recursive: true });
  const p = await findProject(db, "zigzag");
  // No close entries and no photo set: the close is the QA walk alone.
  await setProject(db, { project: "zigzag", version: p.version, settings: { qa: { verify: [{ name: "test", command: "pnpm test" }] } } } as never, A);
  await raw.query(`update projects set settings = settings || $2::jsonb, runs_paused = false where slug = $1`, ["zigzag", JSON.stringify({ local: { repo_path: REPO } })]);
  await raw.query(`update runner_settings set company_paused = false`);
  await raw.query(`insert into agents (slug, name, role, kind, adapter, project_id, role_template) values ('qa-zz', 'QA Zigzag', 'qa', 'bot', 'claude_code', $1, 'qa')`, [p.id]);
});
beforeEach(async () => {
  queued.length = 0;
  runs.clear();
  held = null;
  await raw.query(`update tasks set status = 'Done' where kind = 'initiative' and status <> 'Done'`);
});
after(async () => {
  await closeDb?.();
  await raw?.end();
  rmSync(scratch, { recursive: true, force: true });
});

test("check 1: the close starts exactly one QA run per initiative, and passes on its report with the findings stored", async () => {
  const i = await initiative(2);
  const id = await idOf(i.key);
  assert.equal(await close.closeCleared(db, await findProject(db, "zigzag"), id), false, "a QA seat makes a close needed");
  held = "skipped: usage hold";
  await sweep();
  assert.equal(queued.length, 0, "the runner's hold: nothing queued yet");
  assert.equal((await eventsOf(i.key, "close.checked")).length, 1, "the checks are not run again while QA waits");
  held = null;
  await sweep();
  assert.deepEqual(queued, [{ qa: "qa-zz", key: i.key }]);
  runs.get(lastRun())!.status = "running";
  for (let k = 0; k < 3; k++) await sweep(k);
  assert.equal(queued.length, 1, "a running QA run is waited for, never queued again");
  runs.set(lastRun(), {
    status: "ok",
    text: report({ verdict: "pass", notes: "Recorrí la agenda entera.", findings: [{ step: i.steps[1], what: "El botón dice «Guardar» y el título «Reservar»", where: "src/agenda/form.tsx:30", blocks: false }] }),
  });
  await sweep();
  const passed = await eventsOf(i.key, "close.passed");
  assert.equal(passed.length, 1);
  assert.deepEqual(passed[0]!.qa.findings, [{ step: i.steps[1], what: "El botón dice «Guardar» y el título «Reservar»", where: "src/agenda/form.tsx:30", blocks: false }]);
  assert.equal(passed[0]!.qa.verdict, "pass");
  assert.equal(await close.closeCleared(db, await findProject(db, "zigzag"), id), true);
  for (let k = 0; k < 3; k++) await sweep(60 + k);
  assert.equal(queued.length, 1, "exactly one QA run for the close");
  const res = (await raw.query(`select verdict, cite from results where task_id = $1`, [id])).rows;
  assert.equal(res.length, 1);
  assert.match(res[0].cite, /QA de la iniciativa completa: pasó, 1 hallazgo/);
});

test("check 2: a failing verdict sends the step its blocking finding names back with the finding, and asks nobody", async () => {
  const i = await initiative(3);
  await sweep();
  const [a, b, c] = i.steps as [string, string, string];
  runs.set(lastRun(), {
    status: "ok",
    text: report({
      verdict: "fail",
      notes: "La reserva no llega a la lista.",
      findings: [
        { step: c, what: "Falta un espacio en el título", where: "Lista, foto de escritorio", blocks: false },
        { step: b, what: "Guardar una cita no la agrega a la lista", where: "src/agenda/save.ts:14", blocks: true },
      ],
    }),
  });
  await sweep();
  assert.equal(await statusOf(b), "Ready");
  assert.equal(await statusOf(a), "In review");
  assert.equal(await statusOf(c), "In review");
  const st = (await raw.query(`select payload from events where task_key = $1 and type = 'task.status' order by id desc limit 1`, [b])).rows[0].payload as Json;
  const note = String(st.note ?? (await raw.query(`select payload from events where task_key = $1 and type = 'note' order by id desc limit 1`, [b])).rows[0]?.payload.text ?? "");
  assert.match(note, /QA revisó «Agenda \d+» completa/);
  assert.match(note, /Guardar una cita no la agrega a la lista \(src\/agenda\/save\.ts:14\)/);
  assert.doesNotMatch(note, /Falta un espacio/, "only that step's findings");
  const failed = await eventsOf(i.key, "close.failed");
  assert.equal(failed.length, 1);
  assert.equal(failed[0]!.step, b);
  // PLA-I125-3: what it says about a photo in its report was confirmed by nobody: dropped and counted.
  assert.deepEqual([failed[0]!.qa.findings.map((f: Json) => f.step), failed[0]!.qa.dropped], [[b], 1]);
  assert.equal(Number((await raw.query(`select count(*)::int as n from questions q join tasks t on t.id = q.task_id where t.key = any($1)`, [[i.key, ...i.steps]])).rows[0].n), 0);
  // A fail that names no step that can go back reaches the owner as findings.
  await raw.query(`update tasks set status = 'In review' where key = $1`, [b]);
  await raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload) select project_id, id, key, 'task.status', $2, $3 from tasks where key = $1`, [b, JSON.stringify({ agent: "taller", session_id: "t" }), JSON.stringify({ from: "In progress", to: "In review" })]);
  await sweep();
  runs.set(lastRun(), { status: "ok", text: report({ verdict: "fail", notes: "x", findings: [{ step: "NADA-1", what: "Algo raro en general", where: "", blocks: true }] }) });
  await sweep();
  assert.equal((await eventsOf(i.key, "close.passed")).length, 1);
  assert.equal(queued.length, 2, "one QA run per close: the first, and the one after the step came back");
});

test("PLA-I125-7: only a real line of a file of the change is a place in the code: nothing else reaches the owner or sends a step back", async () => {
  const i = await initiative(2);
  await sweep();
  const [a, b] = i.steps as [string, string];
  const says = (where: string) => ({ step: a, what: `En ${where}`, where, blocks: true });
  const bad = ["pantalla /agenda (page.tsx:1)", "page.tsx:1", "src/otro.ts:3", "src/agenda/save.ts:21", "src/agenda/save.ts:0", "src/agenda/save.ts", "otra/src/agenda/save.ts:14", "src/agenda/save.tsx:14", "a las 14:30", "",
    // PLA-398: a count beside a file is not a line of it.
    "en src/agenda/save.ts: 3 botones no hacen nada", "src/agenda/save.ts: 2 dependencias", "src/agenda/save.ts:9999 y 2 más", "src/agenda/save.ts:9999, 3 botones", "https://github.com/x/y/blob/main/otra/src/agenda/save.ts#L12"];
  runs.set(lastRun(), { status: "ok", text: report({ verdict: "fail", notes: "", findings: bad.map(says) }) });
  await sweep();
  assert.deepEqual([await statusOf(a), await statusOf(b)], ["In review", "In review"]);
  const passed = (await eventsOf(i.key, "close.passed"))[0]!;
  assert.deepEqual([passed.qa.findings, passed.qa.dropped], [[], bad.length]);
  const j = await initiative(1);
  await sweep();
  const good = [
    "`app/(citas)/[id]/page.tsx:9`", "./src/agenda/save.ts:14-18", "src/agenda/save.ts:14, src/agenda/form.tsx:1",
    "src/agenda/save.ts:12 y src/agenda/form.tsx:3", "src/agenda/save.ts:12 (guardar)", "src/agenda/save.ts:12.", "src/agenda/save.ts:12–20", "src/agenda/save.ts:12, 40", "src/agenda/save.ts:40, 12",
    "En guardar (src/agenda/save.ts:12), al volver", "src/agenda/save.ts#L12", "src/agenda/save.ts, línea 12", "src/agenda/save.ts:14, page.tsx:1",
    "https://github.com/x/y/blob/0123abc/src/agenda/save.ts#L12", `https://github.com/x/y/blob/${repo.branch}/src/agenda/save.ts#L12-L14`, "src\\agenda\\save.ts:12", "src/agenda/save.ts en la línea 12, src/agenda/form.tsx on line 3", "src/agenda/save.ts: líneas 12 y 14", "src/agenda/save.ts:12 usa un valor viejo", "src/agenda/save.ts:12:5",
  ];
  runs.set(lastRun(), { status: "ok", text: report({ verdict: "pass", notes: "", findings: good.map((w) => ({ ...says(w), step: j.steps[0], blocks: false })) }) });
  await sweep();
  assert.deepEqual((await eventsOf(j.key, "close.passed"))[0]!.qa.findings.map((f: Json) => f.where), good);
});

test("PLA-398: when the change cannot be compared nothing is lost and nothing goes back: the finding reaches the owner marked as not checked", async () => {
  const i = await initiative(1);
  await sweep();
  broken = true;
  runs.set(lastRun(), { status: "ok", text: report({ verdict: "fail", notes: "", findings: [{ step: i.steps[0], what: "No guarda", where: "src/otro.ts:3", blocks: true }, { step: i.steps[0], what: "Se ve feo", where: "la foto", blocks: false }, { step: i.steps[0], what: "Botones", where: "pantalla: 3 botones", blocks: true }, { step: i.steps[0], what: "Aquí", where: "http://localhost:3000/agenda", blocks: true }] }) });
  await sweep();
  broken = false;
  assert.equal(await statusOf(i.steps[0]!), "In review");
  assert.equal((await eventsOf(i.key, "close.failed")).length, 0);
  const [passed] = await eventsOf(i.key, "close.passed");
  assert.deepEqual([passed!.qa.findings.map((f: Json) => [f.what, f.step, f.unchecked]), passed!.qa.dropped, passed!.qa.unchecked], [[["No guarda", null, true]], 3, true]);
  assert.deepEqual(cierre.cierreHallazgos({ findings: passed!.qa.findings } as never, "es").map((x) => [x.bloquea, x.etiqueta]), [[false, "Sin comprobar"]]);
  const { rows } = await raw.query("select cite from results where task_id = $1", [await idOf(i.key)]);
  assert.match(rows[0].cite, /no se pudo comprobar/i);
});

test("PLA-I125-7: a finding goes back to the step that touched the file, whatever step it names", async () => {
  const i = await initiative(3);
  const [a, b, c] = i.steps as [string, string, string];
  const range = (key: string, from: string, to: string, files: string[]) => {
    TOUCHED[`${from.repeat(40)}..${to.repeat(40)}`] = files;
    return raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload) select project_id, id, key, 'step.commits', '{}'::jsonb, $2 from tasks where key = $1`, [key, JSON.stringify({ from: from.repeat(40), to: to.repeat(40), branch: "x" })]);
  };
  await range(a, "0", "1", ["src/agenda/form.tsx"]);
  await range(b, "1", "2", ["src/agenda/save.ts"]);
  // Delivered again: what its first delivery touched is still its own.
  await range(a, "2", "3", ["app/(citas)/[id]/page.tsx"]);
  await sweep();
  runs.set(lastRun(), {
    status: "ok",
    text: report({ verdict: "fail", notes: "", findings: [
      { step: a, what: "No guarda", where: "src/agenda/save.ts:14", blocks: true },
      { step: a, what: "Botón sin nombre", where: "src/agenda/form.tsx:3", blocks: false },
      { step: c, what: "De quien no se sabe", where: "src/agenda/form.tsx:4", blocks: false },
    ] }),
  });
  await sweep();
  assert.deepEqual([await statusOf(a), await statusOf(b), await statusOf(c)], ["In review", "Ready", "In review"]);
  const [failed] = await eventsOf(i.key, "close.failed");
  assert.deepEqual([failed!.step, failed!.qa.findings.map((f: Json) => f.step)], [b, [b, a, c]]);
});

test("PLA-I125-7: a delivery and a push that arrive while the close reads the branch: what it read is the head, unless it is behind", async () => {
  const { initiativeHead } = await import("../src/captures/version.js");
  for (const [to, behind] of [["a", false], ["b", true]] as const) {
    // Whatever else is due closes first: the hook is this one's.
    await sweep();
    const i = await initiative(1);
    const commit = to.repeat(40);
    if (!behind) older.add(commit);
    duringFetch = async () => {
      duringFetch = null;
      // A real fetch takes longer than a millisecond, which is as fine as times are read.
      await new Promise((r) => setTimeout(r, 5));
      await raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload) select project_id, id, key, 'step.commits', '{}'::jsonb, $2 from tasks where key = $1`, [i.steps[0], JSON.stringify({ from: null, to: commit, branch: "x" })]);
    };
    await sweep();
    assert.equal(await initiativeHead(db, await idOf(i.key)), behind ? commit : HEAD);
  }
});

test("PLA-398: the files a step touched are read whole, accents and all, and only when there is a finding to place", async () => {
  const i = await initiative(2);
  const [a, b] = i.steps as [string, string];
  CHANGED["src/agenda/sesión.ts"] = 5;
  const span = [`${"4".repeat(40)}`, `${"5".repeat(40)}`];
  TOUCHED[span.join("..")] = ["src/agenda/sesión.ts"];
  await raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload) select project_id, id, key, 'step.commits', '{}'::jsonb, $2 from tasks where key = $1`, [b, JSON.stringify({ from: span[0], to: span[1], branch: "x" })]);
  TOUCHED[`${"3".repeat(40)}..${span[0]}`] = ["src/agenda/form.tsx"];
  await raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload) select project_id, id, key, 'step.commits', '{}'::jsonb, $2 from tasks where key = $1`, [a, JSON.stringify({ from: "3".repeat(40), to: span[0], branch: "x" })]);
  await sweep();
  runs.set(lastRun(), { status: "ok", text: report({ verdict: "fail", notes: "", findings: [{ step: a, what: "Se cierra", where: "src/agenda/sesión.ts:2", blocks: true }] }) });
  await sweep();
  delete CHANGED["src/agenda/sesión.ts"];
  assert.deepEqual([await statusOf(a), await statusOf(b)], ["In review", "Ready"]);
  logs = 0;
  const j = await initiative(1);
  await raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload) select project_id, id, key, 'step.commits', '{}'::jsonb, $2 from tasks where key = $1`, [j.steps[0], JSON.stringify({ from: span[0], to: span[1], branch: "x" })]);
  await sweep();
  runs.set(lastRun(), { status: "ok", text: report({ verdict: "pass", notes: "", findings: [] }) });
  await sweep();
  assert.equal((await eventsOf(j.key, "close.passed")).length, 1);
  assert.equal(logs, 0);
});

test("PLA-398: a branch that could not be fetched is not checked at the version left over from before", async () => {
  const i = await initiative(1);
  offline = true;
  await sweep();
  offline = false;
  assert.equal((await eventsOf(i.key, "close.started")).length, 0);
  assert.match((await eventsOf(i.key, "close.retry"))[0]!.reason, /no se pudo traer/i);
});

test("a QA run that ends without a report is tried once more; then the owner reviews with the photos", async () => {
  const i = await initiative(1);
  await sweep();
  runs.set(lastRun(), { status: "ok", text: "I looked around." });
  await sweep();
  assert.equal(queued.length, 2);
  runs.set(lastRun(), { status: "fail", text: null });
  await sweep();
  assert.equal(queued.length, 2);
  const passed = (await eventsOf(i.key, "close.passed"))[0]!;
  assert.match(passed.qa.error, /QA no dejó su informe/);
});

test("the QA run is told the goal, each step's Done when and the photo files; parseCloseReport keeps only known steps", async () => {
  const i = await initiative(2);
  const p = await findProject(db, "zigzag");
  const still = (
    await raw.query(
      `insert into capture_stills (project_id, task_id, run_id, page_key, page_label, path, viewport, width, status, file, commit, actor)
       values ($1, $2, gen_random_uuid(), 'home', 'Inicio', '/', 'desktop', 1440, 'ok', $3, $4, '{"agent":"plania"}') returning id`,
      [p.id, await idOf(i.key), `${"a".repeat(64)}.png`, HEAD],
    )
  ).rows[0].id as string;
  await raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload) values ($1, $2, $3, 'close.qa_queued', '{"agent":"plania"}', $4)`, [
    p.id,
    await idOf(i.key),
    i.key,
    JSON.stringify({ run_id: "11111111-1111-4111-8111-111111111111", commit: HEAD, branch: "plania/x", still_ids: [still], checks: [] }),
  ]);
  const brief = await closeQa.closeQaBriefFor(db, "11111111-1111-4111-8111-111111111111", "/wt");
  assert.ok(brief);
  assert.match(brief.prompt, /Reservar una cita en un minuto/);
  assert.match(brief.prompt, new RegExp(`${i.steps[0]}: Paso 1 de la agenda`));
  assert.match(brief.prompt, /1\. Se ve el paso 2/);
  assert.match(brief.prompt, new RegExp(`Inicio \\(/, desktop\\): .*${"a".repeat(64)}\\.png`));
  assert.match(brief.prompt, /```close-report/);
  assert.equal(await closeQa.closeQaBriefFor(db, "22222222-2222-4222-8222-222222222222", "/wt"), null, "another run is not the close's");
  const r = closeQa.parseCloseReport(report({ verdict: "fail", notes: "n", findings: [{ step: i.steps[0]!.toLowerCase(), what: "w", where: "x", blocks: true }, { step: "OTRO-9", what: "v", where: "", blocks: false }] }), i.steps);
  assert.deepEqual(r?.findings.map((f) => f.step), [i.steps[0], null]);
  assert.equal(closeQa.parseCloseReport(report({ verdict: "fail", notes: "n", findings: [{ step: i.steps[0], what: "w", where: "", blocks: false }] }), i.steps)?.verdict, "pass", "a fail with nothing blocking is a pass with notes");
  assert.equal(closeQa.parseCloseReport("no block", i.steps), null);
});

test("check 3: the module review card carries the findings, said in plain Spanish", async () => {
  const i = await initiative(1);
  const p = await findProject(db, "zigzag");
  const id = await idOf(i.key);
  const stills: string[] = [];
  for (const [label, vp] of [["Agenda", "phone"], ["Inicio", "desktop"]] as const)
    stills.push(
      (
        await raw.query(
          `insert into capture_stills (project_id, task_id, run_id, page_key, page_label, path, viewport, width, status, file, commit, actor)
           values ($1, $2, gen_random_uuid(), $3, $3, '/', $4, 390, 'ok', $5, $6, '{"agent":"plania"}') returning id`,
          [p.id, id, label, vp, `${"b".repeat(63)}${stills.length}.png`, HEAD],
        )
      ).rows[0].id,
    );
  await raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload) values ($1, $2, $3, 'close.passed', '{"agent":"plania"}', $4)`, [
    p.id,
    id,
    i.key,
    JSON.stringify({ commit: HEAD, photos: { still_ids: stills }, qa: { verdict: "pass", notes: "ok", findings: [{ step: i.steps[0], what: "El título se corta en el teléfono", where: "Agenda, foto del teléfono", blocks: false }], run_id: null } }),
  ]);
  const qid = "33333333-3333-4333-8333-333333333333";
  await raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload) values ($1, $2, $3, 'modulo.revision', '{"agent":"plania"}', $4)`, [p.id, id, i.key, JSON.stringify({ question_id: qid, steps: i.steps })]);
  const card = (await moduleCloses(db, [qid])).get(qid)!;
  assert.deepEqual(card.photos.map((f) => [f.label, f.viewport, f.commit]), [["Agenda", "phone", HEAD], ["Inicio", "desktop", HEAD]], "PLA-I125-1: the close's photos of the version he is asked about reach the card's data");
  assert.equal(card.findings[0]!.step_title, "Paso 1 de la agenda " + n);
  const h = cierre.cierreHallazgos(card, "es");
  assert.deepEqual(h[0], { donde: `En «Paso 1 de la agenda ${n}»`, texto: "El título se corta en el teléfono", lugar: "Agenda, foto del teléfono", bloquea: false, etiqueta: "Nota" });
  assert.equal(cierre.cierreQaLinea(card, "es"), "QA revisó la iniciativa completa: 1 hallazgo");
  assert.equal(cierre.cierreQaLinea({ qa: false, findings: [] }, "es"), null);
  assert.deepEqual(cierre.cierreHallazgos({ findings: [{ step: null, step_title: null, what: "a", where: "", blocks: false }, { step: null, step_title: null, what: "b", where: "", blocks: true }] }, "es").map((x) => [x.texto, x.etiqueta, x.donde]), [["b", "Hay que corregirlo", "En la iniciativa"], ["a", "Nota", "En la iniciativa"]]);
  const html = renderToStaticMarkup(React.createElement(pendiente.Cierre, { c: card }));
  assert.match(html, /QA revisó la iniciativa completa: 1 hallazgo/);
  assert.doesNotMatch(html, /En «Paso 1 de la agenda \d+»/, "the findings fold behind «Ver»");
  assert.equal((html.match(/<img /g) ?? []).length, 0, "PLA-I109-4: no photos of the project's pages");
  assert.doesNotMatch(html, /ZIG-|PLA-|sandbox/i, "no keys or branch words on the screen");
});

test("a step of an initiative gets no agent review of its own; a standalone ticket and an always-asks step do", async () => {
  const p = await findProject(db, "zigzag");
  const i = await initiative(1);
  const [step] = (await raw.query(`select * from tasks where key = $1`, [i.steps[0]])).rows;
  const t = { ...step, parentId: step.parent_id, workspace: step.workspace, branch: step.branch, id: step.id, cambio: step.cambio, workType: step.work_type, kind: step.kind, key: step.key };
  assert.equal(await qa.reviewsAlone(db, p, { ...t, parentId: null } as never), true, "standalone");
  assert.equal(await qa.reviewsAlone(db, p, t as never), false, "a step: walked at its initiative's close");
  await raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload) values ($1, $2, $3, 'task.areas_touched', '{"agent":"plania"}', $4)`, [p.id, step.id, step.key, JSON.stringify({ files: ["src/pagos/cobro.ts"] })]);
  assert.equal(await qa.reviewsAlone(db, p, t as never), true, "payments: reviewed alone, as today");
});
