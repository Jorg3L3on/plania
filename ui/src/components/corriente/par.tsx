// One side of a before/after pair, as El Probador draws it: the photo (with «cargando» until it arrives), «pantalla
// nueva» where the start branch has no such page, or why there is no photo. Moved out of entrega.tsx (PLA-I108, the
// join of its lanes) so the owner's final card draws the initiative's single before and after with the same frame.
import { useState, type CSSProperties } from "react";
import type { Marca, ParVista } from "@/lib/api";
import { ENTREGA_WORDS } from "@/lib/entrega-words";
import { words } from "@/lib/i18n";
import { frameOf, probadorWords, type Width } from "@/lib/probador";

const W = probadorWords();

export type Pin = Marca & { n: number };

/** PLA-109 (guided test PLA-86, F-37): a full-size photo takes seconds to arrive the first time; until it does the stage
 * says so instead of showing an empty dark box. Keyed by src, so switching views starts over. */
export const Still = ({ src, alt }: { src: string; alt: string }) => {
  const [loaded, setLoaded] = useState<string | null>(null);
  const ready = loaded === src;
  return (
    <>
      <img src={src} alt={alt} decoding="async" onLoad={() => setLoaded(src)} data-loaded={ready || undefined} />
      {!ready && (
        <span className="cor-still-loading" role="status">
          {W.cargando}
        </span>
      )}
    </>
  );
};

// scroll (PLA-I108 browser pass): where the frame scrolls a tall photo (the final card's large view), its name, so the
// keyboard reaches it.
export const Frame = ({ v, width, side, hi, pins = [], onPin, scroll }: { v: ParVista; width: Width; side: "antes" | "despues"; hi: boolean; pins?: Pin[]; onPin?: (x: number, y: number) => void; scroll?: string }) => {
  const f = frameOf(v, width, side);
  if (f.kind === "nueva")
    return (
      <div className="cor-noshot" data-frame="nueva">
        <b>{words(ENTREGA_WORDS).newScreen}</b>
        <span className="cor-text">{W.nueva}</span>
      </div>
    );
  if (f.kind === "none")
    return (
      <div className="cor-noshot" data-frame={f.error ? "error" : "none"}>
        <b>{f.error ? W.conError : W.sinFoto}</b>
        <span className="cor-text">{f.why}</span>
      </div>
    );
  const box = side === "despues" && hi ? v[width].diff : null;
  return (
    <div
      className="cor-stage-img"
      data-frame="still"
      data-pinning={onPin ? "1" : undefined}
      {...(scroll ? { tabIndex: 0, role: "group", "aria-label": scroll } : {})}
      onClick={
        onPin
          ? (e) => {
              const img = e.currentTarget.querySelector("img")!.getBoundingClientRect();
              onPin(Math.min(1, Math.max(0, (e.clientX - img.left) / img.width)), Math.min(1, Math.max(0, (e.clientY - img.top) / img.height)));
            }
          : undefined
      }
    >
      <div className="cor-stage-fit">
        <Still src={f.src} alt={f.alt} />
        {box && <i className="cor-diffbox" aria-hidden style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` } as CSSProperties} />}
        {pins.map((p) => (
          <i key={p.n} className="cor-pin" style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` } as CSSProperties} aria-hidden>
            {p.n}
          </i>
        ))}
      </div>
    </div>
  );
};
