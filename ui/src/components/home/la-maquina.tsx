// La máquina, beside Proyectos' headline: what this machine runs, in one compact strip. It came from the old Inicio
// with its one way in, «Ver la máquina», which carries the count of warnings and opens the machine's page. The live ports,
// the databases and the worktrees on disk, and what the last Orden review found. A column with nothing to say is left out.
// Styles: todos.css (tds-maq).
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { motionTokens } from "@/components/arc/lib/motion-tokens";
import { api } from "@/lib/api";
import { avisosMaquina } from "@/lib/avisos-maquina";
import { liveServersOf } from "@/lib/home";
import { HOME_PARTS } from "@/lib/home-pieces-words";
import { words } from "@/lib/i18n";
import { maquinaEnUso } from "@/lib/inicio-secciones";
import { ago } from "@/lib/time";
import type { Machine } from "@/lib/types";
import { Cifra } from "./cifra";

/** Text that crossfades when `clave` changes; still on first paint. Reduced motion: no blur. */
function Cambia({ clave, children }: { clave: string; children: ReactNode }) {
  const reducido = useReducedMotion() ?? false;
  return (
    <AnimatePresence initial={false} mode="popLayout">
      <motion.span
        key={clave}
        className="block"
        initial={{ opacity: 0, filter: reducido ? "none" : `blur(${motionTokens.blur.subtle}px)` }}
        animate={{ opacity: 1, filter: "blur(0px)", transitionEnd: { filter: "none" } }}
        exit={{ opacity: 0, transition: { duration: motionTokens.duration.exit, ease: [...motionTokens.ease.standard] } }}
        transition={{ duration: motionTokens.duration.standard, ease: [...motionTokens.ease.enter] }}
      >
        {children}
      </motion.span>
    </AnimatePresence>
  );
}

function fmtKb(kb: number) {
  const gb = kb / 1024 / 1024;
  return gb >= 1 ? `${gb.toFixed(gb >= 10 ? 0 : 1)} GB` : `${Math.round(kb / 1024)} MB`;
}

/** The ports the strip names before it says how many more there are: it must not push the projects down. */
const PUERTOS = 2;

/** The strip drawn. No machine yet: its name and quiet bars, so it never says «no live ports» before it knows. */
export function MaquinaFranja({ machine, nowMs, failed = false }: { machine: Machine | undefined; nowMs: number; failed?: boolean }) {
  const w = words(HOME_PARTS);
  const titulo = <h2 id="la-mac-titulo">{w.machine}</h2>;
  const ver = (avisos: number) => (
    <Link to="/machine" className="in-enlace" data-control="ver-maquina">
      {avisos > 0 ? w.seeMachineWarnings(avisos) : w.seeMachine}
    </Link>
  );
  if (!machine)
    return (
      <section aria-labelledby="la-mac-titulo" aria-busy={!failed} className="tds-maq" data-maquina>
        <div className="tds-maq-h">
          {titulo}
          {failed && ver(0)}
        </div>
        {failed ? <p>{w.failed}</p> : <span className="cn-skel tds-maq-lee" aria-hidden />}
      </section>
    );
  const servers = liveServersOf(machine.items, nowMs);
  const mas = servers.slice(PUERTOS);
  // Each problem once: an orphan or stale row with no project is also a finding, and is not counted twice.
  const avisos = avisosMaquina(machine);
  const orden = [avisos.hallazgos > 0 && w.findings(avisos.hallazgos), avisos.orphan > 0 && w.orphan(avisos.orphan), avisos.stale > 0 && w.stale(avisos.stale)].filter(Boolean).join(" · ");
  const seen = machine.items.reduce((m, it) => (it.last_seen_at && it.last_seen_at > m ? it.last_seen_at : m), "");
  return (
    <section aria-labelledby="la-mac-titulo" className="tds-maq" data-maquina>
      <div className="tds-maq-h">
        {titulo}
        {ver(avisos.total)}
        {seen && <span>{w.seen(ago(seen, nowMs))}</span>}
      </div>
      <dl>
        <div data-fila="puertos">
          <dt>{w.ports}</dt>
          <dd>
            {servers.length === 0 ? (
              w.noPorts
            ) : (
              <ul>
                {servers.slice(0, PUERTOS).map((s) => (
                  <li key={`${s.owner}/${s.port}`}>
                    <span className="tds-maq-p">{s.port}</span> {s.owner} <span className="tds-maq-t">{s.up}</span>
                  </li>
                ))}
                {mas.length > 0 && <li title={mas.map((s) => `${s.port} ${s.owner}`).join(" · ")}>{w.morePorts(mas.length)}</li>}
              </ul>
            )}
          </dd>
        </div>
        {/* Its figures only once it holds something: a row of zeros says nothing. */}
        {maquinaEnUso(machine, servers.length) && (
          <div data-fila="bases">
            <dt>{w.bases}</dt>
            <dd>
              <span className="block">
                <Cifra value={machine.totals.databases} /> {w.databases}
              </span>
              <span className="block">
                <Cifra value={fmtKb(machine.totals.worktree_kb)} /> {w.inWorktrees}
              </span>
            </dd>
          </div>
        )}
        {orden && (
          <div data-fila="orden" title={avisos.primero?.detail}>
            <dt>{w.orden}</dt>
            <dd role="status">
              <Cambia clave={orden}>{orden}</Cambia>
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
}

export function LaMaquina({ nowMs }: { nowMs: number }) {
  const machine = useQuery({ queryKey: ["machine"], queryFn: api.machine, staleTime: 15_000 });
  return <MaquinaFranja machine={machine.data} nowMs={nowMs} failed={machine.isError} />;
}
