// PLA-I82-24 (guided test 4): two builds both added migration 0014 and renumbered by hand; the project's counter still said
// 0001 while the repo was at 0016. The counter now starts after the highest migration file in the repo, and finish refuses
// a delivery that adds a migration whose number its ticket has not reserved. A throwaway git repo in a temp folder, the
// throwaway test database, fake values only.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type pg from "pg";
import { resetTestDb, useTestEnv } from "./helpers.js";

useTestEnv();
const { makeDb } = await import("../src/db/client.js");
const { createMcpServer } = await import("../src/mcp/register.js");
const seq = await import("../src/mcp/sequences.js");

type Json = Record<string, any>;
const A = { agent: "test-agent", session_id: "s-i82-24", machine: "ci" };
const P = { project: "micasa" };
const PR = "https://github.com/example/app/pull/24";
const pass = () => ({ kind: "unit", verdict: "pass", cite: "pnpm test: 3 pass", check_ns: [1] });

let client: Client;
let raw: pg.Client;
let closeDb: () => Promise<void>;
const root = mkdtempSync(path.join(tmpdir(), "plania-i82-24-"));
const repo = path.join(root, "micasa");
mkdirSync(repo);
const oldRoot = process.env.PLANIA_PROJECTS_ROOT;
process.env.PLANIA_PROJECTS_ROOT = root;
const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "pipe" }).toString();
function commitFile(file: string, body: string) {
  mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  writeFileSync(path.join(repo, file), body);
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", file);
}
async function call(name: string, args: Json): Promise<Json> {
  const r = (await client.callTool({ name, arguments: { actor: A, ...args } })) as { isError?: boolean; content: { text: string }[] };
  const data = JSON.parse(r.content[0]!.text);
  return r.isError ? { __error: data.error, ...data } : data;
}
async function ticket(title: string, branch: string): Promise<string> {
  const t = await call("create_task", { ...P, title, scope: "s", checks: [`${title} works`], status: "Ready" });
  await call("start", { ...P, key: t.key, workspace: { worktree_path: repo, branch } });
  return t.key;
}

before(async () => {
  git("init", "-q", "-b", "main");
  commitFile("README.md", "base\n");
  for (const n of ["0001_init", "0015_citas", "0016_pagos"]) commitFile(`drizzle/migrations/${n}.sql`, "select 1;\n");
  for (const [branch, file] of [
    ["jl/una", "drizzle/migrations/0017_agenda.sql"],
    ["jl/otra", "drizzle/migrations/0017_catalogo.sql"],
    ["jl/sin", "src/app/page.tsx"],
  ] as const) {
    git("checkout", "-qb", branch);
    commitFile(file, "select 1;\n");
    git("checkout", "-q", "main");
  }
  raw = await resetTestDb();
  const { db, close } = makeDb();
  closeDb = close;
  const [c, s] = InMemoryTransport.createLinkedPair();
  await createMcpServer(db).connect(s);
  client = new Client({ name: "test", version: "0" });
  await client.connect(c);
});

after(async () => {
  if (oldRoot === undefined) delete process.env.PLANIA_PROJECTS_ROOT;
  else process.env.PLANIA_PROJECTS_ROOT = oldRoot;
  await client.close();
  await closeDb();
  await raw.end();
  rmSync(root, { recursive: true, force: true });
});

test("PLA-I82-24 #1: what counts as a migration file and the highest one in a checkout", () => {
  assert.equal(seq.migrationNumberOf("drizzle/migrations/0014_citas.sql"), 14);
  assert.equal(seq.migrationNumberOf("supabase/migrations/20261201120000_x.sql"), null, "timestamps never collide");
  assert.equal(seq.migrationNumberOf("src/lib/0014_util.ts"), null, "not under a migrations folder");
  assert.equal(seq.migrationNumberOf("+++ b/drizzle/migrations/0014_x.sql"), null);
  const fake: Record<string, string[]> = { [path.join("/r", "drizzle/migrations")]: ["0001_a.sql", "0016_b.sql", "meta"], [path.join("/r", "migrations")]: ["003-c.sql"] };
  assert.equal(
    seq.highestMigrationIn("/r", (d) => {
      if (!fake[d]) throw new Error("ENOENT");
      return fake[d]!;
    }),
    16,
  );
  assert.equal(seq.highestMigrationIn("/nowhere"), null);
});

test("PLA-I82-24 #2: the counter starts after the repo's highest migration; a delivery must hold its number", async () => {
  // The repo is at 0016: the first reservation is 0017, not 0001.
  const una = await ticket("Agenda", "jl/una");
  const r = await call("reserve_sequence", { ...P, name: "migration", task_key: una });
  assert.equal(r.value, "0017", JSON.stringify(r));

  // The second build added 0017 too, without reserving: refused, with the way out.
  const otra = await ticket("Catálogo", "jl/otra");
  const taken = await call("finish", { ...P, key: otra, result: pass(), pr_url: PR, branch: "jl/otra" });
  assert.equal(taken.__error, "MIGRATION_NUMBER_TAKEN", JSON.stringify(taken));
  assert.deepEqual(taken.files, ["drizzle/migrations/0017_catalogo.sql"]);
  assert.deepEqual(taken.held_by, [{ number: 17, task_key: una }]);
  assert.match(taken.hint, /reserve_sequence/);
  assert.equal((await call("get_task", { ...P, key: otra })).status, "In progress", "nothing was written");

  // The first build holds 0017: it finishes.
  const ok = await call("finish", { ...P, key: una, result: pass(), pr_url: PR, branch: "jl/una" });
  assert.ok(!ok.__error, JSON.stringify(ok));
  assert.equal(ok.status, "In review");

  // A number nobody reserved: refused with a hint naming the number.
  await raw.query(`delete from sequence_reservations`);
  const free = await call("finish", { ...P, key: otra, result: pass(), pr_url: PR, branch: "jl/otra" });
  assert.equal(free.__error, "MIGRATION_NOT_RESERVED", JSON.stringify(free));
  assert.deepEqual(free.numbers, [17]);
  assert.match(free.hint, new RegExp(`task_key: '${otra}'`));
  await call("reserve_sequence", { ...P, name: "migration", task_key: otra, value: 17 });
  const after = await call("finish", { ...P, key: otra, result: pass(), pr_url: PR, branch: "jl/otra" });
  assert.ok(!after.__error, JSON.stringify(after));

  // A delivery with no migration is not asked anything.
  const sin = await ticket("Portada", "jl/sin");
  const plain = await call("finish", { ...P, key: sin, result: pass(), pr_url: PR, branch: "jl/sin" });
  assert.ok(!plain.__error, JSON.stringify(plain));
});

test("PLA-254: a phase on the initiative's shared branch is not refused for the migrations its sibling phases hold", async () => {
  const ini = await call("create_task", { ...P, kind: "initiative", title: "Iniciativa compartida", scope: "s", integration_branch: "jl/ini" });
  assert.ok(!ini.__error, JSON.stringify(ini));
  const phase = async (title: string, branch: string) => {
    const t = await call("create_task", { ...P, title, parent_key: ini.key, scope: "s", checks: [`${title} works`], status: "Ready" });
    const s = await call("start", { ...P, key: t.key, workspace: { worktree_path: repo, branch } });
    assert.ok(!s.__error, JSON.stringify(s));
    return t.key as string;
  };
  // One shared line of history: each later branch carries the earlier phases' migrations.
  git("checkout", "-qb", "jl/ini");
  commitFile("drizzle/migrations/0018_uno.sql", "select 1;\n");
  git("checkout", "-qb", "jl/ini2");
  commitFile("drizzle/migrations/0019_dos.sql", "select 1;\n");
  git("checkout", "-qb", "jl/ini3");
  commitFile("drizzle/migrations/0020_tres.sql", "select 1;\n");
  git("checkout", "-qb", "jl/ini4");
  commitFile("drizzle/migrations/0021_cuatro.sql", "select 1;\n");
  git("checkout", "-q", "main");

  const uno = await phase("Fase uno", "jl/ini");
  await call("reserve_sequence", { ...P, name: "migration", task_key: uno, value: 18 });
  const r1 = await call("finish", { ...P, key: uno, result: pass(), pr_url: PR, branch: "jl/ini" });
  assert.ok(!r1.__error, JSON.stringify(r1));

  // The second phase's diff shows 0018 (its sibling's) and 0019 (its own): it finishes.
  const dos = await phase("Fase dos", "jl/ini2");
  await call("reserve_sequence", { ...P, name: "migration", task_key: dos, value: 19 });
  const r2 = await call("finish", { ...P, key: dos, result: pass(), pr_url: PR, branch: "jl/ini2" });
  assert.ok(!r2.__error, JSON.stringify(r2));
  assert.equal(r2.status, "In review");

  // A number a ticket outside the initiative holds still refuses.
  const fuera = await ticket("Fuera", "jl/sin");
  await call("reserve_sequence", { ...P, name: "migration", task_key: fuera, value: 20 });
  const tres = await phase("Fase tres", "jl/ini3");
  const r3 = await call("finish", { ...P, key: tres, result: pass(), pr_url: PR, branch: "jl/ini3" });
  assert.equal(r3.__error, "MIGRATION_NUMBER_TAKEN", JSON.stringify(r3));
  assert.deepEqual(r3.held_by, [{ number: 20, task_key: fuera }]);

  // A new number nobody reserved still refuses, and only that number is named.
  const cuatro = await phase("Fase cuatro", "jl/ini4");
  await raw.query(`delete from sequence_reservations where value = 20`);
  const r4 = await call("finish", { ...P, key: cuatro, result: pass(), pr_url: PR, branch: "jl/ini4" });
  assert.equal(r4.__error, "MIGRATION_NOT_RESERVED", JSON.stringify(r4));
  assert.deepEqual(r4.numbers, [20, 21]);
});

test("PLA-256: a phase whose branch merged another initiative's branch is not refused for that initiative's migrations", async () => {
  const mk = async (title: string, branch: string) => {
    const ini = await call("create_task", { ...P, kind: "initiative", title, scope: "s", integration_branch: branch });
    assert.ok(!ini.__error, JSON.stringify(ini));
    return ini.key as string;
  };
  const phaseOn = async (ini: string, title: string, branch: string) => {
    const t = await call("create_task", { ...P, title, parent_key: ini, scope: "s", checks: [`${title} works`], status: "Ready" });
    const s = await call("start", { ...P, key: t.key, workspace: { worktree_path: repo, branch } });
    assert.ok(!s.__error, JSON.stringify(s));
    return t.key as string;
  };
  // Initiative A adds 0022 on its branch; initiative B is stacked on it: B's branch merges A's, then adds 0023.
  git("checkout", "-qb", "jl/base-a");
  commitFile("drizzle/migrations/0022_base.sql", "select 1;\n");
  git("checkout", "-qb", "jl/encima-b");
  commitFile("drizzle/migrations/0023_encima.sql", "select 1;\n");
  git("checkout", "-q", "main");
  git("checkout", "-qb", "jl/otra-c");
  commitFile("drizzle/migrations/0022_otra.sql", "select 1;\n");
  git("checkout", "-q", "main");

  const a = await mk("Base", "jl/base-a");
  const a1 = await phaseOn(a, "Base uno", "jl/base-a");
  await call("reserve_sequence", { ...P, name: "migration", task_key: a1, value: 22 });
  const b = await mk("Encima", "jl/encima-b");
  const b1 = await phaseOn(b, "Encima uno", "jl/encima-b");
  await call("reserve_sequence", { ...P, name: "migration", task_key: b1, value: 23 });

  // B's diff from main shows 0022 (A's, carried by the merge) and 0023 (its own): it finishes.
  const rb = await call("finish", { ...P, key: b1, result: pass(), pr_url: PR, branch: "jl/encima-b" });
  assert.ok(!rb.__error, JSON.stringify(rb));
  assert.equal(rb.status, "In review");

  // A different file with A's number, on a branch that never merged A's: still refused.
  const c = await ticket("Otra con 0022", "jl/otra-c");
  const rc = await call("finish", { ...P, key: c, result: pass(), pr_url: PR, branch: "jl/otra-c" });
  assert.equal(rc.__error, "MIGRATION_NUMBER_TAKEN", JSON.stringify(rc));
  assert.deepEqual(rc.held_by, [{ number: 22, task_key: a1 }]);
});

test("PLA-396: a ticket built on an initiative's branch is not refused for the migrations that initiative's phases hold", async () => {
  const ini = await call("create_task", { ...P, kind: "initiative", title: "Fotos", scope: "s", integration_branch: "jl/fotos" });
  assert.ok(!ini.__error, JSON.stringify(ini));
  const phase = async (title: string) => {
    const t = await call("create_task", { ...P, title, parent_key: ini.key, scope: "s", checks: [`${title} works`], status: "Ready" });
    const s = await call("start", { ...P, key: t.key, workspace: { worktree_path: repo, branch: "jl/fotos" } });
    assert.ok(!s.__error, JSON.stringify(s));
    return t.key as string;
  };
  // A fix found while building, filed on its own (no parent) and built on the initiative's branch: it names no branch.
  const loose = async (title: string) => {
    const t = await call("create_task", { ...P, title, scope: "s", checks: [`${title} works`], status: "Ready" });
    const s = await call("start", { ...P, key: t.key, workspace: { worktree_path: repo } });
    assert.ok(!s.__error, JSON.stringify(s));
    return t.key as string;
  };
  git("checkout", "-qb", "jl/fotos");
  commitFile("drizzle/migrations/0030_salas.sql", "select 1;\n");
  commitFile("src/arreglo.ts", "export {};\n");
  git("checkout", "-q", "main");

  const salas = await phase("Salas");
  await call("reserve_sequence", { ...P, name: "migration", task_key: salas, value: 30 });
  const r1 = await call("finish", { ...P, key: salas, result: pass(), pr_url: PR, branch: "jl/fotos" });
  assert.ok(!r1.__error, JSON.stringify(r1));

  // While the initiative is live its branch is its own (BRANCH_IN_USE, src/mcp/branches.ts); the fix is delivered once
  // the initiative has closed. It adds no migration: 0030 on the branch is the phase's, which holds it on this very branch.
  const closed = (yes: boolean) => raw.query(`update tasks set status = $1 where key = $2`, [yes ? "Done" : "Active", ini.key]);
  await closed(true);
  const arreglo = await loose("Arreglo");
  const r2 = await call("finish", { ...P, key: arreglo, result: pass(), pr_url: PR, branch: "jl/fotos" });
  assert.ok(!r2.__error, JSON.stringify(r2));
  assert.equal(r2.status, "In review");

  // A second file with the phase's number on the same branch is a real clash: refused, for a sibling phase and for a
  // loose ticket alike, naming both files (the one to rename is the one this ticket added).
  await closed(false);
  git("checkout", "-q", "jl/fotos");
  commitFile("drizzle/migrations/0030_camara.sql", "select 1;\n");
  git("checkout", "-q", "main");
  const both = ["drizzle/migrations/0030_camara.sql", "drizzle/migrations/0030_salas.sql"];
  const camara = await phase("Cámara");
  const r3 = await call("finish", { ...P, key: camara, result: pass(), pr_url: PR, branch: "jl/fotos" });
  assert.equal(r3.__error, "MIGRATION_NUMBER_TAKEN", JSON.stringify(r3));
  assert.deepEqual([...r3.files].sort((a: string, b: string) => a.localeCompare(b)), both);
  assert.deepEqual(r3.held_by.map((h: Json) => h.task_key), [salas, salas]);
  assert.match(r3.hint, /did not add/);
  await closed(true);
  const otro = await loose("Otro arreglo");
  const r4 = await call("finish", { ...P, key: otro, result: pass(), pr_url: PR, branch: "jl/fotos" });
  assert.equal(r4.__error, "MIGRATION_NUMBER_TAKEN", JSON.stringify(r4));
  assert.deepEqual([...r4.files].sort((a: string, b: string) => a.localeCompare(b)), both);

  // The same file on a branch that is not the holder's and never met it: still refused.
  git("checkout", "-qb", "jl/aparte");
  commitFile("drizzle/migrations/0030_aparte.sql", "select 1;\n");
  git("checkout", "-q", "main");
  const aparte = await ticket("Aparte", "jl/aparte");
  const r5 = await call("finish", { ...P, key: aparte, result: pass(), pr_url: PR, branch: "jl/aparte" });
  assert.equal(r5.__error, "MIGRATION_NUMBER_TAKEN", JSON.stringify(r5));
  assert.deepEqual(r5.files, ["drizzle/migrations/0030_aparte.sql"]);
  assert.deepEqual(r5.held_by, [{ number: 30, task_key: salas }]);
});

test("PLA-398: on a shared branch a number excuses only the file its holder added; two files with one number are refused whoever finishes", async () => {
  const ini = await call("create_task", { ...P, kind: "initiative", title: "Avisos", scope: "s", integration_branch: "jl/avisos" });
  const at = async (title: string, parent: Json, branch?: string) => {
    const t = await call("create_task", { ...P, title, ...parent, scope: "s", checks: [`${title} works`], status: "Ready" });
    const s = await call("start", { ...P, key: t.key, workspace: { worktree_path: repo, ...(branch ? { branch } : {}) } });
    assert.ok(!s.__error, JSON.stringify(s));
    return t.key as string;
  };
  // A commit made a while after whatever was started just now.
  const later = (file: string, message: string) => {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), "select 1;\n");
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", message, "--date", new Date(Date.now() + 60_000).toISOString());
  };
  const finish = (key: string) => call("finish", { ...P, key, result: pass(), pr_url: PR, branch: "jl/avisos" });
  const closed = (yes: boolean) => raw.query(`update tasks set status = $1 where key = $2`, [yes ? "Done" : "Active", ini.key]);

  // The phase holds 0040 and has not pushed its file; a ticket beside it adds another one with that number.
  const fase = await at("Fase", { parent_key: ini.key }, "jl/avisos");
  await call("reserve_sequence", { ...P, name: "migration", task_key: fase, value: 40 });
  await closed(true);
  const suelto = await at("Suelto", {});
  git("checkout", "-qb", "jl/avisos");
  later("drizzle/migrations/0040_arreglo.sql", "arreglo");
  git("checkout", "-q", "main");
  const r1 = await finish(suelto);
  assert.equal(r1.__error, "MIGRATION_NUMBER_TAKEN", JSON.stringify(r1));
  assert.deepEqual([r1.files, r1.held_by], [["drizzle/migrations/0040_arreglo.sql"], [{ number: 40, task_key: fase }]]);

  // The phase pushes its own: the clash is there for its finish too, though it holds the number.
  await closed(false);
  git("checkout", "-q", "jl/avisos");
  later("drizzle/migrations/0040_avisos.sql", `Avisos (${fase})`);
  git("checkout", "-q", "main");
  const r2 = await finish(fase);
  assert.equal(r2.__error, "MIGRATION_NUMBER_TAKEN", JSON.stringify(r2));
  assert.deepEqual([...r2.files].sort((a: string, b: string) => a.localeCompare(b)), ["drizzle/migrations/0040_arreglo.sql", "drizzle/migrations/0040_avisos.sql"]);

  // The other one renumbered, the phase's file is the phase's by its commit, delivered or not.
  await closed(true);
  await call("reserve_sequence", { ...P, name: "migration", task_key: suelto, value: 41 });
  git("checkout", "-q", "jl/avisos");
  git("mv", "drizzle/migrations/0040_arreglo.sql", "drizzle/migrations/0041_arreglo.sql");
  git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "renumber");
  git("checkout", "-q", "main");
  const r3 = await finish(suelto);
  assert.ok(!r3.__error, JSON.stringify(r3));
});
