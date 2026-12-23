// PLA-I112-1: Pedir's side panel in a project (a sheet from the bottom on a phone), with the Pedir form for the open
// project: modes, words, pictures, what happens next, past questions and a question's thread. PLA-I123-1: the app has
// one floating Pedir, the shell's (paleta.tsx), so this has no button of its own: the Mapa opens it, for a change on one
// of its screens («Pedir un cambio aquí»). The form stays mounted while the panel is closed, so a draft survives.
// Esc, the close button or the backdrop close it, and focus goes back to where it was. Moving to another place in the
// app closes it. The panel lives in a portal on
// <body> (.cor isolates its stacking, and the app bar would cover the panel's top), like the lightbox.
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router";
import type { AskResult, OrgProject } from "@/lib/api";
import type { AskInput } from "@/lib/corriente";
import { words } from "@/lib/i18n";
import { PEDIR } from "@/lib/pedir-words";
import type { PedirAqui } from "@/lib/pedir-aqui";
import { Pedir } from "./pedir";
import { Logo } from "./parts";

// The Panel redesign (artboard «Pedir»): a thin ✕.
const X = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
    <path d="M18 6 6 18M6 6l12 12" />
  </svg>
);

/** Server rendering (the tests) has no <body> to portal into: the panel renders in place there. */
const portal = (node: ReactNode) => (typeof document === "undefined" ? node : createPortal(node, document.body));

const FOCUSABLE = "a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled)";

export const PedirFlota = ({
  p,
  disabled,
  onAsk,
  onPictures,
  onResume,
  pedidosTo,
  dudaTo,
  aqui = null,
  onAqui,
}: {
  p: OrgProject;
  disabled?: boolean;
  onAsk: (slug: string, input: AskInput) => Promise<AskResult>;
  onPictures: () => void;
  onResume: (slug: string) => Promise<void>;
  pedidosTo: (slug: string) => string;
  dudaTo: (slug: string, id: string) => string;
  /** PLA-I114-3: a screen of the Mapa asked about («Pedir un cambio aquí»): the panel opens on the left with its card. */
  aqui?: PedirAqui | null;
  /** PLA-I114-3: the card is done with (closed, removed or sent). */
  onAqui?: (a: PedirAqui | null) => void;
}) => {
  const w = words(PEDIR);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLElement>(null);
  const location = useLocation();
  // PLA-I114-3: closing the panel also lets go of the screen it was opened for.
  const close = () => {
    setOpen(false);
    onAqui?.(null);
  };
  // It stays on the left until it closes, even once the card is sent or removed.
  const [izq, setIzq] = useState(false);
  useEffect(() => {
    if (!aqui) return;
    setOpen(true);
    setIzq(true);
  }, [aqui]);
  useEffect(() => {
    if (!open) setIzq(false);
  }, [open]);

  // Open: the words take focus; Esc closes; Tab stays inside. Closed: focus back where it was.
  useEffect(() => {
    if (!open) return;
    const panel = box.current;
    const from = document.activeElement;
    // The words when Nuevo shows; on «Lo pedido» or a thread, the panel's first control after its close button.
    (panel?.querySelector<HTMLElement>("[data-pedir-area]") ?? panel?.querySelector<HTMLElement>(`[role=tab], ${FOCUSABLE}`))?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        onAqui?.(null);
        return;
      }
      if (e.key === "Tab" && panel) {
        const f = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
        if (!f.length) return;
        const edge = e.shiftKey ? f[0] : f.at(-1);
        if (document.activeElement !== edge) return;
        e.preventDefault();
        (e.shiftKey ? f.at(-1) : f[0])!.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (from instanceof HTMLElement && from.isConnected) from.focus();
    };
  }, [open]);

  // A link inside the panel (Ver en Pedidos, a question's ficha) moves the page: the panel closes.
  const where = `${location.pathname}${location.search}`;
  const shown = useRef(where);
  useEffect(() => {
    if (shown.current === where) return;
    shown.current = where;
    setOpen(false);
    onAqui?.(null);
  }, [where]);

  const onBack = (e: MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) close();
  };

  return portal(
      <div className={`cor-portal cor-flota-back${izq ? " izq" : ""}`} hidden={!open} onMouseDown={onBack} data-pedir-flota-back>
        <section ref={box} className="cor-flota-panel" role={open ? "dialog" : undefined} aria-modal={open ? true : undefined} aria-labelledby="pedir-flota-t">
          <header className="cor-flota-head">
            <Logo slug={p.slug} title={p.title} size="sm" />
            <h2 id="pedir-flota-t" className="cor-flota-h">
              {w.flota(p.title)}
            </h2>
            <button type="button" className="cor-flota-x" aria-label={w.closeKeeps} title={w.closeKeeps} onClick={close} data-control="pedir-flota-cerrar">
              <X />
            </button>
          </header>
          <Pedir
            projects={[p]}
            initial={p.slug}
            disabled={disabled}
            onAsk={onAsk}
            onPictures={onPictures}
            pedidosTo={pedidosTo}
            dudaTo={dudaTo}
            onResume={onResume}
            panel
            aqui={aqui}
            onQuitar={() => onAqui?.(null)}
            onSent={() => onAqui?.(null)}
          />
        </section>
      </div>,
  );
};
