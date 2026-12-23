// PLA-I123-2 (canvas «Inicio», approved 2026-12-22): Inicio's one card. PLA-I124-1 (canvas «Inicio, mejor», approved
// 2026-12-23): its headline is the state of things («Dos cosas esperan tu decisión.»), the line under it greets and says
// who works, and its rows name what waits: each project that waits on him, Te toca when what waits belongs to none of
// them, and the brief when it has lines waiting. With nothing waiting the rows are the projects where an agent works.
// No headings, no numerals: the sentences say the numbers. Presentational: lib/inicio-lista.ts (centroDe) decides
// what it says (test/inicio-lista.test.ts renders it). Styles: barra-inicio.css (in-).
import { Link } from "react-router";
import { Ico } from "@/components/noche-ico";
import { ProjectMark } from "@/components/plania-mark";
import { linkTo } from "@/lib/corriente";
import { HOME_PAGE } from "@/lib/home-words";
import { words } from "@/lib/i18n";
import type { FilaCentro } from "@/lib/inicio-lista";
import { SCREEN_PATHS } from "@/lib/pantalla";

function Via({ f }: { f: FilaCentro }) {
  const w = words(HOME_PAGE);
  // A decision is taken in Te toca; a project where an agent works, or whose goal is missing, opens as itself.
  const proyecto = f.tipo === "espera" || f.tipo === "trabaja" ? f : null;
  const to = proyecto && !proyecto.decide ? linkTo({ slug: proyecto.slug }) : f.tipo === "brief" ? SCREEN_PATHS.brief : SCREEN_PATHS.teToca;
  return (
    <Link to={to} className="in-via" data-via={f.tipo} data-proyecto={proyecto?.slug}>
      {proyecto ? (
        <ProjectMark slug={proyecto.slug} name={proyecto.title} className="in-via-m" />
      ) : (
        <span className="in-via-i">
          <Ico name={f.tipo === "brief" ? "sun" : "inbox"} size={18} />
        </span>
      )}
      <span className="in-via-t">
        <b>{proyecto ? proyecto.title : f.tipo === "brief" ? w.brief : w.teToca}</b>
        <span>
          {f.tipo === "trabaja" ? <i className="in-via-vivo" aria-hidden /> : null}
          {f.frase}
        </span>
      </span>
      <Ico name="next" size={15} />
    </Link>
  );
}

/** titular: null while the state cannot be told yet: the greeting is the headline then. */
export function Centro({ titular, quien, filas }: { titular: string | null; quien: string | null; filas: FilaCentro[] }) {
  const w = words(HOME_PAGE);
  return (
    <article className="in-centro" data-centro>
      <header className="in-cabeza">
        <p className="in-kicker">{w.kicker}</p>
        <h1 data-titular>{titular ?? w.greeting}</h1>
        {quien ? (
          <p className="in-resumen" data-linea>
            {titular ? `${w.greeting} ${quien}` : quien}
          </p>
        ) : null}
      </header>
      {filas.length ? (
        <div className="in-vias">
          {filas.map((f) => (
            <Via key={f.tipo === "espera" || f.tipo === "trabaja" ? f.slug : f.tipo} f={f} />
          ))}
        </div>
      ) : null}
    </article>
  );
}
