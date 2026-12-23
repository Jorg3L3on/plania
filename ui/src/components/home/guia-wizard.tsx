import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, Loader2Icon, MinusIcon, RefreshCwIcon, XIcon } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";
import { motionTokens } from "@/components/arc/lib/motion-tokens";
import { AvisoGithub, AvisoRechazo, CampoCodigo, CampoNombre, CampoUbicacion } from "@/components/agregar/campos";
import { Equipo, ProyectoAgregado, useSeats } from "@/components/agregar/proyecto-agregado";
import { useAgregarProyecto } from "@/components/agregar/use-agregar-proyecto";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Wizard, WizardTitulo, swap, type WizardAccion } from "@/components/wizard";
import { Fix } from "@/pages/falta";
import { Aviso } from "@/components/home/aviso";
import { FALTA, MACHINE_ITEMS, MACHINE_ITEMS_BY_NEED, REQUIRED, type MachineCheckReading } from "@/lib/falta";
import { localTime } from "@/lib/time";
import { api } from "@/lib/api";
import { words } from "@/lib/i18n";
import { agregarWords } from "@/lib/nuevo-proyecto";
import { PASOS_ASISTENTE, aReanudar, alcanzable, asistenteHecho, pasoInicial, pasosDe, pedidoSugerido, primeraEntregaWords, puedeEnviar, puedeSeguir, requisitosFase, type GuiaRead, type PasoAsistente, type RequisitosFase } from "@/lib/primera-entrega";
import { cn } from "@/lib/utils";

// PLA-181: the first-delivery wizard, the guide's first four steps in three (requisitos, proyecto, iniciar: start the project and
// send its first task), drawn by the app's one step-by-step dialog (components/wizard.tsx): its steps open once the
// required ones before them are done, and a stray click outside never closes it (Escape and the close button still do).
// Steps 5 and 6 wait for the team and stay on the card (guia-primera-entrega.tsx). It never opens on its own.

/** A sub-step's marker inside a step, the same as the welcome's list: a tick when done, the number otherwise. */
function Marca({ n, estado }: { n: number; estado: "hecho" | "ahora" | "luego" }) {
  return (
    <span
      className={cn(
        "grid size-8 place-items-center rounded-full text-sm font-semibold transition-colors duration-300 motion-reduce:transition-none",
        estado === "ahora" ? "bg-primary text-primary-foreground" : estado === "hecho" ? "bg-status-done/15 text-ink-done" : "bg-muted text-muted-foreground",
      )}
      aria-hidden
    >
      {estado === "hecho" ? <CheckIcon className="size-4" /> : n}
    </span>
  );
}

/**
 * Step 1: the environment requirements. The check is the step's next action, so it is the foot's main button
 * («Revisar», with «Omitir» beside it: it is optional); the wizard holds its state (requisitosFase). Before it runs the
 * step names what it looks at. While it runs only its line shows. After it, each thing missing is its own card (what is
 * wrong and the fix); an optional one only says what is lost without it, in a tooltip on its mark on the board, and
 * what is ready folds into one line; «Reintentar» checks again.
 */
function PasoRequisitos({ fase, lectura, onReintentar }: { fase: RequisitosFase; lectura: MachineCheckReading | undefined; onReintentar: () => void }) {
  const w = primeraEntregaWords().asistente;
  const fw = words(FALTA);
  const corriendo = fase === "revisando" || fase === "revisando_otra_vez";
  // A reading shows on the board only once it is the answer to this opening's press (not while a new check runs).
  const leida = !corriendo && fase !== "sin_revisar" && fase !== "error" ? lectura : undefined;
  const reintentar = (
    <Button type="button" variant="outline" size="sm" className="transition-transform active:scale-[0.97] motion-reduce:transition-none" onClick={onReintentar} data-control="guia-reintentar" data-fase={fase}>
      <RefreshCwIcon className="size-4" aria-hidden />
      {w.reintentar}
    </Button>
  );
  const falta = leida?.items.filter((i) => i.state === "missing") ?? [];
  return (
    <div className="grid gap-3" data-requisitos data-fase={fase}>
      {fase === "error" ? <Aviso tono="bad" titulo={w.revisarFallo} accion={reintentar} className="gw-aparece" data-revisar-fallo /> : null}
      <Tablero fase={fase} lectura={leida} />
      {/* While it runs, how long it takes: the Claude test is the slow part. */}
      {corriendo ? (
        <p className="flex items-center gap-2 px-1 text-sm text-muted-foreground gw-aparece" data-revisando>
          <Loader2Icon className="size-4 shrink-0 animate-spin" aria-hidden />
          {fase === "revisando" ? w.revisandoPrimera : w.revisandoOtraVez}
        </p>
      ) : null}
      {leida ? (
        // What the reading means and what comes next, then each missing item's fix: the reading lands row by row.
        <div className="grid gap-2.5 gw-lectura">
          <p className={cn("flex items-start gap-2 text-sm", falta.length === 0 ? "text-foreground" : "text-muted-foreground")} data-siguiente={falta.length === 0 ? "proyecto" : "arreglar"}>
            {falta.length === 0 ? <CheckIcon className="mt-0.5 size-4 shrink-0 text-ink-done" aria-hidden /> : null}
            {falta.length === 0 ? w.maquinaLista : w.maquinaFalta}
          </p>
          {falta.map((i) => (
            <Aviso key={i.id} tono="bad" titulo={i.name} data-requisito={i.id}>
              <p>{i.sentence}</p>
              {i.fix ? <Fix fix={i.fix} /> : null}
            </Aviso>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {reintentar}
            <span className="text-xs text-muted-foreground">{fw.checkedAt(localTime(leida.checked_at))}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Step 1's board: the ten requirements as rows that stay put from the first look to the answer. Before the check a quiet
 * dot (optional ones say so); while it runs every dot breathes (they are checked together, so none is shown ahead of
 * the others); when the reading lands each row turns into its answer, one after another (45ms apart, about half a
 * second in all: the answer is already here, the stagger only lets the eye follow it). The count, in the display
 * face, says where it stands.
 */
function Tablero({ fase, lectura }: { fase: RequisitosFase; lectura: MachineCheckReading | undefined }) {
  const w = primeraEntregaWords().asistente;
  const fw = words(FALTA);
  const reducido = useReducedMotion() ?? false;
  const corriendo = fase === "revisando" || fase === "revisando_otra_vez";
  const porId = new Map(lectura?.items.map((i) => [i.id, i]) ?? []);
  const listas = lectura?.items.filter((i) => i.state === "ready").length ?? 0;
  const total = lectura?.items.length ?? MACHINE_ITEMS.length;
  const cuenta = corriendo ? w.revisandoCuenta : w.porRevisar(MACHINE_ITEMS.length);
  return (
    <section className="rounded-xl border bg-muted/20" aria-labelledby="guia-tablero" data-tablero={lectura ? "leido" : corriendo ? "revisando" : "sin_revisar"}>
      <div className="flex items-baseline justify-between gap-3 border-b px-4 py-2.5">
        <h3 id="guia-tablero" className="text-sm font-semibold">
          {w.tablero}
        </h3>
        <p className="text-sm text-muted-foreground" role="status" aria-live="polite" aria-label={lectura ? w.listas(listas, total) : undefined} data-cuenta>
          {lectura ? (
            <>
              <span className={cn("font-display text-base font-black tabular-nums", listas === total ? "text-ink-done" : "text-foreground")}>{listas}</span> {w.listasResto(total)}
            </>
          ) : (
            cuenta
          )}
        </p>
      </div>
      <ul className="grid gap-x-6 px-4 py-2 sm:grid-cols-2">
        {MACHINE_ITEMS_BY_NEED.map((id, n) => {
          const item = porId.get(id);
          const estado = item?.state ?? (corriendo ? "revisando" : "sin_revisar");
          // An optional item that is not there says what is lost without it in a tooltip on its mark, nothing more.
          const pista = estado === "optional" ? fw.optionalHint[id] : undefined;
          const marca = (icono: ReactNode) =>
            pista ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button type="button" className="grid size-5 shrink-0 cursor-help place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={pista} data-pista={id}>
                    {icono}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={6} className="dark text-pretty">
                  {pista}
                </TooltipContent>
              </Tooltip>
            ) : (
              <span className="grid size-5 shrink-0 place-items-center" aria-hidden>
                {icono}
              </span>
            );
          return (
            <li key={id} className="flex min-h-9 items-center gap-2.5 border-b border-border/50 py-1.5 text-sm last:border-b-0 sm:[&:nth-last-child(2):nth-child(odd)]:border-b-0" data-requisito-fila={id} data-estado={estado}>
              {marca(
                <AnimatePresence initial={false} mode="popLayout">
                  <motion.span
                    key={estado}
                    className="grid place-items-center"
                    initial={reducido ? { opacity: 0 } : { opacity: 0, scale: 0.4 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, transition: { duration: 0.1 } }}
                    transition={{ duration: 0.3, delay: item && !reducido ? n * 0.045 : 0, ease: [...motionTokens.ease.enter] }}
                  >
                    {estado === "ready" ? (
                      <span className="grid size-5 place-items-center rounded-full bg-status-done/15 text-ink-done">
                        <CheckIcon className="size-3.5" />
                      </span>
                    ) : estado === "missing" ? (
                      <span className="grid size-5 place-items-center rounded-full bg-destructive/15 text-destructive">
                        <XIcon className="size-3.5" />
                      </span>
                    ) : estado === "optional" ? (
                      <span className="grid size-5 place-items-center rounded-full bg-muted text-muted-foreground">
                        <MinusIcon className="size-3.5" />
                      </span>
                    ) : (
                      <span className={cn("size-2 rounded-full bg-muted-foreground/40", estado === "revisando" && "animate-pulse bg-muted-foreground/70 motion-reduce:animate-none")} />
                    )}
                  </motion.span>
                </AnimatePresence>,
              )}
              <span className={cn("min-w-0 flex-1 truncate", estado === "missing" ? "font-medium text-foreground" : estado === "ready" ? "text-foreground" : "text-muted-foreground")}>{fw.names[id]}</span>
              <span className={cn("shrink-0 text-xs", estado === "missing" ? "font-medium text-destructive" : estado === "ready" ? "text-ink-done" : "text-muted-foreground")}>
                {item ? fw.states[item.state] : !REQUIRED[id] ? w.opcionalMarca : null}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Step 2: «Agregar un proyecto» in one step, its three parts each ticking as it is filled, the next one lit. The fields
 * and their state are the same as in the wizard «Agregar un proyecto» (components/agregar); the example is this one's.
 */
function PasoProyecto({ r, a, onEjemplo, ejemploBusy }: { r: GuiaRead; a: ReturnType<typeof useAgregarProyecto>; onEjemplo: () => void; ejemploBusy: boolean }) {
  const w = primeraEntregaWords();
  const slug = a.make.data?.slug ?? r.proyecto?.slug ?? null;
  if (slug) return <ProyectoAgregado slug={slug} title={r.proyecto?.title ?? a.name.trim()} activo={!r.company_paused && !r.project_paused} />;
  const sinCodigo = a.codigo === "ninguno";
  const nombreListo = !!a.name.trim() && !(a.pideMeta && !a.goal.trim());
  const estados = {
    donde: a.codigo ? "hecho" : "ahora",
    ubicacion: !a.codigo ? "luego" : a.code ? "hecho" : "ahora",
    nombre: nombreListo && (sinCodigo || a.code) ? "hecho" : a.codigo && (sinCodigo || a.code) ? "ahora" : "luego",
  } as const;
  const parte = (n: number, estado: "hecho" | "ahora" | "luego", titulo: string, cuerpo: React.ReactNode, key: string) => (
    <li key={key} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-3" aria-current={estado === "ahora" ? "step" : undefined} data-parte={key} data-parte-estado={estado}>
      <Marca n={n} estado={estado} />
      <div className="grid min-w-0 gap-2">
        <p className={cn("flex min-h-8 items-center font-display font-bold tracking-tight transition-colors duration-300", estado === "luego" && "text-muted-foreground")}>{titulo}</p>
        {cuerpo}
      </div>
    </li>
  );
  return (
    <form
      id="guia-agregar"
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        a.send(a.sinRama);
      }}
    >
      <ol className="grid gap-4">
        {parte(1, estados.donde, w.asistente.partes.donde, <CampoCodigo a={a} />, "donde")}

        {sinCodigo
          ? null
          : parte(
              2,
              estados.ubicacion,
              a.codigo ? w.asistente.partes.ubicacion[a.codigo]! : w.asistente.partes.ubicacionTitulo,
              a.codigo ? <CampoUbicacion a={a} /> : <p className="-mt-1 text-sm text-muted-foreground">{w.asistente.ubicacionAntes}</p>,
              "ubicacion",
            )}

        {parte(
          sinCodigo ? 2 : 3,
          estados.nombre,
          w.asistente.partes.nombre,
          a.codigo ? <CampoNombre a={a} /> : <p className="-mt-1 text-sm text-muted-foreground">{w.asistente.nombreAntes}</p>,
          "nombre",
        )}
      </ol>

      <AvisoGithub a={a} />
      <AvisoRechazo a={a} />

      <p className="text-xs text-muted-foreground">
        {w.asistente.ejemploO}{" "}
        <button type="button" className="rounded-sm underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)_and_(pointer:fine)]:hover:text-foreground" disabled={ejemploBusy} onClick={onEjemplo} data-control="guia-ejemplo">
          {w.guia.ejemplo}
        </button>
      </p>
    </form>
  );
}

/**
 * What comes after the task: four beats, the owner's marked «Tú». en is the beat happening now: 0 while the task is
 * being written, 1 once it is sent, -1 while the project is still paused (starting it comes first). On the send the first beat ticks, the line to the next one fills, and the PO's beat
 * takes the current mark: the step's one authored moment.
 */
function LoQueSigue({ en }: { en: -1 | 0 | 1 }) {
  const w = primeraEntregaWords().asistente.sigue;
  const reducido = useReducedMotion() ?? false;
  return (
    <section className="grid gap-3 rounded-xl border bg-muted/30 p-4" aria-labelledby="guia-sigue" data-sigue={en}>
      <h3 id="guia-sigue" className="text-sm font-semibold">
        {w.titulo}
      </h3>
      <ol className="grid gap-3 sm:grid-cols-4 sm:gap-2">
        {w.pasos.map((p, i) => {
          const hecho = i < en;
          const ahora = i === en;
          return (
            <li key={p.titulo} className="relative grid content-start grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2.5 gap-y-0.5 sm:grid-cols-1 sm:gap-y-2" aria-current={ahora ? "step" : undefined} data-beat={hecho ? "hecho" : ahora ? "ahora" : "luego"}>
              <div className="relative flex items-center sm:h-5">
                <span
                  className={cn(
                    "relative z-[1] grid size-5 shrink-0 place-items-center rounded-full transition-colors duration-300",
                    hecho ? "bg-status-done/15 text-ink-done" : ahora ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                  )}
                  aria-hidden
                >
                  {hecho ? (
                    <motion.span initial={reducido ? false : { scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.35, ease: [...motionTokens.ease.enter] }}>
                      <CheckIcon className="size-3" />
                    </motion.span>
                  ) : (
                    <span className="text-[10px] font-semibold">{i + 1}</span>
                  )}
                  {ahora && en > 0 && !reducido ? <span className="absolute inset-0 animate-ping rounded-full bg-primary/40 [animation-iteration-count:2]" /> : null}
                </span>
                {/* The line to the next beat (wide screens): full once the beat is done, filling as it happens. */}
                {i < w.pasos.length - 1 ? (
                  <span className="ml-2 hidden h-px flex-1 overflow-hidden bg-border sm:block">
                    <motion.span
                      className="block h-full origin-left bg-status-done"
                      initial={false}
                      animate={{ scaleX: hecho ? 1 : 0 }}
                      transition={{ duration: reducido ? 0 : 0.5, ease: [...motionTokens.ease.enter], delay: reducido ? 0 : 0.15 }}
                    />
                  </span>
                ) : null}
              </div>
              <div className="grid min-w-0 gap-0.5 sm:pr-2">
                <p className={cn("text-sm leading-snug font-medium", !ahora && !hecho && "text-muted-foreground", hecho && "text-muted-foreground line-through decoration-muted-foreground/40")}>
                  {p.titulo}
                  {p.tuyo ? <span className="ml-1.5 rounded-full bg-foreground/8 px-1.5 py-px align-[1px] text-[10px] font-semibold tracking-wide text-foreground/80 uppercase no-underline">{w.tu}</span> : null}
                </p>
                <p className="text-xs text-pretty text-muted-foreground">{p.texto}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/**
 * Step 3, in two parts shown as the current and the next: 1, the project's state (a badge, En pausa or Activo, the
 * team as windows that light when it starts, and while it is paused one line on what starting does); 2, the first
 * task, faint until the project runs, then the box. Under both, what comes after the task. Starting and sending are
 * the foot's main button. Both follow the real state from GET /api/guia, refreshed before the press settles, so a
 * failed start never reads as Activo. Once the task is sent the step stays open on «Tu tarea va en camino»: the PO's
 * real state and the beats ahead, until the owner closes it.
 */
function PasoIniciar(props: { r: GuiaRead; pedido: string; setPedido: (v: string) => void; meta: string; setMeta: (v: string) => void; busy: boolean }) {
  const { r, pedido, setPedido, meta, setMeta, busy } = props;
  const w = primeraEntregaWords().asistente;
  const reducido = useReducedMotion() ?? false;
  const s = swap(reducido);
  const tarea = useRef<HTMLTextAreaElement>(null);
  const p = r.proyecto;
  const activo = !r.company_paused && !r.project_paused;
  // The team's seats and their state, from the same read the rest of the screen uses (refreshed with the guide).
  const seats = useSeats(p?.slug);
  const po = seats.find((m) => m.role === "product-owner");
  // Once the start lands, focus moves on to the task, the step's next action. It waits for the box to be enabled (busy
  // ends after the guide's refresh), and only after a start seen here.
  const estabaPausado = useRef(!activo);
  useEffect(() => {
    if (!activo) estabaPausado.current = true;
    else if (estabaPausado.current && !busy && tarea.current) {
      estabaPausado.current = false;
      tarea.current.focus({ preventScroll: true });
    }
  }, [activo, busy]);
  if (!p) return null;
  const transicion = { duration: reducido ? 0 : 0.3, ease: "easeInOut" } as const;

  if (r.pedido) {
    return (
      <motion.div className="grid gap-5" initial={reducido ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: [...motionTokens.ease.enter] }} data-enviada>
        <div className="grid gap-1.5">
          <p className="font-display text-2xl font-black tracking-tight text-balance">{w.enviada}</p>
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status" aria-live="polite" data-po={po?.state ?? "desconocido"}>
            <span aria-hidden className={cn("size-2 shrink-0 rounded-full", po?.state === "running" ? "animate-pulse bg-status-now" : "bg-status-done")} />
            {po?.state === "running" ? w.poTrabaja : (po?.next_start?.text ?? w.poEspera)}
          </p>
        </div>
        <Equipo seats={seats} activo={activo} enviada />
        <LoQueSigue en={1} />
        <p className="text-sm text-muted-foreground">{w.cierre}</p>
      </motion.div>
    );
  }

  return (
    <div className="grid gap-5">
      <ol className="grid gap-5">
        <li className="grid grid-cols-[2rem_minmax(0,1fr)] gap-3" aria-current={activo ? undefined : "step"} data-iniciar={activo ? "activo" : "pausado"}>
          <Marca n={1} estado={activo ? "hecho" : "ahora"} />
          <div className="grid min-w-0">
            <div className="flex min-h-8 items-center justify-between gap-3">
              <p className="font-display font-bold tracking-tight">{w.iniciarTitulo}</p>
              <span
                className={cn(
                  "inline-flex shrink-0 items-center gap-2 rounded-full px-2.5 py-1 text-xs font-medium ring-1 transition-colors duration-300 ease-in-out motion-reduce:transition-none",
                  activo ? "bg-status-done/10 text-ink-done ring-status-done/30" : "bg-status-owner/10 text-ink-owner ring-status-owner/30",
                )}
                role="status"
                aria-live="polite"
                data-estado-proyecto={activo ? "activo" : "pausado"}
              >
                <span className="relative grid size-2 place-items-center" aria-hidden>
                  <span className={cn("size-2 rounded-full transition-colors duration-300 ease-in-out motion-reduce:transition-none", activo ? "bg-status-done" : "bg-status-owner")} />
                  {/* The moment it starts: one ring leaves the dot, once. Never on opening an already active project. */}
                  <AnimatePresence initial={false}>
                    {activo && !reducido ? (
                      <motion.span
                        key="arranca"
                        className="absolute inset-0 rounded-full bg-status-done"
                        initial={{ opacity: 0.55, scale: 1 }}
                        animate={{ opacity: 0, scale: 3 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.7, ease: [...motionTokens.ease.enter] }}
                      />
                    ) : null}
                  </AnimatePresence>
                </span>
                <span className="grid">
                  <AnimatePresence initial={false} mode="popLayout">
                    <motion.span key={activo ? "activo" : "pausado"} className="col-start-1 row-start-1" {...s}>
                      {activo ? w.activo : w.enPausa}
                    </motion.span>
                  </AnimatePresence>
                </span>
              </span>
            </div>
            {/* While paused, one line on what starting does; it folds away (300ms) once the project runs. */}
            <AnimatePresence initial={false}>
              {activo ? null : (
                <motion.p
                  key="cuerpo"
                  className="overflow-hidden text-sm text-muted-foreground"
                  initial={{ height: 0, opacity: 0, paddingTop: 0 }}
                  animate={{ height: "auto", opacity: 1, paddingTop: 4 }}
                  exit={{ height: 0, opacity: 0, paddingTop: 0 }}
                  transition={transicion}
                  data-iniciar-cuerpo
                >
                  {w.iniciarCuerpo(p.title)}
                </motion.p>
              )}
            </AnimatePresence>
            <Equipo seats={seats} activo={activo} />
          </div>
        </li>

        <li className="grid grid-cols-[2rem_minmax(0,1fr)] gap-3" aria-current={activo ? "step" : undefined} data-tarea={activo ? "lista" : "espera"}>
          <Marca n={2} estado={activo ? "ahora" : "luego"} />
          <div className="grid min-w-0 gap-2">
            <p className={cn("flex min-h-8 items-center font-display font-bold tracking-tight transition-colors duration-300", !activo && "text-muted-foreground")}>{w.tareaTitulo}</p>
            {activo ? (
              <div className="grid gap-2 gw-aparece">
                {/* PLA-I88-3: no goal yet: its one sentence comes first, saved with the task (the Panel's «Fijar meta» route). */}
                {r.sin_meta && (
                  <div className="grid gap-1.5" data-pide-meta>
                    <Label htmlFor="guia-meta-proyecto">{w.metaTitulo}</Label>
                    <p className="text-sm text-muted-foreground">{w.metaCuerpo}</p>
                    <Input id="guia-meta-proyecto" value={meta} maxLength={240} disabled={busy} onChange={(e) => setMeta(e.target.value)} data-campo="meta-proyecto" />
                  </div>
                )}
                <p className="text-sm text-muted-foreground">{w.tareaCuerpo}</p>
                <Label htmlFor="guia-pedido" className="sr-only">
                  {w.tareaTitulo}
                </Label>
                <Textarea ref={tarea} id="guia-pedido" rows={4} value={pedido} disabled={busy} onChange={(e) => setPedido(e.target.value)} data-campo="pedido" />
              </div>
            ) : (
              <p className="-mt-1 text-sm text-muted-foreground">{w.tareaAntes}</p>
            )}
          </div>
        </li>
      </ol>
      <LoQueSigue en={activo ? 0 : -1} />
    </div>
  );
}

const META_FALLO = "guia-meta-fallo";

export function GuiaWizard({ r, open, onOpenChange }: { r: GuiaRead; open: boolean; onOpenChange: (open: boolean) => void }) {
  const client = useQueryClient();
  const w = primeraEntregaWords();
  const pasos = pasosDe(r);
  const [actual, setActual] = useState(() => pasoInicial(pasos));
  const agregar = useAgregarProyecto();
  const [pedido, setPedido] = useState(() => pedidoSugerido());
  const [meta, setMeta] = useState("");
  const principal = useRef<HTMLButtonElement>(null);
  const refrescar = () => Promise.all([client.invalidateQueries({ queryKey: ["guia"] }), client.invalidateQueries({ queryKey: ["company"] })]);

  // Step 1's check lives here, so the foot can run it. The list the machine page also reads (same cache): never
  // fetched on its own, only by a press. Going to step 2 and back keeps the list; closing the wizard hides it again.
  const lectura = useQuery({ queryKey: ["machine-check"], queryFn: () => api.machineCheck(), enabled: false }).data;
  const [requisitos, setRequisitos] = useState(false);
  const [corriendo, setCorriendo] = useState(false);
  const [falloCheck, setFalloCheck] = useState(false);
  const revisar = async (fresh: boolean) => {
    if (corriendo) return;
    setRequisitos(true);
    setCorriendo(true);
    setFalloCheck(false);
    try {
      // First press: the reading of the last ten minutes when there is one; «Reintentar»: always a new check.
      client.setQueryData(["machine-check"], await api.machineCheck(fresh));
      void client.invalidateQueries({ queryKey: ["guia"] });
    } catch {
      setFalloCheck(true);
    } finally {
      setCorriendo(false);
    }
  };
  const fase = requisitosFase({ pedido: requisitos, corriendo, hayLectura: !!lectura, fallo: falloCheck });

  // Each opening starts at the first step not done, with a clean form: an abandoned draft is not resumed silently.
  useEffect(() => {
    if (open) {
      setActual(pasoInicial(pasosDe(r)));
      agregar.reset();
      setPedido(pedidoSugerido());
      setRequisitos(false);
      setFalloCheck(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const ejemplo = useMutation({ mutationFn: api.guiaEjemplo, onSuccess: () => refrescar() });
  const reanudar = useMutation({
    mutationFn: async (what: ReturnType<typeof aReanudar>) => {
      if (what.project) await api.setProjectPaused(what.project, false);
      if (what.company) await api.setCompanyPaused(false);
    },
    onError: () => toast.error(w.reanudar.fallo),
    onSuccess: () => refrescar(),
  });
  const pedir = useMutation({
    mutationFn: async (slug: string) => {
      // PLA-I88-3: the goal first (the same route as the Panel's «Fijar meta»), so the PO can start on the task.
      if (r.sin_meta) await api.createGoal({ project: slug, title: meta.trim(), why: "", status: "active", target_on: null }).catch(() => {
        throw new Error(META_FALLO);
      });
      return api.askProject(slug, { text: pedido.trim(), mode: "ya" });
    },
    onError: (e) => toast.error(e instanceof Error && e.message === META_FALLO ? w.asistente.metaFallo : w.asistente.pedidoFallo),
    // The task is out: the step turns to «Tu tarea va en camino» (the guide's refresh says r.pedido), the owner reads
    // what comes next and closes when ready. The guide leaves the page on its own.
    onSuccess: () => refrescar(),
  });

  // Once the task goes out, focus moves to «Terminar», the step's only action left; never on opening an already sent one.
  const pedidoAntes = useRef(r.pedido);
  useEffect(() => {
    if (r.pedido && !pedidoAntes.current && open) requestAnimationFrame(() => principal.current?.focus({ preventScroll: true }));
    pedidoAntes.current = r.pedido;
  }, [r.pedido, open]);

  const id: PasoAsistente = PASOS_ASISTENTE[actual]!;
  const paso = pasos.find((p) => p.id === id);
  const pausado = r.company_paused || r.project_paused;
  const agregado = id === "proyecto" && (!!r.proyecto || !!agregar.make.data);
  const busy = agregar.make.isPending || ejemplo.isPending || reanudar.isPending || pedir.isPending;
  // Once the project lands, focus moves to «Ir a Iniciar», the step's next action (the form it was in is gone).
  const agregadoAntes = useRef(agregado);
  useEffect(() => {
    if (agregado && !agregadoAntes.current && open && !busy) requestAnimationFrame(() => principal.current?.focus({ preventScroll: true }));
    if (!busy) agregadoAntes.current = agregado;
  }, [agregado, busy, open]);
  const sigue = () => setActual((i) => Math.min(i + 1, PASOS_ASISTENTE.length - 1));

  // The foot's main button is always the step's next action: the check, the project, the start, the task. A step
  // whose action is optional offers to skip it beside it.
  let primary: WizardAccion;
  let secondary: WizardAccion | null = null;
  if (id === "maquina" && (fase === "sin_revisar" || fase === "revisando" || fase === "revisando_otra_vez")) {
    const revisando = fase !== "sin_revisar";
    primary = { label: revisando ? w.asistente.revisando : w.asistente.revisar, onClick: () => void revisar(false), disabled: busy || revisando, control: "guia-revisar", pending: revisando };
    secondary = { label: w.asistente.omitir, onClick: sigue, disabled: busy || revisando, control: "guia-omitir" };
  } else if (id === "proyecto" && !r.proyecto && !agregar.make.data) {
    primary = { label: agregar.busy ?? (agregar.sinRama ? agregarWords().crearRama : w.asistente.agregar), form: "guia-agregar", disabled: busy || !agregar.puedeEnviar, control: agregar.sinRama ? "crear-rama-y-agregar" : "guia-agregar", pending: agregar.make.isPending };
  } else if (id === "iniciar" && r.proyecto && !r.pedido && pausado) {
    primary = { label: reanudar.isPending ? w.asistente.iniciando : w.asistente.iniciar, onClick: () => reanudar.mutate(aReanudar(r)), disabled: busy, control: "guia-iniciar", pending: reanudar.isPending };
  } else if (id === "iniciar" && r.proyecto && !r.pedido) {
    primary = { label: pedir.isPending ? w.asistente.pidiendo : w.asistente.pedirYTerminar, onClick: () => pedir.mutate(r.proyecto!.slug), disabled: busy || !puedeEnviar(r, pedido, meta), control: "guia-pedir", pending: pedir.isPending };
  } else if (id === "iniciar") {
    primary = { label: w.asistente.terminar, onClick: () => onOpenChange(false), control: "guia-terminar" };
  } else {
    primary = { label: agregado ? w.asistente.irAIniciar : id === "maquina" && lectura ? w.asistente.irAProyecto : w.asistente.continuar, onClick: sigue, disabled: busy || !puedeSeguir(id, pasos), control: "guia-continuar" };
  }

  return (
    <Wizard
      nombre="guia"
      open={open}
      onOpenChange={onOpenChange}
      titulo={w.asistente.titulo}
      intro={w.asistente.intro}
      // A step opens once every required one before it is done; the requirements are optional and never hold it.
      pasos={PASOS_ASISTENTE.map((p, i) => ({ id: p, etiqueta: w.asistente.etiquetas[p], hecho: asistenteHecho(p, pasos), abre: alcanzable(i, pasos) }))}
      actual={actual}
      onIr={setActual}
      busy={busy}
      corriendo={corriendo}
      // Nothing to go back to: the first step, and once the task is sent (there is no changing it: only Terminar is left).
      sinAtras={actual === 0 || (id === "iniciar" && r.pedido)}
      primary={primary}
      secondary={secondary}
      principal={principal}
    >
      {id !== "iniciar" ? (
        <WizardTitulo
          titulo={agregado && pausado ? w.asistente.agregadoTitulo : paso?.titulo}
          texto={id === "maquina" ? w.asistente.maquinaCuerpo : agregado ? (!r.proyecto || pausado ? w.asistente.agregadoSigue : w.asistente.agregadoCuerpo(r.proyecto.title, false)) : paso?.texto}
        />
      ) : null}

      {id === "maquina" ? <PasoRequisitos fase={fase} lectura={lectura} onReintentar={() => void revisar(true)} /> : null}

      {id === "proyecto" ? <PasoProyecto r={r} a={agregar} onEjemplo={() => ejemplo.mutate()} ejemploBusy={busy} /> : null}

      {id === "iniciar" ? <PasoIniciar r={r} pedido={pedido} setPedido={setPedido} meta={meta} setMeta={setMeta} busy={busy} /> : null}
    </Wizard>
  );
}
