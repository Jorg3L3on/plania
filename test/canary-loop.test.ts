// PLA-I74-3: the canary's rows about whose turn it is: the loop, the wakes and the watchdog (see test/canary.test.ts).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { DECISIONS, SCRIPTS, aceptar, asiEs, construir, ctx, db, enProduccion, healed, liveRuns, meGusta, pedir, publicar, raw, row, runsOn, settled, walk, type World, type Run } from "./canary/path.js";

describe("PLA-I74-3: scenario rows, whose turn", () => {
  test("PLA-161/163/165: an On hold initiative with a Ready step sits in the project; nobody starts it, the request still ships", async () => {
    await row("npm", {}, async (w) => {
      const writes = await import("../src/mcp/writes.js");
      const held = (await writes.createTask(db, { project: w.slug, kind: "initiative", title: "Algo para después", base_branch: "sandbox", scope: "s" } as never, ctx("po"))) as { key: string };
      const step = (await writes.createTask(db, { project: w.slug, parent_key: held.key, phase: 1, title: "Paso en espera", scope: "s", checks: ["c"], work_type: "code", status: "Ready" } as never, ctx("po"))) as { key: string };
      await raw.query(`update tasks set status = 'On hold' where project_id = $1 and key = $2`, [w.pid, held.key]);
      await walk(w);
      await settled(w);
      assert.equal(await runsOn(w, step.key), 0, "no run ever took the On hold initiative's step");
      assert.equal((await w.task(step.key))!.status, "Ready");
      assert.equal(w.spawned.find((r) => r.role === "taller")?.key, w.stepKey, "Taller's first run was on the request's step");
    });
  });

  test("PLA-164: «Constrúyelo» while every agent is idle wakes the PO, and the PO's plan wakes Taller, with no other click", async () => {
    await row("npm", {}, async (w) => {
      await pedir(w);
      await asiEs(w);
      await meGusta(w);
      await w.until("the plan at Lista", async () => (await w.task(w.ideaKey!))?.stage === "ready");
      await w.until("every agent idle", async () => (await liveRuns(w)) === 0);
      const r = await w.click("construir", `/api/company/projects/${w.slug}/pedidos/${w.ideaKey}/construir`);
      assert.equal(r.status, 200);
      assert.equal(r.json.wake, "queued", "the PO's wake is queued by the click itself");
      await w.until("Taller on the first step", async () => !!w.stepKey && (await runsOn(w, w.stepKey)) > 0, 4);
      await aceptar(w);
      await publicar(w);
      await enProduccion(w);
      await settled(w);
    });
  });

  // PLA-I85-1: the pass that runs when a run ends frees a step the run left held and queues Taller on it
  // (held-by-ended-run), so the owner's note and the watchdog's two minutes are no longer needed for it.
  test("PLA-167: a run ends without releasing its step; the loop frees it and queues Taller when the run ends", async () => {
    let first = true;
    const taller = async (run: Run, w: World) => {
      if (first && run.key) {
        first = false;
        // It opens the step and ends: no finish, no release. The lease stays on a run that is over.
        await run.call("start", { project: run.project, key: run.key, workspace: { worktree_path: run.workspace!.path, branch: run.workspace!.branch } });
        return "Me quedé sin tiempo.";
      }
      return SCRIPTS.taller!(run, w);
    };
    await row("npm", { scripts: { taller } }, async (w) => {
      await walk(w, {
        construir: async () => {
          await w.until("the first Taller run over and Taller on the step again", async () => !first && w.spawned.filter((r) => r.role === "taller").length >= 2, 8);
          const loop = await w.all(`select payload from events where project_id = $1 and type = 'wake.queued' and payload->>'from_event' = 'loop' and payload->>'rule' = 'held-by-ended-run'`, [w.pid]);
          assert.equal(loop.length, 1, "the loop queued Taller on the held step once");
          const freed = await w.all(`select 1 from events where project_id = $1 and type = 'claim.released' and actor->>'session_id' = 'loop'`, [w.pid]);
          assert.ok(freed.length >= 1, "the loop took the hold off");
        },
      });
      await settled(w);
      assert.equal(w.spawned.filter((r) => r.role === "taller").length, 2);
    });
  });

  test("PLA-167 / watchdog: a run ends without releasing its step; with no note, the step is never nobody's and the watchdog heals nothing (PLA-I85-1)", async () => {
    let first = true;
    const taller = async (run: Run, w: World) => {
      if (first && run.key) {
        first = false;
        await run.call("start", { project: run.project, key: run.key, workspace: { worktree_path: run.workspace!.path, branch: run.workspace!.branch } });
        return "Me quedé sin tiempo.";
      }
      return SCRIPTS.taller!(run, w);
    };
    await row("npm", { scripts: { taller } }, async (w) => {
      await pedir(w);
      await asiEs(w);
      await meGusta(w);
      await construir(w);
      // The bar was healed within two minutes; the loop does it when the run ends, before any tick sees a gap.
      await w.until("the first Taller run over and Taller on the step again", async () => !first && w.spawned.filter((r) => r.role === "taller").length >= 2, 8);
      assert.equal(await healed(w), 0, "nothing was left for the watchdog");
      await aceptar(w);
      await publicar(w);
      await enProduccion(w);
      await settled(w, DECISIONS, { healed: 0 });
    });
  });

  test("PLA-188: Taller takes the step, cannot finish, says why and sets it back to Ready; Plania does not wake it again and the owner's card quotes it", async () => {
    let first = true;
    const said = "No pude reproducir el fallo: no tengo acceso al log del build del host.";
    const taller = async (run: Run, w: World) => {
      if (first && run.key) {
        first = false;
        await run.call("start", { project: run.project, key: run.key, workspace: { worktree_path: run.workspace!.path, branch: run.workspace!.branch } });
        await run.call("add_result", { project: run.project, key: run.key, kind: "verify", verdict: "warn", cite: said });
        const t = await run.call("get_task", { project: run.project, key: run.key });
        await run.call("set_task", { project: run.project, key: run.key, status: "Ready", version: t.version });
        await run.call("thread_post", { project: run.project, thread: run.project, body: "Devolví el paso: sin el log del build no puedo seguir." });
        return "Devolví el paso a Listo.";
      }
      return SCRIPTS.taller!(run, w);
    };
    await row("npm", { scripts: { taller } }, async (w) => {
      await pedir(w);
      await asiEs(w);
      await meGusta(w);
      await construir(w);
      await w.until("the first Taller run over, its step back in Ready", async () => !first && (await liveRuns(w)) === 0 && (await w.task(w.stepKey!))?.status === "Ready", 8);
      const card = async () => (await w.one(`select id, question from questions where project_id = $1 and answered_at is null and question like '%devolvió sin terminar%'`, [w.pid])) as { id: string; question: string } | null;
      await w.until("the owner's card quoting what Taller said", async () => !!(await card()), 8);
      // The card closes the quote with its own full stop (PLA-I99-7).
      assert.ok((await card())!.question.includes(said.replace(/\.+$/, "")), (await card())!.question);
      assert.equal(await runsOn(w, w.stepKey!), 1, "Taller is not woken again on a step it handed back");
      const heal = (await w.one(`select payload from events where project_id = $1 and type = 'turn.healed' order by id limit 1`, [w.pid]))!.payload;
      assert.deepEqual([heal.reason, heal.heal, heal.woke], ["handed_back", "none", false]);
      const vague = (await raw.query("select question from questions where project_id = $1 and question like '%nadie lo tomó%'", [w.pid])).rows;
      assert.deepEqual(vague, [], "no «estaba listo y nadie lo tomó» card");
      // The owner gives what was missing; Taller wakes on the answer and delivers.
      const r = await w.click("responder", `/api/projects/${w.slug}/questions/${(await card())!.id}/answer`, { answer: "El log dice: falta la variable de la base en producción." });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      await w.until("Taller back on the step after the answer", async () => (await runsOn(w, w.stepKey!)) >= 2, 6);
      assert.deepEqual(w.fakeErrors, []);
    });
  });
});
