// PLA-296, PLA-297: what waits on the owner on this thing, answered here. A ficha (idea, request, initiative) and a
// step's ficha show each open question, proposal, plan or delivery that hangs on them as the same card the company's
// Te toca shows (Pendiente: the text, every option, Responder, Cambiar algo, Descartar; a delivery's before/after,
// Aceptar, Así no), with the same calls (acts.decisions). The address's decision=<id> scrolls to that card. After an
// answer the card goes with the next read and the owner stays where he is.
// AquiDecision is the project's own view of a decision that hangs on nothing (ver=entrega:<id> for a non-delivery).
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import type { Decision, OrgProject } from "@/lib/api";
import { AQUI_WORDS, answerAt, isDelivery, nextWaiting, waitingOn, waitLine } from "@/lib/aqui";
import { hrefOf, linkTo, type Tab } from "@/lib/corriente";
import { words } from "@/lib/i18n";
import type { CorrienteActs } from "./acts";
import { Label } from "./parts";
import { Pendiente, type PendLinks } from "./pendiente";

/** The card's links, inside the project. */
export const hereLinks = (slug: string): PendLinks => ({
  entrega: (d) => linkTo({ slug, ver: { kind: "entrega", id: d.id } }),
  publicar: () => hrefOf({ slug, extra: { hoja: `publicar:${slug}` } }),
  project: (s) => linkTo({ slug: s }),
});

/** Where a decision is answered inside its project (lib/aqui.ts answerAt), as an address. */
export const answerHref = (slug: string, d: Decision, tab?: Tab): string => {
  const at = answerAt(d);
  if (!at) return hrefOf({ slug, extra: { hoja: `publicar:${slug}` } });
  return hrefOf({ slug, ...(tab ? { tab } : {}), ver: at.ver, extra: at.extra });
};

export const Aqui = ({ p, k, decisions, acts, skip = [], asksOnly = false }: { p: OrgProject; k: string; decisions: Decision[]; acts?: CorrienteActs; skip?: string[]; asksOnly?: boolean }) => {
  const w = words(AQUI_WORDS);
  const list = waitingOn(k, decisions).filter((d) => !skip.includes(d.id) && !(asksOnly && isDelivery(d)));
  const focus = new URLSearchParams(useLocation().search).get("decision");
  const box = useRef<HTMLElement | null>(null);
  const shown = list.some((d) => d.id === focus);
  useEffect(() => {
    if (!shown || !focus) return;
    const el = box.current?.querySelector<HTMLElement>(`[data-aqui="${CSS.escape(focus)}"]`);
    el?.scrollIntoView({ block: "nearest" });
    el?.querySelector<HTMLElement>("button, a, input, textarea")?.focus({ preventScroll: true });
  }, [shown, focus]);
  if (!acts || list.length === 0) return null;
  return (
    <section className="cor-aqui" ref={box} aria-label={w.waitsHere(list.length)} data-aqui-de={k}>
      {/* One card names itself; the label counts only when several wait here. */}
      {list.length > 1 && <Label tone="amber">{w.waitsHere(list.length)}</Label>}
      {list.map((d) => (
        <div key={d.id} data-aqui={d.id} data-focus={d.id === focus || undefined}>
          <Pendiente d={d} p={p} acts={acts} links={hereLinks(p.slug)} big here />
        </div>
      ))}
    </section>
  );
};

/** The initiative ficha's frame has fixed rows, so a question on the initiative itself is one line above its pages;
 *  «Responder» opens the full card over the page (nothing below moves). decision=<id> opens it at once. */
export const AquiTira = ({ p, k, decisions, acts, skip = [] }: { p: OrgProject; k: string; decisions: Decision[]; acts: CorrienteActs; skip?: string[] }) => {
  const w = words(AQUI_WORDS);
  // PLA-I102-1: an idea's own PO question is asked in its bar, so it is not shown twice.
  const list = waitingOn(k, decisions).filter((d) => !isDelivery(d) && !skip.includes(d.id));
  const focus = new URLSearchParams(useLocation().search).get("decision");
  const [open, setOpen] = useState(() => list.some((d) => d.id === focus));
  // Esc closes this card, never the whole ficha (useEscCloses skips a handled key), wherever the focus is.
  useEffect(() => {
    if (!open) return;
    const on = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setOpen(false);
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [open]);
  if (list.length === 0) return null;
  return (
    <div className="fi-aqui" data-aqui-tira={k}>
      <p className="fi-aqui-line" title={list[0]!.title}>
        <Label tone="amber">{w.waitsHere(list.length)}</Label> {waitLine(list[0]!)}
        {list.length > 1 && <span className="fi-aqui-more"> {w.more(list.length - 1)}</span>}
      </p>
      <button type="button" className={`fi-aqui-btn${open ? "" : " amber"}`} aria-expanded={open} onClick={() => setOpen((x) => !x)} data-control="ficha-aqui-responder">
        {open ? w.hide : w.answer}
      </button>
      {open && (
        <div
          className="fi-aqui-pop"
          role="dialog"
          aria-label={w.waitsHere(list.length)}
        >
          <Aqui p={p} k={k} decisions={decisions} acts={acts} asksOnly />
        </div>
      )}
    </div>
  );
};

/** ver=entrega:<id> for a decision that is not a delivery: its card in the project, then the next one that waits. */
export const AquiDecision = ({ p, d, decisions, acts, back, tab }: { p: OrgProject; d: Decision; decisions: Decision[]; acts: CorrienteActs; back: string; tab?: Tab }) => {
  const w = words(AQUI_WORDS);
  const next = nextWaiting(p.slug, decisions, d.id);
  const answered = d.state !== null;
  return (
    <div className="cor-idea cor-aqui-vista" data-aqui-vista={d.id}>
      <section className="cor-aqui" aria-label={w.waitsHere(1)}>
        <div className="cor-aqui-head">
          <Link className="cor-btn quiet small" to={back} data-control="aqui-volver">
            {w.back}
          </Link>
        </div>
        <div data-aqui={d.id}>
          <Pendiente d={d} p={p} acts={acts} links={hereLinks(p.slug)} big here />
        </div>
        {answered &&
          (next ? (
            <p className="cor-text cor-aqui-next">
              <Link className="cor-btn primary" to={answerHref(p.slug, next, tab)} data-control="aqui-siguiente">
                {w.nextOne}
              </Link>
            </p>
          ) : (
            <p className="cor-muted cor-aqui-next" data-aqui-nada>
              {w.nothingElse}
            </p>
          ))}
      </section>
    </div>
  );
};
