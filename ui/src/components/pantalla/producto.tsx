// PLA-I86-11: Producto, the new screen's third place. Its body is PLA-I86-7's map (ProductoMapa), mounted in the slot
// below: a plain block that does not scroll on its own, so the slot is the scroller (pantalla.css .pan-producto).
import { words } from "@/lib/i18n";
import { PANTALLA_WORDS } from "@/lib/pantalla-words";
import { ProductoMapa } from "@/components/pantalla/producto-mapa";

export const ProductoPlace = () => {
  const w = words(PANTALLA_WORDS);
  return (
    <section className="pan-producto" aria-label={w.productoTitle} data-producto-slot>
      <ProductoMapa />
    </section>
  );
};
