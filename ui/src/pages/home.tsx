// Inicio (canvas «Inicio», approved 2026-12-22; PLA-I123-2): it sums up and sends him on. In the middle one card: the
// greeting, the state of things in a line, and the two places he goes on to, Te toca and Brief, with their counts. On
// the left the projects, on the right what the machine runs and the company's goals. A phone has one column, the card
// first. The data comes from the same queries the other screens use: Proyectos' reads for the projects, the top bar's
// for the counts. The layout follows the company's mode (lib/inicio-secciones.ts): with no project the first-delivery
// guide is the page; with one, the page is the usual one and the guide is a line on top until the first task goes out.
// Styles: barra-inicio.css (in-).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useMemo, type ReactNode } from "react";
import { toast } from "sonner";
import { motionTokens } from "@/components/arc/lib/motion-tokens";
import { SLEEPY } from "@/components/corriente/acts";
import { useBriefToca } from "@/components/corriente/brief";
import { GoalsHome } from "@/components/goals/goals-board";
import { Centro } from "@/components/home/centro";
import { GuiaPrimeraEntrega } from "@/components/home/guia-primera-entrega";
import { LaMaquina } from "@/components/home/parts";
import { ProyectosLista } from "@/components/home/proyectos-lista";
import { Ico } from "@/components/noche-ico";
import { SCREEN_QUERY } from "@/components/pantalla/header";
import { api, ApiError, screenApi, type OrgCompany } from "@/lib/api";
import { useBriefLatest } from "@/lib/brief";
import { CORRIENTE_PAGE } from "@/lib/corriente-page-words";
import { lanesOf } from "@/lib/corriente-stream";
import { liveServersOf } from "@/lib/home";
import { HOME_PAGE } from "@/lib/home-words";
import { words } from "@/lib/i18n";
import { centroDe, filasDe } from "@/lib/inicio-lista";
import { maquinaEnUso, modoDe, seccionesDe } from "@/lib/inicio-secciones";
import { keepRead, lastRead } from "@/lib/last-read";
import { listedProjects } from "@/lib/proyectos-visibles";
import { todosOf } from "@/lib/todos";
import type { StreamSummary } from "@/lib/types";
import { useMinute } from "@/lib/use-minute";
import { cn } from "@/lib/utils";

/**
 * A section the guide's stage brings or takes away. On the page's first paint it is just there (its own entrance
 * runs); when it comes later, because the stage changed, it fades up 8px in 240ms, and it leaves in 150ms, height
 * folding with it so what is under it closes the gap instead of jumping. Reduced motion: the fade only.
 */
function Seccion({ show, id, children, className }: { show: boolean; id: string; children: ReactNode; className?: string }) {
  const reducido = useReducedMotion() ?? false;
  return (
    <AnimatePresence initial={false}>
      {show ? (
        <motion.div
          key={id}
          className={cn("min-w-0", className)}
          data-seccion={id}
          initial={reducido ? { opacity: 0 } : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0, height: "auto", transition: { duration: 0.24, ease: [...motionTokens.ease.enter] } }}
          exit={reducido ? { opacity: 0, transition: { duration: 0.1 } } : { opacity: 0, height: 0, transition: { duration: 0.15, ease: [...motionTokens.ease.standard] } }}
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

// Proyectos' two reads, under its own keys, so going from one page to the other draws at once (PLA-74).
const LAST_READ_MS = 30 * 60_000;
const keepIt =
  (key: string) =>
  <T,>(data: T): T => (keepRead(key, data), data);

export function HomePage() {
  const w = words(HOME_PAGE);
  const client = useQueryClient();
  const nowMs = useMinute();
  const comp = useQuery({ queryKey: ["company"], queryFn: () => api.company().then(keepIt("company")), staleTime: 10_000, refetchInterval: 20_000, placeholderData: () => lastRead<OrgCompany>("company", LAST_READ_MS) });
  const summaries = useQuery({ queryKey: ["projects", "stream"], queryFn: () => api.projectsStream().then(keepIt("stream")), staleTime: 15_000, refetchInterval: 30_000, placeholderData: () => lastRead<StreamSummary[]>("stream", LAST_READ_MS) });
  const machine = useQuery({ queryKey: ["machine"], queryFn: api.machine, staleTime: 15_000 });
  // The guide and the goals, from the caches the card and the goals block already fill: no extra request.
  const guia = useQuery({ queryKey: ["guia"], queryFn: api.guia, refetchInterval: 15_000, retry: false });
  const goals = useQuery({ queryKey: ["goals"], queryFn: () => api.goals() });
  // The top bar's two counts, from the reads it makes; null until they are known.
  const screen = useQuery({ queryKey: SCREEN_QUERY, queryFn: screenApi.read, refetchInterval: 30_000, staleTime: 5_000 });
  const teToca = screen.data ? screen.data.waiting : null;
  const briefToca = useBriefToca();
  const briefHoy = useBriefLatest().data;
  const brief = briefHoy ? briefToca : null;
  const briefLineas = !!briefHoy?.brief && briefHoy.brief.data.items.length + briefHoy.brief.data.ideas.length > 0;

  const company = comp.data;
  const companyPaused = !!company?.company.paused;
  // F7: the home project stays off Inicio while it holds no work.
  const listed = useMemo(() => listedProjects(company?.projects ?? []), [company]);
  const lanes = useMemo(() => lanesOf(listed, summaries.data, company?.decisions ?? [], companyPaused), [listed, summaries.data, company, companyPaused]);
  const filas = useMemo(() => {
    const todos = todosOf({ projects: listed, summaries: summaries.data, decisions: company?.decisions ?? [], companyPaused, now: nowMs, timeZone: company?.week.timezone });
    return filasDe(lanes, [...todos.active, ...todos.paused]);
  }, [lanes, listed, summaries.data, company, companyPaused, nowMs]);
  const servers = useMemo(() => liveServersOf(machine.data?.items ?? [], nowMs), [machine.data, nowMs]);

  const reanudar = useMutation({
    mutationFn: (slug: string) => api.setProjectPaused(slug, false),
    onError: (e) => toast.error(e instanceof ApiError ? words(CORRIENTE_PAGE).resumeFailed(e.code) : SLEEPY),
    onSettled: () => Promise.all([client.invalidateQueries({ queryKey: ["company"] }), client.invalidateQueries({ queryKey: ["projects"] })]),
  });

  const modo = modoDe(guia.data, listed.length);
  const ver = seccionesDe({
    modo,
    proyectos: listed.length,
    metas: goals.data ? goals.data.goals.filter((g) => g.project === null).length : null,
    maquinaEnUso: maquinaEnUso(machine.data, servers.length),
  });

  if (!company && comp.isError) {
    return (
      <div className="in-page">
        <header className="in-cabeza">
          <p className="in-kicker">{w.kicker}</p>
          <h1>{w.greeting}</h1>
        </header>
        <p role="alert" className="in-aviso rojo">
          <Ico name="warn" size={16} />
          <span>{w.failed}</span>
        </p>
      </div>
    );
  }
  // Wait for the guide too (it fails fast, retry off), so a new owner never sees the full page fold into the guide.
  if (!company || guia.isPending) {
    return (
      <div className="in-page tres">
        <div className="in-tres" role="status" aria-busy="true" aria-label={w.loading}>
          <div className="in-lista" aria-hidden>
            <span className="in-skel fila" />
            <span className="in-skel fila" />
            <span className="in-skel fila" />
          </div>
          <div className="in-medio">
            <div className="in-centro">
              <header className="in-cabeza">
                <p className="in-kicker">{w.kicker}</p>
                <h1>{w.greeting}</h1>
              </header>
              <div className="in-vias" aria-hidden>
                <span className="in-skel via" />
                <span className="in-skel via" />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={cn("in-page", modo !== "bienvenida" && "tres")} data-modo={modo}>
      {modo === "bienvenida" ? (
        <header className="in-cabeza">
          <p className="in-kicker">{w.kicker}</p>
          <h1>{w.welcome}</h1>
        </header>
      ) : null}

      {/* PLA-I2-16: the guide to a first delivery: the page itself with no project, a line on top until the first task. */}
      <GuiaPrimeraEntrega modo={modo} />

      {/* With no project the guide is the one thing to do: no card, no machine (board InicioPrimera). The card comes
          first in the page, so a phone and a screen reader start with it; the grid puts the projects on its left. */}
      {modo !== "bienvenida" ? (
        <div className="in-tres">
          <div className="in-medio">
            <Centro {...centroDe({ lanes, filas: [...filas.activos, ...filas.pausa], companyPaused, teToca, brief, briefLineas })} />
          </div>
          <ProyectosLista {...filas} onReanudar={reanudar.mutate} reanudando={reanudar.isPending ? reanudar.variables : null} />
          <div className="in-lado">
            {/* PLA-I124-1: the goals first, then the machine; neither is a box. */}
            <Seccion show={ver.metas} id="metas">
              <GoalsHome />
            </Seccion>
            {ver.maquina ? <LaMaquina machine={machine.data} servers={servers} cifras={ver.cifrasMaquina} nowMs={nowMs} /> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
