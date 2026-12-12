// PLA-I104: Equipo › Revisiones, a project's checks (src/runner/review-checks.ts). Mounted on companyRoutes, so only
// the owner's session cookie reaches them (a Bearer is 403 before any of this runs): agents propose a check through
// MCP, never approve one here.
//   GET  /api/company/projects/:slug/revisiones        {checks: ReviewCheckView[]} (empty for a project with none)
//   GET  /api/company/projects/:slug/revisiones/:id    {check} — another project's check is 404 REVIEW_CHECK_NOT_FOUND
// Errors: 404 PROJECT_NOT_FOUND | REVIEW_CHECK_NOT_FOUND.
import { Hono, type Context } from "hono";
import { withDb } from "../db/client.js";
import { ToolError } from "../mcp/errors.js";
import { checkOf, checksOf } from "../runner/review-checks.js";

export const revisionesRoutes = new Hono();

const act = async (c: Context, run: () => Promise<Response>) => {
  try {
    return await run();
  } catch (e) {
    if (e instanceof ToolError) return c.json({ error: e.code, ...e.detail }, e.status);
    throw e;
  }
};

revisionesRoutes.get("/projects/:slug/revisiones", (c) => act(c, async () => c.json({ checks: await withDb((db) => checksOf(db, c.req.param("slug"))) })));
revisionesRoutes.get("/projects/:slug/revisiones/:id", (c) => act(c, async () => c.json({ check: await withDb((db) => checkOf(db, c.req.param("slug"), c.req.param("id"))) })));
