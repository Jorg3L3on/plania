// PLA-I22: the screen's goals. list_goals / set_goal, behind the same session cookie as the rest of /api.
// ADR 0022: the screen is the owner, so it sets priority (agents cannot), and moves a goal among its siblings.
import { Hono, type Context } from "hono";
import { z } from "zod";
import { withDb } from "../db/client.js";
import { listGoals, moveGoal, setGoal, type SetGoalInput } from "../mcp/goals.js";
import { ToolError } from "../mcp/errors.js";
import { webCtx } from "../mcp/tx.js";

export const goalsApi = new Hono();

const goalBody = z.object({
  project: z.string().trim().min(1).nullable().optional(),
  parent_id: z.string().uuid().nullable().optional(),
  parent_ids: z.array(z.string().uuid()).max(20).optional(),
  priority: z.string().optional(),
  title: z.string().optional(),
  why: z.string().optional(),
  status: z.string().optional(),
  target_on: z.string().nullable().optional(),
  position: z.number().int().optional(),
});

async function readBody(c: Context): Promise<SetGoalInput | Response> {
  if (!c.req.header("Content-Type")?.startsWith("application/json")) return c.json({ error: "JSON_REQUIRED" }, 415);
  const parsed = goalBody.safeParse(await c.req.json().catch(() => undefined));
  if (!parsed.success) return c.json({ error: "INVALID_BODY" }, 400);
  return parsed.data;
}

function fail(c: Context, e: unknown): Response {
  if (e instanceof ToolError) return c.json({ error: e.code, ...e.detail }, e.status);
  throw e;
}

goalsApi.get("/", async (c) => {
  const project = c.req.query("project")?.trim();
  try {
    return c.json(await withDb((db) => listGoals(db, project || undefined)));
  } catch (e) {
    return fail(c, e);
  }
});

goalsApi.post("/", async (c) => {
  const body = await readBody(c);
  if (body instanceof Response) return body;
  try {
    return c.json(await withDb((db) => setGoal(db, body, webCtx)), 201);
  } catch (e) {
    return fail(c, e);
  }
});

goalsApi.patch("/:id", async (c) => {
  const id = z.string().uuid().safeParse(c.req.param("id"));
  if (!id.success) return c.json({ error: "INVALID_BODY" }, 400);
  const body = await readBody(c);
  if (body instanceof Response) return body;
  try {
    return c.json(await withDb((db) => setGoal(db, { ...body, id: id.data }, webCtx)));
  } catch (e) {
    return fail(c, e);
  }
});

const moveBody = z.object({ parent_id: z.string().uuid().nullable().optional(), direction: z.enum(["up", "down"]) }).strict();

goalsApi.post("/:id/move", async (c) => {
  const id = z.string().uuid().safeParse(c.req.param("id"));
  if (!id.success) return c.json({ error: "INVALID_BODY" }, 400);
  if (!c.req.header("Content-Type")?.startsWith("application/json")) return c.json({ error: "JSON_REQUIRED" }, 415);
  const parsed = moveBody.safeParse(await c.req.json().catch(() => undefined));
  if (!parsed.success) return c.json({ error: "INVALID_BODY" }, 400);
  try {
    return c.json(await withDb((db) => moveGoal(db, { id: id.data, parent_id: parsed.data.parent_id ?? null, direction: parsed.data.direction }, webCtx)));
  } catch (e) {
    return fail(c, e);
  }
});
