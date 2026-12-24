// PLA-I125-2: the camera's rehearsal: every case of test/ensayo/casos.ts in a real browser, one line each.
//   pnpm camera:rehearse                      all of them; exit 1 when one fails
//   pnpm camera:rehearse --only barra-fija    one case
//   pnpm camera:rehearse --photos <folder>    also keep the photos it takes
//   pnpm camera:rehearse --json               the result as JSON (what the nightly job reads, src/jobs/ensayo.ts)
// It opens no database and writes nothing to Plania.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { launchCamera } from "../../src/captures/camara/playwright.js";
import { CameraFailure } from "../../src/captures/camara/tipos.js";
import type { RehearsalCase } from "../../src/jobs/ensayo.js";
import { abrirEnsayo } from "./app.js";
import { CASOS, type Caso } from "./casos.js";

const { values } = parseArgs({ options: { only: { type: "string" }, photos: { type: "string" }, json: { type: "boolean", default: false } } });
const chosen = values.only ? CASOS.filter((c) => c.key === values.only) : CASOS;
if (!chosen.length) {
  console.error(`No such case. They are: ${CASOS.map((c) => c.key).join(", ")}`);
  process.exit(2);
}
const folder = values.photos ? path.resolve(values.photos) : null;
if (folder) mkdirSync(folder, { recursive: true });
const keep = folder ? (name: string, png: Buffer) => writeFileSync(path.join(folder, `${name}.png`), png) : undefined;

// Stopped (Ctrl+C, the nightly job's limit): a normal exit, so Playwright takes its browsers down with it.
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => process.exit(130));

async function rehearse(c: Caso): Promise<RehearsalCase> {
  const app = await abrirEnsayo();
  const t0 = Date.now();
  let failed: { reason: string | null; detail: string } | null = null;
  try {
    await c.run({ app, launch: launchCamera, keep });
  } catch (e) {
    failed = { reason: e instanceof CameraFailure ? e.reason : null, detail: (e instanceof Error ? e.message : String(e)).split("\n").slice(0, 12).join(" ").slice(0, 400) };
  } finally {
    await app.close();
  }
  return { key: c.key, name: c.name, ok: !failed, ms: Date.now() - t0, reason: failed?.reason ?? null, detail: failed?.detail ?? null };
}

// Each case has an app and a browser of its own, so a few run at once; the lines come out in the list's order.
const AT_ONCE = 3;
const running: Promise<RehearsalCase>[] = [];
const free = Array.from({ length: AT_ONCE }, () => Promise.resolve<unknown>(null));
for (const [i, c] of chosen.entries()) {
  const run = free[i % AT_ONCE]!.then(() => rehearse(c));
  free[i % AT_ONCE] = run;
  running.push(run);
}
const results: RehearsalCase[] = [];
for (const [i, run] of running.entries()) {
  const r = await run;
  results.push(r);
  if (!values.json) console.log(`${r.ok ? "ok  " : "FAIL"} ${r.name.padEnd(36)} ${(r.ms / 1000).toFixed(1).padStart(5)} s${r.ok ? "" : `  ${r.detail}\n     correct: ${chosen[i]!.correct}`}`);
}
const bad = results.filter((r) => !r.ok).length;
console.log(values.json ? JSON.stringify(results) : `${results.length - bad} of ${results.length} cases pass`);
process.exit(bad ? 1 : 0);
