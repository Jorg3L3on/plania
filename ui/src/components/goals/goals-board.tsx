import { useQuery } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import { Link } from "react-router";
import type { Goal } from "@/components/goals/model";
import { api } from "@/lib/api";
import { words } from "@/lib/i18n";
import { GOALS_WORDS } from "@/lib/goals-words";
import { metasLinea, metasLineaTexto, metasLineaWords, metasPrincipales, porcentaje, segmentosMeta, type Segmento } from "@/lib/metas-linea";
import { dayText } from "@/lib/due";
import { Cifra } from "@/components/home/cifra";
import { cn } from "@/lib/utils";
import { desglosePorProyecto, metasWords } from "@/lib/metas";

function useGoalNames() {
  const projects = useQuery({ queryKey: ["projects"], queryFn: api.projects });
  return { projects: (projects.data ?? []).map((project) => ({ slug: project.slug, title: project.title })) };
}

/**
 * Inicio's goals. Below the wide breakpoint, one line under La máquina: «Metas», how many company goals are active
 * and their tasks done, a thin bar, «Ver metas» and «Nueva». From xl it is the narrow column beside La máquina: the
 * same summary, then the first three active goals each with its own bar, and it stays in view while the
 * projects scroll. «Nueva» opens the same dialog in place. Nothing shows until the list is read.
 * Bars grow from the left when a value changes, never on load.
 */
// Inicio's goals card. From xl, a 320px column beside La máquina: the first goal in the board's order leads (its title
// in the display face, its why in the headline's serif, its share done large, and one segment per initiative so it
// shows where the work stands), and the others follow as one quiet line each. Below xl it folds to one strip: the
// main goal and its share. «Ver metas» and «Nueva» close it either way.
// Inicio's goals in the night look: a glass card under La máquina (the same title and foot), the main goal with its
// share and its initiatives as segments, the others as a short list. Styles: barra-inicio.css (in-metas).
// ADR 0025: it summarizes the company's goals only and says so; Urgente and Importante carry a chip (Normal none);
// under the main goal, which projects make up its share. «Nueva» and «Ver metas» open Metas on Compañía.
export function GoalsHome() {
  const w = words(GOALS_WORDS);
  const l = metasLineaWords();
  const list = useQuery({ queryKey: ["goals"], queryFn: () => api.goals() });
  const { projects } = useGoalNames();
  if (!list.data) return null;
  const goals = list.data.goals;
  const m = metasLinea(goals);
  const partes = metasLineaTexto(m);
  const { lista, mas } = metasPrincipales(goals);
  const [principal, ...resto] = lista;
  const otras = resto.length + mas;
  const nombres = new Map(projects.map((p) => [p.slug, p.title]));
  const desglose = principal ? desglosePorProyecto(principal, (slug) => nombres.get(slug) ?? slug) : [];
  return (
    // PLA-I124-1 (canvas «Inicio, mejor»): no box; the segments' key opens while the block is pointed at or focused.
    <section aria-labelledby="metas-titulo" className="in-metas in-abre" data-metas-linea>
      <h2 id="metas-titulo" className="in-kicker">{l.titulo}</h2>

      {principal ? (
        <>
          <MetaPrincipal goal={principal} />
          {desglose.length > 0 ? (
            <p className="in-meta-det tabular-nums" data-metas-desglose>
              {desglose.map((d) => `${d.label} ${d.pct}%`).join(" · ")}
            </p>
          ) : null}
          {otras > 0 ? (
            <ul className="in-metas-resto" data-metas-resto>
              {resto.map((g) => (
                <li key={g.id}>
                  <span className="flex min-w-0 items-center gap-2">
                    <NivelChip nivel={g.priority} />
                    <span className="min-w-0 truncate" title={g.title}>{g.title}</span>
                  </span>
                  {g.progress.total > 0 ? (
                    <span className="in-metas-pct" title={w.progress(g.progress.done, g.progress.total)}>
                      {porcentaje(g.progress.done, g.progress.total)}%
                    </span>
                  ) : null}
                </li>
              ))}
              {mas > 0 ? <li className="in-metas-mas">{w.more(mas)}</li> : null}
            </ul>
          ) : null}
        </>
      ) : (
        // No active goal: the line says so (none yet, or none active).
        <p className="in-metas-nada">{partes.join(" · ")}</p>
      )}

      <span className="in-metas-pie">
        {m.hay ? <Link to="/ceo?v=metas" className="in-enlace">{w.seeGoals}</Link> : null}
        <Link to="/ceo?v=metas&nueva" className="in-qi bi-abre" aria-label={l.nueva} data-control="metas-nueva">
          <PlusIcon className="size-[18px]" aria-hidden />
          <span className="bi-abre-t" aria-hidden>
            {l.nueva}
          </span>
        </Link>
      </span>
    </section>
  );
}

// Urgente and Importante only: Normal is the quiet default and carries nothing. The same two colours as Metas.
const NIVEL_CLASE = { urgent: "toca", important: "mueve" } as const;
function NivelChip({ nivel }: { nivel: string }) {
  const mw = metasWords();
  if (nivel !== "urgent" && nivel !== "important") return null;
  return <span className={cn("in-chip w-fit", NIVEL_CLASE[nivel])} data-nivel={nivel}>{mw.nivel[nivel]}</span>;
}

const SEG_CLASE: Record<Segmento, string> = {
  hecha: "hecha",
  enCurso: "curso",
  porEmpezar: "luego",
};

/** The main goal: title, why, share done, and its initiatives as segments (or the tasks' bar when it has none). */
function MetaPrincipal({ goal }: { goal: Goal }) {
  const l = metasLineaWords();
  const segs = segmentosMeta(goal);
  const cuenta = (s: Segmento) => segs.filter((x) => x === s).length;
  const { done, total } = goal.progress;
  const detalle = [total > 0 && l.tareasDe(done, total), goal.target_on && l.para(dayText(goal.target_on))].filter(Boolean).join(" · ");
  return (
    <div className="in-meta" data-meta-principal>
      <NivelChip nivel={goal.priority} />
      <h3 className="in-meta-titulo">{goal.title}</h3>
      {goal.why.trim() ? <p className="in-meta-por">{goal.why}</p> : null}
      {total > 0 ? (
        <span className="in-meta-cifra">
          <Cifra value={`${porcentaje(done, total)}%`} className="in-meta-pct" />
          {detalle ? <span className="in-meta-det">{detalle}</span> : null}
        </span>
      ) : detalle ? (
        <span className="in-meta-det">{detalle}</span>
      ) : null}
      {segs.length > 0 ? (
        <span className="grid gap-1.5">
          {/* Each segment's colour eases when its initiative moves on; the order (done first) keeps it filling left to right. */}
          <span className="in-segs" role="img" aria-label={l.iniciativas(cuenta("hecha"), segs.length)}>
            {segs.map((s, k) => (
              <span key={k} className={cn("in-seg", SEG_CLASE[s])} />
            ))}
          </span>
          {/* The key carries the counts, only for the kinds there are. */}
          <span aria-hidden className="in-segs-ley in-mas">
            {(["hecha", "enCurso", "porEmpezar"] as const).map((s) =>
              cuenta(s) > 0 ? (
                <span key={s}>
                  <span className={cn("in-seg mini", SEG_CLASE[s])} />
                  {l.segmento[s](cuenta(s))}
                </span>
              ) : null,
            )}
          </span>
        </span>
      ) : total > 0 ? (
        <span aria-hidden className="in-barra">
          <span style={{ transform: `scaleX(${total > 0 ? done / total : 0})` }} />
        </span>
      ) : null}
    </div>
  );
}
