// The card a window of La máquina opens: what the thing is, whose it is and, when it needs a look, the command that
// removes it (Plania shows it and never runs it). «Anterior» and «Siguiente» go through every thing that needs a look.
// Drawn by corriente/ancla.tsx: a panel under the city, a sheet on a phone. Styles: todos.css (tds-ficha).
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Ancla } from "@/components/corriente/ancla";
import { CnIcon, CnRh, type CnIconName } from "@/components/corriente/cn-icons";
import { Btn } from "@/components/corriente/parts";
import { HOME_PARTS } from "@/lib/home-pieces-words";
import { words } from "@/lib/i18n";
import { ageSource, nameOf, sizeOf, whyLine } from "@/lib/machine";
import { agoText } from "@/lib/revision";
import { span } from "@/lib/time";
import type { FootprintItem } from "@/lib/types";

/** «Base de datos, 34 MB. Apareció hace 24 días y no es de ningún proyecto.» */
export function queEs(it: FootprintItem, nowMs: number): string {
  const w = words(HOME_PARTS);
  const age = ageSource(it);
  const cosa = [w.kinds[it.kind], sizeOf(it), age?.active ? w.up(span(age.iso, nowMs)) : null].filter(Boolean).join(", ");
  const owner = it.project ?? it.repo;
  const porque =
    it.state === "orphan" ? w.orphanWhy(it.first_seen_at ? agoText(it.first_seen_at, nowMs) : null)
    : it.state === "stale" ? w.staleWhy(it.details.stale_reason ? whyLine(it, nowMs) : null)
    : owner ? w.usedBy(owner)
    : w.usedByMachine;
  return `${cosa}. ${porque}`;
}

/** What the command does, before he runs it. A declared one is somebody's own words, so it is only read. */
function efecto(it: FootprintItem): string {
  const w = words(HOME_PARTS);
  return it.source === "observed" ? (w.effects[it.kind] ?? w.stops) : w.declared;
}

const Redondo = ({ icon, label, onClick, ...rest }: { icon: CnIconName; label: string; onClick: () => void } & Record<`data-${string}`, string>) => (
  <button type="button" className="tds-play" aria-label={label} onClick={onClick} {...rest}>
    <CnIcon name={icon} size={16} />
  </button>
);

function Comando({ it, name }: { it: FootprintItem; name: string }) {
  const w = words(HOME_PARTS);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(it.teardown);
      setCopied(true);
    } catch {
      // No clipboard (a phone over plain http): the command is there to select.
      toast.error(w.copyFailed);
    }
  };
  return (
    <div className="tds-cmd">
      <b>{w.ifNotNeeded}</b>
      <div>
        <code>{it.teardown}</code>
        <Btn kind="primary" onClick={() => void copy()} aria-label={w.copyAria(name)} data-action="copiar-comando">
          <CnIcon name={copied ? "check" : "copy"} size={14} />
          {copied ? w.copied : w.copy}
        </Btn>
      </div>
      <p>
        {efecto(it)} {w.youRun}
      </p>
      <span role="status" className="sr-only">
        {copied ? w.copied : ""}
      </span>
    </div>
  );
}

export function MaquinaFicha({ it, lugar, nowMs, anchor, onMove, onClose }: {
  it: FootprintItem;
  /** Its place among what needs a look; null for a thing in use. */
  lugar: { n: number; total: number } | null;
  nowMs: number;
  anchor: HTMLElement;
  onMove: (n: 1 | -1) => void;
  onClose: () => void;
}) {
  const w = words(HOME_PARTS);
  const { name, detail } = nameOf(it);
  let pie: ReactNode = null;
  if (lugar) pie = it.teardown ? <Comando key={it.id} it={it} name={name} /> : <p className="tds-ficha-p">{w.noCommand}</p>;
  return (
    <Ancla anchor={anchor} label={name} className="tds-ficha" onClose={onClose}>
      <div className="tds-pop-top">
        {lugar ? (
          <>
            <CnRh />
            <b className="ambar">{it.state === "stale" ? w.staleOne : w.noOwner}</b>
            <span>{w.of(lugar.n, lugar.total)}</span>
          </>
        ) : (
          <b>{w.inUse}</b>
        )}
        <span className="tds-ficha-b">
          {lugar && lugar.total > 1 && (
            <>
              <Redondo icon="back" label={w.previous} onClick={() => onMove(-1)} data-action="anterior" />
              <Redondo icon="next" label={w.next} onClick={() => onMove(1)} data-action="siguiente" />
            </>
          )}
          <Redondo icon="x" label={w.close} onClick={onClose} data-action="cerrar" />
        </span>
      </div>
      <div>
        <h2>{name}</h2>
        {detail && it.kind !== "database" && <p className="tds-ficha-d">{detail}</p>}
        <p className="tds-ficha-p">{queEs(it, nowMs)}</p>
      </div>
      {pie}
      {!lugar && (
        <Link to="/machine" className="in-enlace">
          {w.seeMachine}
        </Link>
      )}
    </Ancla>
  );
}
