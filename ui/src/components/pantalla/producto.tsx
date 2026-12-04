// PLA-I86-11: Producto, the new screen's third place. Its body is PLA-I86-7's map (ProductoMapa), mounted in the slot
// below: a plain block that does not scroll on its own, so the slot is the scroller (pantalla.css .pan-producto).
import { ProductoMapa } from "@/components/pantalla/producto-mapa";

export const ProductoPlace = () => {
  // A plain scroller: the map is the landmark, with its own title.
  return (
    <div className="pan-producto" data-producto-slot>
      <ProductoMapa />
    </div>
  );
};
