// PLA-I126-3: what «Limpiar tu Mac» reads (GET /api/machine/limpieza, src/maquinas/limpieza.ts) and how it is grouped.
// Pure: no "@/" imports, the server and the node tests import this file.

/** Why a working copy is where it is. free: joined, github. look: dirty, unread, local, lost, recent, new. */
export type PorQue = "joined" | "github" | "dirty" | "unread" | "local" | "lost" | "recent" | "new" | "claim" | "run" | "program" | "step" | "nested" | "locked" | "plania";
export type Grupo = "free" | "look" | "use" | "plania";
export type Copia = {
  id: string;
  project: string | null;
  title: string;
  name: string;
  path: string;
  branch: string | null;
  step: string | null;
  size_kb: number;
  group: Grupo;
  why: PorQue;
  who: string | null;
  n: number;
  /** Deleting it loses commits that are nowhere else. */
  lost: boolean;
  landed: boolean;
  /** What the owner is shown, sent back to delete it. null: it cannot be deleted. */
  stamp: string | null;
};
export type Servidor = { id: string; project: string | null; title: string | null; ports: number[]; command: string | null; purpose: string | null; step: string | null; kind: "plania" | "app" | "other"; stoppable: boolean };
export type Limpieza = { copies: Copia[]; servers: Servidor[]; databases: { n: number; kb: number } };
export type BorradoRead = { deleted: true; free_before: number | null; free_after: number | null } | { deleted: false; reason: "gone" | "busy" | "changed" | "failed"; copy?: Copia };
export type DetenidoRead = { stopped: true } | { stopped: false; reason: "gone" | "changed" | "protected" | "failed" };

export const sumKb = (list: readonly { size_kb: number }[]): number => list.reduce((n, c) => n + c.size_kb, 0);

/** The copies of a group, one entry per project, the biggest first. */
export function porProyecto(list: readonly Copia[]): { id: string; project: string | null; title: string; copies: Copia[]; kb: number }[] {
  const by = new Map<string, Copia[]>();
  for (const c of list) {
    const k = c.project ?? `repo:${c.title}`;
    by.set(k, [...(by.get(k) ?? []), c]);
  }
  return [...by].map(([id, copies]) => ({ id, project: copies[0]!.project, title: copies[0]!.title, copies, kb: sumKb(copies) })).sort((a, b) => b.kb - a.kb);
}

/** Megabytes under one gigabyte, one decimal from there on. */
export const pesoKb = (kb: number): string => (kb >= 1024 * 1024 ? `${(kb / 1024 / 1024).toFixed(1)} GB` : `${Math.round(kb / 1024)} MB`);

/**
 * What the disk really got back, in kB: from the first reading to the last. null when it could not be measured, or when
 * something else filled the disk meanwhile and the number would be no answer. Never more than the copies weighed.
 */
export function liberado(done: readonly { free_before: number | null; free_after: number | null }[], weighed: number): number | null {
  const before = done[0]?.free_before ?? null;
  const after = done.at(-1)?.free_after ?? null;
  if (before === null || after === null || after <= before) return null;
  return Math.min(Math.round((after - before) / 1024), weighed);
}
