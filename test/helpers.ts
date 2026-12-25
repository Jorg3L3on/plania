// Shared setup: points the app at a throwaway plania_test_<hash> database and rebuilds it from the migrations.
import { createHash } from "node:crypto";
import { rmSync } from "node:fs";
import { availableParallelism, tmpdir, userInfo } from "node:os";
import path from "node:path";
import pg from "pg";
import { noneRevoked } from "../src/auth/revoked.js";
import { PAGE_KEY_HEADER, pageKey, sessionIn } from "../src/auth/session.js";
import { resetPool } from "../src/db/client.js";
import { MemoryCaminoKeyStore, useCaminoKeyStore } from "../src/camino/keys.js";
import { migrate, readMigrations } from "../src/db/migrate.js";

// PLANIA_TEST_PGUSER: the Postgres role the tests connect as, when it is not the OS user (a Windows machine whose
// only role is postgres). PLA-I2-4: on Windows it defaults to postgres, so `pnpm test` needs no prefix there.
export const PG_USER = encodeURIComponent(process.env.PLANIA_TEST_PGUSER || (process.platform === "win32" ? "postgres" : userInfo().username));
export const ADMIN_URL = `postgres://${PG_USER}@localhost:5432/postgres`;

// One database per checkout and lane: the suffix is a stable hash of this repo's absolute root, so worktrees running
// `pnpm test` at the same time never drop each other's database. The files of one checkout run side by side too: each
// test process takes the first free lane and has that lane's database to itself. Lane 0 keeps the checkout's own name.
const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const dbNamed = (seed: string) => `plania_test_${createHash("sha256").update(seed).digest("hex").slice(0, 6)}`;
export const CHECKOUT_DB = dbNamed(REPO_ROOT);
export const TEST_LANES_MAX = 64;
export const laneDb = (lane: number): string => (lane === 0 ? CHECKOUT_DB : dbNamed(`${REPO_ROOT}#${lane}`));

// What one test file may hold in Postgres at once: its app's pool (PLANIA_DB_POOL below), its own client, one more for a
// reset and the one that holds its lane.
export const TEST_POOL = 4;
const PER_FILE = TEST_POOL + 3;
// Never used by tests: the live Plania server and the other apps on this machine share this Postgres, and what they
// hold may grow while a file that already has its slot is running.
const SPARE = 25;
/** How many test files may run at once on this machine, over every checkout and session: what is left of Postgres'
 *  connections once everybody else has theirs, and never more than two thirds of the processor. */
export const slotsFor = (o: { max: number; others: number; cores: number }): number =>
  Math.max(1, Math.min(Math.ceil((o.cores * 2) / 3), Math.floor((o.max - SPARE - o.others) / PER_FILE)));

const LANE_APP = "plania-test-lane";
// The first key of the machine-wide slots' locks. A checkout's lanes use six hex digits, so it is none of theirs.
const MACHINE_SLOTS = 0x7e57_0000;

// Both a lane (this checkout's: which database is mine) and a slot (the machine's: may I run now) are Postgres advisory
// locks, held by one connection for as long as the process lives. A test process that is killed frees them by itself:
// there is no lock file to go stale. A child process works in its parent's lane and slot.
async function takeLane(): Promise<number> {
  const given = process.env.PLANIA_TEST_LANE;
  if (given !== undefined && /^\d+$/.test(given)) return Number(given);
  for (;;) {
    const holder = new pg.Client({ connectionString: ADMIN_URL, application_name: LANE_APP });
    holder.on("error", () => undefined);
    try {
      await holder.connect();
    } catch (e) {
      const code = String((e as { code?: string }).code);
      // No Postgres at all: a file that only reads a constant from here still runs, and one that needs the database says
      // so itself. No connection left: wait for one, as for a slot.
      if (/ECONNREFUSED|ENOENT/.test(code)) return 0;
      if (code !== "53300") throw e;
      await pause();
      continue;
    }
    const lane = await laneFrom(holder);
    if (lane !== null) {
      // The locks never keep a finished test process alive.
      (holder as unknown as { unref(): void }).unref();
      process.env.PLANIA_TEST_LANE = String(lane);
      return lane;
    }
    // A file that waits holds no connection meanwhile.
    await holder.end();
    await pause();
  }
}
const pause = () => new Promise((r) => setTimeout(r, 200 + Math.random() * 200));

/** This connection's lane, once it has one of the machine's slots; null when they are all taken. */
async function laneFrom(holder: pg.Client): Promise<number | null> {
  const lock = async (key: number, n: number): Promise<boolean> => (await holder.query("select pg_try_advisory_lock($1::int, $2::int) as mine", [key, n])).rows[0].mine;
  const { rows } = await holder.query(
    `select current_setting('max_connections')::int as max,
            (select count(*)::int from pg_stat_activity where backend_type = 'client backend' and application_name <> $1 and coalesce(datname, '') not like 'plania\\_test\\_%') as others`,
    [LANE_APP],
  );
  const slots = slotsFor({ max: rows[0].max, others: rows[0].others, cores: availableParallelism() });
  let mine = false;
  for (let n = 0; n < slots && !mine; n++) mine = await lock(MACHINE_SLOTS, n);
  if (!mine) return null;
  const checkout = Number.parseInt(CHECKOUT_DB.slice(-6), 16);
  for (let lane = 0; lane < TEST_LANES_MAX; lane++) if (await lock(checkout, lane)) return lane;
  throw new Error(`all ${TEST_LANES_MAX} test lanes of ${CHECKOUT_DB} are taken`);
}
export const TEST_LANE = await takeLane();
export const TEST_DB = laneDb(TEST_LANE);

// Guard: resetTestDb drops TEST_DB, so it must never be anything but a plania_test database.
if (!/^plania_test_[0-9a-f]{6}$/.test(TEST_DB)) throw new Error(`refusing to use test database ${TEST_DB}`);

export const TEST_DATABASE_URL = `postgres://${PG_USER}@localhost:5432/${TEST_DB}`;
export const TEST_BEARER = "test-token";
export const TEST_READ_TOKEN = "test-read-token";
export const TEST_CI_TOKEN = "test-ci-token";

// Must run before the app reads its env, so call it at module top level before importing src/.
// PLA-394: a browser names the page behind every write, and the server refuses a signed-in write that names none. A test
// that sends the owner's cookie and says nothing of the page is Plania's own screen; one about the page says so itself.
class ScreenRequest extends Request {
  constructor(input: ConstructorParameters<typeof Request>[0], init?: RequestInit) {
    super(input, init);
    const h = this.headers;
    if (!/^(GET|HEAD)$/.test(this.method) && h.has("cookie") && !h.has("origin") && !h.has("sec-fetch-site")) h.set("origin", new URL(this.url).origin);
    const session = h.has(PAGE_KEY_HEADER) ? null : sessionIn(h.get("cookie"));
    if (session) h.set(PAGE_KEY_HEADER, pageKey(session.value));
  }
}
const PlainRequest = globalThis.Request;
/** A request with what the caller wrote and nothing else, for app.fetch: what a page or a program that is not Plania's
 *  sends. test/pla-394-*.ts use it; test/pla-394-pantalla.test.ts runs the screen's own code against the server. */
export const bareRequest = (input: string, init?: RequestInit): Request => new PlainRequest(input, init);

export function useTestEnv(): void {
  globalThis.Request = ScreenRequest;
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  process.env.MCP_BEARER_TOKEN = TEST_BEARER;
  process.env.MCP_READ_TOKEN = TEST_READ_TOKEN;
  process.env.PLANIA_CI_TOKEN = TEST_CI_TOKEN;
  process.env.SESSION_SECRET = "test-session-secret-that-is-at-least-32-bytes";
  process.env.PLANIA_JOBS = "0";
  // Files run side by side, and the service's pool of 20 each would take every connection Postgres has.
  process.env.PLANIA_DB_POOL ??= String(TEST_POOL);
  // PLA-399: a server that has not read the list of ended sessions lets nobody in; here it read an empty one.
  noneRevoked();
  // PLA-I108-7: without PLANIA_TZ the server counts in the machine's zone; tests do not depend on the machine
  // they run on. A test of the zone itself deletes this or passes its own env.
  process.env.PLANIA_TZ ??= "UTC";
  // PLA-I60-2: admission's free-memory and disk floor reads this machine; tests that check it pass deps.machine.
  process.env.PLANIA_MACHINE_CHECK = "0";
  // PLA-I99-8: build lanes follow the machine's heavy slots (one on an 8 GB machine); tests do not depend on the
  // machine they run on. Tests of the slots themselves pass their own env.
  process.env.PLANIA_HEAVY_SLOTS ??= "4";
  // PLA-I85-1 (fork PLA-I3-20): a write waits for the loop pass its nudge asked for (on the service it does not:
  // loopWaits in src/runner/loop/act.ts), so a test that writes and then reads the queue sees what the pass queued.
  process.env.PLANIA_LOOP_WAIT ??= "1";
  // PLA-I2-4: machine-bound parts (test copy, stills, base lever) count as available; i2-4 tests decide per case.
  process.env.PLANIA_TEST_SYSTEM_SUPPORT = "all";
  // PLA-170: Camino's keys live in a memory store, never this machine's keychain (the Vercel poller reads it now).
  useCaminoKeyStore(new MemoryCaminoKeyStore());
  // AUDIT-2: tests never read the repo's own kit (its skills and default kits would join every run). A test that
  // wants a kit points PLANIA_KIT_DIR at its own folder.
  process.env.PLANIA_KIT_DIR ??= path.join(REPO_ROOT, "test", "fixtures", "no-kit");
  // PLA-314: copies and project folders go to a scratch root, never this machine's real one. A test that deleted the
  // project «filmia» through the API removed ~/plania/worktrees/filmia on the owner's Mac, with live agent copies in
  // it, mid-run. A test that wants its own root still sets it (or passes worktreeRoot / env).
  if (!process.env.PLANIA_WORKTREES_ROOT) {
    const root = path.join(tmpdir(), `plania-test-worktrees-${process.pid}`);
    process.env.PLANIA_WORKTREES_ROOT = root;
    process.once("exit", () => rmSync(root, { recursive: true, force: true }));
  }
  // PLA-I72-4: the kept test passwords go to a scratch file, never the user's ~/.config. PLA-159: the file this
  // chose is removed when the test process ends (one was left in the temp folder on every run); a path a test set
  // itself stays the test's to clean.
  if (!process.env.PLANIA_TEST_PASSWORDS_FILE) {
    const file = path.join(tmpdir(), `plania-test-passwords-${process.pid}.json`);
    process.env.PLANIA_TEST_PASSWORDS_FILE = file;
    process.once("exit", () => rmSync(file, { force: true }));
  }
}

// The rows every test database starts with, after the migrations.
export const SEED_SQL =
  "insert into projects (slug, title, key_prefix) values ('micasa','MiCasa','MIC'), ('workia','Workia','WRK'), ('filmia','Filmia','FIL'), ('zigzag','Zigzag','ZIG')";

// PLA-255: a database built from the migrations once, then copied for every reset (create database ... template),
// instead of running every migration again (~1.5 s per reset, ~600 resets per full suite). The checkout's lanes share
// it: Postgres copies one template for several databases at once. Its name carries a hash
// of every migration file's name and content and of the seed, so adding or changing a file makes a new one.
export function templateName(migrations: { name: string; checksum: string }[] = readMigrations()): string {
  const h = createHash("sha256");
  for (const m of migrations) h.update(`${m.name}\0${m.checksum}\n`);
  h.update(SEED_SQL);
  return `${CHECKOUT_DB}_tpl_${h.digest("hex").slice(0, 16)}`;
}
const TEMPLATE_RE = new RegExp(`^${CHECKOUT_DB}_tpl_[0-9a-f]{16}$`);
// Two test processes of this checkout must not build the same template at once.
const TEMPLATE_LOCK = 7_173_820_255;

// Builds this migration set's template when it is missing and drops the checkout's older ones. Built under another
// name and renamed when complete, so a half-built template is never copied; marked not connectable afterwards, so
// no stray session can block the copy.
async function ensureTemplate(admin: pg.Client, name: string): Promise<void> {
  if (!TEMPLATE_RE.test(name)) throw new Error(`refusing to use template database ${name}`);
  await admin.query("select pg_advisory_lock($1)", [TEMPLATE_LOCK]);
  try {
    const { rows } = await admin.query("select datname from pg_database where datname like $1", [`${CHECKOUT_DB}\\_tpl\\_%`]);
    const names = rows.map((r) => r.datname as string);
    for (const old of names) {
      // Older migration sets, and a build an earlier run left half done (<template>_b).
      if (old === name || !/^plania_test_[0-9a-f]{6}_tpl_[0-9a-f]{16}(_b)?$/.test(old)) continue;
      await admin.query(`alter database ${old} is_template false`);
      await admin.query(`drop database if exists ${old} with (force)`);
    }
    if (names.includes(name)) return;
    const building = `${name}_b`;
    await admin.query(`create database ${building}`);
    const raw = new pg.Client({ connectionString: `postgres://${PG_USER}@localhost:5432/${building}` });
    await raw.connect();
    try {
      // PLA-I2-1: the same migrate as `pnpm db:migrate`, so every test database carries the migration record.
      await migrate(raw, { named: true });
      await raw.query(SEED_SQL);
    } finally {
      await raw.end();
    }
    await admin.query(`alter database ${building} rename to ${name}`);
    await admin.query(`alter database ${name} with is_template true allow_connections false`);
  } finally {
    await admin.query("select pg_advisory_unlock($1)", [TEMPLATE_LOCK]);
  }
}

let readyTemplate: string | null = null;

// Drops and recreates this process's test database as a copy of the template (the migrations and the four
// projects). Returns a raw client for assertions; the caller ends it.
export async function resetTestDb(): Promise<pg.Client> {
  // The shared pool holds connections to the database about to be dropped; the next query opens a fresh one.
  await resetPool();
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  try {
    // Read once per process: the files do not change while the tests run.
    const tpl = readyTemplate ?? templateName();
    if (readyTemplate === null) {
      await ensureTemplate(admin, tpl);
      readyTemplate = tpl;
    }
    await admin.query(`drop database if exists ${TEST_DB} with (force)`);
    try {
      await admin.query(`create database ${TEST_DB} template ${tpl}`);
    } catch (e) {
      // Another process of this checkout dropped it for a newer migration set: build ours again once.
      if ((e as { code?: string }).code !== "3D000") throw e;
      await ensureTemplate(admin, tpl);
      await admin.query(`create database ${TEST_DB} template ${tpl}`);
    }
  } finally {
    await admin.end();
  }
  const raw = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await raw.connect();
  return raw;
}

// PLA-I36-11: the owner's code in tests. A fixed secret in a memory store (never the keychain); each call moves
// the TOTP clock one step, so two codes in the same test never share a time step.
const OWNER_SECRET = Buffer.alloc(20, 7);
let ownerTick = 0;
export async function useOwnerCode(enrolled = true): Promise<void> {
  const { MemoryOwnerSecretStore, useOwnerStore } = await import("../src/auth/owner-store.js");
  const store = new MemoryOwnerSecretStore();
  if (enrolled) await store.set(OWNER_SECRET);
  useOwnerStore(store);
}
export async function ownerCode(): Promise<string> {
  const { ownerClock, totp } = await import("../src/auth/owner-totp.js");
  const base = Date.now();
  ownerTick += 1;
  const at = base + ownerTick * 30_000;
  ownerClock.now = () => at;
  return totp(OWNER_SECRET, at);
}
