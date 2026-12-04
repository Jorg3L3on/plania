// PLA-I86-4 (fork PLA-I3-14, El turno de noche): the owner's routes. Mounted under /api/projects after the session
// check, so only the screen's cookie opens them; an MCP Bearer alone gets 401, and the stop refuses any Bearer even
// with a cookie (403), as the asking routes do. The page is the «Turno de noche» section of Ajustes
// (ui/src/components/corriente/turno-noche.tsx); its words are in ui/src/lib/turno-noche.ts.
//   GET  /api/projects/:slug/night                     the setting, whether it is night, the week's share used, the
//                                                      window, the Mac's power and whether Plania holds it awake, every
//                                                      mission with its attempts and sleeps, and tonight's order
//   POST /api/projects/:slug/night/missions/:id/stop   the owner stops a mission at its next boundary
// Neither lands, merges or publishes anything.
import { Hono, type Context } from "hono";
import { and, desc, eq, inArray } from "drizzle-orm";
import { withDb, type Db } from "../db/client.js";
import { nightMissions, projects, tasks } from "../db/schema.js";
import { stopMission } from "../runner/night/missions.js";
import { candidates, powerSkip } from "../runner/night/index.js";
import { attemptEstimate, nightBudget, valueOf } from "../runner/night/plan.js";
import { awakeHeld, readPower } from "../runner/night/power.js";
import { isNight, nightOf } from "../runner/night/settings.js";

export const nightRoutes = new Hono();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bearer = (c: Context) => /^\s*bearer\b/i.test(c.req.header("Authorization") ?? "");

// A power skip older than this is last night's news, not tonight's: the section stops showing it.
const SKIP_FRESH_MS = 18 * 3_600_000;

export async function nightRead(db: Db, slug: string, now = new Date()) {
  const [p] = await db.select().from(projects).where(eq(projects.slug, slug)).limit(1);
  if (!p) return null;
  const missions = await db.select().from(nightMissions).where(eq(nightMissions.projectId, p.id)).orderBy(desc(nightMissions.createdAt));
  const ids = missions.map((m) => m.taskId);
  const taskRows = ids.length ? await db.select().from(tasks).where(inArray(tasks.id, ids)) : [];
  const byId = new Map(taskRows.map((t) => [t.id, t]));
  const estimate = await attemptEstimate(db, p.id, now);
  const order = (await candidates(db, now)).filter((c) => c.project.id === p.id).map((c) => c.mission.id);
  const skip = await powerSkip(db);
  const blocked = !!skip && skip.projects.includes(p.slug) && now.getTime() - new Date(skip.at).getTime() < SKIP_FRESH_MS;
  return {
    project: p.slug,
    power: await readPower(),
    awake: awakeHeld(),
    blocked_by_power: blocked,
    slept: missions.flatMap((m) => m.sleeps).sort((a, b) => b.from.localeCompare(a.from)).slice(0, 5),
    settings: nightOf(p.settings),
    night_now: isNight(p.settings, now),
    budget: await nightBudget(db, p, now),
    estimate,
    missions: missions.map((m) => {
      const t = byId.get(m.taskId);
      return {
        id: m.id,
        key: m.taskKey,
        title: t?.title ?? null,
        state: m.state,
        end_reason: m.endReason,
        attempts: m.attempts.map((a) => ({ n: a.n, outcome: a.outcome, failing: a.failing })),
        budget: { attempts: m.budgetAttempts, plan_tokens: m.budgetTokens },
        used_tokens: m.usedTokens,
        value: t ? valueOf(t) : null,
        next: order.indexOf(m.id) >= 0 ? order.indexOf(m.id) + 1 : null,
        card: !!m.cardQuestionId,
        created_at: m.createdAt.toISOString(),
        ended_at: m.endedAt?.toISOString() ?? null,
      };
    }),
  };
}

nightRoutes.get("/:slug/night", async (c) => {
  const out = await withDb((db) => nightRead(db, c.req.param("slug")));
  return out ? c.json(out) : c.json({ error: "PROJECT_NOT_FOUND" }, 404);
});

nightRoutes.post("/:slug/night/missions/:id/stop", async (c) => {
  if (bearer(c)) return c.json({ error: "HUMAN_ONLY", hint: "stopping a night mission is the owner's, from the screen only" }, 403);
  const id = c.req.param("id");
  if (!UUID.test(id)) return c.json({ error: "NOT_FOUND" }, 404);
  const out = await withDb(async (db) => {
    const [p] = await db.select().from(projects).where(eq(projects.slug, c.req.param("slug"))).limit(1);
    if (!p) return null;
    const [m] = await db.select().from(nightMissions).where(and(eq(nightMissions.id, id), eq(nightMissions.projectId, p.id))).limit(1);
    if (!m) return null;
    const next = await stopMission(db, m, new Date());
    return { id: next.id, state: next.state, end_reason: next.endReason };
  });
  return out ? c.json(out) : c.json({ error: "NOT_FOUND" }, 404);
});
