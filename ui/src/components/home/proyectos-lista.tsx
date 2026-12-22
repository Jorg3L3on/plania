// PLA-I123-2 (canvas «Inicio», approved 2026-12-22): the projects on Inicio's left, unboxed, under «Activos» and «En
// pausa». A row is the project's mark, its name and state, and its seven stages as bars that mean what the strip inside a
// project means (lib/inicio-lista.ts). A paused row carries Reanudar. Under the list, a plus that adds a project and
// the key of the bars. Styles: barra-inicio.css (in-).
import { Link } from "react-router";
import { CnIcon } from "@/components/corriente/cn-icons";
import { Ico } from "@/components/noche-ico";
import { ProjectMark } from "@/components/plania-mark";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { hrefOf, linkTo } from "@/lib/corriente";
import { HOME_LIST } from "@/lib/home-words";
import { words } from "@/lib/i18n";
import type { FilaProyecto } from "@/lib/inicio-lista";
import { NEW_PROJECT_CONTROL } from "@/lib/stream-words";
import { TODOS_WORDS } from "@/lib/todos-words";
import { cn } from "@/lib/utils";

type Reanudar = { onReanudar: (slug: string) => void; reanudando: string | null };

function Fila({ f, onReanudar, reanudando }: { f: FilaProyecto } & Reanudar) {
  const t = words(TODOS_WORDS);
  return (
    <li className={cn("in-proy", f.toca && "toca", f.paused && "pausa")} data-proyecto={f.slug}>
      <Link to={linkTo({ slug: f.slug })}>
        <ProjectMark slug={f.slug} name={f.title} className="in-marca" />
        <span className="in-proy-t">
          <b title={f.title}>{f.title}</b>
          <span title={f.estado}>{f.estado}</span>
        </span>
      </Link>
      <span className="in-barras" role="img" aria-label={f.lectura} title={f.lectura}>
        {f.barras.map((b) => (
          <i key={b.col} className={b.barra === "nada" ? undefined : b.barra} data-etapa={b.col} />
        ))}
      </span>
      {f.paused ? (
        <button type="button" className="in-reanudar" aria-label={t.resumeProject(f.title)} title={t.resume} disabled={reanudando === f.slug} onClick={() => onReanudar(f.slug)} data-reanudar={f.slug}>
          <span>
            <CnIcon name="play" size={15} />
          </span>
        </button>
      ) : null}
    </li>
  );
}

function Grupo({ titulo, id, filas, ...rest }: { titulo: string; id: string; filas: FilaProyecto[] } & Reanudar) {
  if (!filas.length) return null;
  return (
    <section className="in-grupo" aria-labelledby={id}>
      <h2 id={id} className="in-grupo-t">
        {titulo}
        <span>{filas.length}</span>
      </h2>
      <ul>
        {filas.map((f) => (
          <Fila key={f.slug} f={f} {...rest} />
        ))}
      </ul>
    </section>
  );
}

export function ProyectosLista({ activos, pausa, ...rest }: { activos: FilaProyecto[]; pausa: FilaProyecto[] } & Reanudar) {
  const w = words(HOME_LIST);
  const t = words(TODOS_WORDS);
  return (
    <aside className="in-lista" aria-label={w.aria} data-proyectos>
      <Grupo titulo={t.active} id="in-activos" filas={activos} {...rest} />
      <Grupo titulo={t.paused} id="in-pausa" filas={pausa} {...rest} />
      <Tooltip>
        <TooltipTrigger asChild>
          <Link to={hrefOf({ extra: { hoja: "nuevo" } })} className="in-agregar" aria-label={w.addProject} data-control={NEW_PROJECT_CONTROL}>
            <Ico name="plus" size={18} />
          </Link>
        </TooltipTrigger>
        <TooltipContent>{w.addProject}</TooltipContent>
      </Tooltip>
      {activos.length + pausa.length > 0 ? (
        <ul className="in-clave" aria-label={w.key}>
          {(["hay", "agente", "toca"] as const).map((b) => (
            <li key={b}>
              <i className={b} aria-hidden />
              {w.bar[b]}
            </li>
          ))}
        </ul>
      ) : null}
    </aside>
  );
}
