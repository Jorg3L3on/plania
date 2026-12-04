import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckIcon } from "lucide-react";
import { Link } from "react-router";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { motionTokens } from "@/components/arc/lib/motion-tokens";
import { GuiaWizard } from "@/components/home/guia-wizard";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { Modo } from "@/lib/inicio-secciones";
import { PASOS_ASISTENTE, PASOS_DE_ASISTENTE, falloWords, pasosDe, primeraEntregaWords, tarjetaDe, type GuiaRead } from "@/lib/primera-entrega";
import { cn } from "@/lib/utils";

// PLA-I2-16: the guide to a first delivery on Inicio, in the shape the page's mode asks for (lib/inicio-secciones.ts).
// bienvenida, no project yet: the guide leads the page. The headline, what the three steps are for, the three steps
// with the current one's sentence, «Empezar» that opens the wizard (guia-wizard.tsx), and the example for an owner with
// no repository at hand. arranque, a project whose first task is not sent: one line in the owner's light, «Continuar»
// opens the same wizard. Once the task goes out the guide leaves Inicio (the wizard says so in a toast). Each step comes
// from GET /api/guia and ticks itself; words and rules in lib/primera-entrega.ts.

export function GuiaPrimeraEntrega({ modo }: { modo: Modo }) {
  const client = useQueryClient();
  const guia = useQuery({ queryKey: ["guia"], queryFn: api.guia, refetchInterval: 15_000, retry: false });
  const [abierto, setAbierto] = useState(false);
  const reducido = useReducedMotion() ?? false;
  const ejemplo = useMutation({
    mutationFn: api.guiaEjemplo,
    onSuccess: () => Promise.all(["guia", "projects", "company"].map((k) => client.invalidateQueries({ queryKey: [k] }))),
  });

  const r: GuiaRead | undefined = guia.data;
  if (!r) return null;
  const pasos = pasosDe(r);
  const t = tarjetaDe(pasos);
  const w = primeraEntregaWords();
  // PLA-I2-10: the server words the failure in Spanish; the screen words it again in its own language.
  const fallo = r.fallo ? (falloWords(r.fallo.summary) ?? r.fallo) : null;
  const pausado = r.company_paused || r.project_paused;

  // Each form fades and folds as it leaves (200ms), so the page moves up into its place; the welcome hands over to
  // the line when the first project lands. The wizard stays mounted outside, so its close is never cut short.
  const sale = reducido
    ? { opacity: 0, transition: { duration: 0.1 } }
    : { opacity: 0, height: 0, transition: { duration: 0.2, ease: [...motionTokens.ease.standard] as [number, number, number, number] } };
  return (
    <>
      <AnimatePresence initial={false} mode="wait">
        {modo === "bienvenida" ? (
          <motion.section key="bienvenida" className="min-w-0" exit={sale} aria-labelledby="guia-titulo" data-guia="bienvenida" data-paso-actual={t.actual?.id ?? "listo"}>
            <div className="grid gap-8 rounded-2xl bg-card p-6 ring-1 ring-foreground/10 sm:p-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-center lg:gap-14 lg:p-12">
              <div className="grid min-w-0 content-start gap-5">
                <h1 id="guia-titulo" className="font-display text-[34px] leading-[0.95] font-black tracking-tight text-balance sm:text-[44px]">
                  {w.guia.titulo}
                </h1>
                <p className="max-w-[46ch] text-base text-pretty text-muted-foreground">{w.asistente.intro}</p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-3 pt-1">
                  <Button size="lg" className="transition-[background-color,scale,translate] active:scale-[0.97] motion-reduce:transition-none max-sm:w-full" onClick={() => setAbierto(true)} data-control="guia-empezar">
                    {t.hechos === 0 ? w.tarjeta.empezar : w.tarjeta.continuar}
                  </Button>
                  <p className="text-sm text-muted-foreground">
                    {w.asistente.ejemploO}{" "}
                    <button
                      type="button"
                      className="rounded-sm font-medium text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                      disabled={ejemplo.isPending}
                      onClick={() => ejemplo.mutate()}
                      data-control="guia-ejemplo-inicio"
                    >
                      {w.guia.ejemplo}
                    </button>
                  </p>
                </div>
                <p className="text-xs text-muted-foreground">
                  <Link to="/ceo?hoja=pausar" className="underline underline-offset-2 [@media(hover:hover)_and_(pointer:fine)]:hover:text-foreground">
                    {w.guia.pausa}
                  </Link>
                </p>
              </div>

              {/* The three steps, joined by one hairline: done (a tick), now (the step's sentence under it), later. */}
              <ol className="relative grid gap-6" aria-label={w.asistente.titulo}>
                <span aria-hidden className="absolute top-4 bottom-4 left-4 w-px -translate-x-1/2 bg-border" />
                {PASOS_ASISTENTE.map((id, i) => {
                  const paso = pasos.find((p) => p.id === PASOS_DE_ASISTENTE[id][0])!;
                  const hecho = t.segmentos[i]!.hecho;
                  const ahora = t.n === i + 1;
                  return (
                    <li key={id} className="relative grid grid-cols-[2rem_minmax(0,1fr)] gap-4" aria-current={ahora ? "step" : undefined} data-paso-bienvenida={id}>
                      <span
                        className={cn(
                          "grid size-8 place-items-center rounded-full text-sm font-semibold ring-4 ring-card",
                          ahora ? "bg-primary text-primary-foreground" : hecho ? "bg-status-done/15 text-ink-done" : "bg-muted text-muted-foreground",
                        )}
                      >
                        {hecho ? <CheckIcon className="size-4" aria-hidden /> : i + 1}
                      </span>
                      <div className="grid min-w-0 gap-1 pt-1">
                        <p className={cn("font-display text-lg leading-tight font-bold tracking-tight", !ahora && "text-muted-foreground")}>{paso.titulo}</p>
                        {ahora ? <p className="text-sm text-pretty text-muted-foreground">{paso.texto}</p> : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          </motion.section>
        ) : modo === "arranque" && r.proyecto ? (
          <motion.div key="linea" className="min-w-0" exit={sale} data-guia="linea" data-paso-actual={t.actual?.id ?? "listo"}>
            {/* The owner's light: this line waits on the owner (DESIGN.md), and nothing else on it is orange. */}
            <div className="flex items-center gap-3 rounded-xl border border-status-owner/30 bg-status-owner/5 py-2.5 pr-2.5 pl-4" role="status">
              <span aria-hidden className="size-2 shrink-0 rounded-full bg-status-owner" />
              <p className="min-w-0 flex-1 text-sm">{pausado && !r.iniciado ? w.tarjeta.lineaPausado(r.proyecto.title) : w.tarjeta.lineaSinTarea(r.proyecto.title)}</p>
              <Button size="sm" className="shrink-0 transition-[background-color,scale,translate] active:scale-[0.97] motion-reduce:transition-none" onClick={() => setAbierto(true)} data-control="guia-continuar-linea">
                {w.tarjeta.continuar}
              </Button>
            </div>
            {fallo ? (
              <div className="mt-2 grid gap-1 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm" data-guia-fallo>
                <p className="font-medium">{w.guia.falloTitulo}</p>
                <p>{fallo.por}.</p>
                <p className="text-muted-foreground">{fallo.arregla}</p>
              </div>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>
      <GuiaWizard r={r} open={abierto} onOpenChange={setAbierto} />
    </>
  );
}
