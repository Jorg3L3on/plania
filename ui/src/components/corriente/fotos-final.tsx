// PLA-I108 (join of its lanes): the initiative's single before and after on the owner's final card. An initiative on
// one branch is photographed once, at its close (PLA-I108-3); the card that asks him to review it whole (PLA-I108-6)
// draws that pass here, with El Probador's own frame (par.tsx): the initiative's screens as tabs (each says nueva,
// cambió, igual), and Antes beside Después for the one chosen. One screen at 100%: the pair is two small stages and a
// click opens either large. Four states (lib/al-final.ts fotosView): none, tomando, lista, stale.
import { useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { FotosIniciativa } from "@/lib/api";
import { AL_FINAL_WORDS, anchoGrande, fotosView } from "@/lib/al-final";
import { words } from "@/lib/i18n";
import { probadorWords, tabWord } from "@/lib/probador";
import { Frame } from "./par";
import { Btn, Label } from "./parts";

type Lado = "antes" | "despues";

export function FotosFinal({ f }: { f: FotosIniciativa }) {
  const w = words(AL_FINAL_WORDS);
  const p = probadorWords();
  const view = fotosView(f);
  const [key, setKey] = useState<string | null>(null);
  const [grande, setGrande] = useState<Lado | null>(null);
  const [estrecho, setEstrecho] = useState(false);
  // A stable ref callback, so the large view takes the focus when it opens and only then (PLA-90's lesson).
  const enfocar = useCallback((el: HTMLDivElement | null) => el?.focus(), []);
  // PLA-I108 browser pass: closing the large view hands the focus back to the photo that opened it.
  const origen = useRef<HTMLButtonElement | null>(null);
  const cerrar = () => {
    setGrande(null);
    const el = origen.current;
    requestAnimationFrame(() => el?.focus());
  };
  if (!view) return null;
  const v = view.vistas.find((x) => x.key === (key ?? view.first)) ?? view.vistas[0];
  const lado = (side: Lado) => (side === "antes" ? p.antes : p.despues);
  // PLA-349: on a phone «Ver grande» opens the phone's photo, at its real size.
  const ancho = grande ? anchoGrande(v ?? { desktop: { antes: {}, despues: {} }, phone: { antes: {}, despues: {} } }, grande, estrecho) : "desktop";
  return (
    <section className="cor-fotos" aria-label={w.fotosCap} data-fotos={view.state} aria-busy={view.state === "tomando" || undefined}>
      <Label>{w.fotosCap}</Label>
      <p className="cor-cap" role={view.state === "tomando" ? "status" : undefined}>
        {view.line}
      </p>
      {view.note && (
        <p className="cor-cap cor-fotos-nota" data-fotos-nota>
          {view.note}
        </p>
      )}
      {v && (
        <>
          {view.vistas.length > 1 && (
            <div className="cor-fotos-vistas" role="tablist" aria-label={w.fotosVistas}>
              {view.vistas.map((x) => (
                <button key={x.key} type="button" role="tab" aria-selected={x.key === v.key} className="cor-fotos-vista" onClick={() => setKey(x.key)} data-vista={x.key}>
                  {x.label} <em>{tabWord(x)}</em>
                </button>
              ))}
            </div>
          )}
          <div className="cor-fotos-par" data-kind={v.kind}>
            {(["antes", "despues"] as const).map((side) => (
              <figure key={side} className="cor-fotos-lado">
                {/* PLA-349: the small label the rest of the card uses (it read as plain text). */}
                <figcaption className="cor-label">{lado(side)}</figcaption>
                {/* The name starts with what the click does and goes on with what the frame shows (its photo's alt, or
                    its note): a name that left the visible words out failed axe (label-content-name-mismatch). */}
                <button
                  type="button"
                  className="cor-stage cor-fotos-marco"
                  data-width="desktop"
                  title={w.fotosGrande}
                  onClick={(e) => {
                    origen.current = e.currentTarget;
                    setEstrecho(window.matchMedia("(max-width: 560px)").matches);
                    setGrande(side);
                  }}
                  data-control="fotos-grande"
                  data-lado={side}
                >
                  <span className="sr-only">{`${w.fotosGrande}: ${v.label}, ${lado(side)}. `}</span>
                  <Frame v={v} width="desktop" side={side} hi={false} />
                </button>
              </figure>
            ))}
          </div>
        </>
      )}
      {v &&
        grande &&
        createPortal(
          <div className="cor-portal">
            <div
              className="cor-lightbox"
              role="dialog"
              aria-modal="true"
              aria-label={`${v.label}, ${lado(grande)}`}
              tabIndex={-1}
              ref={enfocar}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  cerrar();
                }
                if (e.key === "ArrowRight" || e.key === "ArrowLeft") setGrande(grande === "antes" ? "despues" : "antes");
              }}
              onClick={(e) => e.target === e.currentTarget && cerrar()}
              data-lightbox
            >
              <div className="cor-lightbox-bar">
                <b>{v.label}</b>
                <span className="cor-cap">{lado(grande)}</span>
                {(["antes", "despues"] as const).map((side) => (
                  <Btn key={side} kind={side === grande ? "secondary" : "quiet"} small aria-pressed={side === grande} onClick={() => setGrande(side)} data-control={`fotos-${side}`}>
                    {lado(side)}
                  </Btn>
                ))}
                <Btn kind="secondary" small onClick={cerrar} data-control="fotos-cerrar">
                  {w.fotosCerrar}
                </Btn>
              </div>
              <div className="cor-lightbox-stage">
                <div className="cor-stage cor-fotos-grande" data-width={ancho}>
                  <Frame v={v} width={ancho} side={grande} hi={grande === "despues"} scroll={`${v.label}, ${lado(grande)}`} />
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </section>
  );
}
