// PLA-I102-5 (PLA-IDEA46): Llegando: what a running stage found so far, and what it is looking at now. Its part of the idea's read (company-idea.ts ideaDetail spreads extrasOf's result) and
// its routes (mounted by company.ts). STUB: filled by PLA-I102-5.
import { Hono } from "hono";
import type { Db } from "../db/client.js";
import type { Task } from "../db/schema.js";

export type IdeaFindingView = Record<string, unknown>;
export type IdeaLlegandoRead = { findings?: IdeaFindingView[] };

/** This feature's fields on the idea's read (none until PLA-I102-5). */
export async function llegandoOf(_db: Db, _slug: string, _t: Task): Promise<IdeaLlegandoRead> {
  return {};
}

export const ideaLlegandoRoutes = new Hono();
