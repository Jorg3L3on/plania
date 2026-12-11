// PLA-I102-2 (PLA-IDEA46): No cuadra and Supuestos: each assumption of the idea, the answer each stage relies on, his pick. Its part of the idea's read (company-idea.ts ideaDetail spreads extrasOf's result) and
// its routes (mounted by company.ts). STUB: filled by PLA-I102-2.
import { Hono } from "hono";
import type { Db } from "../db/client.js";
import type { Task } from "../db/schema.js";

export type IdeaAssumptionView = Record<string, unknown>;
export type IdeaCuadraRead = { assumptions?: IdeaAssumptionView[] };

/** This feature's fields on the idea's read (none until PLA-I102-2). */
export async function cuadraOf(_db: Db, _slug: string, _t: Task): Promise<IdeaCuadraRead> {
  return {};
}

export const ideaCuadraRoutes = new Hono();
