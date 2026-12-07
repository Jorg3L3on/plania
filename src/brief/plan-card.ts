// PLA-I88-17: what the owner does with one planned idea on the brief card, after the PO planned it.
//   start    «Empezar a construir»: the PLA-I49 start, on what the PO made. One ticket goes Ready; an initiative or an
//            extension has its first Backlog step (lowest phase) go Ready. A Ready ticket wakes Taller as any move does.
//   reshape  «Cambiar forma»: the owner picks another shape (one ticket, part of an open initiative, its own initiative,
//            sketch first). Plania closes what the first plan made (Won't do, with the reason), keeps the idea record
//            and empties its promoted_to, and queues a new round for that idea alone: its PO gets "Plan this idea
//            again" with the shape, and writes with brief-plan:<request>:<code>.<round>:<step>, so nothing repeats.
//            The old result becomes replaced: the idea has exactly one live result, the new round's.
//   undo     «Deshacer»: closes what the run made (its tickets, its new initiative, the idea record it made) as Won't do.
// Only what this request's writes made is ever closed: the keys come from its brief-plan request ids, never from
// the PO's line alone, so an existing initiative or another idea is never touched.
import { and, eq, inArray, like, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { briefPlanRequests, projects, tasks, writeRequests, type BriefPlanTarget, type PlanShape, type Project } from "../db/schema.js";
import { ST } from "../state/status.js";
import { webCtx } from "../mcp/tx.js";
import { setTask } from "../mcp/writes.js";
import { defineWords, say } from "../words.js";
import { PlanError, advanceRequest, parsePlanRequestId } from "./plan.js";

// What the owner reads on what the card closed or started, in the install's language.
const CARD_WORDS = defineWords({
  es: {
    undone: "Deshecho desde el brief: el dueño no quiere este plan",
    reshaped: (shape: string) => `Cambiar forma desde el brief: ahora ${shape}`,
    started: "Empezar a construir, desde el brief",
    shapes: { ticket: "un solo ticket", extend: "parte de otra iniciativa", initiative: "su propia iniciativa", sketch_first: "primero un boceto" } as Record<string, string>,
  },
  en: {
    undone: "Undone from the brief: the owner does not want this plan",
    reshaped: (shape: string) => `Change shape from the brief: now ${shape}`,
    started: "Start building, from the brief",
    shapes: { ticket: "one ticket", extend: "part of another initiative", initiative: "its own initiative", sketch_first: "a sketch first" } as Record<string, string>,
  },
});

export const RESHAPES = ["ticket", "extend", "initiative", "sketch_first"] as const;
export type Reshape = (typeof RESHAPES)[number];
type Result = BriefPlanTarget["results"][number];

const ctxOf = (tool: string) => ({ ...webCtx, tool: `screen.brief_plan_${tool}` });
const CLOSED = new Set<string>([ST.wontDo, ST.done]);
const OPEN_INITIATIVE: string[] = [ST.planning, ST.active, ST.shipping];

type Loaded = { project: Project; target: BriefPlanTarget; index: number; result: Result; round: number };

async function load(db: Db, requestId: string, code: string): Promise<Loaded> {
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) throw new PlanError("PLAN_NOT_FOUND", 404);
  const [row] = await db.select().from(briefPlanRequests).where(eq(briefPlanRequests.id, requestId)).limit(1);
  if (!row) throw new PlanError("PLAN_NOT_FOUND", 404);
  const index = row.targets.findLastIndex((t) => t.codes.includes(code));
  if (index < 0) throw new PlanError("UNKNOWN_CODES", 400, { codes: [code] });
  const target = row.targets[index]!;
  if (target.state !== "done" && target.state !== "failed") throw new PlanError("PLAN_BUSY", 409, { hint: "the PO is still planning this idea" });
  const result = target.results.find((r) => r.code === code) ?? { code, status: "failed" as const, note: target.note ?? "not planned" };
  const [project] = await db.select().from(projects).where(eq(projects.slug, target.slug)).limit(1);
  if (!project) throw new PlanError("PLAN_NOT_FOUND", 404, { hint: `no project ${target.slug}` });
  return { project, target, index, result, round: target.round ?? 1 };
}

/** Every key this request's writes made for one idea, by step kind: the idea record (any round) and, for this round, the initiative and tickets. */
async function madeBy(db: Db, project: Project, requestId: string, code: string, round: number): Promise<{ idea: string | null; initiative: string | null; tickets: Set<string> }> {
  const rows = await db
    .select({ requestId: writeRequests.requestId, response: writeRequests.response })
    .from(writeRequests)
    .where(and(eq(writeRequests.projectId, project.id), like(writeRequests.requestId, `brief-plan:${requestId}:${code}%`)));
  let idea: string | null = null;
  let initiative: string | null = null;
  const tickets = new Set<string>();
  for (const r of rows) {
    const id = parsePlanRequestId(r.requestId);
    const key = (r.response as { key?: unknown } | null)?.key;
    if (!id || id.code !== code || typeof key !== "string") continue;
    if (id.step === "idea") idea ??= key;
    if (id.round !== round) continue;
    if (id.step === "initiative") initiative = key;
    if (id.step.startsWith("ticket-")) tickets.add(key);
  }
  return { idea, initiative, tickets };
}

/** Closes what one round made (tickets, then its new initiative, then optionally the idea record) as Won't do. */
async function closeMade(db: Db, l: Loaded, requestId: string, code: string, reason: string, withIdea: boolean): Promise<{ closed: string[]; kept: string[]; idea: string | null }> {
  const made = await madeBy(db, l.project, requestId, code, l.round);
  const keys = new Set<string>(made.tickets);
  if (made.initiative) {
    const [ini] = await db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.projectId, l.project.id), eq(tasks.key, made.initiative))).limit(1);
    if (ini) for (const c of await db.select({ key: tasks.key }).from(tasks).where(and(eq(tasks.parentId, ini.id), eq(tasks.kind, "ticket")))) keys.add(c.key);
  }
  const order = [...keys, ...(made.initiative ? [made.initiative] : []), ...(withIdea && made.idea ? [made.idea] : [])];
  // PLA-I88-21: dropping what an idea became drops the idea too, so an idea that stays (Cambiar forma) is unlinked first.
  if (!withIdea && made.idea) {
    const [idea] = await db.select({ key: tasks.key, status: tasks.status, version: tasks.version, promotedTo: tasks.promotedTo }).from(tasks).where(and(eq(tasks.projectId, l.project.id), eq(tasks.key, made.idea))).limit(1);
    if (idea && !CLOSED.has(idea.status) && idea.promotedTo) await setTask(db, { project: l.project.slug, key: idea.key, promoted_to: null, version: idea.version } as never, ctxOf("reshape")).catch(() => undefined);
  }
  const closed: string[] = [];
  const kept: string[] = [];
  for (const key of order) {
    const [row] = await db.select({ key: tasks.key, status: tasks.status, version: tasks.version }).from(tasks).where(and(eq(tasks.projectId, l.project.id), eq(tasks.key, key))).limit(1);
    if (!row || CLOSED.has(row.status)) continue;
    try {
      await setTask(db, { project: l.project.slug, key, status: ST.wontDo, version: row.version, reason } as never, ctxOf("close"));
      closed.push(key);
    } catch {
      // Claimed or moved meanwhile: left as it is, and said.
      kept.push(key);
    }
  }
  return { closed, kept, idea: made.idea };
}

async function patchResult(db: Db, requestId: string, index: number, code: string, fn: (r: Result) => Result, extra?: (targets: BriefPlanTarget[]) => void): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`brief_plan_card:${requestId}`}))`);
    const [row] = await tx.select().from(briefPlanRequests).where(eq(briefPlanRequests.id, requestId)).for("update").limit(1);
    if (!row) return;
    const targets = structuredClone(row.targets);
    const t = targets[index]!;
    const i = t.results.findIndex((r) => r.code === code);
    const before = i >= 0 ? t.results[i]! : { code, status: "failed" as const, note: t.note ?? "not planned" };
    if (i >= 0) t.results[i] = fn(before);
    else t.results.push(fn(before));
    extra?.(targets);
    const open = targets.some((x) => x.state !== "done" && x.state !== "failed");
    await tx.update(briefPlanRequests).set({ targets, status: open ? "open" : row.status, updatedAt: new Date() }).where(eq(briefPlanRequests.id, requestId));
  });
}

export async function undoPlannedIdea(db: Db, requestId: string, code: string): Promise<{ closed: string[]; kept: string[] }> {
  const l = await load(db, requestId, code);
  if (l.result.status !== "created") throw new PlanError("IDEA_NOT_PLANNED", 409, { hint: "nothing was made for this idea" });
  const out = await closeMade(db, l, requestId, code, say(CARD_WORDS).undone, true);
  await patchResult(db, requestId, l.index, code, (r) => ({ ...r, status: "undone", note: out.closed.length ? `closed ${out.closed.join(", ")}` : "nothing left open" }));
  return { closed: out.closed, kept: out.kept };
}

export async function reshapePlannedIdea(db: Db, requestId: string, code: string, input: { shape: string; initiative?: string }): Promise<{ round: number; closed: string[]; kept: string[] }> {
  if (!(RESHAPES as readonly string[]).includes(input.shape)) throw new PlanError("INVALID_SHAPE", 400, { hint: `shape is one of ${RESHAPES.join(", ")}` });
  const shape = input.shape as Reshape;
  const l = await load(db, requestId, code);
  if (l.result.status === "undone" || l.result.status === "replaced") throw new PlanError("IDEA_NOT_PLANNED", 409, { hint: "this plan was already undone or replaced" });
  let initiative: string | undefined;
  if (shape === "extend") {
    const key = (input.initiative ?? "").trim();
    const [ini] = key ? await db.select({ key: tasks.key, status: tasks.status }).from(tasks).where(and(eq(tasks.projectId, l.project.id), eq(tasks.key, key), eq(tasks.kind, "initiative"))).limit(1) : [];
    if (!ini || !OPEN_INITIATIVE.includes(ini.status)) throw new PlanError("INITIATIVE_NOT_FOUND", 404, { hint: "pick an open initiative of this project" });
    initiative = ini.key;
  }
  const out = l.result.status === "created" ? await closeMade(db, l, requestId, code, say(CARD_WORDS).reshaped(say(CARD_WORDS).shapes[shape] ?? shape), false) : { closed: [], kept: [], idea: (await madeBy(db, l.project, requestId, code, l.round)).idea };
  // The idea record stays, open, with nothing promoted yet: the new round sets promoted_to.
  if (out.idea) {
    const [idea] = await db.select({ key: tasks.key, status: tasks.status, version: tasks.version, promotedTo: tasks.promotedTo }).from(tasks).where(and(eq(tasks.projectId, l.project.id), eq(tasks.key, out.idea))).limit(1);
    if (idea && !CLOSED.has(idea.status) && idea.promotedTo) await setTask(db, { project: l.project.slug, key: idea.key, promoted_to: null, version: idea.version } as never, ctxOf("reshape")).catch(() => undefined);
  }
  const [row] = await db.select({ targets: briefPlanRequests.targets }).from(briefPlanRequests).where(eq(briefPlanRequests.id, requestId)).limit(1);
  const round = Math.max(...row!.targets.filter((t) => t.codes.includes(code)).map((t) => t.round ?? 1)) + 1;
  const hint: NonNullable<BriefPlanTarget["hint"]> = { shape: shape as PlanShape, ...(initiative ? { initiative } : {}), ...(out.idea ? { idea_key: out.idea } : {}), closed: out.closed };
  await patchResult(
    db,
    requestId,
    l.index,
    code,
    (r) => ({ ...r, status: "replaced", note: `shape changed to ${shape.replace("_", " ")}${initiative ? ` in ${initiative}` : ""}` }),
    (targets) => targets.push({ slug: l.target.slug, po_agent: "", codes: [code], round, hint, wake_run_id: null, message_id: null, state: "queued", note: null, results: [], updated_at: new Date().toISOString() }),
  );
  await advanceRequest(db, requestId);
  return { round, closed: out.closed, kept: out.kept };
}

export async function startPlannedIdea(db: Db, requestId: string, code: string): Promise<{ started: string[] }> {
  const l = await load(db, requestId, code);
  const shape = l.result.shape;
  if (l.result.status !== "created" || !shape || !["ticket", "extend", "initiative"].includes(shape)) throw new PlanError("NOTHING_TO_START", 409, { hint: "this idea has no tickets to build" });
  const keys = l.result.ticket_keys ?? [];
  const rows = keys.length ? await db.select({ key: tasks.key, status: tasks.status, version: tasks.version, phase: tasks.phase }).from(tasks).where(and(eq(tasks.projectId, l.project.id), inArray(tasks.key, keys))) : [];
  const backlog = rows.filter((r) => r.status === ST.backlog).sort((a, b) => (a.phase ?? 999) - (b.phase ?? 999) || a.key.localeCompare(b.key, "en", { numeric: true }));
  if (!backlog.length) throw new PlanError("NOTHING_TO_START", 409, { hint: "every ticket of this plan already started or closed" });
  const first = backlog[0]!.phase;
  const pick = shape === "ticket" ? backlog.slice(0, 1) : first == null ? backlog.slice(0, 1) : backlog.filter((r) => r.phase === first);
  const started: string[] = [];
  for (const r of pick) {
    await setTask(db, { project: l.project.slug, key: r.key, status: ST.ready, version: r.version, note: say(CARD_WORDS).started } as never, ctxOf("start"));
    started.push(r.key);
  }
  await patchResult(db, requestId, l.index, code, (r) => ({ ...r, started: [...new Set([...(r.started ?? []), ...started])] }));
  return { started };
}

/** Open initiatives of a project, for «Cambiar forma» → «Ponerla en …». */
export async function openInitiatives(db: Db, slug: string): Promise<{ key: string; title: string }[]> {
  const [project] = await db.select({ id: projects.id }).from(projects).where(eq(projects.slug, slug)).limit(1);
  if (!project) return [];
  return db
    .select({ key: tasks.key, title: tasks.title })
    .from(tasks)
    .where(and(eq(tasks.projectId, project.id), eq(tasks.kind, "initiative"), inArray(tasks.status, OPEN_INITIATIVE)))
    .orderBy(sql`${tasks.updatedAt} desc`)
    .limit(12);
}
