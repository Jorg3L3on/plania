// Inicio's La máquina, in the night look: labelled rows on the page's right. Styles: barra-inicio.css (in-).
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { motionTokens } from "@/components/arc/lib/motion-tokens";
import type { LiveServer } from "@/lib/home";
import { avisosMaquina } from "@/lib/avisos-maquina";
import { ago } from "@/lib/time";
import type { Machine } from "@/lib/types";
import { words } from "@/lib/i18n";
import { HOME_PARTS } from "@/lib/home-pieces-words";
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

// La máquina (board Inicio): what this machine runs, as labelled rows. The live ports (with their project and how long
// they have been up), the databases and the worktrees on disk, and what the last Orden review found; the way in at the
// foot carries the count of warnings. A row with nothing to say is left out.
// PLA-I124-1 (canvas «Inicio, mejor»): no box. At rest it is its name and the way in with the count of warnings; the
// rows open while it is pointed at or holds the keyboard's focus (the way in takes it), and stay open where there is
// no hover. The ports are a list, one per line.
export function LaMaquina({ machine, servers, cifras, nowMs }: { machine: Machine | undefined; servers: LiveServer[]; cifras: boolean; nowMs: number }) {
  const w = words(HOME_PARTS);
  const t = machine?.totals;
  // Each problem once: an orphan or stale row with no project is also a finding, and is not counted twice.
  const avisos = machine && t ? avisosMaquina(machine) : null;
  const warn = avisos?.total ?? 0;
  const seen = machine?.items.reduce((m, it) => (it.last_seen_at && it.last_seen_at > m ? it.last_seen_at : m), "") ?? "";
  const orden = avisos
    ? [avisos.hallazgos > 0 && w.findings(avisos.hallazgos), avisos.orphan > 0 && w.orphan(avisos.orphan), avisos.stale > 0 && w.stale(avisos.stale)].filter(Boolean).join(" · ")
    : "";
  return (
    <section id="la-mac" aria-labelledby="la-mac-titulo" className="in-maquina in-abre" data-maquina>
      <h2 id="la-mac-titulo" className="in-kicker">{w.machine}</h2>
      <Link to="/machine" className="in-enlace">
        {warn > 0 ? w.seeMachineWarnings(warn) : w.seeMachine}
      </Link>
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
    </section>
  );
}
