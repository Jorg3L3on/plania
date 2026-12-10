// PLA-I86-10 (fork PLA-I3-15): the facts about a change that src/asking/kinds.ts classifies, and the outside calls this
// step makes (git to read a SQL file), injectable so tests never run real ones.
import { and, eq } from "drizzle-orm";
import type { Project, Task } from "../db/schema.js";
import { events } from "../db/schema.js";
import type { Q } from "../mcp/tx.js";
import { readAt } from "../api/riesgo.js";
import { defaultGit, repoPathOf, type GitFn } from "../runner/worktree.js";
import { startBranchOf } from "../runner/start-branch.js";
import { classify, type Classification } from "./kinds.js";

export type AskingDeps = { git?: GitFn };
let deps: AskingDeps = {};
/** Tests replace git; null puts the real one back. */
export const setAskingDeps = (d: AskingDeps | null): void => {
  deps = d ?? {};
};
export const askingGit = (): GitFn => deps.git ?? defaultGit;

/** Every file a delivery touched, from the runner's task.areas_touched events; null when none were recorded. */
export async function touchedFiles(db: Q, taskId: string): Promise<string[] | null> {
  const rows = await db.select({ payload: events.payload }).from(events).where(and(eq(events.taskId, taskId), eq(events.type, "task.areas_touched")));
  const files = [...new Set(rows.flatMap((r) => ((r.payload as { files?: unknown }).files as string[] | undefined) ?? []))];
  return files.length ? files : null;
}

/**
 * A ticket's kind. With readSql, each SQL file's text is read at the tip of the ticket's branch (git show); without it
 * (counting past deliveries), a SQL file counts as unread, which is to say as deleting data.
 */
/**
 * PLA-317: the files a delivery itself changes, from git: what the branch adds over the base since they parted
 * (origin/<base>...origin/<branch>). The runner's task.areas_touched also counts files a stacked branch carried from
 * the step under it, or a merge of the base brought in; seen in a guided initiative, every step of six waited in
 * «siempre te pregunta» for the first step's migration and the second's sign-in file. Null when git cannot answer.
 */
export async function deliveryFiles(git: GitFn, repo: string, base: string, branch: string): Promise<string[] | null> {
  await git(["fetch", "--quiet", "origin", base, branch], repo).catch(() => null);
  const r = await git(["diff", "--name-only", `origin/${base}...origin/${branch}`], repo).catch(() => null);
  if (!r || r.code !== 0) return null;
  const files = r.stdout.split("\n").map((l) => l.trim()).filter(Boolean);
  return files.length ? files : null;
}

export async function classifyTask(db: Q, p: Pick<Project, "slug" | "settings">, t: Task, opts: { readSql?: boolean; base?: string } = {}): Promise<Classification> {
  const branch = t.branch ?? (t.workspace as { branch?: string } | null)?.branch ?? null;
  const own = opts.readSql && branch ? await deliveryFiles(askingGit(), repoPathOf(p.slug, p.settings), opts.base ?? startBranchOf(p.settings), branch) : null;
  const files = own ?? (await touchedFiles(db, t.id));
  const texts = new Map<string, string | null>();
  if (opts.readSql && files && branch) {
    const read = readAt(askingGit(), repoPathOf(p.slug, p.settings), branch);
    for (const f of files.filter((x) => /\.sql$/i.test(x))) texts.set(f.replace(/\\/g, "/"), await read(f));
  }
  return classify({ workType: t.workType, cambio: t.cambio, title: t.title, scope: t.scope, files, sqlText: (f) => texts.get(f) ?? null });
}
