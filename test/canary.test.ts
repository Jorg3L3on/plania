// PLA-I74-2 / PLA-I74-3: the canary. One owner request goes from Pedir («Darle forma») to production through the real
// HTTP API, runner queue, heartbeat, QA lane, El Probador, GitHub and deploy pollers, with every outside call faked at
// its existing seam (test/canary/harness.ts says which). The happy path runs on an npm-locked and a pnpm-locked app;
// the scenario rows each lock in a plumbing finding from a guided test. A row whose fix is still being built is a todo
// naming the ticket that fixes it, so CI stays green until that lane lands and the row turns into a plain pass.
// The rows are in four files of about the same length, so they run side by side: this one (the happy path, the check-up
// and the review of the whole), canary-loop (whose turn it is), canary-delivery (what comes back) and canary-host
// (restarts and the host's answer). The setup and the path are test/canary/path.ts.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { KEY_EVENTS, asiEs, buildWarning, construir, enProduccion, inOrder, meGusta, pedir, publicar, row, settled, walk, warnings, world } from "./canary/path.js";

describe("PLA-I74-2: the happy path", () => {
  for (const locker of ["npm", "pnpm"] as const) {
    test(`${locker}: Pedir → Así es → Me gusta → Constrúyelo → Aceptar → Publicar → En producción`, async () => {
      const w = await world(locker);
      try {
        await walk(w);
        if (process.env.CANARY_DEBUG) console.log(JSON.stringify({ turns: w.turns, installs: w.installs.map((i) => i.command), servers: w.servers.length, shots: w.shots.length, roles: w.spawned.map((r) => `${r.role}:${r.key}`), events: (await w.all(`select type from events where project_id = $1 order by id`, [w.pid])).map((r) => r.type) }, null, 1));
        await settled(w);
        await inOrder(w, KEY_EVENTS);
        // The check-up installed with the lockfile's own tool, never the other one. PLA-I109-4: no delivery copy starts
        // after finish (the photos are the builder's), so nothing installs there unless the owner tries it live.
        assert.ok(!w.installs.some((i) => i.by === "copia"), "no delivery copy after finish");
        assert.ok(w.installs.some((i) => i.by === "revision"), "the setup check-up installed its packages");
        assert.deepEqual([...new Set(w.installs.map((i) => i.command))], [w.fx.installCommand]);
        // Ready means rehearsed: the setup check-up passed, so «Constrúyelo» showed no warning.
        assert.equal(warnings.get(w), null, "no check-up warning next to «Constrúyelo»");
        // The builder's commit is the one that reached main.
        const main = (await import("./canary/fixture.js")).head(w.fx.origin, "main");
        const env = await w.one(`select commit from env_states where project_id = $1 and env = 'prod'`, [w.pid]);
        assert.equal(env!.commit, main);
        // Every role ran, each as the runner started it.
        // PLA-I99-3, PLA-I99-4: the initiative was closed as one piece, on the delivered step's branch, in that step's own
        // folder (git refuses a second copy of a checked-out branch), and QA's one walk is on the close.
        const closed = await w.one(`select payload from events where project_id = $1 and type = 'close.passed'`, [w.pid]);
        assert.equal(closed?.payload?.qa?.verdict, "pass", "the initiative's close passed with QA's walk on it");
        assert.deepEqual([...new Set(w.spawned.map((r) => r.role))].sort(), ["artist", "product-owner", "qa", "research", "taller"]);
      } finally {
        w.restore();
      }
    });
  }
});

describe("PLA-I74-3: scenario rows", () => {
  test("the project's check-up is red; «Constrúyelo» says so on the screen before the build starts", async () => {
    await row("npm", {}, async (w) => {
      w.checkupFails = true;
      await pedir(w);
      await asiEs(w);
      await meGusta(w);
      await w.until("the plan at Lista", async () => (await w.task(w.ideaKey!))?.stage === "ready");
      const last = await w.one(`select (payload->>'ok')::boolean ok from events where project_id = $1 and type = 'revision.pass' order by id desc limit 1`, [w.pid]);
      assert.equal(last?.ok, false, "the setup check-up ran and is red");
      const warning = await buildWarning(w);
      assert.ok(warning, "the screen warns next to «Constrúyelo»");
      assert.match(warning!, /revisi/i, warning!);
    });
  });

  // PLA-I99-12 (ADR 0022): the initiative is built on one branch. Plania approves the step on its photos (nothing
  // merges), the close passes with QA's walk, and the owner is asked once about the whole; his «Se ve bien» is what
  // puts it in the test copy.
  test("default review (one per module): Plania accepts the step on its photos; the owner reviews the whole once and it goes in", async () => {
    await row("pnpm", { revision: "por_modulo" }, async (w) => {
      await pedir(w);
      await asiEs(w);
      await meGusta(w);
      await construir(w);
      await w.until("the step approved by Plania", async () => !!(await w.one(`select 1 as x from events where project_id = $1 and type = 'step.accepted' and payload->>'by' <> 'screen'`, [w.pid])), 30);
      assert.equal((await w.task(w.stepKey!))?.status, "In review", "approved, not merged: it goes in with its initiative");
      await w.until("the review of the whole on the owner's screen", async () => !!(await w.one(`select id from questions where project_id = $1 and answered_at is null`, [w.pid])), 12);
      const q = (await w.one(`select id from questions where project_id = $1 and answered_at is null`, [w.pid]))!;
      // PLA-I125-4: his approval names the version the card showed him.
      const resultado = (await w.cards()).find((d) => d.id === `q-${q.id}`)!.resultado as { commit: string };
      assert.match(resultado.commit, /^[0-9a-f]{40}$/);
      const r = await w.click("responder", `/api/company/decisions/q-${q.id}`, { action: "elegir", option: 1, commit: resultado.commit });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      await w.until("the initiative in the test copy", async () => (await w.task(w.stepKey!))?.status === "Merged", 12);
      await publicar(w);
      await enProduccion(w);
      await settled(w, ["pedir", "asi_es", "me_gusta", "construir", "responder", "publicar"]);
      assert.ok(await w.one(`select 1 as x from events where project_id = $1 and type = 'pr.merged'`, [w.pid]), "the initiative's one pull request was merged after his review");
    });
  });
});
