// PLA-I123: what sits under Te toca's three piles, quiet. The ideas he left on Plania Light with no project (GET
// /api/screen only reads decisions of a project, so they come from the company's read) and the answers to his questions
// (Preguntar), the three newest across the live projects. Both lived in Proyectos' «Te toca» tab, gone with PLA-I123-3.
// Which ones show: @/lib/te-toca-abajo.
import { useQueries, useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { Link } from "react-router";
import { useCorrienteActs } from "@/components/corriente/acts";
import { hereLinks } from "@/components/corriente/aqui";
import { Btn } from "@/components/corriente/parts";
import { Pendiente } from "@/components/corriente/pendiente";
import { abrirPaleta } from "@/components/paleta/paleta";
import { api } from "@/lib/api";
import { hrefOf } from "@/lib/corriente";
import { words } from "@/lib/i18n";
import { listedProjects } from "@/lib/proyectos-visibles";
import { redactSecrets } from "@/lib/redact";
import { looseLightIdeas, newestAnswers } from "@/lib/te-toca-abajo";
import { TETOCA_WORDS } from "@/lib/tetoca-words";
import { useLive } from "@/lib/live";
import { pollMs } from "@/lib/refresco";
import { useLlegar } from "@/lib/use-llegar";

export const TeTocaAbajo = ({ focus = null }: { focus?: string | null }) => {
  const w = words(TETOCA_WORDS);
  const acts = useCorrienteActs();
  const { connected } = useLive();
  const company = useQuery({ queryKey: ["company"], queryFn: api.company, staleTime: 10_000, refetchInterval: pollMs(connected, 20_000) }).data;
  const projects = company?.projects ?? [];
  const live = projects.filter((p) => !p.paused);
  const reads = useQueries({ queries: live.map((p) => ({ queryKey: ["consultas", p.slug], queryFn: () => api.consultas(p.slug), staleTime: 30_000 })) });
  const answers = newestAnswers(live.map((project, i) => ({ project, consultas: reads[i]?.data?.consultas ?? [] })));
  // An idea answered here stays in place saying what was done; one answered before (the server keeps it a day) is gone.
  const decisions = company?.decisions ?? [];
  const ideas = looseLightIdeas(acts.decisions.withActed(decisions), projects.map((p) => p.slug)).filter((d) => !d.state || !decisions.includes(d));

  // ?decision=<id> of one of these ideas: its card comes into view with the focus on it.
  const box = useRef<HTMLDivElement>(null);
  const asked = !!focus && ideas.some((d) => d.id === focus);
  useLlegar(box, asked ? `[data-idea="${CSS.escape(focus!)}"]` : null, "nearest", (el) => el.focus({ preventScroll: true }));

  if (!company) return null;
  const loading = reads.some((r) => r.isPending);
  return (
    <div className="pan-abajo" ref={box}>
      {ideas.length > 0 && (
        <section aria-labelledby="abajo-ideas" data-ideas-light={ideas.length}>
          <h2 id="abajo-ideas">{w.lightIdeas}</h2>
          <div className="pan-abajo-fila">
            {ideas.map((d) => (
              <div key={d.id} tabIndex={-1} data-idea={d.id}>
                <Pendiente d={d} p={null} acts={acts} links={hereLinks(d.project ?? "")} />
              </div>
            ))}
          </div>
        </section>
      )}
      <section aria-labelledby="abajo-respuestas" data-respuestas={answers.length}>
        <div className="pan-abajo-cabeza">
          <h2 id="abajo-respuestas">{w.answers}</h2>
          {/* The palette is there once there is a project to ask. */}
          {listedProjects(projects).length > 0 && (
            <Btn kind="link" onClick={() => abrirPaleta("pregunta")} data-control="hacer-pregunta">
              {w.ask}
            </Btn>
          )}
        </div>
        {answers.length > 0 ? (
          <ul className="pan-abajo-fila">
            {answers.map(({ project, consulta }) => (
              <li key={consulta.id}>
                <Link to={hrefOf({ view: "pedir", extra: { p: project.slug, pregunta: consulta.id } })} className="pan-respuesta" data-respuesta={consulta.id}>
                  <span className="pan-project">{project.title}</span>
                  {/* PLA-158 (F-11): his old question shown again: a password or key he typed in it is covered. */}
                  <b>{redactSecrets(consulta.text)}</b>
                  <span>{redactSecrets(consulta.answer.short)}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : loading ? null : (
          <p className="pan-muted-text">{w.noAnswers}</p>
        )}
      </section>
    </div>
  );
};
