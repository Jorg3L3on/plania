// PLA-I74-3: the canary's rows about Plania restarting and the host's answer after Publicar (see test/canary.test.ts).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { DECISIONS, SCRIPTS, aceptar, asiEs, construir, db, enProduccion, m, meGusta, pedir, publicar, raw, row, settled, walk, type World, type Run } from "./canary/path.js";

describe("PLA-I74-3: scenario rows, restarts and the host", () => {
  // PLA-52: the server goes down while `run` is under way: its row is running (with its pid) when it happens.
  const restartDuring = (w: World, run: Run, done: (swept: number) => void) => setTimeout(() => void w.restart(run).then(done), 50);

  test("PLA-52: Plania restarts in the middle of Taller's run, after it took the step; the step is retried and ships", async () => {
    let swept = -1;
    let first = true;
    const taller = async (run: Run, w: World) => {
      if (!first) return SCRIPTS.taller!(run, w);
      first = false;
      await run.call("start", { project: run.project, key: run.key, workspace: { worktree_path: run.workspace!.path, branch: run.workspace!.branch } });
      restartDuring(w, run, (n) => (swept = n));
      return new Promise<string>(() => undefined); // the process dies with the server
    };
    await row("npm", { scripts: { taller } }, async (w) => {
      await pedir(w);
      await asiEs(w);
      await meGusta(w);
      await construir(w);
      await w.until("the restart's sweep", async () => swept >= 0, 6);
      assert.equal(swept, 1, "the start-up sweep closed the run the old server left running");
      await aceptar(w);
      await publicar(w);
      await enProduccion(w);
      await settled(w);
      assert.equal(w.spawned.filter((r) => r.role === "taller").length, 2, "one new Taller run took the step after the restart");
    });
  });

  // PLA-I85-1: the loop queues Taller on the step again (the dropped run is a turn it never had); the watchdog heals none.
  test("PLA-52 / watchdog: Plania restarts while Taller's run starts, before it took the step; the loop queues Taller on it again", async () => {
    let swept = -1;
    let first = true;
    const taller = async (run: Run, w: World) => {
      if (!first) return SCRIPTS.taller!(run, w);
      first = false;
      restartDuring(w, run, (n) => (swept = n));
      return new Promise<string>(() => undefined);
    };
    await row("npm", { scripts: { taller } }, async (w) => {
      await pedir(w);
      await asiEs(w);
      await meGusta(w);
      await construir(w);
      await w.until("the restart's sweep", async () => swept >= 0, 6);
      await w.until("a Taller run on the step again", async () => w.spawned.filter((r) => r.role === "taller").length >= 2, 4);
      await aceptar(w);
      await publicar(w);
      await enProduccion(w);
      await settled(w, DECISIONS, { healed: 0 });
    });
  });

  test("the host answers ERROR after Publicar; the ficha shows a red card with the build log, «Pedir arreglo» makes a Taller step, the step is not «En producción»", async () => {
    await row("npm", {}, async (w) => {
      w.host.outcome = "ERROR";
      await pedir(w);
      await asiEs(w);
      await meGusta(w);
      await construir(w);
      await aceptar(w);
      await publicar(w);
      // The ficha the screen reads (GET /api/company/projects/:slug/ideas/:key, built.deploy).
      const ficha = async () => (await w.read(`/api/company/projects/${w.slug}/ideas/${w.ideaKey}`)).json;
      await w.until("the red deploy card on the ficha", async () => (await ficha()).built?.deploy?.state === "error", 4);
      const deploy = (await ficha()).built.deploy;
      assert.match(deploy.log ?? "", /Failed to compile|exited with 1/, `the card carries the build log: ${JSON.stringify(deploy)}`);
      assert.ok(!["Released", "Done"].includes((await w.task(w.stepKey!))!.status), "a failed deploy is not «En producción»");
      assert.equal((await w.turn()).who !== "nobody", true);
      // «Pedir arreglo»: one Ready Taller step under the initiative, carrying the log.
      const ini = (await w.task(w.ideaKey!))!.promoted_to as string;
      const r = await w.click("arreglo", `/api/company/projects/${w.slug}/initiatives/${ini}/arreglo`);
      assert.equal(r.status, 200, JSON.stringify(r.json));
      const fix = (await w.task(r.json.key))!;
      assert.match(fix.scope ?? "", /Failed to compile|exited with 1/, "the step carries the log");
      assert.ok(["Ready", "In progress"].includes(fix.status), fix.status);
      await w.until("Taller woken on the fix", async () => w.spawned.some((x) => x.role === "taller" && x.key === r.json.key), 4);
      assert.deepEqual(w.clicks.map((c) => c.what), [...DECISIONS, "arreglo"]);
      assert.deepEqual(w.fakeErrors, []);
    });
  });

  test("PLA-170: a project with no deploy setting and no key ships: the host's GitHub status says READY, the step is «En producción»", async () => {
    await row("npm", { host: "none" }, async (w) => {
      await walk(w);
      await settled(w);
      const p = await m.queries.findProject(db, w.slug);
      assert.equal(p.settings.vercel, undefined, "nothing about the host was set");
    });
  });

  test("PLA-170: no deploy setting and no key, the host answers ERROR after Publicar; the red card comes from GitHub and the watchdog asks Taller for the fix with no click", async () => {
    await row("npm", { host: "none" }, async (w) => {
      w.host.outcome = "ERROR";
      await pedir(w);
      await asiEs(w);
      await meGusta(w);
      await construir(w);
      await aceptar(w);
      await publicar(w);
      const ficha = async () => (await w.read(`/api/company/projects/${w.slug}/ideas/${w.ideaKey}`)).json;
      await w.until("the red deploy card on the ficha", async () => (await ficha()).built?.deploy?.state === "error", 4);
      assert.ok(!["Released", "Done"].includes((await w.task(w.stepKey!))!.status), "a failed deploy is not «En producción»");
      // The watchdog: two minutes of grace, then the fix step, made by Plania, under the initiative.
      await w.until("the fix step, asked by the watchdog", async () => !!(await ficha()).built?.deploy?.fix_key, 6);
      const fixKey = (await ficha()).built.deploy.fix_key as string;
      const fix = (await w.task(fixKey))!;
      assert.match(fix.scope ?? "", /Vercel: failure/, "the fix carries what the host said");
      await w.until("Taller woken on the fix", async () => w.spawned.some((x) => x.role === "taller" && x.key === fixKey), 4);
      assert.deepEqual(w.clicks.map((c) => c.what), [...DECISIONS], "no click after Publicar");
      const vague = (await raw.query("select question from questions where project_id = $1 and question like '%algo de fuera%'", [w.pid])).rows;
      assert.deepEqual(vague, [], "no «waits on something outside» card");
      assert.deepEqual(w.fakeErrors, []);
    });
  });
});
