// PLA-I125-6: which proof the final review shows, best first, and what it says when a better one is missing (check 1); and
// the second round: only what changed since the owner's answer, with proof of the new version (check 2).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import type pg from "pg";
import { and, eq } from "drizzle-orm";
import { resetTestDb, useTestEnv } from "./helpers.js";
import { needs } from "./platform.js";
import { COSAS, sha, tarjeta, type Cosa } from "./tarjeta-fixture.js";

useTestEnv();
const TMP = mkdtempSync(path.join(tmpdir(), "plania-i125-6-"));
process.env.PLANIA_CAPTURES_DIR = TMP;
const { makeDb } = await import("../src/db/client.js");
const { tasks } = await import("../src/db/schema.js");
const { actOnDecision, decisionsRead } = await import("../src/api/company-decisions.js");
const { askModuleReview } = await import("../src/api/module-review.js");
const { findProject } = await import("../src/mcp/queries.js");
const { finalProof, finalResult } = await import("../src/captures/proof.js");
const { knowSala } = await import("../src/captures/escalera.js");
const { queVes } = await import("../ui/src/lib/escalera.js");
const { fotosDeIniciativa, staleOf } = await import("../ui/src/lib/fotos-cambio.js");
const { botones, cambiado, encabezado, noQuedo } = await import("../ui/src/lib/resultado.js");

type Json = Record<string, any>;
let raw: pg.Client;
let db: ReturnType<typeof makeDb>["db"];
let closeDb: () => Promise<void>;
let sala: Json | null = null;

before(async () => {
  raw = await resetTestDb();
  await raw.query(`insert into projects (slug, title, key_prefix, runs_paused, settings) values ('cine', 'Cine', 'CIN', false, '{"github":{"repo":"acme/cine"},"qa":{"enabled":false},"capture":{"start_command":"x {port}","port":4000,"pages":[{"key":"ficha","label":"Ficha","path":"/ficha"}]}}')`);
  ({ db, close: closeDb } = makeDb());
  knowSala(() => sala as never);
});
beforeEach(() => void (sala = null));
after(async () => {
  await closeDb?.();
  await raw?.end();
  rmSync(TMP, { recursive: true, force: true });
});

const failRoom = (key: string, commit: string, reason: string, owner: string) =>
  raw.query("update capture_rooms set state = 'failed', reason = $3, owner = $4 where commit = $2 and task_id = (select id from tasks where key = $1)", [key, commit, reason, owner]);
/** A photo of a step taken while it was being built, at an earlier commit. */
const look = (step: string, commit: string) =>
  raw.query(
    `insert into capture_stills (id, project_id, task_id, run_id, page_key, page_label, path, viewport, width, height, status, file, bytes, commit, actor, side)
     select $2, project_id, id, gen_random_uuid(), 'ficha', 'Ficha', '/ficha', 'desktop', 1440, 1100, 'ok', $3, 10, $4, '{"agent":"taller","session_id":"s"}'::jsonb, 'mira' from tasks where key = $1`,
    [step, randomUUID(), `${"3".repeat(64)}.png`, commit],
  );
const dropPhotos = (id: string) => raw.query("delete from capture_stills where task_id = $1 or task_id in (select id from tasks where parent_id = $1)", [id]);

describe("check 1: the best proof there is, and it says which", { skip: needs({ posix: true }) }, () => {
  test("the live app can be started: said, over photos of the final version", async () => {
    const i = await tarjeta(raw, db, "cine", "Con todo");
    const p = (await finalResult(db, "cine", i.key))!.proof;
    assert.deepEqual(p, { rung: "live", photos: "final", live: null, why: null });
    assert.equal(queVes(p, "es"), "Fotos de la versión final. También puedes probarla en vivo.");
  });

  test("no room available: photos of the final version, and why live is not possible", async () => {
    const i = await tarjeta(raw, db, "cine", "Sin sala");
    await failRoom(i.key, sha("a"), "data_failed", "data");
    const r = (await finalResult(db, "cine", i.key))!;
    assert.deepEqual(r.proof, { rung: "final", photos: "final", live: { reason: "data_failed", owner: "data" }, why: null });
    assert.ok(r.items.every((x) => x.photos.every((f) => f.commit === sha("a") && f.proof === "current")));
    assert.equal(queVes(r.proof, "es"), "Fotos de la versión final. En vivo, ahora no se puede. No se pudieron preparar los datos de prueba. Es de la copia de los datos, no del cambio.");
    // Board 14: who asked for the live app reads it first, and can go on with the photos.
    assert.equal(encabezado(r as never, "live", "es").title, "Ya la probé y las fotos están listas. En vivo, ahora no se puede.");
  });

  test("the live app itself did not start, or Plania is in its room: the same, for as long as it is of this version", async () => {
    const i = await tarjeta(raw, db, "cine", "No arrancó");
    sala = { phase: "failed", reason: "setup_failed", stopped: null, commit: sha("a") };
    assert.deepEqual((await finalResult(db, "cine", i.key))!.proof.live, { reason: "setup_failed", owner: "setup" });
    sala = { phase: "stopped", reason: null, stopped: "needed", commit: sha("a") };
    assert.deepEqual((await finalResult(db, "cine", i.key))!.proof.live, { reason: "busy", owner: "plania" });
    sala = { phase: "failed", reason: "setup_failed", stopped: null, commit: sha("9") };
    assert.equal((await finalResult(db, "cine", i.key))!.proof.live, null, "an earlier version's failure says nothing about this one");
  });

  test("only older photos: shown with the moment they are from, never as the final version's", async () => {
    const i = await tarjeta(raw, db, "cine", "Solo de trabajo", { tested: false });
    await dropPhotos(i.id);
    await look(i.steps[0]!, sha("d"));
    await failRoom(i.key, sha("a"), "setup_failed", "setup");
    const r = (await finalResult(db, "cine", i.key))!;
    assert.deepEqual([r.state, r.proof.rung, r.proof.photos, r.proof.why], ["waiting", "work", "work", { reason: "setup_failed", owner: "setup" }]);
    assert.match(queVes(r.proof, "es"), /^Fotos de trabajo, de antes de la versión final: cada una dice de cuándo es\. La app no encendió en esta máquina\./);
    const g = fotosDeIniciativa((await finalProof(db, "cine", i.key)) as never)!;
    assert.deepEqual([g.fotos.length, g.trabajo.length], [0, 1]);
    assert.match(staleOf(g.trabajo[0]!, "es")!, /^Foto de trabajo, de cuando se construía «Tu función» \(.*\d\d:\d\d\)$/);
  });

  test("one screen with a newer photo and another without: the card does not call them final", async () => {
    const i = await tarjeta(raw, db, "cine", "Mezcla", { tested: false });
    await dropPhotos(i.id);
    await look(i.steps[0]!, sha("a"));
    await look(i.steps[1]!, sha("d"));
    assert.equal((await finalResult(db, "cine", i.key))!.proof.photos, "work");
  });

  test("nothing at all: one line with the reason and whose turn it is, and he can still decide", async () => {
    const i = await tarjeta(raw, db, "cine", "Sin nada", { tested: false });
    await dropPhotos(i.id);
    await failRoom(i.key, sha("a"), "camera_not_ready", "camera");
    const r = (await finalResult(db, "cine", i.key))!;
    assert.deepEqual(r.proof, { rung: "none", photos: "none", live: { reason: "camera_not_ready", owner: "camera" }, why: { reason: "camera_not_ready", owner: "camera" } });
    assert.equal(queVes(r.proof, "es"), "No hay ninguna foto que enseñarte. El navegador de Plania no está listo. Lo arregla Plania; tu app está bien. Puedes decidir de todas formas.");
    assert.equal(fotosDeIniciativa((await finalProof(db, "cine", i.key)) as never), null, "no empty frame");
  });

  test("a version that could not be tested says whose failure it was; a close that gave up, and one not done yet, too", async () => {
    const i = await tarjeta(raw, db, "cine", "Falló", { tested: false });
    await dropPhotos(i.id);
    assert.deepEqual((await finalResult(db, "cine", i.key))!.proof.why, { reason: "not_yet", owner: "plania" });
    await i.ev(i.key, "close.error", { machine: true, commit: sha("a"), reason: "x" });
    assert.deepEqual((await finalResult(db, "cine", i.key))!.proof.why, { reason: "setup_failed", owner: "setup" });
    await i.ev(i.key, "close.verdict", { commit: sha("a"), room: null, items: [], dropped: 0, reviewer: "none", stills: [], error: "x", reason: "login_required" });
    const r = (await finalResult(db, "cine", i.key))!;
    assert.deepEqual([r.state, r.proof.why], ["failed", { reason: "login_required", owner: "setup" }]);
  });
});

/** The same review asked again, after the steps were delivered at a new version. */
async function again(i: Awaited<ReturnType<typeof tarjeta>>, commit: string, cosas: Cosa[]): Promise<Json> {
  await raw.query("update tasks set status = 'In review' where key = any($1)", [i.steps]);
  await i.version(commit, { cosas });
  const steps = await db.select().from(tasks).where(and(eq(tasks.parentId, i.id), eq(tasks.kind, "ticket")));
  await askModuleReview(db, await findProject(db, "cine"), { id: i.id, key: i.key, title: "x", steps } as never, { onPhotos: 0, oneBranch: true, round: commit });
  const id = (await raw.query("select id from questions where task_id = $1 and answered_at is null", [i.id])).rows[0].id as string;
  return (await decisionsRead(db)).find((d) => d.id === `q-${id}`)!.resultado as Json;
}
const fixed = (...names: string[]): Cosa[] => COSAS.map((c) => (names.includes(c.name) ? { ...c, state: "there", sentence: undefined, part: c.part ?? { x: 80, y: 1040, w: 600, h: 50 } } : c));

describe("check 2: the second round", () => {
  test("two sent, both fixed: only those two, with photos of the new version; the other four are one line", async () => {
    const i = await tarjeta(raw, db, "cine", "Dos vueltas");
    const [half, missing] = [`${i.steps[1]}#1`, `${i.steps[3]}#1`];
    assert.equal((await finalResult(db, "cine", i.key))!.round, null, "a first review has no round");
    assert.equal(((await actOnDecision(db, i.decision, { action: "arreglar", commit: sha("a"), fix: [half, missing], bien: [] } as never)) as Json).ok, true);
    assert.equal((await finalResult(db, "cine", i.key))!.round, null, "the version he answered about is not a new round");
    const r = await again(i, sha("b"), fixed("Tú contra la crítica", "Si te gustó"));
    assert.deepEqual([r.commit, r.round.n, r.round.commit, r.round.changed], [sha("b"), 2, sha("a"), [half, missing]]);
    const shown = cambiado(r as never)!;
    assert.deepEqual(shown.map((x) => [x.name, x.state]), [["Tú contra la crítica", "there"], ["Si te gustó", "there"]]);
    assert.ok(shown.every((x: Json) => x.photos.length === 2 && x.photos.every((f: Json) => f.commit === sha("b"))), "proof of the new version");
    assert.deepEqual(encabezado(r as never, "wrong", "es"), { title: "Arreglé las 2 y volví a probar las 6. Todo quedó.", text: "Solo te enseño lo que cambió desde tu respuesta. Lo demás ya lo habías visto y sigue igual." });
    assert.equal(botones(r as never, {}, [], "es").main.label, "Aprobar");
  });

  test("something that was right broke, and one is still not right: both show, and nothing says it all came out", async () => {
    const i = await tarjeta(raw, db, "cine", "Se rompió otra");
    await actOnDecision(db, i.decision, { action: "arreglar", commit: sha("a"), fix: [`${i.steps[1]}#1`, `${i.steps[3]}#1`], bien: [] } as never);
    const list = fixed("Tú contra la crítica").map((c): Cosa => (c.name === "Sinopsis" ? { ...c, state: "half", sentence: "«Sinopsis» sale tapada." } : c));
    const r = await again(i, sha("c"), list);
    assert.deepEqual(cambiado(r as never)!.map((x) => x.name), ["Tú contra la crítica", "Si te gustó", "Sinopsis"]);
    assert.equal(encabezado(r as never, "wrong", "es").title, "Volví a probar las 6 después de tu respuesta. 2 no quedaron.");
  });

  test("what he said was fine is not asked again while it is the same, and goes with the next answer", async () => {
    const i = await tarjeta(raw, db, "cine", "Así está bien");
    const [half, missing] = [`${i.steps[1]}#1`, `${i.steps[3]}#1`];
    await actOnDecision(db, i.decision, { action: "arreglar", commit: sha("a"), fix: [half], bien: [missing] } as never);
    const r = await again(i, sha("e"), fixed("Tú contra la crítica"));
    assert.deepEqual([r.round.changed, r.round.waived, noQuedo(r as never)], [[half], [missing], []]);
    assert.match(encabezado(r as never, "wrong", "es").title, /^Arreglé lo que pediste y volví a probar las 6\. Lo demás sigue como dijiste\.$/);
    assert.equal(botones(r as never, {}, [], "es").main.does, "approve");
    assert.deepEqual((botones(r as never, {}, [{ vista: "ficha", width: "desktop", x: 0, y: 0, note: "n" }], "es").main.input as Json).bien, [missing]);
  });

  test("his own words, or a pin: the things of the step delivered again", async () => {
    const i = await tarjeta(raw, db, "cine", "Con sus palabras", { cosas: fixed("Tú contra la crítica", "Si te gustó") });
    await actOnDecision(db, i.decision, { action: "responder", commit: sha("a"), text: "Más aire arriba" } as never);
    const r = await again(i, sha("f"), fixed("Tú contra la crítica", "Si te gustó"));
    assert.deepEqual([r.round.asked, cambiado(r as never)!.map((x) => x.name)], [[], ["Sinopsis"]], "the fixture delivers its last step again");
    const j = await tarjeta(raw, db, "cine", "Con un pin", { cosas: fixed("Tú contra la crítica", "Si te gustó") });
    await actOnDecision(db, j.decision, { action: "arreglar", commit: sha("a"), fix: [], bien: [], marcas: [{ vista: "ficha", width: "desktop", x: 0.2, y: 0.2, note: "Más grande", step: j.steps[2] }] } as never);
    assert.deepEqual(cambiado((await again(j, sha("f"), fixed("Tú contra la crítica", "Si te gustó"))) as never)!.map((x) => x.name), ["Lo que sigue"]);
  });

  test("an approval starts no second round", async () => {
    const i = await tarjeta(raw, db, "cine", "Aprobada antes");
    await actOnDecision(db, i.decision, { action: "elegir", option: 1, commit: sha("a") } as never);
    await i.version(sha("b"));
    assert.equal((await finalResult(db, "cine", i.key))!.round, null);
  });
});
