// PLA-I32-4: what the owner does on a message, from the screen only (POST /api/threads/:id/actions, cookie only).
//   aceptar   a linked ticket In review: Done (a doc, a plan, ops or research work). On a code ticket with a PR
//             (the button says fusionar; both words are accepted) the PR is merged into sandbox with
//             `gh pr merge --merge` through releaseGh (src/mcp/release-ship.ts, the token in
//             ~/.config/plania/github-token), never into another base; pr.merged is recorded with the sha.
//             The GitHub poller then moves the ticket to Merged, as for any merge.
//             PLA-I99-11 (ADR 0022): a step of an initiative on one branch merges nothing: it is marked accepted at its
//             last commit and lands with its initiative's one pull request.
//             PLA-I99-12: that pull request lands in src/api/landing.ts, with the same merge (mergePr).
//   cambios   the text goes to the ticket as a note, the ticket goes back to Ready and its owner wakes.
//   responder answers the message's question (the screen's answer, as on Solo tú).
// Each writes action_state {action, at, result} on the message, so the buttons go away. A refusal is 409 with
// a reason and changes nothing; a message already acted on is 409 ALREADY_ACTED.
import { landingRefusal } from "../runner/verification-hold.js";
import { ST } from "../state/status.js";
import { stackHold } from "../runner/stack.js";
import { oneBranchOf, stepRangeOf, STEP_ACCEPTED_EVENT, type OneBranch } from "../runner/one-branch.js";
import { mergeRules, missingChecks, type Rollup } from "../camino/guard.js";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { agentRuns, agents, projects, pullRequests, questions, results, tasks, threadMessages, type ActionState, type Task, type ThreadMessage } from "../db/schema.js";
import { ToolError } from "../mcp/errors.js";
import { answer } from "../mcp/questions.js";
import { releaseGh } from "../mcp/release-ship.js";
import { SYSTEM_ACTOR, webCtx, writeTx } from "../mcp/tx.js";
import { emitDomainEvent } from "../store/domain-events.js";
import { setTask } from "../mcp/writes.js";
import { enqueueWake } from "../runner/events.js";
import { queueRetro } from "../runner/retro.js";
import { DEFAULT_START_BRANCH, startBranchOf } from "../runner/start-branch.js";
import { refreshAfterMerge } from "../captures/prueba.js";
import { sameCommit } from "../captures/version.js";
import type { ThreadRef } from "../runner/threads.js";
import { ownerEs } from "../owner.js";
import { ownerName } from "../owner.js";
import { defineWords, say } from "../words.js";

// PLA-I2-10: what the owner reads from the thread's actions, in the install's language; the Spanish is unchanged.
// The request for changes is also stored as a field (owner_changes), so nothing reads these words back.
export const THREAD_ACTION_WORDS = defineWords({
  es: {
    changesNote: (text: string) => `Cambios que pide ${ownerEs()}: ${text}`,
    baseNotWork: "El PR no apunta a la rama de trabajo: desde aquí solo se fusiona ahí.",
    stackFirst: (title: string) => `Primero acepta «${title}»: este paso está construido encima de él.`,
    notApproved: "La rama cambió después de tu visto bueno: te llega otra revisión de lo que hay ahora.",
    prNotOpen: (n: unknown) => `El PR #${n} está cerrado sin fusionar: pide cambios o abre otro.`,
    noMergeCommit: "GitHub no muestra el commit de fusión.",
    mergeFailed: "No se pudo fusionar el PR.",
    ruleBlocks: (checks: string) => `La regla de esta rama en Camino pide pruebas en verde que este PR no tiene: ${checks}.`,
    conflict: "Choca con lo último que aceptaste: volvió a Taller para ponerla al día y te llega otra vez.",
    conflictNote: (n: number) => `El PR #${n} choca con la rama de trabajo: vuelve a Taller para ponerlo al día con lo último aceptado.`,
    noTicket: "El mensaje no enlaza un ticket de este hilo.",
    notInReview: (k: string, s: string) => `${k} está en ${s}, no En revisión.`,
    notAPr: "Solo una entrega con PR se acepta sola.",
    closed: (k: string, s: string) => `${k} ya está cerrado (${s}).`,
    noQuestion: "El mensaje no trae una pregunta.",
    questionGone: "La pregunta ya no existe.",
    answered: "La pregunta ya tiene respuesta.",
    noMessage: "No hay ese mensaje en este hilo.",
    acted: "Ya actuaste sobre este mensaje.",
    writeChanges: "Escribe qué cambiar.",
    writeAnswer: "Escribe tu respuesta.",
  },
  en: {
    changesNote: (text: string) => `Changes ${ownerName("en")} asks for: ${text}`,
    baseNotWork: "The PR does not aim at the working branch: from here it only merges there.",
    stackFirst: (title: string) => `Accept «${title}» first: this step is built on top of it.`,
    notApproved: "The branch changed after your approval: a new review of what is there now reaches you.",
    prNotOpen: (n: unknown) => `PR #${n} was closed without merging: ask for changes or open another.`,
    noMergeCommit: "GitHub does not show the merge commit.",
    mergeFailed: "The PR could not be merged.",
    ruleBlocks: (checks: string) => `This branch's rule in Camino requires green checks this PR does not have: ${checks}.`,
    conflict: "It clashes with the last thing you accepted: it went back to Taller to catch up and will reach you again.",
    conflictNote: (n: number) => `PR #${n} clashes with the working branch: it goes back to Taller to catch up with the latest accepted work.`,
    noTicket: "The message does not link a ticket in this thread.",
    notInReview: (k: string, s: string) => `${k} is ${s}, not In review.`,
    notAPr: "Only a delivery with a PR is accepted by itself.",
    closed: (k: string, s: string) => `${k} is already closed (${s}).`,
    noQuestion: "The message carries no question.",
    questionGone: "The question no longer exists.",
    answered: "The question already has an answer.",
    noMessage: "That message is not in this thread.",
    acted: "You already acted on this message.",
    writeChanges: "Write what to change.",
    writeAnswer: "Write your answer.",
  },
});
const w = () => say(THREAD_ACTION_WORDS);

// PLA-I2-5: the default; a project's own is startBranchOf(project.settings), the only base Aceptar merges into.
export const MERGE_BASE = DEFAULT_START_BRANCH;
const PR = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/;
const CODE = new Set(["code", "bug", "debt"]);

export type ActionInput = { message_id: string; action: "aceptar" | "fusionar" | "cambios" | "responder"; text?: string };
export type ActionRefusal = { error: string; status: 404 | 409; hint: string; [k: string]: unknown };
export type ActionDone = { ok: true; action_state: ActionState };

const refuse = (error: string, hint: string, extra: Record<string, unknown> = {}, status: 404 | 409 = 409): ActionRefusal => ({ error, status, hint, ...extra });

async function linkedTicket(db: Db, msg: ThreadMessage, ref: ThreadRef): Promise<Task | null> {
  const link = msg.links.find((l) => l.kind === "ticket" || l.kind === "idea");
  if (!link) return null;
  const where = ref.project ? and(eq(tasks.projectId, ref.project.id), eq(tasks.key, link.ref)) : eq(tasks.key, link.ref);
  const rows = await db.select().from(tasks).where(where).limit(2);
  return rows.length === 1 ? rows[0]! : null;
}

async function projectOf(db: Db, t: Task) {
  return (await db.select().from(projects).where(eq(projects.id, t.projectId)).limit(1))[0]!;
}

async function record(db: Db, msg: ThreadMessage, state: ActionState): Promise<ActionDone> {
  await db.update(threadMessages).set({ actionState: state }).where(eq(threadMessages.id, msg.id));
  return { ok: true, action_state: state };
}

const prOf = (msg: ThreadMessage, t: Task): string | null => msg.links.find((l) => l.kind === "pr" && PR.test(l.ref))?.ref ?? (t.prUrl && PR.test(t.prUrl) ? t.prUrl : null);

// PLA-I40-7: who accepts. "screen" is the owner's click; "auto" is the project's switch (src/api/auto-accept.ts).
// No MCP tool or agent route reaches this function.
// PLA-I108-6: "po" is the product owner's approval under «Al final» (src/asking/at-end.ts): like "auto", it merges or marks
// the step without the owner, and it is recorded as the product owner's.
export type AcceptBy = "screen" | "auto" | "po";

// PLA-I99-12: the merge itself, apart from what it is recorded on: Aceptar on a delivery's card (merge, below) and the
// landing of an initiative's one pull request (src/api/landing.ts) make the same gh calls under the same rules: only into
// the project's start branch, never a closed PR, Camino's required checks, the head the view read. Throws
// RELEASE_MERGE_FAILED when gh itself fails.
export type PrMerge =
  | { kind: "merged"; already: boolean; sha: string | null; url: string; repo: string; number: number; base: string }
  | { kind: "conflict"; repo: string; number: number; base: string }
  | { kind: "refused"; refusal: ActionRefusal };

// PLA-I125-4: only, the version that was approved: a pull request that ends anywhere else is not merged.
export async function mergePr(db: Db, project: typeof projects.$inferSelect, url: string, only: string | null = null): Promise<PrMerge> {
  const [, repo, number] = PR.exec(url)!;
  const base = startBranchOf(project.settings);
  const gh = async (step: string, args: string[]) => {
    const r = await releaseGh.run(args);
    if (!r.ok) throw new ToolError("RELEASE_MERGE_FAILED", { step, output: r.stderr.slice(0, 500) });
    return r.stdout.trim();
  };
  const at = { repo: repo!, number: Number(number), base };
  const view = JSON.parse(await gh("view", ["pr", "view", number!, "--repo", repo!, "--json", "baseRefName,state,headRefOid,url"])) as {
    baseRefName: string;
    state: string;
    headRefOid: string;
    url: string;
  };
  // Never main, never anything but sandbox: the runner's deny rules hold for the screen too.
  if (view.baseRefName !== base) return { kind: "refused", refusal: refuse("BASE_NOT_SANDBOX", w().baseNotWork, { base: view.baseRefName }) };
  // Already merged into sandbox (another card or GitHub, before the poller caught up): that is the accept the
  // owner asked for. This message records it; pr.merged is not written twice (the merge already has its event
  // or the poller writes it).
  if (view.state === "MERGED") {
    const done = JSON.parse(await gh("view", ["pr", "view", number!, "--repo", repo!, "--json", "mergeCommit,url"])) as { mergeCommit: { oid: string } | null };
    return { kind: "merged", already: true, sha: done.mergeCommit?.oid ?? null, url: view.url || url, ...at };
  }
  if (view.state !== "OPEN") return { kind: "refused", refusal: refuse("PR_NOT_OPEN", w().prNotOpen(number), { state: view.state }) };
  if (only && !sameCommit(view.headRefOid, only)) return { kind: "refused", refusal: refuse("REVIEW_VERSION_CHANGED", w().notApproved, { head: view.headRefOid, approved: only }) };
  // PLA-108 (guided test PLA-86): MIA-I10-5 conflicted with sandbox after MIA-40 was accepted, and Aceptar only said
  // «No se pudo fusionar: revisa el PR», a step the owner cannot take. A conflict goes back to Taller to bring the
  // branch up to date, and the owner is told so.
  const { mergeable } = JSON.parse(await gh("view", ["pr", "view", number!, "--repo", repo!, "--json", "mergeable"])) as { mergeable?: string };
  if (mergeable === "CONFLICTING") return { kind: "conflict", ...at };
  // PLA-I68-3: Camino's rule for this branch (required checks) and how ticket PRs merge (squash once chosen there).
  const rules = await mergeRules(db, project);
  const required = rules.required(base);
  const rollup = required.length ? (JSON.parse(await gh("view", ["pr", "view", number!, "--repo", repo!, "--json", "statusCheckRollup"])) as { statusCheckRollup?: Rollup }).statusCheckRollup : [];
  const missing = missingChecks(required, rollup);
  if (missing.length) return { kind: "refused", refusal: refuse("CAMINO_RULE_BLOCKS", w().ruleBlocks(missing.join(", ")), { base, checks: missing }) };
  try {
    await gh("merge", ["pr", "merge", number!, "--repo", repo!, rules.squash ? "--squash" : "--merge", "--match-head-commit", view.headRefOid]);
  } catch (e) {
    // PLA-108: right after another PR lands on sandbox GitHub answers mergeable UNKNOWN, and the merge itself is
    // what says «not mergeable: the merge commit cannot be cleanly created». That is the same conflict.
    if (e instanceof ToolError && e.code === "RELEASE_MERGE_FAILED" && NOT_MERGEABLE.test(String((e.detail as { output?: string } | undefined)?.output ?? ""))) return { kind: "conflict", ...at };
    throw e;
  }
  const after = JSON.parse(await gh("view", ["pr", "view", number!, "--repo", repo!, "--json", "mergeCommit,url"])) as { mergeCommit: { oid: string } | null; url: string };
  const sha = after.mergeCommit?.oid;
  if (!sha) return { kind: "refused", refusal: refuse("MERGE_FAILED", w().noMergeCommit, { step: "view" }) };
  return { kind: "merged", already: false, sha, url: after.url || view.url, ...at };
}

async function merge(db: Db, msg: ThreadMessage, t: Task, url: string, by: AcceptBy = "screen"): Promise<ActionDone | ActionRefusal> {
  // PLA-I73-2: a stacked step carries the commits of the step under it; merging it first would land that step
  // without its own review. The step under it goes first.
  const under = await stackHold(db, t.id);
  if (under) return refuse("STACK_ORDER", w().stackFirst(under.title), { under: under.key });
  // PLA-I108-8: nothing lands on a commit whose checks are still running, or failed, in the verification lane.
  const unverified = await landingRefusal(db, t);
  if (unverified) return refuse("CHECKS_NOT_PASSED", unverified);
  try {
    const project = await projectOf(db, t);
    const m = await mergePr(db, project, url);
    if (m.kind === "refused") return m.refusal;
    if (m.kind === "conflict") return conflictBack(db, msg, t, m.number, url);
    const { base, number, repo } = m;
    if (m.already) return record(db, msg, { action: "aceptar", at: new Date().toISOString(), result: { merged: true, already: true, pr: url, base, sha: m.sha, ticket: t.key } });
    const sha = m.sha!;
    // An automatic accept is the server's write and names the evidence it stood on.
    const auto = by !== "screen";
    const [pass] = auto ? await db.select({ id: results.id }).from(results).where(and(eq(results.taskId, t.id), eq(results.verdict, "pass"))).orderBy(desc(results.createdAt)).limit(1) : [];
    const ctx = auto ? { actor: SYSTEM_ACTOR, system: true, tool: "auto.accept" } : { ...webCtx, tool: "screen.thread_merge" };
    await writeTx(db, project, ctx, async (tx, emit) => {
      await emit("pr.merged", { id: t.id, key: t.key }, { number, url: m.url, base, merge_sha: sha, by, message_id: msg.id, ...(auto ? { evidence_id: pass?.id ?? null } : {}) });
      // PLA-I83-4 (fork PLA-I3-3): the accept is a fact only this writer knows; it commits with pr.merged.
      await emitDomainEvent(tx, { type: "change.accepted", projectId: project.id, taskKey: t.key, payload: { by, pr: number, url: m.url, merge_sha: sha } });
    });
    await mergedNow(db, project, t, { repo, number, url: m.url, sha });
    void refreshAfterMerge(db, project.slug, base, sha); // PLA-261
    // PLA-313: the other deliveries now waiting on the owner may clash with what just landed; they go back to Taller now.
    void bounceConflicting(db, project, base, t.id).catch((e) => console.log(`[accept] ${project.slug}: sibling conflict check failed: ${e instanceof Error ? e.message : String(e)}`));
    return record(db, msg, { action: "aceptar", at: new Date().toISOString(), result: { merged: true, pr: url, base, sha, ticket: t.key, ...(auto ? { by } : {}) } });
  } catch (e) {
    if (e instanceof ToolError && e.code === "RELEASE_MERGE_FAILED") return refuse("MERGE_FAILED", w().mergeFailed, e.detail);
    throw e;
  }
}

// PLA-108: the delivery's PR conflicts with sandbox. The ticket goes back to Ready with a note saying why, and its owner
// (Taller) gets one wake whose reason is the instruction; a wake already queued for it takes the reason too.
const NOT_MERGEABLE = /not mergeable|cannot be cleanly created|merge conflict/i;
export const conflictWake = (base: string) =>
  `The PR conflicts with ${base} (work accepted after this branch was cut). Merge origin/${base} into the branch, resolve the conflict keeping both changes, run the tests, push and finish again with the same muestra.`;
// PLA-I82-27 (guided test 4): the move and its note are Plania's, not the owner's (the note read as if he had written
// it), and the delivery's card closes saying why it went back, as QA's and El Probador's returns do (action «cambios»,
// by «plania»): the card stays in place with that line instead of vanishing with no word.
async function conflictBack(db: Db, msg: ThreadMessage | null, t: Task, number: number, url: string): Promise<ActionRefusal> {
  const project = await projectOf(db, t);
  const base = startBranchOf(project.settings);
  const ctx = { actor: SYSTEM_ACTOR, system: true, tool: "plania.merge_conflict" };
  await setTask(db, { project: project.slug, key: t.key, status: "Ready", version: t.version, note: w().conflictNote(number), note_kind: CONFLICT_NOTE_KIND } as never, ctx);
  if (msg) await record(db, msg, { action: "cambios", at: new Date().toISOString(), result: { ticket: t.key, status: ST.ready, text: w().conflict, by: "plania", conflict: true, pr: url } });
  if (t.ownerAgent) {
    const [owner] = await db.select().from(agents).where(eq(agents.id, t.ownerAgent)).limit(1);
    if (owner) await enqueueWake(db, { agent: owner, project, taskKey: t.key, reason: conflictWake(base), appendReason: true }).catch(() => undefined);
  }
  return refuse("MERGE_CONFLICT", w().conflict, { key: t.key, pr: number });
}

/** PLA-313: how long GitHub may answer mergeable UNKNOWN after a merge before a sibling is left for its own accept. */
/** PLA-316: the kind on the note conflictBack writes, read by the runner (src/runner/runner.ts conflictBackOf). */
export const CONFLICT_NOTE_KIND = "merge_conflict";

export const siblingCheck = { waitMs: 5_000, tries: 6 };

// PLA-313 (seen on a customer project, 2026-12-10): three steps of one initiative waited on the owner with their photos
// while each accept into sandbox made the others clash with it. Each was found only when the owner pressed Aceptar, and
// sent back then. After a merge, every other delivery still In review on a PR into the same base is checked; one that
// now conflicts goes back to its Taller the way Aceptar would send it, before the owner spends a look on it.
export async function bounceConflicting(db: Db, project: typeof projects.$inferSelect, base: string, mergedTaskId: string): Promise<string[]> {
  const open = await db.select().from(tasks).where(and(eq(tasks.projectId, project.id), eq(tasks.status, ST.inReview)));
  const back: string[] = [];
  for (const t of open) {
    if (t.id === mergedTaskId || !t.prUrl || !CODE.has(t.workType ?? "code")) continue;
    // PLA-I99-11 (ADR 0022): a step of an initiative on one branch meets the start branch once, at the close.
    if (t.parentId && (await oneBranchOf(db, t.id))) continue;
    const m = PR.exec(t.prUrl);
    if (!m) continue;
    const [, repo, number] = m;
    let mergeable = "UNKNOWN";
    for (let i = 0; i < siblingCheck.tries && mergeable === "UNKNOWN"; i++) {
      if (i > 0) await new Promise((r) => setTimeout(r, siblingCheck.waitMs));
      const r = await releaseGh.run(["pr", "view", number!, "--repo", repo!, "--json", "mergeable,baseRefName,state"]);
      if (!r.ok) break;
      const v = JSON.parse(r.stdout) as { mergeable?: string; baseRefName?: string; state?: string };
      if (v.state !== "OPEN" || v.baseRefName !== base) break;
      mergeable = v.mergeable ?? "UNKNOWN";
    }
    if (mergeable !== "CONFLICTING") continue;
    // Re-read: the ticket may have moved while GitHub was asked.
    const [now] = await db.select().from(tasks).where(eq(tasks.id, t.id)).limit(1);
    if (!now || now.status !== ST.inReview) continue;
    const [msg] = await db
      .select()
      .from(threadMessages)
      .where(and(isNull(threadMessages.actionState), sql`${threadMessages.links} @> ${JSON.stringify([{ kind: "ticket", ref: t.key }])}::jsonb`))
      .orderBy(desc(threadMessages.at))
      .limit(1);
    await conflictBack(db, msg ?? null, now, Number(number), t.prUrl);
    back.push(t.key);
  }
  return back;
}

// PLA-82 (F-31): the merge Plania just made is known now; the floor read «Publicar 4 cambios» with the step still
// «en revisión» for ~40 s until the GitHub poller saw it. The stored PR becomes merged (so the poller does not say
// pr.merged twice) and the In review tickets it carries move to Merged, as the poller would.
export async function mergedNow(db: Db, project: typeof projects.$inferSelect, t: Task | null, pr: { repo: string; number: number; url: string; sha: string }): Promise<void> {
  await db
    .update(pullRequests)
    .set({ state: "merged", mergeSha: pr.sha, mergedAt: new Date(), baseBranch: startBranchOf(project.settings) })
    .where(and(eq(pullRequests.projectId, project.id), eq(pullRequests.repo, pr.repo), eq(pullRequests.number, pr.number)));
  const sharing = await db.select().from(tasks).where(and(eq(tasks.projectId, project.id), eq(tasks.prUrl, pr.url), eq(tasks.status, "In review")));
  // PLA-I99-12: t null is an initiative's one pull request: only the steps that carry it move.
  const moving = t ? [t, ...sharing.filter((x) => x.id !== t.id)] : sharing;
  for (const m of moving) {
    await setTask(
      db,
      { project: project.slug, key: m.key, status: "Merged", note: `PR #${pr.number} merged into ${startBranchOf(project.settings)} (${pr.sha.slice(0, 7)})` } as never,
      { actor: SYSTEM_ACTOR, system: true, requestId: `accept:${pr.repo}#${pr.number}:merged:${pr.sha}:${m.key}`, tool: "screen.thread_merge" },
    ).catch((e) => console.log(`[accept] ${m.key} stays for the poller: ${e instanceof Error ? e.message : String(e)}`));
  }
}

// PLA-I99-11 (ADR 0022): the step is marked accepted at its last commit (step.accepted, and the accept as a domain fact)
// and stays In review until its initiative's one pull request lands with every step in it (PLA-I99-12). Nothing is
// merged, no conflict is checked, no step under it goes first and no other delivery is sent back: they share one branch.
async function acceptStep(db: Db, msg: ThreadMessage, t: Task, one: OneBranch, by: AcceptBy): Promise<ActionDone | ActionRefusal> {
  // PLA-I108 (join): a step is not accepted, by anyone, on a commit whose checks are still running or failed in the
  // verification lane (the same refusal as a merge).
  const unverified = await landingRefusal(db, t);
  if (unverified) return refuse("CHECKS_NOT_PASSED", unverified);
  const project = await projectOf(db, t);
  const commit = (await stepRangeOf(db, t.id))?.to ?? null;
  const [ini] = await db.select({ title: tasks.title }).from(tasks).where(eq(tasks.id, one.initiativeId)).limit(1);
  const auto = by !== "screen";
  const [pass] = auto ? await db.select({ id: results.id }).from(results).where(and(eq(results.taskId, t.id), eq(results.verdict, "pass"))).orderBy(desc(results.createdAt)).limit(1) : [];
  const ctx = auto ? { actor: SYSTEM_ACTOR, system: true, tool: "auto.accept" } : { ...webCtx, tool: "screen.thread_accept" };
  await writeTx(db, project, ctx, async (tx, emit) => {
    await emit(STEP_ACCEPTED_EVENT, { id: t.id, key: t.key }, { commit, by, message_id: msg.id, initiative: one.key, ...(auto ? { evidence_id: pass?.id ?? null } : {}) });
    await emitDomainEvent(tx, { type: "change.accepted", projectId: project.id, taskKey: t.key, payload: { by, commit, lands_with: one.key } });
  });
  return record(db, msg, { action: "aceptar", at: new Date().toISOString(), result: { accepted: true, merged: false, ticket: t.key, commit, initiative: one.key, lands_with: ini?.title ?? one.key, ...(auto ? { by } : {}) } });
}

async function accept(db: Db, msg: ThreadMessage, ref: ThreadRef, by: AcceptBy = "screen"): Promise<ActionDone | ActionRefusal> {
  const t = await linkedTicket(db, msg, ref);
  if (!t) return refuse("NO_TICKET", w().noTicket);
  if (t.status !== "In review") return refuse("NOT_IN_REVIEW", w().notInReview(t.key, t.status), { key: t.key, status: t.status });
  // PLA-I74-10: a delivery photographed on the wrong page is never accepted by the auto switch. PLA-328: the owner's
  // own Aceptar is never refused for pictures.
  if (by !== "screen" && t.probador?.wrong) return refuse("PHOTO_WRONG_PAGE", t.probador.error ?? "");
  const pr = prOf(msg, t);
  // PLA-I99-11 (ADR 0022): a step of an initiative on one branch is accepted at its last commit and merges nothing.
  const one = t.parentId && CODE.has(t.workType ?? "code") ? await oneBranchOf(db, t.id) : null;
  if (one) return acceptStep(db, msg, t, one, by);
  if (pr && CODE.has(t.workType ?? "code")) return merge(db, msg, t, pr, by);
  // Only a PR is accepted automatically: a doc or a plan is the owner's to read.
  if (by !== "screen") return refuse("NOT_A_PR", w().notAPr);
  const project = await projectOf(db, t);
  await setTask(db, { project: project.slug, key: t.key, status: "Done", version: t.version } as never, { ...webCtx, tool: "screen.thread_accept" });
  return record(db, msg, { action: "aceptar", at: new Date().toISOString(), result: { ticket: t.key, status: "Done" } });
}

async function changes(db: Db, msg: ThreadMessage, ref: ThreadRef, text: string): Promise<ActionDone | ActionRefusal> {
  const t = await linkedTicket(db, msg, ref);
  if (!t) return refuse("NO_TICKET", w().noTicket);
  if (["Done", "Won't do", "Merged", "Released"].includes(t.status)) return refuse("TICKET_CLOSED", w().closed(t.key, t.status), { key: t.key, status: t.status });
  const project = await projectOf(db, t);
  await setTask(db, { project: project.slug, key: t.key, status: "Ready", version: t.version, note: w().changesNote(text), owner_changes: text } as never, { ...webCtx, tool: "screen.thread_changes" });
  // Moving to Ready wakes a PO-owned ticket's PO, or Taller for code (the event hook). Any other owner is
  // woken here, unless it already has a run queued or running.
  let wake: string = "event";
  if (t.ownerAgent) {
    const [owner] = await db.select().from(agents).where(eq(agents.id, t.ownerAgent)).limit(1);
    // PLA-I60-1: one run per work item; a run already on this ticket takes the request too.
    if (owner) {
      const out = await enqueueWake(db, { agent: owner, project, taskKey: t.key, reason: "changes requested" });
      wake = out.kind === "queued" || out.reason === "coalesced" ? "queued" : out.reason;
    }
  }
  // AUDIT-10: a delivery the owner sent back gets one retro (settings.qa.retro), once per delivery.
  await queueRetro(db, { project, task: t, cause: "owner_changes", why: text, delivery: msg.id }).catch(() => undefined);
  return record(db, msg, { action: "cambios", at: new Date().toISOString(), result: { ticket: t.key, status: "Ready", text, wake } });
}

async function reply(db: Db, msg: ThreadMessage, text: string): Promise<ActionDone | ActionRefusal> {
  if (!msg.questionId) return refuse("NO_QUESTION", w().noQuestion);
  const [q] = await db.select().from(questions).where(eq(questions.id, msg.questionId)).limit(1);
  if (!q) return refuse("NO_QUESTION", w().questionGone);
  if (q.answeredAt) return refuse("ALREADY_ANSWERED", w().answered, { answer: q.answer });
  // PLA-I125-7: a final review is approved about one version, whatever door the words come in by, and a thread names none:
  // approving here is refused; any other words go to the product owner and decide nothing by themselves (PLA-398). Loaded
  // when asked for: the decisions' file reaches this one.
  const review = await (await import("./company-decisions.js")).answerReviewHere(db, q.id, text);
  if (review) return "error" in review ? refuse(review.error, review.hint) : record(db, msg, { action: "responder", at: new Date().toISOString(), result: { question_id: q.id, answer: (review.state.result as { answer?: string }).answer ?? text } });
  const [project] = await db.select().from(projects).where(eq(projects.id, q.projectId)).limit(1);
  await answer(db, { project: project!.slug, question_id: q.id, answer: text }, { ...webCtx, tool: "screen.thread_answer" });
  return record(db, msg, { action: "responder", at: new Date().toISOString(), result: { question_id: q.id, answer: text } });
}

export async function threadAction(db: Db, ref: ThreadRef, input: ActionInput, by: AcceptBy = "screen"): Promise<ActionDone | ActionRefusal> {
  const [msg] = await db
    .select()
    .from(threadMessages)
    .where(and(eq(threadMessages.id, input.message_id), eq(threadMessages.threadId, ref.thread.id)))
    .limit(1);
  if (!msg) return refuse("MESSAGE_NOT_FOUND", w().noMessage, {}, 404);
  if (msg.actionState) return refuse("ALREADY_ACTED", w().acted, { action_state: msg.actionState });
  const text = input.text?.trim() ?? "";
  if (input.action === "aceptar" || input.action === "fusionar") return accept(db, msg, ref, by);
  if (!text) return refuse("TEXT_REQUIRED", input.action === "cambios" ? w().writeChanges : w().writeAnswer);
  if (input.action === "cambios") return changes(db, msg, ref, text);
  return reply(db, msg, text);
}
