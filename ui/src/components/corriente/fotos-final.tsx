// PLA-I109-3: the owner's final card for a whole initiative shows «Fotos del cambio»: every step's own photos of the
// delivered commit, framed on the part that changed, in one gallery (components/corriente/fotos-cambio.tsx). A step
// that changes no screen is one plain line, with no photo frame. No before, no pass state, no regression gallery.
import type { FotosDelCambio } from "@/lib/fotos-cambio";
import { fotosCambioWords, fotosDeIniciativa } from "@/lib/fotos-cambio";
import { FotosCambio } from "./fotos-cambio";
import { Label } from "./parts";

export function FotosFinal({ f }: { f: FotosDelCambio }) {
  const w = fotosCambioWords();
  const view = fotosDeIniciativa(f);
  if (!view) return null;
  return (
    <section className="cor-fotos" aria-label={w.title} data-fotos="cambio">
      {view.fotos.length > 0 && (
        <>
          <Label>{w.title}</Label>
          <FotosCambio fotos={view.fotos} compact />
        </>
      )}
      {view.sinPantalla.length > 0 && (
        <ul className="cor-fotos-sin" aria-label={w.sinPantalla} data-fotos-sin>
          {view.sinPantalla.map((p) => (
            <li key={p.key} className="cor-cap">
              {w.sinPantallaPaso(p.title)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
