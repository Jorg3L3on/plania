// PLA-I83-3 (fork PLA-I3-2): the baseline. Plania 2 claims it will need fewer runs, fewer send-backs and fewer of the
// owner's clicks per change; this measures Plania 1 as it is today, from the plan's own records, so those gains are
// measured, not claimed.
//
//   pnpm baseline [--database <name> | --url <postgres url>] [--project <slug>] [--out <file>] [--json]
//
// It connects to the database that .env's DATABASE_URL names (or --database <name> on the same server, or --url) on its
// own connection, read-only at the session (default_transaction_read_only), and reads everything in one repeatable-read,
// read-only transaction: it writes nothing and sees one consistent moment while the service keeps running. A database
// with no migration record or no project is refused; a missing one is a connection error; it never creates one.
// Per project and overall it prints:
//   accepted        tickets that landed: status Merged, Released or Done (ideas and initiatives never count)
//   runs            agent runs that started (agent_runs with started_at), per accepted ticket; and the runs on the
//                   accepted tickets themselves, per accepted ticket
//   deliveries      each time a ticket went into In review. A delivery is sent back when it leaves In review for Ready,
//                   In progress or Backlog, or when El Probador or QA returns it (probador.returned, qa.returned) while
//                   it is there. Needs owner and Blocked keep it open; landing closes it as accepted
//   idea_to_delivery  from an idea's creation to the first delivery of what it was promoted to (the initiative or
//                   ticket, and that initiative's tickets): count, median, mean; promoted ideas with no delivery yet
//                   are counted as waiting
//   owner           the owner's decisions on screen (owner.click events with a decision): approvals (asi_es, me_gusta,
//                   construyelo, publicar), answers (respuesta), accepts (aceptar), plus send-backs (ajuste) and
//                   requests (pedir) apart; per accepted ticket counts approvals + answers + accepts. A project with no
//                   owner.click event (a database from before PLA-I74-1) is counted from the screen's own writes instead
//                   (question.answered, pedido.construir, release.shipped, idea.respuesta) and marked estimated
//   tokens          reported tokens (token_usage: input + output + cache read + cache create), on all work and on the
//                   accepted tickets, per accepted ticket
//   concurrency     the most runs live at the same moment (started, not yet ended; a run still running counts to now)
//
// The JSON goes to --out (default: baseline-<date>.json in the current folder); the terminal gets a short table.
// --json prints the JSON to the terminal instead and writes no file.
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { and, asc, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { databaseName, hasRecord, withDatabase } from "../src/db/migrate.js";
import * as schema from "../src/db/schema.js";
import { agentRuns, events, projects, tasks, tokenUsage, type AgentRun, type Task } from "../src/db/schema.js";
import { isScreenActor, type Q } from "../src/mcp/tx.js";
import { sumTokens, totalOf } from "../src/lib/run-tokens.js";

// The inputs, as plain records: the derivation (baseline) is pure and tested; readBaseline fills these from Postgres.
export type BEvent = { projectId: string; taskKey: string | null; type: string; at: Date; payload: Record<string, unknown>; screen: boolean };
export type BTask = Pick<Task, "id" | "projectId" | "parentId" | "kind" | "key" | "status" | "promotedTo" | "createdAt">;
export type BRun = Pick<AgentRun, "projectId" | "taskKey" | "role" | "startedAt" | "endedAt" | "status">;
export type BTokens = { projectId: string; taskKey: string; input: number; output: number; cacheRead: number; cacheCreate: number };
export type BaselineInput = { projects: { id: string; slug: string }[]; tasks: BTask[]; events: BEvent[]; runs: BRun[]; tokens: BTokens[] };

export type Measures = {
  accepted: number;
  runs: { total: number; on_accepted: number; per_accepted: number | null; on_accepted_per_accepted: number | null; by_role: Record<string, number> };
  deliveries: { total: number; sent_back: number; accepted: number; open: number; sent_back_share: number | null };
  idea_to_delivery: { count: number; waiting: number; median_ms: number | null; mean_ms: number | null };
  owner: {
    approvals: number;
    answers: number;
    accepts: number;
    sends_back: number;
    requests: number;
    per_accepted: number | null;
    estimated: boolean;
  };
  tokens: { reported_total: number; on_accepted: number; per_accepted: number | null; all_per_accepted: number | null };
  concurrency: { max_live: number; at: string | null };
};
export type Baseline = { generated_at: string; overall: Measures; projects: ({ slug: string } & Measures)[] };

const LANDED = new Set(["Merged", "Released", "Done"]);
const BACK = new Set(["Ready", "In progress", "Backlog"]);
const RETURNED = new Set(["probador.returned", "qa.returned"]);
const APPROVALS = new Set(["asi_es", "me_gusta", "construyelo", "publicar"]);
// The screen's writes before owner.click existed (as src/api/run-report.ts reads them), by the decision they were.
const LEGACY: Record<string, string> = { "question.answered": "respuesta", "pedido.construir": "construyelo", "release.shipped": "publicar" };
// Every event type the baseline reads.
export const EVENT_TYPES = ["task.status", "owner.click", "probador.returned", "qa.returned", "question.answered", "pedido.construir", "release.shipped", "idea.respuesta"];

const ratio = (a: number, b: number): number | null => (b > 0 ? Math.round((a / b) * 100) / 100 : null);

/** Deliveries of one ticket from its events in time order: how many, how many were sent back, accepted, still open. */
export function deliveriesOf(evs: BEvent[]): { total: number; sentBack: number; accepted: number; open: number; first: Date | null } {
  let total = 0;
  let sentBack = 0;
  let accepted = 0;
  let open = false;
  let returned = false;
  let first: Date | null = null;
  const close = (back: boolean, landed: boolean) => {
    if (back || returned) sentBack++;
    else if (landed) accepted++;
    open = false;
    returned = false;
  };
  for (const e of evs) {
    if (RETURNED.has(e.type)) {
      if (open) returned = true;
      continue;
    }
    if (e.type !== "task.status") continue;
    const to = String(e.payload.to ?? "");
    if (to === "In review") {
      if (!open) {
        total++;
        first ??= e.at;
        open = true;
        returned = false;
      }
    } else if (open) {
      if (LANDED.has(to)) close(false, true);
      else if (BACK.has(to)) close(true, false);
      else if (to === "Won't do") close(false, false);
      // Needs owner, Blocked: the delivery is still the owner's to judge.
    }
  }
  return { total, sentBack, accepted, open: open ? 1 : 0, first };
}

/** The most intervals live at one moment, and when that was first reached. */
export function maxLive(spans: { from: number; to: number }[]): { max: number; at: number | null } {
  const points: [number, number][] = [];
  for (const s of spans) {
    if (s.to <= s.from) continue;
    points.push([s.from, 1], [s.to, -1]);
  }
  // An end before a start at the same instant: back-to-back runs were not live together.
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let live = 0;
  let max = 0;
  let at: number | null = null;
  for (const [t, d] of points) {
    live += d;
    if (live > max) {
      max = live;
      at = t;
    }
  }
  return { max, at };
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
}

function ownerOf(evs: BEvent[]): Measures["owner"] & { decided: number } {
  const n: Record<string, number> = {};
  const clicks = evs.filter((e) => e.type === "owner.click");
  const estimated = clicks.length === 0;
  const add = (d: string | null) => {
    if (d) n[d] = (n[d] ?? 0) + 1;
  };
  if (!estimated) for (const e of clicks) add(typeof e.payload.decision === "string" ? e.payload.decision : null);
  else
    for (const e of evs) {
      if (!e.screen) continue;
      if (e.type === "idea.respuesta") {
        const v = e.payload.verdict;
        add(v === "deshacer" ? null : v === "ok" ? "asi_es" : "respuesta");
      } else add(LEGACY[e.type] ?? null);
    }
  const approvals = [...APPROVALS].reduce((a, d) => a + (n[d] ?? 0), 0);
  const answers = n.respuesta ?? 0;
  const accepts = n.aceptar ?? 0;
  return { approvals, answers, accepts, sends_back: n.ajuste ?? 0, requests: n.pedir ?? 0, per_accepted: null, estimated, decided: approvals + answers + accepts };
}

/** The measures of one set of records (a project's, or every project's at once). */
function measure(input: Omit<BaselineInput, "projects">, now: Date): Measures & { _owner: number; _ideaMs: number[] } {
  const tickets = input.tasks.filter((t) => t.kind === "ticket");
  const acceptedKeys = new Set(tickets.filter((t) => LANDED.has(t.status)).map((t) => `${t.projectId}|${t.key}`));
  const accepted = acceptedKeys.size;
  const keyOf = (projectId: string, key: string | null) => (key === null ? null : `${projectId}|${key}`);

  // Runs.
  const started = input.runs.filter((r) => r.startedAt);
  const onAccepted = started.filter((r) => acceptedKeys.has(keyOf(r.projectId, r.taskKey) ?? ""));
  const byRole: Record<string, number> = {};
  for (const r of started) byRole[r.role] = (byRole[r.role] ?? 0) + 1;

  // Deliveries, per ticket.
  const byTask = new Map<string, BEvent[]>();
  for (const e of [...input.events].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const k = keyOf(e.projectId, e.taskKey);
    if (k === null) continue;
    let list = byTask.get(k);
    if (!list) byTask.set(k, (list = []));
    list.push(e);
  }
  const dl = { total: 0, sent_back: 0, accepted: 0, open: 0 };
  const firstDelivery = new Map<string, Date>();
  for (const t of tickets) {
    const k = `${t.projectId}|${t.key}`;
    const d = deliveriesOf(byTask.get(k) ?? []);
    dl.total += d.total;
    dl.sent_back += d.sentBack;
    dl.accepted += d.accepted;
    dl.open += d.open;
    if (d.first) firstDelivery.set(k, d.first);
  }

  // From an idea to the first delivery of what it became.
  const byKey = new Map(input.tasks.map((t) => [`${t.projectId}|${t.key}`, t]));
  const ideaMs: number[] = [];
  let waiting = 0;
  for (const idea of input.tasks) {
    if (idea.kind !== "idea" || !idea.promotedTo) continue;
    const target = byKey.get(`${idea.projectId}|${idea.promotedTo}`);
    if (!target) continue;
    const family = [target, ...input.tasks.filter((t) => t.parentId === target.id)];
    const firsts = family.map((t) => firstDelivery.get(`${t.projectId}|${t.key}`)?.getTime()).filter((x): x is number => x !== undefined);
    if (!firsts.length) waiting++;
    else ideaMs.push(Math.max(0, Math.min(...firsts) - idea.createdAt.getTime()));
  }

  // The owner.
  const own = ownerOf(input.events);

  // Tokens.
  const sum = (rows: BTokens[]) => totalOf(sumTokens(rows));
  const tokTotal = sum(input.tokens);
  const tokAccepted = sum(input.tokens.filter((r) => acceptedKeys.has(`${r.projectId}|${r.taskKey}`)));

  // Concurrency.
  const live = maxLive(
    started.map((r) => {
      const from = r.startedAt!.getTime();
      const to = r.endedAt ? r.endedAt.getTime() : r.status === "running" || r.status === "starting" ? now.getTime() : from;
      return { from, to };
    }),
  );

  const { decided, ...owner } = own;
  return {
    accepted,
    runs: { total: started.length, on_accepted: onAccepted.length, per_accepted: ratio(started.length, accepted), on_accepted_per_accepted: ratio(onAccepted.length, accepted), by_role: byRole },
    deliveries: { ...dl, sent_back_share: ratio(dl.sent_back, dl.total) },
    idea_to_delivery: { count: ideaMs.length, waiting, median_ms: median(ideaMs), mean_ms: ideaMs.length ? Math.round(ideaMs.reduce((a, b) => a + b, 0) / ideaMs.length) : null },
    owner: { ...owner, per_accepted: ratio(decided, accepted) },
    tokens: { reported_total: tokTotal, on_accepted: tokAccepted, per_accepted: ratio(tokAccepted, accepted), all_per_accepted: ratio(tokTotal, accepted) },
    concurrency: { max_live: live.max, at: live.at === null ? null : new Date(live.at).toISOString() },
    _owner: decided,
    _ideaMs: ideaMs,
  };
}

const strip = ({ _owner, _ideaMs, ...m }: Measures & { _owner: number; _ideaMs: number[] }): Measures => m;

/** The baseline of the plan's records: per project (by slug) and overall. Pure. */
export function baseline(input: BaselineInput, now: Date): Baseline {
  const projects = [...input.projects].sort((a, b) => a.slug.localeCompare(b.slug));
  const of = <T extends { projectId: string }>(rows: T[], id: string) => rows.filter((r) => r.projectId === id);
  const per = projects.map((p) => ({ slug: p.slug, m: measure({ tasks: of(input.tasks, p.id), events: of(input.events, p.id), runs: of(input.runs, p.id), tokens: of(input.tokens, p.id) }, now) }));
  // Overall: the owner's clicks are counted per project (each project falls back on its own), then added up.
  const all = measure(input, now);
  const add = (f: (m: Measures) => number) => per.reduce((a, p) => a + f(p.m), 0);
  all.owner = {
    approvals: add((m) => m.owner.approvals),
    answers: add((m) => m.owner.answers),
    accepts: add((m) => m.owner.accepts),
    sends_back: add((m) => m.owner.sends_back),
    requests: add((m) => m.owner.requests),
    per_accepted: ratio(per.reduce((a, p) => a + p.m._owner, 0), all.accepted),
    estimated: per.some((p) => p.m.owner.estimated && p.m.accepted + p.m.deliveries.total > 0),
  };
  return { generated_at: now.toISOString(), overall: strip(all), projects: per.map((p) => ({ slug: p.slug, ...strip(p.m) })) };
}

// PLA-268: every read names its columns, and only columns a Plania 1 database already has (migrations up to 0079), so the
// baseline runs on the live database before `pnpm db:migrate` as well as after. A whole-row select would follow the
// current schema and ask for columns a later migration adds (tasks.fence, agent_runs.function), failing on the old one.
const taskCols = { id: tasks.id, projectId: tasks.projectId, parentId: tasks.parentId, kind: tasks.kind, key: tasks.key, status: tasks.status, promotedTo: tasks.promotedTo, createdAt: tasks.createdAt };
const eventCols = { projectId: events.projectId, taskKey: events.taskKey, type: events.type, createdAt: events.createdAt, payload: events.payload, actor: events.actor };
const runCols = { projectId: agentRuns.projectId, taskKey: agentRuns.taskKey, role: agentRuns.role, startedAt: agentRuns.startedAt, endedAt: agentRuns.endedAt, status: agentRuns.status };
const tokenCols = { projectId: tokenUsage.projectId, taskKey: tokenUsage.taskKey, input: tokenUsage.input, output: tokenUsage.output, cacheRead: tokenUsage.cacheRead, cacheCreate: tokenUsage.cacheCreate };

/** Reads what the baseline needs. Reads only: call it inside a read-only transaction (main does). */
export async function readBaseline(q: Q, now: Date, opts: { project?: string } = {}): Promise<Baseline> {
  const projectCols = { id: projects.id, slug: projects.slug };
  const chosen = await (opts.project ? q.select(projectCols).from(projects).where(eq(projects.slug, opts.project)) : q.select(projectCols).from(projects));
  if (opts.project && !chosen.length) throw new Error(`no project ${opts.project}`);
  const ids = chosen.map((p) => p.id);
  if (!ids.length) return baseline({ projects: [], tasks: [], events: [], runs: [], tokens: [] }, now);
  // One after another: a transaction is one connection, so the reads cannot run side by side.
  const taskRows = await q.select(taskCols).from(tasks).where(inArray(tasks.projectId, ids));
  const eventRows = await q
    .select(eventCols)
    .from(events)
    .where(and(inArray(events.projectId, ids), inArray(events.type, EVENT_TYPES)))
    .orderBy(asc(events.id));
  const runRows = await q.select(runCols).from(agentRuns).where(inArray(agentRuns.projectId, ids));
  const tokenRows = await q.select(tokenCols).from(tokenUsage).where(inArray(tokenUsage.projectId, ids));
  return baseline(
    {
      projects: chosen,
      tasks: taskRows,
      events: eventRows.map((e) => ({ projectId: e.projectId, taskKey: e.taskKey, type: e.type, at: e.createdAt, payload: (e.payload ?? {}) as Record<string, unknown>, screen: isScreenActor(e.actor) })),
      runs: runRows,
      tokens: tokenRows,
    },
    now,
  );
}

const fmtN = (x: number | null) => (x === null ? "-" : String(x));
const fmtPct = (x: number | null) => (x === null ? "-" : `${Math.round(x * 100)}%`);
function fmtMs(ms: number | null): string {
  if (ms === null) return "-";
  const h = ms / 3_600_000;
  return h >= 48 ? `${Math.round(h / 24)}d` : h >= 1 ? `${Math.round(h * 10) / 10}h` : `${Math.round(ms / 60_000)}m`;
}

/** The short table for the terminal: one row per project, then the overall row. */
export function table(b: Baseline): string {
  const head = ["project", "accepted", "runs/acc", "sent back", "idea→1st", "owner/acc", "tokens/acc", "max live"];
  const row = (name: string, m: Measures) => [
    name,
    String(m.accepted),
    fmtN(m.runs.per_accepted),
    `${fmtPct(m.deliveries.sent_back_share)} of ${m.deliveries.total}`,
    fmtMs(m.idea_to_delivery.median_ms),
    `${fmtN(m.owner.per_accepted)}${m.owner.estimated ? "*" : ""}`,
    fmtN(m.tokens.per_accepted === null ? null : Math.round(m.tokens.per_accepted)),
    String(m.concurrency.max_live),
  ];
  const rows = [head, ...b.projects.map((p) => row(p.slug, p)), row("overall", b.overall)];
  const widths = head.map((_, i) => Math.max(...rows.map((r) => r[i]!.length)));
  const line = (r: string[]) => r.map((c, i) => (i === 0 ? c.padEnd(widths[i]!) : c.padStart(widths[i]!))).join("  ");
  const out = [line(rows[0]!), widths.map((w) => "-".repeat(w)).join("  "), ...rows.slice(1, -1).map(line), widths.map((w) => "-".repeat(w)).join("  "), line(rows[rows.length - 1]!)];
  const notes = ["idea→1st: median time from an idea's creation to its first delivery."];
  if (b.overall.owner.estimated) notes.push("*: counted from the screen's own writes (no owner.click events in that project).");
  return [...out, "", ...notes].join("\n");
}

type Args = { database?: string; url?: string; project?: string; out?: string; json: boolean };
export function parseArgs(argv: string[]): Args {
  const a: Args = { json: false };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i]!;
    const next = () => {
      const x = argv[++i];
      if (x === undefined || x.startsWith("--")) throw new Error(`${v} needs a value`);
      return x;
    };
    if (v === "--database") a.database = next();
    else if (v === "--url") a.url = next();
    else if (v === "--project") a.project = next();
    else if (v === "--out") a.out = next();
    else if (v === "--json") a.json = true;
    else throw new Error(`unknown argument ${v}`);
  }
  if (a.database && a.url) throw new Error("give --database or --url, not both");
  return a;
}

/** The connection URL the script reads: --url, else DATABASE_URL, pointed at --database when given. */
export function targetUrl(args: Pick<Args, "database" | "url">, env: NodeJS.ProcessEnv = process.env): string {
  const base = args.url ?? env.DATABASE_URL;
  if (!base) throw new Error("no database: set DATABASE_URL in .env, or pass --url");
  return args.database ? withDatabase(base, args.database) : base;
}

/**
 * The script's own connection: one client, read-only at the session, so any insert, update, delete or DDL on it fails
 * with SQLSTATE 25006. Refuses a database with no migration record or no project. The caller ends the client.
 */
export async function openReadOnly(url: string): Promise<{ client: pg.Client; db: Q }> {
  const name = databaseName(url);
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5_000, options: "-c default_transaction_read_only=on" });
  try {
    await client.connect();
  } catch (e) {
    throw new Error(`cannot open database ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
  try {
    if (!(await hasRecord(client))) throw new Error(`database ${name} has no migration record: check --database or DATABASE_URL`);
    const { rows } = await client.query("select exists (select 1 from projects) as any");
    if (rows[0].any !== true) throw new Error(`database ${name} is empty (no project): check --database or DATABASE_URL`);
  } catch (e) {
    await client.end().catch(() => undefined);
    throw e;
  }
  return { client, db: drizzle(client, { schema }) };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  // Like scripts/migrate.ts: .env is read when there is one, so it runs the same from any shell.
  const envPath = path.resolve(import.meta.dirname, "../.env");
  if (existsSync(envPath)) process.loadEnvFile(envPath);
  const { client, db } = await openReadOnly(targetUrl(args));
  try {
    const now = new Date();
    // One snapshot for every read, even while the service writes; a read-only snapshot blocks no writer.
    const b = await db.transaction((tx) => readBaseline(tx, now, { project: args.project }), { isolationLevel: "repeatable read", accessMode: "read only" });
    const json = JSON.stringify(b, null, 2) + "\n";
    if (args.json) {
      process.stdout.write(json);
      return;
    }
    const out = path.resolve(args.out ?? `baseline-${now.toISOString().slice(0, 10)}.json`);
    writeFileSync(out, json);
    console.log(table(b));
    console.log(`\nJSON: ${out}`);
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  });
}
