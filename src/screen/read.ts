// PLA-I86-11 (fork PLA-I3-17): what the owner's new screen reads (GET /api/screen, docs/screen.md): the header's facts and
// the cards of Te toca. Facts only: the words are ui/src/lib/pantalla.ts. Every card comes from a record an existing route
// already acts on:
//   antes     a ticket's proposed behaviours (the world's routes approve or retire one), its open sketch round (keep one)
//             and its latest «Qué va a pasar» record
//   listo     a finished delivery waiting for Aceptar (POST /api/company/decisions/:id), not one of the fixed kinds
//   siempre   a delivery of a fixed kind (payments, deleting data, sign-in, releases; src/asking/kinds.ts)
//   publicar  a release waiting (Publicar opens Compañía's own Publicar sheet), with its data changes and undo facts
//   deshacer  a release published in the last day that can be undone (the way back lives in Despliegue)
//   pregunta  any other question that waits for the owner (a failed night mission raises one, once PLA-I86-4 lands)
// «Pensarlo mejor»'s own card (PLA-I86-5) is not here yet: until it lands its question is a plain «pregunta».
// Decisions of other kinds (a PO's plan or proposal, a step of his, a lesson) stay in Compañía: `elsewhere` counts them.
import { and, asc, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { agents, behaviours, camino, events, projects, questions, sketchRounds, sketches, tasks, whatHappens, type Project } from "../db/schema.js";
import { decisionsRead, type Decision } from "../api/company-decisions.js";
import { classifyTask } from "../asking/facts.js";
import { isFixed } from "../asking/levels.js";
import type { Classification } from "../asking/kinds.js";
import { prodEnvOf } from "../camino/prod.js";
import { effectiveConfig } from "../camino/config.js";
import { lastTurnPass } from "../jobs/turns.js";
import { lastReading, loadSettings, planView } from "../runner/limits.js";
import { roundView } from "../sketches/round.js";
import { whatHappensView } from "../sketches/what-happens.js";
import { worldOn } from "../world/settings.js";
import { CLOSED } from "../state/status.js";
import { BEHAVIOURS_PER_CARD, type CardFacts, type UndoFacts } from "../../ui/src/lib/pantalla.js";
import type { FixedKindWord } from "../../ui/src/lib/pantalla-words.js";
import { readScreen } from "./setting.js";

export const DESHACER_WINDOW_MS = 24 * 3_600_000;
const ACCEPT = ["fusionar", "aceptar"];

export type ScreenCard = CardFacts;

export async function screenRead(db: Db, now = new Date()) {
  const settings = await loadSettings(db);
  const all = await db.select().from(projects).orderBy(asc(projects.slug));
  const bySlug = new Map(all.map((p) => [p.slug, p]));
  const byId = new Map(all.map((p) => [p.id, p]));
  const plan = planView(await lastReading(db), settings.planGuardPct, now, settings.guardOverride);
  const pass = lastTurnPass();
  const slugs = [...new Set((pass?.nobody ?? []).map((n) => n.agent).filter((x): x is string => !!x))];
  const agentNames = new Map(slugs.length ? (await db.select({ slug: agents.slug, name: agents.name }).from(agents).where(inArray(agents.slug, slugs))).map((a) => [a.slug, a.name]) : []);

  const cards: ScreenCard[] = [];
  let elsewhere = 0;
  const decisions = await decisionsRead(db, now);

  for (const d of decisions.filter((x) => x.state === null)) {
    const p = d.project ? bySlug.get(d.project) : undefined;
    if (!p) continue;
    const base = { project: p.slug, project_title: p.title };
    if (d.kind === "release" && d.release) {
      cards.push({ kind: "publicar", id: d.id, ...base, steps: d.release.tickets.length, undo: await undoFacts(db, p, (d.release.migrations ?? []).length), from: d.release.from, into: d.release.into });
      continue;
    }
    if ((d.kind === "pr" || d.kind === "deliverable") && d.actions.some((a) => ACCEPT.includes(a))) {
      const key = keyOf(d);
      const [t] = key ? await db.select().from(tasks).where(and(eq(tasks.projectId, p.id), eq(tasks.key, key))).limit(1) : [];
      if (!t || !key) continue;
      const fixed = deliveryFixed(await classifyTask(db, p, t));
      // PLA-270: the step's test counts travel with its card, as on Compañía's.
      const tests = d.evidence && (d.evidence.pass != null || d.evidence.fail != null) ? { pass: d.evidence.pass, fail: d.evidence.fail } : null;
      const card = { id: d.id, ...base, key, title: t.title, actions: d.actions, branch: t.branch, tests };
      cards.push(fixed.length ? { kind: "siempre", ...card, fixed } : { kind: "listo", ...card, preview_url: d.preview_url });
      continue;
    }
    // PLA-I87-22: a plan for a request that waits for «Empezar» is a card in «Antes de empezar»; a leg plan (Después)
    // stays on Compañía.
    if (d.kind === "plan" && d.plan && d.actions.includes("empezar") && d.actions.includes("cancelar")) {
      cards.push({ kind: "plan", id: d.id, ...base, key: d.plan.order, title: d.title, understood: d.plan.understood ?? "", steps: d.plan.steps.map((x) => ({ title: x.title, done_when: x.done_when })), cost: d.plan.cost ?? "" });
      continue;
    }
    if (d.kind === "question" && d.actions.length) {
      const qid = d.id.replace(/^q-/, "");
      const [q] = /^[0-9a-f-]{36}$/.test(qid) ? await db.select({ question: questions.question }).from(questions).where(eq(questions.id, qid)).limit(1) : [];
      cards.push({ kind: "pregunta", id: d.id, ...base, key: d.ref ?? "", question: q?.question ?? d.title, options: d.options?.map((o) => ({ n: o.n, label: o.label })) ?? [] });
      continue;
    }
    elsewhere += 1;
  }

  // «Antes de empezar»: open tickets with behaviours waiting for the owner, or an open sketch round.
  const proposed = await db.select().from(behaviours).where(eq(behaviours.state, "proposed")).orderBy(asc(behaviours.createdAt));
  const rounds = await db.select().from(sketchRounds).where(eq(sketchRounds.status, "open")).orderBy(desc(sketchRounds.createdAt));
  const taskIds = [...new Set([...proposed.map((b) => b.taskId), ...rounds.map((x) => x.taskId)])];
  const open = taskIds.length ? await db.select().from(tasks).where(and(inArray(tasks.id, taskIds), notInArray(tasks.status, [...CLOSED]))) : [];
  const openById = new Map(open.map((t) => [t.id, t]));
  for (const taskId of taskIds) {
    const t = openById.get(taskId);
    const p = t ? byId.get(t.projectId) : undefined;
    if (!t || !p) continue;
    const mine = worldOn(p.settings) ? proposed.filter((b) => b.taskId === taskId) : [];
    const round = rounds.find((x) => x.taskId === taskId) ?? null;
    if (!mine.length && !round) continue;
    // The server keeps the planner's rule too: three on a card, the rest a count. The batch shown is the one that holds
    // the first behaviour still waiting, so the ones counted as «more» show once the owner decides these (fork #32).
    const approved = worldOn(p.settings) ? await db.select().from(behaviours).where(and(eq(behaviours.taskId, taskId), eq(behaviours.state, "approved"))).orderBy(asc(behaviours.createdAt)) : [];
    const every = [...approved, ...mine];
    const start = mine.length ? Math.floor(approved.length / BEHAVIOURS_PER_CARD) * BEHAVIOURS_PER_CARD : 0;
    const shown = every.slice(start, start + BEHAVIOURS_PER_CARD);
    const [wh] = await db.select().from(whatHappens).where(and(eq(whatHappens.projectId, p.id), eq(whatHappens.taskKey, t.key))).orderBy(desc(whatHappens.createdAt)).limit(1);
    cards.push({
      kind: "antes",
      id: `a-${t.id}`,
      project: p.slug,
      project_title: p.title,
      key: t.key,
      title: t.title,
      behaviours: shown.map((b) => ({ id: b.id, text: b.text, state: b.state as "proposed" | "approved" })),
      more: every.length - start - shown.length,
      what_happens: wh ? (whatHappensView(wh) as never) : null,
      round: round ? (roundView(round, await db.select().from(sketches).where(eq(sketches.roundId, round.id))) as never) : null,
    });
  }

  // «Deshacer»: the last release of each project, when it was published in the last day.
  const merged = await db.execute<{ id: string; project_id: string; created_at: string | Date; payload: unknown }>(
    sql`select distinct on (project_id) id, project_id, created_at, payload from ${events} where type = 'release.merged' and created_at > ${new Date(now.getTime() - DESHACER_WINDOW_MS)} order by project_id, id desc`,
  );
  for (const e of merged.rows) {
    const p = byId.get(e.project_id);
    if (!p) continue;
    const pl = (e.payload ?? {}) as { migrations?: unknown; migration_files?: unknown };
    const n = (Array.isArray(pl.migrations) ? pl.migrations.length : 0) + (Array.isArray(pl.migration_files) ? pl.migration_files.length : 0);
    cards.push({ kind: "deshacer", id: `u-${e.id}`, project: p.slug, project_title: p.title, at: new Date(e.created_at).toISOString(), undo: await undoFacts(db, p, n) });
  }

  return {
    screen: await readScreen(db),
    now: now.toISOString(),
    stopped: { paused: settings.companyPaused, since: settings.companyPausedAt?.toISOString() ?? null },
    plan: { five_hour_pct: plan.five_hour_pct, seven_day_pct: plan.seven_day_pct, resets_at: plan.resets_at, state: plan.state },
    watch: {
      checked_at: pass?.at.toISOString() ?? null,
      nobody: (pass?.nobody ?? []).map((n) => ({ project: byId.get(n.projectId)?.title ?? "", title: n.title, who: n.agent ? (agentNames.get(n.agent) ?? null) : null })),
    },
    // Each project's mark and colour, as on Inicio (the cards show the logo, never a slug).
    projects: all.map((p) => ({ slug: p.slug, title: p.title })),
    cards,
    elsewhere,
  };
}

export type ScreenReadOut = Awaited<ReturnType<typeof screenRead>>;

/**
 * PLA-271 (guided test): the fixed kinds a delivery card names. Aceptar on a delivery takes it into the test copy, never
 * to the people who use the app (Publicar does that, on its own card), so «releases» stays only when the change touches
 * a deploy, workflow or release file. Counted from the work type (an owner's «Hacerlo ya» request is ops) or from words
 * in the title, it called a delivery a publish. The landing rules (src/asking) still read the whole classification.
 */
export function deliveryFixed(c: Classification): FixedKindWord[] {
  return (c.fixed as FixedKindWord[]).filter((k) => k !== "releases" || c.reasons.some((r) => r.startsWith("releases:file:")));
}

const keyOf = (d: Decision): string | null => d.links.find((l) => l.kind === "ticket")?.ref ?? d.ref ?? null;

/** What says whether a release can be undone: its data changes, and the production service's way back (Despliegue). */
export async function undoFacts(db: Db, p: Project, dataChanges: number): Promise<UndoFacts> {
  const [row] = await db.select({ config: camino.config }).from(camino).where(eq(camino.projectId, p.id)).limit(1);
  const env = prodEnvOf({ envs: effectiveConfig(p.settings, row?.config ?? {}, null).envs }, p.settings.release ?? null);
  return { data_changes: dataChanges, service: env?.server.provider ?? null, manual_rollback: !!env?.server.manual?.rollback, env: env?.id ?? null };
}

/** The card a delete confirmation is for: a waiting delivery that deletes data. Null when it is not one. */
export async function deletingCard(db: Db, id: string, now = new Date()): Promise<{ title: string } | null> {
  const d = (await decisionsRead(db, now)).find((x) => x.id === id && x.state === null);
  const [p] = d?.project ? await db.select().from(projects).where(eq(projects.slug, d.project)).limit(1) : [];
  const key = d ? keyOf(d) : null;
  const [t] = p && key ? await db.select().from(tasks).where(and(eq(tasks.projectId, p.id), eq(tasks.key, key))).limit(1) : [];
  if (!t || !p) return null;
  const c = await classifyTask(db, p, t);
  return c.fixed.some((k) => isFixed(k) && k === "deleting_data") ? { title: t.title } : null;
}
