// PLA-I125-4: a finished initiative that Plania already tested, as rows: its steps in review, the photos of one version
// (desktop and phone), the verdict about it and the owner's question. No browser, no repository.
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type pg from "pg";
import type { Db } from "../src/db/client.js";
import { tasks } from "../src/db/schema.js";

type Json = Record<string, any>;
export type Cosa = { name: string; words: string; state: "there" | "half" | "missing" | "unsure"; sentence?: string; part?: { x: number; y: number; w: number; h: number }; phone?: { x: number; y: number; w: number; h: number } };
export const sha = (c: string) => c.repeat(40);
export const COSAS: Cosa[] = [
  { name: "Tu función", words: "Lo tuyo va primero.", state: "there", part: { x: 80, y: 420, w: 620, h: 190 }, phone: { x: 16, y: 380, w: 358, h: 170 } },
  { name: "Tú contra la crítica", words: "Tu nota al lado de la de la crítica.", state: "half", sentence: "La crítica sale con dos notas distintas: 88 % y 8/10.", part: { x: 740, y: 420, w: 620, h: 190 }, phone: { x: 16, y: 570, w: 358, h: 170 } },
  { name: "Lo que sigue", words: "Dice si hay segunda parte.", state: "there", part: { x: 80, y: 650, w: 620, h: 150 }, phone: { x: 16, y: 760, w: 358, h: 130 } },
  { name: "Si te gustó", words: "Tres películas parecidas.", state: "missing", sentence: "«Si te gustó» no aparece en la ficha." },
  { name: "Dónde verla", words: "Dónde verla hoy.", state: "there", part: { x: 740, y: 650, w: 620, h: 150 }, phone: { x: 16, y: 910, w: 358, h: 130 } },
  { name: "Sinopsis", words: "De qué va, sin contar el final.", state: "there", part: { x: 80, y: 840, w: 1280, h: 170 }, phone: { x: 16, y: 1060, w: 358, h: 200 } },
];

export async function tarjeta(raw: pg.Client, db: Db, project: string, title: string, o: { cosas?: Cosa[]; commit?: string; files?: { desktop: string; phone: string }; tested?: boolean; error?: string | null; reviewer?: string; ask?: boolean } = {}) {
  const { createTask } = await import("../src/mcp/writes.js");
  const { findProject } = await import("../src/mcp/queries.js");
  const { ONE_BRANCH_EVENT, STEP_COMMITS_EVENT } = await import("../src/runner/one-branch.js");
  const { askModuleReview } = await import("../src/api/module-review.js");
  const po = { actor: { agent: "po", session_id: "s-tarjeta" } } as never;
  const cosas = o.cosas ?? COSAS;
  const commit = o.commit ?? sha("a");
  const ev = (key: string, type: string, payload: Json) =>
    raw.query(`insert into events (project_id, task_id, task_key, type, actor, payload) select project_id, id, key, $2, '{"agent":"plania","session_id":"close"}'::jsonb, $3::jsonb from tasks where key = $1`, [key, type, JSON.stringify(payload)]);
  const i = (await createTask(db, { project, kind: "initiative", title, scope: "s" } as never, po)) as Json;
  const branch = `plania/${i.key.toLowerCase()}`;
  const pr = `https://github.com/acme/${project}/pull/7`;
  await raw.query("update tasks set status = 'Active', branch = $2, pr_url = $3 where key = $1", [i.key, branch, pr]);
  await ev(i.key, ONE_BRANCH_EVENT, { branch });
  const steps: string[] = [];
  for (const [k, c] of cosas.entries()) {
    const t = (await createTask(db, { project, title: c.name, parent_key: i.key, phase: k + 1, scope: "s", checks: [`Se ve «${c.name}»`], work_type: "code" } as never, po)) as Json;
    await raw.query("update tasks set status = 'In review', status_changed_at = now(), branch = $2, pr_url = $3, cambio = 'se_ve', muestra = $4::jsonb where key = $1", [
      t.key,
      branch,
      pr,
      JSON.stringify({ frase: c.words, vistas: [{ key: "ficha", label: "Ficha", path: "/ficha", scroll: "main" }], pasos: [] }),
    ]);
    steps.push(t.key);
  }
  const ini = (await db.select().from(tasks).where(eq(tasks.key, i.key)))[0]!;
  const at = { key: ini.key, id: ini.id, steps, branch, room: "", stills: { desktop: "", phone: "" } };

  /** A version delivered: the last step's commit, its room, its photos and, unless tested is false, its verdict. */
  const version = async (c: string, v: { cosas?: Cosa[]; tested?: boolean; error?: string | null; reviewer?: string } = {}) => {
    const list = v.cosas ?? cosas;
    await ev(steps.at(-1)!, STEP_COMMITS_EVENT, { from: null, to: c, branch });
    at.room = randomUUID();
    await raw.query("insert into capture_rooms (id, project_id, task_id, commit, path, state) select $1, project_id, id, $3, '/rooms/x', 'ready' from tasks where key = $2", [at.room, ini.key, c]);
    for (const [vp, w, h] of [["desktop", 1440, 1100], ["phone", 390, 1300]] as const) {
      const id = randomUUID();
      at.stills[vp] = id;
      await raw.query(
        `insert into capture_stills (id, project_id, task_id, run_id, page_key, page_label, path, viewport, width, height, status, file, bytes, commit, branch, actor, room_id)
         select $1, project_id, id, gen_random_uuid(), 'ficha', 'Ficha', '/ficha', $3, $4, $5, 'ok', $6, 10, $7, $8, '{"agent":"plania","session_id":"close"}'::jsonb, $9 from tasks where key = $2`,
        [id, steps[0], vp, w, h, o.files?.[vp] ?? `${sha(vp === "phone" ? "1" : "2").slice(0, 40)}.png`, c, branch, at.room],
      );
    }
    if (v.tested === false) return;
    const items = v.error
      ? []
      : list.map((x, k) => {
          const shots = [{ still: at.stills.desktop, part: x.part ?? null }, { still: at.stills.phone, part: x.phone ?? null }];
          return {
            key: `${steps[k]}#1`,
            step: steps[k],
            name: x.name,
            words: x.words,
            checks: [1],
            state: x.state,
            ...(x.state === "unsure" ? { unsure: { reason: "not_named", owner: "you" } } : {}),
            sentence: x.sentence ?? null,
            findings: x.sentence ? [{ kind: x.state === "missing" ? "missing" : "disagree", asked: `${steps[k]}#1`, sentence: x.sentence, id: `f${k}`, viewports: ["desktop", "phone"], still: at.stills.desktop, part: x.part ?? null, by: "page" }] : [],
            proof: shots[0],
            shots,
          };
        });
    await ev(ini.key, "close.verdict", { commit: c, room: at.room, items, dropped: 0, reviewer: v.reviewer ?? "ran", stills: Object.values(at.stills), error: v.error ?? null });
  };
  await version(commit, { tested: o.tested, error: o.error, reviewer: o.reviewer });
  let id = "";
  if (o.ask !== false) {
    const list = await db.select().from(tasks).where(and(eq(tasks.parentId, ini.id), eq(tasks.kind, "ticket")));
    await askModuleReview(db, await findProject(db, project), { id: ini.id, key: ini.key, title, steps: list } as never, { onPhotos: 0, oneBranch: true });
    id = `q-${(await raw.query("select id from questions where task_id = $1 order by asked_at desc limit 1", [ini.id])).rows[0].id as string}`;
  }
  return Object.assign(at, { decision: id, version, ev });
}
