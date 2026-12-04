// PLA-I86-10 (fork PLA-I3-15): the facts about a change that src/asking/kinds.ts classifies, and the outside calls this
// step makes (git to read a SQL file, the random source of the sample), injectable so tests never run real ones.
import { and, eq } from "drizzle-orm";
import type { Project, Task } from "../db/schema.js";
import { events } from "../db/schema.js";
import type { Q } from "../mcp/tx.js";
import { readAt } from "../api/riesgo.js";
import { defaultGit, repoPathOf, type GitFn } from "../runner/worktree.js";
import { classify, type Classification } from "./kinds.js";
import { changeVersions } from "../world/world.js";
import type { VersionsOf } from "../world/records.js";

// versions: the change's old and new commits, for the proof (src/world/world.ts changeVersions reads git).
export type AskingDeps = { git?: GitFn; random?: () => number; versions?: VersionsOf };
let deps: AskingDeps = {};
/** Tests replace git and the random source; null puts the real ones back. */
export const setAskingDeps = (d: AskingDeps | null): void => {
  deps = d ?? {};
};
export const askingGit = (): GitFn => deps.git ?? defaultGit;
export const askingRandom = (): number => (deps.random ?? Math.random)();
export const askingVersions = (): VersionsOf => deps.versions ?? changeVersions;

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
export async function classifyTask(db: Q, p: Pick<Project, "slug" | "settings">, t: Task, opts: { readSql?: boolean } = {}): Promise<Classification> {
  const files = await touchedFiles(db, t.id);
  const texts = new Map<string, string | null>();
  const branch = t.branch ?? (t.workspace as { branch?: string } | null)?.branch ?? null;
  if (opts.readSql && files && branch) {
    const read = readAt(askingGit(), repoPathOf(p.slug, p.settings), branch);
    for (const f of files.filter((x) => /\.sql$/i.test(x))) texts.set(f.replace(/\\/g, "/"), await read(f));
  }
  return classify({ workType: t.workType, cambio: t.cambio, title: t.title, scope: t.scope, files, sqlText: (f) => texts.get(f) ?? null });
}
