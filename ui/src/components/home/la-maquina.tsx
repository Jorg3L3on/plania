// La máquina, beside Proyectos' headline (canvas «Inicio, mejor», PLA-I124-1): no box. At rest it is its name and the way in
// with the count of warnings; the live ports, the databases and the worktrees on disk, and what the last Orden review
// found open over the page while it is pointed at or holds the keyboard's focus, so the table under it never moves. On a
// phone it comes after the projects, with its rows in sight. Styles: barra-inicio.css (in-) and todos.css (tds-maq).
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { motionTokens } from "@/components/arc/lib/motion-tokens";
import { api } from "@/lib/api";
import { avisosMaquina } from "@/lib/avisos-maquina";
import { HOME_PARTS } from "@/lib/home-pieces-words";
import { words } from "@/lib/i18n";
import { puertosVivos } from "@/lib/puertos-vivos";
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

/** Presentational (test/inicio-secciones.test.ts renders it). Before the machine is read it claims nothing: its name and the
 *  way in; when it could not be read it says so. */
export function MaquinaCallada({ machine, nowMs, failed = false }: { machine: Machine | undefined; nowMs: number; failed?: boolean }) {
  const w = words(HOME_PARTS);
  const t = machine?.totals;
  const servers = puertosVivos(machine?.items ?? [], nowMs);
  // A row of zeros says nothing.
  const cifras = !!t && (t.databases > 0 || t.worktree_kb > 0);
  // Each problem once: an orphan or stale row with no project is also a finding, and is not counted twice.
  const avisos = machine && t ? avisosMaquina(machine) : null;
  const warn = avisos?.total ?? 0;
  const seen = machine?.items.reduce((m, it) => (it.last_seen_at && it.last_seen_at > m ? it.last_seen_at : m), "") ?? "";
  const orden = avisos
    ? [avisos.hallazgos > 0 && w.findings(avisos.hallazgos), avisos.orphan > 0 && w.orphan(avisos.orphan), avisos.stale > 0 && w.stale(avisos.stale)].filter(Boolean).join(" · ")
    : "";
  return (
    <section id="la-mac" aria-labelledby="la-mac-titulo" className="tds-maq in-maquina in-abre" data-maquina>
      <h2 id="la-mac-titulo" className="in-kicker">{w.machine}</h2>
      <Link to="/machine" className="in-enlace">
        {warn > 0 ? w.seeMachineWarnings(warn) : w.seeMachine}
      </Link>
      {failed && !machine && (
        <p className="in-visto" role="alert">
          {w.failed}
        </p>
      )}
      {machine && (
        <div className="in-mas">
          <dl className="in-filas">
            <div className="in-fila" data-fila="puertos">
              <dt>{w.ports}</dt>
              <dd>
                {servers.length === 0 ? (
                  w.noPorts
                ) : (
                  <ul className="in-puertos">
                    {servers.map((s) => (
                      <li key={`${s.owner}/${s.port}`}>
                        <span>{s.port}</span>
                        <span>{s.owner}</span>
                        <span>{s.up}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </div>
            {cifras && t ? (
              <div className="in-fila" data-fila="bases">
                <dt>{w.bases}</dt>
                <dd>
                  <Cifra value={t.databases} /> {w.databases} · <Cifra value={fmtKb(t.worktree_kb)} /> {w.inWorktrees}
                </dd>
              </div>
            ) : null}
            {orden ? (
              <div className="in-fila" data-fila="orden" role="status" title={avisos?.primero?.detail} data-aviso-maquina>
                <dt>{w.orden}</dt>
                <dd>
                  <Cambia clave={orden}>{orden}</Cambia>
                </dd>
              </div>
            ) : null}
          </dl>
          {seen && <p className="in-visto">{w.seen(ago(seen, nowMs))}</p>}
        </div>
      )}
    </section>
  );
}

export function LaMaquina({ nowMs }: { nowMs: number }) {
  const machine = useQuery({ queryKey: ["machine"], queryFn: api.machine, staleTime: 15_000 });
  return <MaquinaCallada machine={machine.data} nowMs={nowMs} failed={machine.isError} />;
}
