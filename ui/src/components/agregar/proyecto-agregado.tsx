import { useQuery } from "@tanstack/react-query";
import { CheckIcon } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { Link } from "react-router";
import { motionTokens } from "@/components/arc/lib/motion-tokens";
import { Aviso } from "@/components/home/aviso";
import { irHref } from "@/components/listo";
import { opcionalesDe, porHacer } from "@/lib/ajustes-opcionales";
import { api } from "@/lib/api";
import { hueOf, seatName } from "@/lib/corriente";
import { HOJAS_WORDS } from "@/lib/hojas-words";
import { words } from "@/lib/i18n";
import { listoGrupos, listoIrA, listoSeccionWords } from "@/lib/listo";
import { primeraEntregaWords } from "@/lib/primera-entrega";
import { cn } from "@/lib/utils";

// A project just added, the same in the two wizards that add one (components/home/guia-wizard.tsx, agregar-wizard.tsx).

/**
 * The project as a card with its team, then what stops it, if anything; the two centred together in the step. Only what
 * stops the team shows here, each with its sentence (the problem and its fix) and a link to where it is fixed. The
 * optional settings are the project's, not the wizard's: one line names how many, and they wait in the project's
 * Ajustes (lib/ajustes-opcionales.ts), with a count on its door.
 */
export function ProyectoAgregado({ slug, title, activo, clave }: { slug: string; title: string; activo: boolean; clave?: string }) {
  const w = primeraEntregaWords();
  const lw = listoSeccionWords();
  const listo = useQuery({ queryKey: ["readiness", slug], queryFn: () => api.readiness(slug) });
  const pendientes = listo.data ? (listoGrupos(listo.data.items).find((g) => g.key === "falta")?.lineas ?? []).filter((l) => l.para) : [];
  const opcionales = listo.data ? porHacer(opcionalesDe(listo.data.items)) : 0;
  return (
    <div className="my-auto grid gap-3" data-agregado>
      <Tarjeta slug={slug} title={title} activo={activo} clave={clave} />
      {pendientes.length > 0 ? (
        <Aviso tono="owner" titulo={w.asistente.pendientes(pendientes.length)} data-pendientes={pendientes.length}>
          <p>{w.asistente.pendientesResumen}</p>
          <ul className="mt-2 grid divide-y divide-border/70 border-t border-border/70" data-filas>
            {pendientes.map((l) => {
              const ir = listoIrA(l.id);
              return (
                <li key={l.key} className="grid gap-1 py-3 last:pb-0" data-pendiente={l.id}>
                  <p className="font-medium text-foreground">{l.titulo}</p>
                  <p>{l.texto}</p>
                  {ir ? (
                    <Link to={irHref(slug, ir)} className="justify-self-start rounded-sm font-medium text-foreground underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring" data-control={`ir-${l.id}`}>
                      {w.asistente.irA(lw.lugar[ir.tab])} ›
                    </Link>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Aviso>
      ) : null}
      {opcionales > 0 ? (
        <p className="text-sm text-pretty text-muted-foreground" data-opcionales={opcionales}>
          {w.asistente.opcionalesLuego(opcionales)}
        </p>
      ) : null}
      {listo.isError ? <p className="text-sm text-muted-foreground">{words(HOJAS_WORDS).readinessFailed}</p> : null}
    </div>
  );
}

type Seat = { agent: string; role: string; state: string; next_start?: { text: string } | null };

/** The project's seats and their state, from the same company read the rest of the screen uses. */
export function useSeats(slug: string | null | undefined): Seat[] {
  const company = useQuery({ queryKey: ["company"], queryFn: api.company, staleTime: 5_000, refetchInterval: 8_000, enabled: !!slug });
  return (company.data?.projects.find((x) => x.slug === slug)?.team ?? []) as Seat[];
}

/**
 * The project arrives as a card: its letter on its own hue (the one place a project's colour shows), «Agregado» ticking
 * in, and its team as windows, dark until it is started. clave is the key its steps carry, where the screen knows it.
 */
function Tarjeta({ slug, title, activo, clave }: { slug: string; title: string; activo: boolean; clave?: string }) {
  const w = primeraEntregaWords().asistente;
  const reducido = useReducedMotion() ?? false;
  const seats = useSeats(slug);
  const nombre = title || slug;
  return (
    <motion.div
      className="grid gap-1 rounded-xl border bg-card p-4"
      initial={reducido ? false : { opacity: 0, y: 8, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.35, ease: [...motionTokens.ease.enter] }}
      data-proyecto-agregado={slug}
    >
      <div className="flex items-center gap-3">
        <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-lg font-display text-lg font-black text-black/80" style={{ background: hueOf(slug) }}>
          {nombre.trim().charAt(0).toUpperCase()}
        </span>
        <p className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className="truncate font-display text-lg font-bold tracking-tight">{nombre}</span>
          {clave ? <span className="shrink-0 font-mono text-xs text-muted-foreground" title={words(HOJAS_WORDS).key}>{clave}</span> : null}
        </p>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-status-done/10 px-2.5 py-1 text-xs font-medium text-ink-done ring-1 ring-status-done/30">
          <motion.span initial={reducido ? false : { scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={{ duration: 0.4, delay: reducido ? 0 : 0.2, ease: [...motionTokens.ease.enter] }} className="grid">
            <CheckIcon className="size-3.5" aria-hidden />
          </motion.span>
          {w.agregadoMarca}
        </span>
      </div>
      <Equipo seats={seats} activo={activo} />
    </motion.div>
  );
}

/**
 * The project's team: its seats as a row of windows (DESIGN.md, the city). Dark while the project is paused; once
 * it runs they light one after another, each in its seat's real state (ready, working, waiting on the owner). The
 * stagger plays only on the change, so an already running team opens lit.
 */
export function Equipo({ seats, activo, enviada = false }: { seats: Seat[]; activo: boolean; enviada?: boolean }) {
  const w = primeraEntregaWords().asistente;
  if (seats.length === 0) return null;
  return (
    <div className="grid gap-2 pt-3" data-equipo={activo ? "despierto" : "dormido"}>
      <p className="text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{w.equipo}</span> · {enviada ? w.equipoVivo : activo ? w.equipoDespierto : w.equipoDuerme}
      </p>
      <ul className="flex flex-wrap gap-1.5">
        {seats.map((m, i) => {
          const estado = !activo || m.state === "paused" ? "paused" : m.state;
          return (
            <li
              key={m.agent}
              className={cn(
                "inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-[color,border-color] duration-500 motion-reduce:transition-none",
                estado === "paused" ? "border-border text-muted-foreground" : "border-foreground/15 text-foreground",
              )}
              style={{ transitionDelay: activo ? `${i * 90}ms` : "0ms" }}
              data-seat={m.role}
              data-seat-estado={estado}
            >
              <span
                aria-hidden
                className={cn(
                  "size-2.5 rounded-[3px] transition-[background-color,box-shadow] duration-500 motion-reduce:transition-none",
                  estado === "paused" && "bg-muted-foreground/25",
                  estado === "idle" && "bg-status-done shadow-[0_0_8px_color-mix(in_oklab,var(--status-done)_55%,transparent)]",
                  estado === "running" && "bg-status-now shadow-[0_0_9px_color-mix(in_oklab,var(--status-now)_65%,transparent)]",
                  estado === "waiting_owner" && "bg-status-owner shadow-[0_0_8px_color-mix(in_oklab,var(--status-owner)_55%,transparent)]",
                )}
                style={{ transitionDelay: activo ? `${i * 90}ms` : "0ms" }}
              />
              <span className="font-medium">{seatName(m.role)}</span>
              <span className="sr-only">: {w.seatEstado[estado] ?? estado}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
