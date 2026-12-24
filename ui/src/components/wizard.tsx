import { useRef, type ReactNode, type RefObject } from "react";
import { CheckIcon, Loader2Icon } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "motion/react";
import { motionTokens } from "@/components/arc/lib/motion-tokens";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { words } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { WIZARD_WORDS, type WizardPaso } from "@/lib/wizard-words";

// The app's step-by-step dialog, after the form-wizard-dialog pattern: a compact stepper across the header, one step at
// a time, Atrás and the step's own action at the foot. The first-delivery guide (components/home/guia-wizard.tsx) and
// «Agregar un proyecto» (components/agregar/agregar-wizard.tsx) are both this one: each says its steps, its two buttons
// and what the current step holds; the frame, the motion, the focus and the night look live here.
// The page behind it is night in both themes, so it carries its own colours, the floating sheets' navy (wizard.css): it
// is drawn outside the page and would turn white with the light theme.

// Motion. A wizard is seen a handful of times, so it may take a little care, but never hold the owner up: entrances
// ease out under 250ms, exits are quicker, and only opacity, transform and a 2px blur move. Reduced motion keeps the
// fades and drops every movement. Entrances of rows and fields are CSS (ui/src/wizard.css, gw-).
const entra = { duration: motionTokens.duration.standard, ease: [...motionTokens.ease.enter] } as const;
const sale = { duration: motionTokens.duration.exit, ease: [...motionTokens.ease.standard] } as const;
const blur = `blur(${motionTokens.blur.subtle}px)`;

/** A step's body slides in from the side it comes from (forward from the right, Atrás from the left) and leaves the other way. */
function pasoMotion(reducido: boolean): Variants {
  return {
    entra: (dir: number) => (reducido ? { opacity: 0 } : { opacity: 0, x: dir * 20, filter: blur }),
    queda: { opacity: 1, x: 0, filter: "blur(0px)", transition: entra, transitionEnd: { filter: "none" } },
    sale: (dir: number) => (reducido ? { opacity: 0, transition: { duration: 0.1 } } : { opacity: 0, x: dir * -12, filter: blur, transition: sale }),
  };
}

/** A small swap in place (a number for a tick, one label for another): the new one grows in from 0.6, never from nothing. */
export function swap(reducido: boolean) {
  return reducido
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.1 } }
    : {
        initial: { opacity: 0, scale: 0.6, filter: blur },
        animate: { opacity: 1, scale: 1, filter: "blur(0px)" },
        exit: { opacity: 0, scale: 0.6, filter: blur, transition: sale },
        transition: { ...motionTokens.spring.snappy, opacity: entra, filter: entra },
      };
}

/**
 * The wizard's progress, the header's widest element: one segment per step with its number and name under it. Done is
 * green with a tick, the current step is the primary colour and named in full, the steps ahead stay faint. A segment
 * fills from the left when its step is reached (a transition, so it moves only when the step changes). A reachable
 * step opens on a press.
 */
function Stepper({ nombre, titulo, pasos, actual, onIr, bloqueado }: { nombre: string; titulo: string; pasos: WizardPaso[]; actual: number; onIr: (i: number) => void; bloqueado: boolean }) {
  const w = words(WIZARD_WORDS);
  return (
    <ol className="grid auto-cols-fr grid-flow-col gap-2 sm:gap-3" aria-label={titulo} data-stepper>
      {pasos.map(({ id, etiqueta, hecho, abre: alcanza }, i) => {
        const aqui = i === actual;
        // Passed but not done: only a step that never holds the rest back can be. It stays in the owner's colour, so the
        // bar never reads as if that step had not been visited (DESIGN.md, the Owner's Light Rule).
        const falta = !hecho && !aqui && i < actual;
        const abre = !aqui && !bloqueado && alcanza;
        return (
          <li key={id} className="min-w-0" data-paso-asistente={id} data-hecho={hecho ? "1" : undefined} data-falta={falta ? "1" : undefined}>
            <button
              type="button"
              className={cn(
                "grid w-full min-w-0 gap-2 rounded-lg p-1 text-left outline-none transition-[background-color,scale,translate] duration-150 ease-out focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                abre ? "cursor-pointer active:scale-[0.98] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-foreground/5" : "cursor-default",
              )}
              aria-current={aqui ? "step" : undefined}
              disabled={!abre}
              onClick={() => onIr(i)}
              data-control={`${nombre}-ir-${id}`}
            >
              <span className="relative h-1.5 overflow-hidden rounded-full bg-foreground/10" aria-hidden>
                <span
                  className={cn(
                    "absolute inset-0 origin-left transition-[scale,translate,background-color] duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none",
                    hecho || aqui || falta ? "scale-x-100" : "scale-x-0",
                    falta ? "bg-status-owner" : hecho && !aqui ? "bg-status-done" : "bg-primary",
                  )}
                  data-segmento={id}
                />
              </span>
              <span className="flex min-w-0 items-center gap-1.5 text-xs">
                <span
                  className={cn(
                    "grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold transition-colors duration-200 motion-reduce:transition-none",
                    aqui ? "bg-primary text-primary-foreground" : hecho ? "bg-status-done/15 text-ink-done" : falta ? "bg-status-owner/15 text-status-owner" : "bg-foreground/10 text-muted-foreground",
                  )}
                >
                  {hecho && !aqui ? <CheckIcon className="size-3" aria-hidden /> : i + 1}
                </span>
                <span className={cn("truncate", aqui ? "font-semibold text-foreground" : hecho || falta ? "text-foreground/80" : "text-muted-foreground")}>
                  {etiqueta}
                  {falta ? <span className="sr-only">{` · ${w.falta}`}</span> : null}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** What a step is about: its title and one sentence. */
export function WizardTitulo({ titulo, texto }: { titulo: ReactNode; texto?: ReactNode }) {
  return (
    <div className="grid gap-1">
      <p className="font-display text-lg font-bold tracking-tight">{titulo}</p>
      {texto ? <p className="text-sm text-pretty text-muted-foreground">{texto}</p> : null}
    </div>
  );
}

export type WizardAccion = { label: string; onClick?: () => void; form?: string; disabled?: boolean; control: string; pending?: boolean };

export function Wizard<Id extends string>(props: {
  /** Its name in the markup: data-wizard, and the start of its own controls' names (guia-atras, guia-ir-proyecto). */
  nombre: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  titulo: string;
  intro: string;
  pasos: WizardPaso<Id>[];
  actual: number;
  onIr: (i: number) => void;
  /** Something is on its way: the wizard stays open and its buttons wait. */
  busy: boolean;
  /** A longer check that can be left: only the steps and Atrás wait for it. */
  corriendo?: boolean;
  /** Nothing to go back to: the first step, or one that cannot be undone. */
  sinAtras: boolean;
  /** The step's next action, and one to leave it for later beside it. */
  primary: WizardAccion;
  secondary?: WizardAccion | null;
  /** The main button, for a wizard that moves the focus to it when its step's state changes. */
  principal: RefObject<HTMLButtonElement | null>;
  /** A press outside closes it. Off unless the wizard says so: a stray click never throws a half-filled step away. */
  fondoCierra?: boolean;
  children: ReactNode;
}) {
  const { nombre, open, onOpenChange, titulo, intro, pasos, actual, onIr, busy, corriendo = false, sinAtras, primary, secondary, principal, fondoCierra = false, children } = props;
  const w = words(WIZARD_WORDS);
  const reducido = useReducedMotion() ?? false;
  const cuerpo = useRef<HTMLDivElement>(null);
  const antes = useRef<HTMLElement | null>(null);
  // Which way the steps moved, kept until the step changes again, so a refetch mid-transition never flips it.
  const visto = useRef({ actual, dir: 1 });
  if (visto.current.actual !== actual) visto.current = { actual, dir: actual > visto.current.actual ? 1 : -1 };
  const dir = visto.current.dir;
  const id = pasos[actual]!.id;

  // Focus goes to the step's next action (the foot's main button); when it cannot be pressed yet (a form still empty),
  // to the step's first control. Never to the step bar, which only moves between steps already reached.
  const enfocar = () => {
    const primero = principal.current && !principal.current.disabled ? principal.current : cuerpo.current?.querySelector<HTMLElement>("button:not([disabled]):not([tabindex='-1']), input:not([disabled]), textarea:not([disabled])");
    primero?.focus({ preventScroll: true });
    return !!primero;
  };
  // A step that marks its first field (data-foco) starts there, as soon as it comes in: a second Enter must not send what
  // the owner has not seen yet, and what they type next lands in it.
  const alCampo = () => cuerpo.current?.querySelector<HTMLElement>("[data-foco]")?.focus({ preventScroll: true });
  // Any other step takes the focus only when it was lost with the old one (its field is gone, or its button is off).
  const recuperar = () => {
    const f = document.activeElement;
    if (!f || f === document.body || f.matches(":disabled, [data-wizard]")) enfocar();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      {/* Opens at 200ms and closes at 150ms on a strong ease-out, from 95% and centred (a modal has no trigger to grow
          from). At phone width it is a sheet from the bottom edge, full width, on the iOS drawer curve. */}
      <DialogContent
        className={cn(
          "dark scheme-dark",
          "flex h-[min(720px,calc(100svh-2rem))] flex-col gap-0 p-0 [&>[data-slot=dialog-close]]:top-[1.125rem] [&>[data-slot=dialog-close]]:right-3 max-sm:[&>[data-slot=dialog-close]]:right-2 duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] data-closed:duration-150 sm:max-w-3xl",
          "max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:h-[min(720px,calc(100svh-1rem))] max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none",
          "max-sm:duration-300 max-sm:ease-[cubic-bezier(0.32,0.72,0,1)] max-sm:data-open:zoom-in-100 max-sm:data-open:slide-in-from-bottom max-sm:data-closed:duration-200 max-sm:data-closed:zoom-out-100 max-sm:data-closed:slide-out-to-bottom",
          "motion-reduce:data-open:zoom-in-100 motion-reduce:data-closed:zoom-out-100 motion-reduce:max-sm:data-open:slide-in-from-bottom-0 motion-reduce:max-sm:data-closed:slide-out-to-bottom-0",
        )}
        onInteractOutside={(e) => !fondoCierra && e.preventDefault()}
        onOpenAutoFocus={(e) => {
          antes.current = document.activeElement as HTMLElement | null;
          if (enfocar()) e.preventDefault();
        }}
        // Back to the button that opened it, when it is still on the page.
        onCloseAutoFocus={(e) => {
          if (!antes.current?.isConnected) return;
          e.preventDefault();
          antes.current.focus();
        }}
        data-wizard={nombre}
        data-paso-actual={id}
      >
        <DialogHeader className="gap-1 border-b px-4 pt-5 pb-4 text-left sm:px-5">
          {/* The title and where you are, on one line; clear of the close button. */}
          <div className="flex items-baseline justify-between gap-3 pr-8">
            <DialogTitle className="text-lg font-bold tracking-tight">{titulo}</DialogTitle>
            <p className="shrink-0 text-xs font-medium text-muted-foreground tabular-nums" aria-live="polite" data-paso-contador>
              {w.paso(actual + 1, pasos.length)}
            </p>
          </div>
          <DialogDescription>{intro}</DialogDescription>
          <div className="pt-4">
            <Stepper nombre={nombre} titulo={titulo} pasos={pasos} actual={actual} onIr={onIr} bloqueado={busy || corriendo} />
          </div>
        </DialogHeader>

        <div ref={cuerpo} className="min-h-0 flex-1 overflow-x-hidden overscroll-contain max-sm:px-4 overflow-y-auto px-5 py-5" data-paso-cuerpo={id}>
          {/* The dialog has one fixed height (720px, or the window's less a margin), sized to the tallest common step (the
              guide's third with the task box), so it never grows or shrinks between steps or states. A longer step (a
              reading with several fixes) scrolls here; a shorter one fills the height (a grid stretches it, a percentage of
              a minimum height would not), so my-auto can centre what it holds. */}
          {/* One step at a time: the old one leaves (140ms), the scroller goes back to the top, the new one comes in. */}
          <AnimatePresence mode="wait" initial={false} custom={dir} onExitComplete={() => cuerpo.current?.scrollTo({ top: 0 })}>
            <motion.div key={id} className="grid min-h-full grid-cols-1 gw-paso" custom={dir} variants={pasoMotion(reducido)} initial="entra" animate="queda" exit="sale" onAnimationStart={(a) => a === "queda" && alCampo()} onAnimationComplete={(a) => a === "queda" && recuperar()}>
              <div className="flex min-h-full flex-col gap-4" data-paso-alto>
                {children}
              </div>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* The foot: Atrás, then the step's next action (and the one beside it, if any). Clear of the home indicator on a
            phone. */}
        <div className="flex items-center justify-between gap-2 border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-4">
          {sinAtras ? (
            <span aria-hidden />
          ) : (
            <Button type="button" variant="ghost" className="transition-[background-color,color,scale,translate] active:scale-[0.97] motion-reduce:transition-none" disabled={busy || corriendo} onClick={() => onIr(Math.max(0, actual - 1))} data-control={`${nombre}-atras`}>
              {w.atras}
            </Button>
          )}
          <div className="flex min-w-0 items-center gap-2">
            {secondary ? (
              <Button type="button" variant="ghost" className="text-muted-foreground transition-[background-color,color,scale,translate] active:scale-[0.97] motion-reduce:transition-none" disabled={secondary.disabled} onClick={secondary.onClick} data-control={secondary.control}>
                {secondary.label}
              </Button>
            ) : null}
            <Button
              ref={principal}
              type={primary.form ? "submit" : "button"}
              form={primary.form}
              className="min-w-28 transition-[background-color,color,opacity,scale,translate] active:scale-[0.97] motion-reduce:transition-none"
              disabled={primary.disabled}
              aria-busy={primary.pending || undefined}
              onClick={primary.onClick}
              data-control={primary.control}
            >
              {primary.pending ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
              {/* The label crossfades when the step's action changes (Revisar, Continuar, Agregar, Iniciar, Pedir y terminar). */}
              <AnimatePresence initial={false} mode="popLayout">
                <motion.span key={primary.label} initial={{ opacity: 0, filter: reducido ? "none" : blur }} animate={{ opacity: 1, filter: "blur(0px)", transitionEnd: { filter: "none" } }} exit={{ opacity: 0, transition: { duration: 0.08 } }} transition={entra}>
                  {primary.label}
                </motion.span>
              </AnimatePresence>
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
