// PLA-I86-11: Producto, the new screen's third place, empty for now. PLA-I86-7 (the product map) fills the slot below:
// it replaces the body of ProductoPlace and keeps its name and props. The route (/producto), the nav entry and the
// header above it are already in place, so the map only needs to render inside `[data-producto-slot]`, which is sized
// to the rest of the screen (pantalla.css .pan-producto).
import { words } from "@/lib/i18n";
import { PANTALLA_WORDS } from "@/lib/pantalla-words";

// A faint drawing of the map to come, decorative only (mockup pass 1, frame «Producto»).
const GHOSTS = [
  { l: 7, t: 13, w: 18, h: 22 },
  { l: 32, t: 10, w: 18, h: 22 },
  { l: 56, t: 16, w: 18, h: 22 },
  { l: 79, t: 12, w: 16, h: 22 },
  { l: 15, t: 57, w: 20, h: 24 },
  { l: 44, t: 60, w: 18, h: 22 },
  { l: 70, t: 57, w: 20, h: 24 },
];

export const ProductoPlace = () => {
  const w = words(PANTALLA_WORDS);
  return (
    <section className="cor-card pan-producto" aria-label={w.productoTitle} data-producto-slot>
      <div className="pan-ghosts" aria-hidden>
        {GHOSTS.map((g, i) => (
          <span key={i} style={{ left: `${g.l}%`, top: `${g.t}%`, width: `${g.w}%`, height: `${g.h}%` }} />
        ))}
      </div>
      <div className="cor-card raised pan-producto-note" data-producto-empty>
        <p className="pan-producto-lead">{w.productoEmpty}</p>
        <p className="pan-muted">{w.productoLater}</p>
      </div>
    </section>
  );
};
