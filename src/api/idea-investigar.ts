// PLA-I102-4 (PLA-IDEA46): Sigue investigando: his questions to Research on the idea, and their answers. Its part of the idea's read (company-idea.ts ideaDetail spreads extrasOf's result) and
// its routes (mounted by company.ts). STUB: filled by PLA-I102-4.
import { Hono } from "hono";
import type { Db } from "../db/client.js";
import type { Task } from "../db/schema.js";

export type IdeaConsultaView = Record<string, unknown>;
export type IdeaInvestigarRead = { consultas?: IdeaConsultaView[] };

/** This feature's fields on the idea's read (none until PLA-I102-4). */
export async function investigarOf(_db: Db, _slug: string, _t: Task): Promise<IdeaInvestigarRead> {
  return {};
}

export const ideaInvestigarRoutes = new Hono();
