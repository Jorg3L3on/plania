// PLA-I123-2 (canvas «Inicio», approved 2026-12-22): the projects on Inicio's left, unboxed, under «Activos» and «En
// pausa». A row is the project's mark, its name and state, and its seven stages as bars that mean what the strip inside a
// project means (lib/inicio-lista.ts). PLA-I124-1 (canvas «Inicio, mejor»): a project with nothing on the way draws no
// bars; a row being pointed at reads its most important stage in words where its state was; Reanudar comes in when a
// paused row is pointed at and opens its name; under the list, «+» opens «Agregar proyecto» and «?» opens the key of
// the bars. Nothing here is a tooltip. Styles: barra-inicio.css (in-).
import { useState } from "react";
import { Link } from "react-router";
import { CnIcon } from "@/components/corriente/cn-icons";
import { Ico } from "@/components/noche-ico";
import { ProjectMark } from "@/components/plania-mark";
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
    <li className={cn("in-proy", f.toca && "toca", f.paused && "pausa", f.destacada && "lee")} data-proyecto={f.slug}>
      <Link to={linkTo({ slug: f.slug })}>
        <ProjectMark slug={f.slug} name={f.title} className="in-marca" />
        <span className="in-proy-t">
          <b title={f.title}>{f.title}</b>
          <span className="in-proy-e">
            <span>{f.estado}</span>
            {/* The bars' accessible name already says every stage. */}
            {f.destacada ? (
              <span className="in-proy-l" aria-hidden>
                {f.destacada}
              </span>
            ) : null}
          </span>
        </span>
      </Link>
      {f.sinBarras ? null : (
        <span className="in-barras" role="img" aria-label={f.lectura}>
          {f.barras.map((b) => (
            <i key={b.col} className={b.barra === "nada" ? undefined : b.barra} data-etapa={b.col} />
          ))}
        </span>
      )}
      {f.paused ? (
        <button type="button" className="in-reanudar bi-abre" aria-label={t.resumeProject(f.title)} disabled={reanudando === f.slug} onClick={() => onReanudar(f.slug)} data-reanudar={f.slug}>
          <CnIcon name="play" size={14} />
          <span className="bi-abre-t" aria-hidden>
            {t.resume}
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
  // The key opens while «?» is pointed at or focused (CSS); a click keeps it open, which is how a finger reads it.
  const [clave, setClave] = useState(false);
  const hayBarras = [...activos, ...pausa].some((f) => !f.sinBarras);
  return (
    <aside className="in-lista" aria-label={w.aria} data-proyectos>
      <Grupo titulo={t.active} id="in-activos" filas={activos} {...rest} />
      <Grupo titulo={t.paused} id="in-pausa" filas={pausa} {...rest} />
      <div className="in-pie">
        <Link to={hrefOf({ extra: { hoja: "nuevo" } })} className="in-qi bi-abre" aria-label={w.addProject} data-control={NEW_PROJECT_CONTROL}>
          <Ico name="plus" size={18} />
          <span className="bi-abre-t" aria-hidden>
            {w.addProject}
          </span>
        </Link>
        {hayBarras ? (
          <>
            <button type="button" className="in-qi in-ayuda" aria-label={w.key} aria-expanded={clave} aria-controls="in-clave" onClick={() => setClave((v) => !v)} data-control="clave-barras">
              <Ico name="help" size={18} />
            </button>
            <ul id="in-clave" className="in-clave" aria-label={w.key} data-abierta={clave || undefined}>
              {(["hay", "agente", "toca"] as const).map((b) => (
                <li key={b}>
                  <i className={b} aria-hidden />
                  {w.bar[b]}
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </aside>
  );
}
