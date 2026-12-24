// PLA-I125-6: «Repetirla tú»: the command «Detalles» gives takes one photo again. A folder and a database of its own, at
// the photo's exact version, made for this and removed after; the same page, the same size, the same test account and
// the same made-up rows. It leaves a PNG and writes no photo to Plania, so repeating one never changes what a review shows.
// It is not one of Plania's rooms (rooms.ts): those belong to the running server, and this runs in a terminal beside it.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { and, asc, eq, ne } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { projects, tasks } from "../db/schema.js";
import { defaultGit, isInside, pruneStaleAt, repoPathOf, worktreeRoot, type GitFn } from "../runner/worktree.js";
import { freePort, startApp, type StartApp, type StartedApp } from "../runner/qa.js";
import { ST } from "../state/status.js";
import { launchCamera } from "./camara/playwright.js";
import type { LaunchBrowser, Proof } from "./camara/tipos.js";
import { loadRoomDatos, makeCopyDatabase, prepareModules, syncEnvFile, type CopyDb } from "./prueba.js";
import { logIn, prepareAccount, shellExec, shoot, type Exec, type ViewPage } from "./run.js";
import { accountOf, viewportsOf } from "./settings.js";
import { stillsById } from "./store.js";
import { measuredWaits } from "./waits.js";

export type RepetirDeps = {
  env?: NodeJS.ProcessEnv;
  git?: GitFn;
  exec?: Exec;
  copyDatabase?: typeof makeCopyDatabase;
  loadDatos?: typeof loadRoomDatos;
  freePort?: () => Promise<number>;
  startApp?: StartApp;
  launch?: LaunchBrowser;
  worktreeRoot?: string;
  log?: (line: string) => void;
};

export async function repetirFoto(db: Db, slug: string, id: string, out: string, deps: RepetirDeps = {}): Promise<{ file: string; proof: Proof | null }> {
  const env = deps.env ?? process.env;
  const git = deps.git ?? defaultGit;
  const exec = deps.exec ?? shellExec;
  const log = deps.log ?? (() => undefined);
  const [p] = await db.select().from(projects).where(eq(projects.slug, slug)).limit(1);
  const [r] = await stillsById(db, [id]);
  const s = p?.settings.capture;
  if (!p || !s || !r || r.projectId !== p.id) throw new Error(`${slug} has no photo ${id}`);
  if (!r.commit || r.dirty || r.proof?.given) throw new Error("this photo is of no delivered version: there is nothing to take again");
  const size = viewportsOf(s)[r.viewport];
  if (!size) throw new Error(`the project no longer has the size ${r.viewport}`);
  const [t] = r.taskId ? await db.select().from(tasks).where(eq(tasks.id, r.taskId)).limit(1) : [];
  const view: ViewPage = { ...((t?.muestra?.vistas.find((v) => v.key === r.pageKey) ?? s.pages.find((x) => x.key === r.pageKey) ?? { key: r.pageKey, label: r.pageLabel, path: r.path }) as ViewPage) };
  if (r.proof?.whole) view.full_page = true;
  if (view.as || r.proof?.account) view.session = true;
  // The rows the room had: every step's, in the order they were built.
  const family = t?.parentId ?? (t?.kind === "initiative" ? t.id : null);
  const steps = family ? await db.select().from(tasks).where(and(eq(tasks.parentId, family), eq(tasks.kind, "ticket"), ne(tasks.status, ST.wontDo))).orderBy(asc(tasks.phase), asc(tasks.createdAt)) : [];

  const repo = repoPathOf(p.slug, p.settings, env);
  const suffix = `_mira_rep${randomBytes(4).toString("hex")}` as const;
  const wt = path.join(deps.worktreeRoot ?? worktreeRoot(env), p.slug, suffix);
  if (isInside(wt, repo)) throw new Error("the folder for copies is inside the project's own checkout");
  let copy: Extract<CopyDb, { ok: true }> | null = null;
  let app: StartedApp | null = null;
  try {
    log(`a clean copy at ${r.commit.slice(0, 12)}`);
    mkdirSync(path.dirname(wt), { recursive: true });
    const added = await git(["worktree", "add", "--detach", wt, r.commit], repo);
    if (added.code !== 0) throw new Error(`git could not check the version out: ${(added.stderr || added.stdout).trim().split("\n")[0]}`);
    const envFile = syncEnvFile(repo, wt, p.settings.maquinas);
    const modules = await prepareModules(p.slug, [repo], wt, s, deps.exec);
    if (!modules.ok) throw new Error([`${modules.command} failed`, ...modules.tail].join("\n"));
    if (s.database) {
      const made = await (deps.copyDatabase ?? makeCopyDatabase)(db, { slug: p.slug, wt, envFile, cfg: s.database, suffix, purpose: "Database of a photo taken again" });
      if (!made.ok) throw new Error([made.error, ...made.tail].join("\n"));
      copy = made;
      for (const x of steps) if (x.muestra?.datos) await (deps.loadDatos ?? loadRoomDatos)(made.env[s.database.env_var]!, wt, x.muestra.datos);
    }
    log("starting the app");
    const port = await (deps.freePort ?? freePort)();
    const base = `http://localhost:${port}`;
    const waits = await measuredWaits(db, p.slug);
    app = await (deps.startApp ?? startApp)({ cwd: wt, command: s.start_command.replaceAll("{port}", String(port)), url: base + (s.ready_path ?? "/"), port, timeoutMs: waits.qa_start_ms, env: copy?.env ?? {} });
    if (!app.ok) throw new Error(app.error ?? "the app did not start");
    const browser = await (deps.launch ?? launchCamera)();
    try {
      if (view.session && s.session) {
        const acct = accountOf(s, view.as ?? null);
        if (!acct) throw new Error(`the project has no test account ${view.as}`);
        const ready = await prepareAccount(exec, acct, { checkout: wt, env: copy?.env ?? {}, settings: s });
        if ("error" in ready) throw new Error(ready.error);
        const refused = await logIn(browser.page, base, { ...s.session, user: acct.user }, ready.password, waits.login_ms, waits.form_ms);
        if (refused) throw new Error(refused);
      }
      await browser.page.setViewport(size);
      const shot = await shoot(browser.page, base, view, s);
      const file = path.resolve(out);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, shot.png);
      return { file, proof: browser.page.proof?.() ?? null };
    } finally {
      await browser.close().catch(() => undefined);
    }
  } finally {
    await app?.stop().catch(() => undefined);
    await copy?.drop().catch((e: unknown) => log(`its database ${copy!.name} could not be removed: ${String(e)}`));
    if (existsSync(wt)) {
      await git(["worktree", "remove", "--force", wt], repo).catch(() => null);
      if (existsSync(wt)) rmSync(wt, { recursive: true, force: true });
      await pruneStaleAt(repo, wt, git);
    }
  }
}
