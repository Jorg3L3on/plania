// Plania Light: the light-sync job. Off unless a Light address and secret are set: PLANIA_LIGHT_URL and
// PLANIA_LIGHT_SECRET in .env, or the Plania Light page on the screen (src/light/settings.ts); src/outbound.ts,
// optional. Every connection goes from this machine out to Light, never the other way.
//   - A change on the bus (src/events.ts) starts a 15 s window; whatever else changes in it goes in the same send.
//   - With no change, a heartbeat every 5 minutes, so Light can tell the owner when Plania went quiet.
//   - One send: buildLightSnapshot (src/light/snapshot.ts), the contract (src/lib/light-contract.ts), then the
//     fail-closed check (src/light/clean.ts): one finding and nothing is sent; the fields go to Plomería, never the
//     values. Then a signed POST to ${PLANIA_LIGHT_URL}/api/sync (src/light/sign.ts).
//   - Light answers with the ideas the owner left there: each becomes a card in Te toca (src/light/ideas.ts), and the
//     next send tells Light it arrived (received), and later what became of it (accepted with its key, or discarded).
import type { Db } from "../db/client.js";
import { bus, type EventBus, type PlaniaEvent } from "../events.js";
import { lightSnapshotSchema, syncResponseSchema, type LightSnapshot } from "../lib/light-contract.js";
import { finalCheck, plainKnownSecrets } from "../light/clean.js";
import { ideaUpdatesOf, markReported, receiveIdeas } from "../light/ideas.js";
import { isLightConfig, lightConfig, lightSource, signedHeaders, type LightConfig } from "../light/sign.js";
import { buildLightSnapshot, type SnapshotDeps } from "../light/snapshot.js";
import { lightKeys, readIdeas, writeSync } from "../light/state.js";

export const DEBOUNCE_MS = 15_000;
export const HEARTBEAT_MS = 5 * 60_000;
const TIMEOUT_MS = 20_000;

export type LightFetch = (url: string, init: { method: "POST"; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ status: number; text(): Promise<string> }>;

export type LightSyncDeps = {
  config: LightConfig;
  fetch: LightFetch;
  now?: () => Date;
  env?: NodeJS.ProcessEnv;
  /** Passed through to buildLightSnapshot (tests: markAlone, version). */
  snapshot?: Pick<SnapshotDeps, "markAlone" | "version">;
  /** Tests: a snapshot of their own, to prove the checks after the builder hold on their own. */
  build?: (db: Db, deps: SnapshotDeps) => Promise<LightSnapshot>;
};

export type SyncOutcome =
  | { sent: true; projects: number; ideas: number }
  | { sent: false; reason: "blocked"; fields: { field: string; rule: string }[] }
  | { sent: false; reason: "contract"; issues: string[] }
  | { sent: false; reason: "refused"; status: number; detail: string }
  | { sent: false; reason: "unreachable"; detail: string };

/** One send. Records how it went in machine_state (light.sync) and never throws for a refusal or a failed network. */
export async function syncLight(db: Db, deps: LightSyncDeps, heartbeat = false): Promise<SyncOutcome> {
  const now = (deps.now ?? (() => new Date()))();
  const at = now.toISOString();
  const known = plainKnownSecrets(deps.env ?? process.env);
  const ideas = await readIdeas(db);
  const ideaUpdates = ideaUpdatesOf(ideas);
  const snapshot = await (deps.build ?? buildLightSnapshot)(db, { ...deps.snapshot, now, known, heartbeat, fromLight: lightKeys(ideas), ideaUpdates });

  const parsed = lightSnapshotSchema.safeParse(snapshot);
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 10).map((i) => `${i.path.join(".")}: ${i.code}`);
    await writeSync(db, { last_attempt_at: at, heartbeat, error: `CONTRACT: ${issues.join("; ")}`.slice(0, 500), blocked: [] });
    return { sent: false, reason: "contract", issues };
  }
  // Fail-closed: the payload exactly as it will be sent, every string in it.
  const body = JSON.stringify(parsed.data satisfies LightSnapshot);
  const found = finalCheck(JSON.parse(body), known);
  if (found.length) {
    const fields = found.slice(0, 20);
    await writeSync(db, { last_attempt_at: at, heartbeat, error: "BLOCKED: the secret check found something; nothing was sent", blocked: fields });
    return { sent: false, reason: "blocked", fields };
  }

  let status = 0;
  let text = "";
  try {
    const res = await deps.fetch(`${deps.config.url}/api/sync`, { method: "POST", headers: signedHeaders(deps.config.secret, body, now), body, signal: AbortSignal.timeout(TIMEOUT_MS) });
    status = res.status;
    text = await res.text();
  } catch (e) {
    const detail = (e instanceof Error ? e.message : String(e)).slice(0, 200);
    await writeSync(db, { last_attempt_at: at, heartbeat, error: `UNREACHABLE: ${detail}`, blocked: [] });
    return { sent: false, reason: "unreachable", detail };
  }
  if (status !== 200) {
    // 401 signature or clock, 409 another contract version, 422 the contract with field paths, 429 too often.
    const detail = text.slice(0, 300);
    const code = status === 409 ? "SCHEMA_VERSION" : status === 422 ? "CONTRACT_REJECTED" : status === 401 || status === 403 ? "SIGNATURE" : "REFUSED";
    await writeSync(db, { last_attempt_at: at, heartbeat, error: `${code} ${status}: ${detail}`.slice(0, 500), blocked: [] });
    return { sent: false, reason: "refused", status, detail };
  }
  let answer: ReturnType<typeof syncResponseSchema.safeParse>;
  try {
    answer = syncResponseSchema.safeParse(JSON.parse(text));
  } catch {
    answer = syncResponseSchema.safeParse(null);
  }
  if (!answer.success) {
    await writeSync(db, { last_attempt_at: at, heartbeat, error: "ANSWER: Light answered 200 with something that is not a sync answer", blocked: [] });
    return { sent: false, reason: "refused", status, detail: "bad answer" };
  }
  // Light has the snapshot: what it was told about ideas is settled, and the ideas it handed back are kept.
  await markReported(db, ideaUpdates, now);
  const fresh = await receiveIdeas(db, answer.data.pending_ideas, now);
  await writeSync(db, { last_attempt_at: at, last_ok_at: at, projects: parsed.data.projects.length, heartbeat, error: null, blocked: [] });
  if (fresh) {
    // The new cards show in Te toca at once; the next send (this event wakes it) tells Light they arrived.
    for (const slug of new Set(answer.data.pending_ideas.map((i) => i.project_slug))) bus.publish({ type: "decision", project: slug });
  }
  return { sent: true, projects: parsed.data.projects.length, ideas: fresh };
}

export type LightSyncRunner = { stop(): void; /** Waits for the send in flight, if any (tests). */ idle(): Promise<void> };

/**
 * Starts the job: a 15 s window after a change, a heartbeat after 5 quiet minutes, one send at a time, and a first
 * send at start. `withDb` gives the job its database handle for each send.
 */
export function startLightSync(withDb: <T>(fn: (db: Db) => Promise<T>) => Promise<T>, deps: LightSyncDeps, opts: { bus?: EventBus; log?: (line: string) => void; debounceMs?: number; heartbeatMs?: number } = {}): LightSyncRunner {
  const log = opts.log ?? ((line: string) => console.log(line));
  const debounceMs = opts.debounceMs ?? DEBOUNCE_MS;
  const heartbeatMs = opts.heartbeatMs ?? HEARTBEAT_MS;
  let window: NodeJS.Timeout | null = null;
  let inFlight: Promise<void> | null = null;
  let again = false;
  let lastSend = 0;
  let stopped = false;

  const send = (heartbeat: boolean) => {
    if (stopped) return;
    if (inFlight) {
      again = true;
      return;
    }
    lastSend = Date.now();
    inFlight = withDb((db) => syncLight(db, deps, heartbeat))
      .then((out) => {
        if (!out.sent) log(`[jobs] light-sync: not sent (${out.reason}${"status" in out ? ` ${out.status}` : ""}${"fields" in out ? `: ${out.fields.map((f) => `${f.field} ${f.rule}`).join(", ")}` : ""})`);
      })
      .catch((e) => log(`[jobs] light-sync failed: ${e instanceof Error ? e.message : String(e)}`))
      .finally(() => {
        inFlight = null;
        if (again) {
          again = false;
          schedule();
        }
      });
  };
  const schedule = () => {
    if (window || stopped) return;
    window = setTimeout(() => {
      window = null;
      send(false);
    }, debounceMs);
  };
  const onEvent = (e: PlaniaEvent) => {
    // The machine's own footprint changes are not the plan.
    if (e.type === "footprint") return;
    schedule();
  };
  const unsubscribe = (opts.bus ?? bus).subscribe(onEvent);
  const beat = setInterval(() => {
    if (!window && !inFlight && Date.now() - lastSend >= heartbeatMs - 1_000) send(true);
  }, Math.min(heartbeatMs, 60_000));
  send(false);
  return {
    stop() {
      stopped = true;
      unsubscribe();
      clearInterval(beat);
      if (window) clearTimeout(window);
      window = null;
    },
    idle: async () => {
      while (inFlight) await inFlight;
    },
  };
}

type WithDb = <T>(fn: (db: Db) => Promise<T>) => Promise<T>;

/** Starts a runner from the settings now in force (.env, else the screen's), or says once why it stays off. */
function startFromSettings(withDb: WithDb, log: (line: string) => void, env: NodeJS.ProcessEnv, fetchImpl: LightFetch): LightSyncRunner | null {
  const config = lightConfig(env);
  if (!config) return null;
  if (!isLightConfig(config)) {
    log(`[jobs] light-sync off: ${config.error}`);
    void withDb((db) => writeSync(db, { error: `CONFIG: ${config.error}`, blocked: [] })).catch(() => {});
    return null;
  }
  log(`[jobs] light-sync on (${lightSource(env) === "env" ? ".env" : "set on the screen"})`);
  return startLightSync(withDb, { config, fetch: fetchImpl, env }, { log });
}

// The job the server runs now, so the screen can turn it on, off or onto a new Light without a restart. Null while
// the background jobs are off (pnpm dev:api, tests): saving on the screen is then kept for the next start.
let running: { withDb: WithDb; log: (line: string) => void; env: NodeJS.ProcessEnv; fetch: LightFetch; runner: LightSyncRunner | null } | null = null;

/**
 * For startJobs: on when the settings are there (.env, else the screen's); a half or wrong setting is said once in
 * the log and in Plomería. The runner it returns stops whatever reloadLightSync started since.
 */
export function lightSyncFromEnv(withDb: WithDb, log: (line: string) => void, env: NodeJS.ProcessEnv = process.env, fetchImpl: LightFetch = (url, init) => fetch(url, init)): LightSyncRunner | null {
  running = { withDb, log, env, fetch: fetchImpl, runner: startFromSettings(withDb, log, env, fetchImpl) };
  const mine = running;
  return {
    stop() {
      mine.runner?.stop();
      mine.runner = null;
      if (running === mine) running = null;
    },
    idle: async () => {
      await mine.runner?.idle();
    },
  };
}

/**
 * The settings changed on the screen: stop the job and start it again from what is in force now. False when the
 * background jobs are not running in this process (the new settings take effect at the next start).
 */
export function reloadLightSync(): boolean {
  if (!running) return false;
  running.runner?.stop();
  running.runner = startFromSettings(running.withDb, running.log, running.env, running.fetch);
  return true;
}

/** Whether light-sync can run in this process (the background jobs are on). */
export const lightSyncHosted = (): boolean => running !== null;
