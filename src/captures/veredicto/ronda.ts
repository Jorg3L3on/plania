// PLA-I125-3: one round. In the room of the head commit, with the app running, every step's own pages are opened at
// desktop and phone, photographed whole and read (pagina.ts), and what was asked is judged (comprobar.ts). The photos are
// the steps' own, tied to the room, so each step's gallery is of this version too.
//   testInRoom(db, ...)      takes the round and writes close.verdict, waiting for its reviewer
//   settleVerdict(db, ...)   the round is over: what the reviewer proposed and the page confirmed goes in, and the Done
//                            when items that only ask for a thing to be there are closed by the item about it
// Nothing here stops a close or sends a step back: the owner decides with the result in front of him.
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { checks, events, results, tasks, type CaptureRoom, type Project } from "../../db/schema.js";
import { writeTx, type Ctx } from "../../mcp/tx.js";
import { ST } from "../../state/status.js";
import { defineWords, say } from "../../words.js";
import { CameraFailure } from "../camara/tipos.js";
import { loadRoomDatos } from "../prueba.js";
import { runCapture, type CaptureDeps, type CaptureInput, type CaptureSummary, type KeptBrowsers, type ViewPage } from "../run.js";
import { capturesDir, imageUrl, stillsOfTasks, tieToRoom } from "../store.js";
import { sameCommit } from "../version.js";
import { judge } from "./comprobar.js";
import { pageReadScript, type PageRead } from "./pagina.js";
import { countOf, VERDICT_EV, verdictAt } from "./leer.js";
import { askedOf } from "./pedido.js";
import type { Finding, Reading, ReviewerState, Round, Unopened, Verdict } from "./tipos.js";

export const PROPOSED_EV = "close.proposed";
/** The session every close writes as (src/runner/close.ts). */
const CLOSE_SESSION = "close";

export const ROUND_WORDS = defineWords({
  es: {
    count: (n: number, there: number, half: number, missing: number, unsure: number) =>
      `De ${n === 1 ? "lo que pediste (1 cosa)" : `las ${n} cosas que pediste`}: ${[there && `${there} ${there === 1 ? "está" : "están"}`, half && `${half} a medias`, missing && `${missing} ${missing === 1 ? "falta" : "faltan"}`, unsure && `${unsure} sin comprobar`].filter(Boolean).join(", ")}.`,
    nothingAsked: "Nada de lo que pediste se ve en una pantalla.",
    noReviewer: "No hubo revisor: solo se comprobó lo que dice la página.",
    failed: (why: string) => `No se pudo probar lo que pediste: ${why}`,
    noRead: "ninguna página se pudo abrir y leer",
    tick: (names: string[]) => `Plania lo probó en esta versión: ${names.map((n) => `«${n}»`).join(", ")} ${names.length === 1 ? "está" : "están"} en la página, en computadora y teléfono.`,
  },
  en: {
    count: (n: number, there: number, half: number, missing: number, unsure: number) => `Of the ${n === 1 ? "1 thing" : `${n} things`} you asked for: ${[there && `${there} there`, half && `${half} half done`, missing && `${missing} missing`, unsure && `${unsure} not checked`].filter(Boolean).join(", ")}.`,
    nothingAsked: "Nothing you asked for shows on a screen.",
    noReviewer: "No reviewer ran: only what the page says was checked.",
    failed: (why: string) => `What you asked for could not be tested: ${why}`,
    noRead: "no page could be opened and read",
    tick: (names: string[]) => `Plania tested it on this version: ${names.map((n) => `«${n}»`).join(", ")} ${names.length === 1 ? "is" : "are"} on the page, on computer and phone.`,
  },
});

/** One line for the close's result. */
export function verdictLine(v: Verdict): string {
  const w = say(ROUND_WORDS);
  if (v.error) return w.failed(v.error);
  if (!v.items.length) return w.nothingAsked;
  const c = countOf(v.items);
  return w.count(c.total, c.there, c.half, c.missing, c.unsure) + (v.reviewer === "none" ? ` ${w.noReviewer}` : "");
}

/** A round, whole: one file per room, so a newer round never writes over one whose reviewer has not finished
 *  (PLA-I125-7). Ending a round removes the older ones of its initiative. */
const roundPrefix = (key: string) => `ronda-${key.replace(/[^A-Za-z0-9-]/g, "_")}.`;
const roundFile = (slug: string, key: string, room: string) => path.join(capturesDir(), slug, `${roundPrefix(key)}${room}.json`);
export function readRound(slug: string, key: string, v: { room: string | null; commit: string }): Round | null {
  if (!v.room) return null;
  try {
    const r = JSON.parse(readFileSync(roundFile(slug, key, v.room), "utf8")) as Round;
    return r.room === v.room && sameCommit(r.commit, v.commit) ? r : null;
  } catch {
    return null;
  }
}
function keepRound(slug: string, key: string, r: Round): void {
  const file = roundFile(slug, key, r.room);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, JSON.stringify(r), { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
}

function dropOlderRounds(slug: string, key: string, room: string): void {
  try {
    const dir = path.join(capturesDir(), slug);
    const at = statSync(roundFile(slug, key, room)).mtimeMs;
    for (const f of readdirSync(dir)) if (f.startsWith(roundPrefix(key)) && f.endsWith(".json") && statSync(path.join(dir, f)).mtimeMs < at) rmSync(path.join(dir, f), { force: true });
  } catch {
    // nothing kept, or somebody else took it away
  }
}

/** Browsers shared by a round's captures, so an account signs in once. */
function browsers(): KeptBrowsers & { close(): Promise<void> } {
  const open = new Map<string, Awaited<ReturnType<KeptBrowsers["browser"]>>>();
  return {
    signed: new Set(),
    state: new Map(),
    ever: new Set(),
    async browser(slot, launch) {
      const b = open.get(slot) ?? (await launch());
      open.set(slot, b);
      return b;
    },
    async close() {
      await Promise.all([...open.values()].map((b) => b.close().catch(() => undefined)));
    },
  };
}

export type RoundInput = {
  project: Project;
  initiative: { id: string; key: string };
  room: Pick<CaptureRoom, "id" | "commit"> & { path: string };
  branch: string;
  base_url: string;
  /** What the app runs with in the room: its own database's address. */
  env: Record<string, string>;
  ctx: Ctx;
};
export type RoundDeps = { capture?: (db: Db, input: CaptureInput, deps?: CaptureDeps) => Promise<CaptureSummary>; captureDeps?: CaptureDeps; loadDatos?: typeof loadRoomDatos };

const line = (e: unknown) => (e instanceof Error ? e.message : String(e)).split("\n")[0]!.slice(0, 200);

/** Takes the round and writes its verdict. Never throws: what went wrong is the verdict's error. */
export async function testInRoom(db: Db, input: RoundInput, deps: RoundDeps = {}): Promise<Verdict> {
  const { project: p, initiative: i, room, ctx } = input;
  let v: Verdict;
  try {
    v = await take(db, input, deps);
  } catch (e) {
    v = { commit: room.commit, room: room.id, items: [], dropped: 0, reviewer: "pending", stills: [], error: line(e), reason: e instanceof CameraFailure ? e.reason : "setup_failed" };
  }
  await writeTx(db, p, ctx, (_tx, emit) => emit(VERDICT_EV, i, v));
  return v;
}

async function take(db: Db, { project: p, initiative: i, room, branch, base_url, env, ctx }: RoundInput, deps: RoundDeps): Promise<Verdict> {
  const asked = await askedOf(db, p, i, ctx);
  const base = { commit: room.commit, room: room.id, dropped: 0, reviewer: "pending" as const, error: null };
  if (!asked.length) return { ...base, items: [], stills: [] };
  const steps = (await db.select().from(tasks).where(and(eq(tasks.parentId, i.id), eq(tasks.kind, "ticket"), sql`${tasks.status} <> ${ST.wontDo}`)).orderBy(asc(tasks.phase), asc(tasks.createdAt))).filter((t) => t.muestra?.vistas.length);
  // The rows each step's pages need, in the order the steps were built. A room that was already tested has them.
  const url = env[p.settings.capture?.database?.env_var ?? "DATABASE_URL"];
  const before = (await stillsOfTasks(db, steps.map((t) => t.id))).some((x) => x.roomId === room.id);
  if (url && !before) for (const s of steps) if (s.muestra!.datos) await (deps.loadDatos ?? loadRoomDatos)(url, room.path, s.muestra!.datos);

  const capture = deps.capture ?? runCapture;
  const script = pageReadScript({ selectors: [...new Set(asked.flatMap((a) => a.selector ?? []))], words: [...new Set(asked.map((a) => a.name))] });
  const kept = browsers();
  const readings: Reading[] = [];
  let unopened: Unopened[] = [];
  const stills: string[] = [];
  try {
    for (const s of steps) {
      const views = s.muestra!.vistas.map((v) => ({ ...v, full_page: true, ...(v.estado ? { empty_ok: true } : {}) }) as unknown as ViewPage);
      const shoot = async (list: ViewPage[], viewports?: string[]) => {
        const r = await capture(
          db,
          { project: p.slug, checkout: room.path, base_url, commit: room.commit, branch, task_key: s.key, views: list, ...(viewports ? { viewports } : {}), actor: ctx.actor, env },
          {
            ...deps.captureDeps,
            kept,
            onPage: async ({ page, view, viewport, still }) => {
              const read = await page.evaluate<PageRead>(script);
              readings.push({ step: s.key, view: view.key, path: read.url, viewport, still, page: read });
            },
          },
        );
        await writeTx(db, p, ctx, (tx) => tieToRoom(tx, room, r.run_id));
        stills.push(...r.stills.filter((x) => x.status === "ok").map((x) => x.id));
        // PLA-I125-6: photographed but not read is not opened either: nothing can be said of a page nobody read.
        return r.stills.filter((x) => x.status !== "ok" || x.unread);
      };
      // A view that failed is taken once more, as the page alone when the part it names was not found: that the part is
      // missing is the verdict's to say, with the page in front.
      for (const f of await shoot(views)) {
        const v = views.find((x) => x.key === f.page)!;
        const { scroll: _scroll, ...plain } = v;
        const [again] = await shoot([f.script ? (plain as ViewPage) : v], [f.viewport]);
        if (again) unopened.push({ step: s.key, view: again.page, viewport: again.viewport, owner: again.unread ? "camera" : (again.owner ?? "setup"), ...(again.unread ? { reason: "camera_not_ready" as const } : again.reason ? { reason: again.reason } : {}), error: again.error ?? again.unread ?? "", still: null });
      }
    }
  } finally {
    await kept.close();
  }
  unopened = unopened.filter((u) => !readings.some((r) => r.step === u.step && r.view === u.view && r.viewport === u.viewport));
  // A page nobody could open for a reason that does not name the code proves nothing about the code. When some page was read the
  // round stands, and what was on the others is «could not check» (judge); with none read there is no round (PLA-I125-7).
  const own = readings.length ? undefined : unopened.find((u) => u.owner !== "change");
  // With no page named in the plan there was nothing to open, which is said thing by thing and is nobody's failure.
  if (own || (steps.length && !(readings.length + unopened.length))) return { ...base, items: [], stills, error: own ? own.error.split("\n")[0]!.slice(0, 200) : say(ROUND_WORDS).noRead, reason: own?.reason ?? "setup_failed" };
  const round: Round = { commit: room.commit, room: room.id, asked, readings, unopened };
  keepRound(p.slug, i.key, round);
  return { ...base, items: judge(asked, readings, [], unopened), stills };
}

/** What the reviewer proposed on this round so far. */
export async function proposedOn(db: Db, initiativeId: string, room: string | null): Promise<{ kept: Finding[]; dropped: number }> {
  const rows = await db.select({ payload: events.payload }).from(events).where(and(eq(events.taskId, initiativeId), eq(events.type, PROPOSED_EV), sql`${events.payload}->>'room' = ${room ?? ""}`)).orderBy(events.id);
  const all = rows.map((r) => r.payload as { kept: Finding[]; dropped: number });
  return { kept: all.flatMap((x) => x.kept), dropped: all.reduce((a, x) => a + x.dropped, 0) };
}

/** Ends the round of this commit. extraDropped: claims about the screen in the reviewer's report, which nothing confirmed. */
export async function settleVerdict(db: Db, p: Project, i: { id: string; key: string }, commit: string, reviewer: Exclude<ReviewerState, "pending">, ctx: Ctx, extraDropped = 0): Promise<Verdict | null> {
  const open = await verdictAt(db, i.id, commit);
  if (!open || open.reviewer !== "pending") return open;
  const v = await writeTx(db, p, ctx, async (tx, emit): Promise<Verdict> => {
    // The same lock propose_findings takes: a proposal is in this ending or was refused, never in between.
    await tx.execute(sql`select 1 from tasks where id = ${i.id} for update`);
    const had = (await verdictAt(tx as unknown as Db, i.id, commit)) ?? open;
    if (had.reviewer !== "pending") return had;
    const round = had.error ? null : readRound(p.slug, i.key, had);
    const got = await proposedOn(tx as unknown as Db, i.id, had.room);
    // Without what the round read nothing can go in, and it is counted instead of lost.
    const v: Verdict = { ...had, reviewer, dropped: got.dropped + extraDropped + (round ? 0 : got.kept.length), items: round && got.kept.length ? judge(round.asked, round.readings, got.kept, round.unopened) : had.items };
    await emit(VERDICT_EV, i, v);
    // Each Done when item, by the verdict's item about it and by nothing else.
    const w = say(ROUND_WORDS);
    for (const key of new Set(v.items.map((x) => x.step))) {
      const [t] = await tx.select().from(tasks).where(and(eq(tasks.projectId, p.id), eq(tasks.key, key))).limit(1);
      if (!t) continue;
      const mine = v.items.filter((x) => x.step === key);
      for (const n of [...new Set(mine.flatMap((x) => x.checks))].sort((a, b) => a - b)) {
        const about = mine.filter((x) => x.checks.includes(n));
        const [c] = await tx.select().from(checks).where(and(eq(checks.taskId, t.id), eq(checks.n, n))).limit(1);
        if (!c || c.waivedAt) continue;
        if (about.every((x) => x.state === "there")) {
          if (c.done) continue;
          const [r] = await tx
            .insert(results)
            .values({ taskId: t.id, kind: "visual", verdict: "pass", cite: w.tick(about.map((x) => x.name)), commit: v.commit, branch: t.branch, attachments: Array.from(new Set(about.flatMap((x) => (x.proof ? `${publicUrl()}${imageUrl(p.slug, x.proof.still)}` : [])))), actor: ctx.actor })
            .returning();
          await tx.update(checks).set({ done: true, doneAt: sql`now()`, doneBy: ctx.actor, evidenceId: r!.id, waitingPhotosAt: null }).where(eq(checks.id, c.id));
          await emit("result.added", t, { result_id: r!.id, kind: "visual", verdict: "pass", cite: r!.cite, checks: [n] });
          await emit("check.set", t, { n, text: c.text, done: true, evidence_id: r!.id, source: "verdict" });
        } else if (c.done && (c.doneBy as { session_id?: string } | null)?.session_id === CLOSE_SESSION) {
          // An earlier round had closed it, and this version does not show it: it is open again.
          await tx.update(checks).set({ done: false, doneAt: null, doneBy: null, evidenceId: null, waitingPhotosAt: sql`now()` }).where(eq(checks.id, c.id));
          await emit("check.set", t, { n, text: c.text, done: false, source: "verdict" });
        }
      }
    }
    return v;
  });
  if (v.room) dropOlderRounds(p.slug, i.key, v.room);
  return v;
}

const publicUrl = () => (process.env.PLANIA_PUBLIC_URL ?? "http://127.0.0.1:3737").replace(/\/$/, "");
