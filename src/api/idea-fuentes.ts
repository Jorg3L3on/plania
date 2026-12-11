// PLA-I102-3 (PLA-IDEA46): De dónde sale: the sources research and design delivered, and the ones he added. Its part of the idea's read (company-idea.ts ideaDetail spreads extrasOf's result) and
// its routes (mounted by company.ts). STUB: filled by PLA-I102-3.
import { Hono } from "hono";
import type { Db } from "../db/client.js";
import type { Task } from "../db/schema.js";

export type IdeaSourceView = Record<string, unknown>;
export type IdeaFuentesRead = { sources?: IdeaSourceView[] };

/** This feature's fields on the idea's read (none until PLA-I102-3). */
export async function fuentesOf(_db: Db, _slug: string, _t: Task): Promise<IdeaFuentesRead> {
  return {};
}

export const ideaFuentesRoutes = new Hono();
