#!/usr/bin/env node
// `pnpm test`: every test file, in up to three parts at once from this one checkout. One file after another took 9 to
// 13 minutes on a 12-core Mac: past the 10 minutes an agent's command may run, so agents cloned the checkout three to
// six times to split it by hand, each clone with its own node_modules and databases, and six parts at once ran Postgres
// out of connections. Here each part has its own database (PLANIA_TEST_SHARD, test/helpers.ts) and a small pool, and
// how many run follows the cores and the memory. The first part always runs; before each batch of files the others wait
// while Postgres is short of connections, so a suite beside other work slows down and does not fail. An 8 GB machine
// runs one part, as before.
//
// `pnpm test <files or node --test flags>` runs just that, one file at a time. PLANIA_TEST_PARTS=1 forces one part.
// The last lines are the same totals node --test prints (ℹ tests, ℹ pass, ℹ fail …). Plain JavaScript so it starts
// from any shell, like scripts/test-critical.mjs.
import { spawn } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { availableParallelism, totalmem, userInfo } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MAX_PARTS = 3;
/** Connections one part may need: its pool, the tests' own clients, and a server a test starts. */
export const PART_CONNECTIONS = 16;
const PART_POOL = 10;
/** Left free for whatever else uses this Postgres (the service, a run's own database). */
export const SPARE_CONNECTIONS = 8;
/** Files a part takes at a time: few enough that the parts end together. */
const BATCH = 8;
/** How long a part waits before it looks again for free connections. */
const WAIT_MS = 3000;
const FLAGS = ["--import", "tsx", "--test", "--test-concurrency=1", "--test-force-exit", "--test-timeout=300000"];

/** How many parts the machine takes: one per 4 cores and one per 4 GB above the first 4. */
export function partsFor({ cores, memGb, asked }) {
  const want = Number(asked);
  const parts = Number.isInteger(want) && want > 0 ? want : Math.min(Math.floor(cores / 4), Math.floor((memGb - 4) / 4));
  return Math.max(1, Math.min(MAX_PARTS, parts));
}

/** Whether a part may take its next files. A later part asks for more, so two that look at once do not both go in on
 *  the same free connections. Postgres not answering is for the first part's tests to say. */
export const hasRoom = (part, free) => part === 1 || (free != null && free >= SPARE_CONNECTIONS + PART_CONNECTIONS * (part - 1));

/** The totals node --test prints at the end of each batch, added up. */
export function addTotals(totals, output) {
  for (const [, name, n] of output.matchAll(/^ℹ (tests|suites|pass|fail|cancelled|skipped|todo) (\d+)$/gm)) totals[name] = (totals[name] ?? 0) + Number(n);
  return totals;
}
/** A batch's own totals are left out of what is printed; the run's come once, at the end. */
export const withoutTotals = (output) => output.replace(/^ℹ (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms) [\d.]+\n/gm, "");

async function freeConnections() {
  const { default: pg } = await import("pg");
  // The same role as test/helpers.ts.
  const user = process.env.PLANIA_TEST_PGUSER || (process.platform === "win32" ? "postgres" : userInfo().username);
  const c = new pg.Client({ connectionString: `postgres://${encodeURIComponent(user)}@localhost:5432/postgres` });
  try {
    await c.connect();
    const { rows } = await c.query(
      "select current_setting('max_connections')::int - current_setting('superuser_reserved_connections')::int - (select count(*) from pg_stat_activity where backend_type = 'client backend')::int as free",
    );
    return rows[0].free;
  } catch {
    return null; // The tests say what is wrong with Postgres better than this can.
  } finally {
    await c.end().catch(() => undefined);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const children = new Set();
  const start = (argv, options) => {
    const child = spawn(process.execPath, [...FLAGS, ...argv], options);
    children.add(child);
    child.on("exit", () => children.delete(child));
    return child;
  };
  let stopped = false;
  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.on(sig, () => {
      stopped = true;
      for (const c of children) c.kill(sig);
    });
  }

  const asked = process.env.PLANIA_TEST_PARTS;
  const parts = args.length ? 1 : partsFor({ cores: availableParallelism(), memGb: totalmem() / 1024 ** 3, asked });
  if (parts === 1) {
    const files = args.some((a) => !a.startsWith("-")) ? args : [...args, "test/*.test.ts"];
    start(files, { stdio: "inherit" }).on("exit", (code, signal) => process.exit(signal ? 1 : (code ?? 1)));
    return;
  }

  // The biggest files first, so a long one is never the last to start.
  const queue = readdirSync("test")
    .filter((f) => f.endsWith(".test.ts"))
    .map((f) => ({ file: `test/${f}`, size: statSync(`test/${f}`).size }))
    .sort((a, b) => b.size - a.size)
    .map((f) => f.file);
  const began = performance.now();
  const totals = {};
  const failures = [];
  const waited = {};
  console.log(`pnpm test: ${queue.length} files in ${parts} parts (PLANIA_TEST_PARTS=1 for one)`);
  const batch = (part, files) =>
    new Promise((resolve) => {
      const env = { ...process.env, PLANIA_TEST_SHARD: String(part), PLANIA_DB_POOL: process.env.PLANIA_DB_POOL ?? String(PART_POOL) };
      // node --test prints the spec report only to a terminal by default on some versions: ask for it.
      const child = start(["--test-reporter=spec", ...files], { env, stdio: ["ignore", "pipe", "pipe"] });
      const chunks = [];
      child.stdout.on("data", (d) => chunks.push(d));
      child.stderr.on("data", (d) => chunks.push(d));
      child.on("close", (code) => {
        const output = Buffer.concat(chunks).toString("utf8");
        addTotals(totals, output);
        process.stdout.write(withoutTotals(output));
        if (code !== 0) failures.push(...files.filter((f) => output.includes(`test at ${f}:`)), ...(/^ℹ tests /m.test(output) ? [] : [`${files.join(" ")} (ended without a report)`]));
        resolve(code === 0);
      });
    });
  const work = async (part) => {
    let ok = true;
    while (queue.length && !stopped) {
      if (part > 1 && !hasRoom(part, await freeConnections())) {
        waited[part] = true;
        await new Promise((r) => setTimeout(r, WAIT_MS));
        continue;
      }
      ok = (await batch(part, queue.splice(0, BATCH))) && ok;
    }
    return ok;
  };
  const ok = (await Promise.all(Array.from({ length: parts }, (_, i) => work(i + 1)))).every(Boolean) && !stopped;
  for (const name of ["tests", "suites", "pass", "fail", "cancelled", "skipped", "todo"]) console.log(`ℹ ${name} ${totals[name] ?? 0}`);
  console.log(`ℹ duration_ms ${Math.round(performance.now() - began)}`);
  if (Object.keys(waited).length) console.log(`pnpm test: part ${Object.keys(waited).join(" and ")} waited at times, Postgres was short of connections`);
  if (failures.length) console.log(`✖ files with failures: ${[...new Set(failures)].join(", ")}`);
  process.exit(ok ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
