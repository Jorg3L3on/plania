// PLA-301: one rule for «this initiative has started», read by the loop (src/runner/loop/state.ts, which wants no run
// on a step of an initiative that has not) and by the screen's turn (src/state/turn-facts.ts, which then shows the step
// as the owner's: the initiative waits for his go). Before, the loop knew the plan had not started while the screen
// said «Taller la toma al terminar lo que hace» and the watchdog asked the owner «Nadie mueve», which nothing answered.
// Started: Active or Shipping, or (not On hold) built from an idea the owner said «Constrúyelo» to (PLA-164). The
// owner's other go on an initiative in Planning is «Empezar» (src/api/company-empezar.ts), which makes it Active.
// «Despertar» on an idea is not a go (decision recorded on PLA-301): it wakes the stage's owner and nothing more.
import { sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { ST } from "./status.js";

export const initiativeStarted = (status: string, builtByOwner: boolean): boolean =>
  status === ST.active || status === ST.shipping || (status !== ST.onHold && builtByOwner);

export type ParentFacts = { id: string; key: string; status: string; built_by_owner: boolean; started: boolean };

/** Each parent by id, with whether the owner said «Constrúyelo» to the idea it came from, and whether it started. */
export async function parentsOf(q: Pick<Db, "execute">, parentIds: readonly string[]): Promise<Map<string, ParentFacts>> {
  if (parentIds.length === 0) return new Map();
  const rows = (
    await q.execute<{ id: string; key: string; status: string; built_by_owner: boolean }>(sql`
      select par.id, par.key, par.status, exists (
        select 1 from tasks i join events e on e.task_id = i.id and e.type = 'pedido.construir'
        where i.project_id = par.project_id and i.kind = 'idea' and i.promoted_to = par.key
      ) as built_by_owner
      from tasks par where par.id in (${sql.join(parentIds.map((id) => sql`${id}::uuid`), sql`, `)})`)
  ).rows;
  return new Map(rows.map((r) => [String(r.id), { ...r, id: String(r.id), built_by_owner: !!r.built_by_owner, started: initiativeStarted(r.status, !!r.built_by_owner) }]));
}
