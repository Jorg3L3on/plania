// PLA-I74-3: the canary's rows about a delivery that is slow, fails, comes back or asks (see test/canary.test.ts).
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { SCRIPTS, aceptar, asiEs, construir, deliveryCard, enProduccion, meGusta, pedir, publicar, row, settled, walk, type World, type Run } from "./canary/path.js";

describe("PLA-I74-3: scenario rows, deliveries", () => {
  test("PLA-166/168: the app compiles slowly on its first start; the check-up measures it, El Probador waits that long and the photos come", async () => {
    await row("npm", {}, async (w) => {
      // Every new copy answers 200 s after its start (fast clock): longer than the old fixed 180 s wait.
      w.coldMs = 200_000;
      await walk(w);
      await settled(w);
      const measured = await w.one(`select (payload->>'cold_start_ms')::bigint ms from events where project_id = $1 and type = 'revision.pass' order by id desc limit 1`, [w.pid]);
      assert.ok(Number(measured?.ms) >= 200_000, `the setup check-up measured the cold start: ${measured?.ms}`);
      const failed = await w.one(`select count(*)::int n from events where project_id = $1 and type = 'probador.pass' and (payload->>'ok')::boolean is not true`, [w.pid]);
      assert.equal(failed!.n, 0, "no photo pass failed on the slow start");
    });
  });

  // Keep a scenario ahead of this one: first in a cold process its verification is slow enough (1 to 2.5 s, not 0.4 s)
  // for another path to send the step back before it does, seen on CI's runners.
  // PLA-I108-8: the list no longer runs inside finish. The delivery is recorded, the verification lane runs the list on
  // the delivered commit, and the failing test sends the step back to the builder with its output.
  test("a project test fails in the delivery's checks; the step goes back to Taller, who fixes it, and the request ships", async () => {
    await row("npm", {}, async (w) => {
      let builds = 0;
      w.build = (cwd) => {
        builds += 1;
        writeFileSync(path.join(cwd, "test", "lista.test.mjs"), `import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("la lista", () => assert.equal(${builds === 1 ? 1 : 2}, 2));\n`);
      };
      await walk(w);
      await settled(w);
      assert.equal(w.refusals.length, 0, "finish accepted the delivery at once");
      const sentBack = await w.all(`select payload from events where project_id = $1 and type = 'verify.failed'`, [w.pid]);
      assert.equal(sentBack.length, 1);
      assert.equal((sentBack[0]!.payload as { lane?: boolean; returned?: boolean }).lane, true);
      assert.equal((sentBack[0]!.payload as { lane?: boolean; returned?: boolean }).returned, true);
      assert.ok(builds >= 2, "Taller ran again on the step that came back");
      const lane = await w.one(`select status, verify from qa_lanes where project_id = $1 order by created_at desc limit 1`, [w.pid]);
      assert.ok((lane!.verify as { ok: boolean }[]).every((v) => v.ok), "QA's own run of the tests passed on the fixed commit");
    });
  });

  // PLA-169 (found by this row): the redelivery's finish was refused EVIDENCE_STALE against the head the GitHub poller
  // stored before the push.
  test("Pedir ajuste: the owner sends the delivery back with his words; Taller redelivers and the request ships", async () => {
    await row("npm", {}, async (w) => {
      await pedir(w);
      await asiEs(w);
      await meGusta(w);
      await construir(w);
      await w.until("the delivery's card", async () => !!(await deliveryCard(w)), 30);
      const card = (await deliveryCard(w))!;
      assert.ok((card.actions as string[]).includes("cambios"), JSON.stringify(card.actions));
      const r = await w.click("ajuste", `/api/company/decisions/${card.id}`, { action: "cambios", text: "Falta Beto en la lista." });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      await aceptar(w);
      await publicar(w);
      await enProduccion(w);
      await settled(w, ["pedir", "asi_es", "me_gusta", "construir", "ajuste", "aceptar", "publicar"]);
      const tallers = w.spawned.filter((x) => x.role === "taller");
      assert.equal(tallers.length, 2);
      assert.match(tallers[1]!.prompt, /Falta Beto en la lista/, "the second run carries the owner's words");
      const { gitIn } = await import("./canary/fixture.js");
      assert.match(gitIn(w.fx.origin, "show", "main:pages/clientes.html"), /Beto/, "what he asked for reached main");
    });
  });

  test("an agent asks the owner a question; his answer on the screen reaches the agent and the request goes on", async () => {
    let asked = false;
    const po = async (run: Run, w: World) => {
      const t = await run.call("get_task", { project: run.project, key: run.key });
      if (!asked && t.kind === "idea" && (t.stage ?? "idea") === "idea") {
        asked = true;
        await run.call("ask", { project: run.project, key: run.key, question: "¿La lista muestra también el teléfono?", options: ["Sí", "No"] });
        return "Pregunté al dueño.";
      }
      return SCRIPTS["product-owner"]!(run, w);
    };
    await row("npm", { scripts: { "product-owner": po } }, async (w) => {
      await pedir(w);
      await w.until("the question on the owner's screen", async () => !!(await w.one(`select id from questions where project_id = $1 and answered_at is null`, [w.pid])), 6);
      // Asistente reads it first (PLA-I32-5) and leaves a product question to the owner.
      await w.until("the owner's turn on the question", async () => (await w.turn()).who === "owner", 4);
      const q = (await w.one(`select id from questions where project_id = $1 and answered_at is null`, [w.pid]))!;
      const r = await w.click("responder", `/api/projects/${w.slug}/questions/${q.id}/answer`, { answer: "Sí" });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      await asiEs(w);
      await meGusta(w);
      await construir(w);
      await aceptar(w);
      await publicar(w);
      await enProduccion(w);
      await settled(w, ["pedir", "responder", "asi_es", "me_gusta", "construir", "aceptar", "publicar"]);
      const pos = w.spawned.filter((x) => x.role === "product-owner" && x.key === w.ideaKey);
      assert.ok(pos.length >= 2 && /answer|respond|respuesta/i.test(pos[1]!.reason), `the PO woke on the answer: ${pos.map((x) => x.reason).join(" | ")}`);
    });
  });
});
