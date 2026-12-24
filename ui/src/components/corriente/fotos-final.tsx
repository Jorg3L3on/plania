// PLA-I109-3: the owner's final card for a whole initiative shows «Fotos del cambio»: every step's own photos of the
// delivered commit, framed on the part that changed, in one gallery (components/corriente/fotos-cambio.tsx). A step
// that changes no screen is one plain line, with no photo frame. No before, no pass state, no regression gallery.
// PLA-I125-5: the live app opens from here, and what he points at on a photo joins what he pointed at there; his answer
// sends both (lib/marcas-revision.ts).
import { useState } from "react";
import { useLocation } from "react-router";
import { toast } from "sonner";
import { marcasDe, useMarcas } from "@/lib/marcas-revision";
import { salaHref, salaWords } from "@/lib/sala";
import type { Foto, FotosDelCambio } from "@/lib/fotos-cambio";
import { fotosCambioWords, fotosDeIniciativa } from "@/lib/fotos-cambio";
import { FotosCambio, type FotoPin } from "./fotos-cambio";
import { Btn, BtnLink, Label } from "./parts";
import { Senaladas } from "./sala/senaladas";

export function FotosFinal({ f, slug }: { f: FotosDelCambio; slug: string }) {
  const s = salaWords();
  const page = useLocation();
  const [pinning, setPinning] = useState(false);
  const marks = useMarcas(slug, f.key);
  const pin = (at: Omit<FotoPin, "n">, foto: Foto) => {
    if (!marcasDe(slug, f.key).add({ ...at, note: "", route: foto.path, ...(foto.step ? { step: foto.step.key } : {}) })) toast.error(s.full);
  };
  const w = fotosCambioWords();
  const view = fotosDeIniciativa(f);
  if (!view) return null;
  return (
    <section className="cor-fotos" aria-label={w.title} data-fotos="cambio">
      {view.fotos.length > 0 && (
        <>
          <Label>{w.title}</Label>
          <FotosCambio
            fotos={view.fotos}
            compact
            pins={marks.flatMap((m, i) => (m.selector ? [] : [{ vista: m.vista, width: m.width, x: m.x, y: m.y, step: m.step, n: i + 1 }]))}
            onPin={pinning ? pin : undefined}
          />
          <div className="sala-entrada">
            <BtnLink to={salaHref(slug, f.key)} state={{ from: page.pathname + page.search }} data-control="probar-en-vivo">
              {s.open}
            </BtnLink>
            <Btn kind={pinning ? "amber" : "quiet"} aria-pressed={pinning} onClick={() => setPinning((x) => !x)} data-control="senalar-foto">
              {pinning ? s.pointing : s.point}
            </Btn>
          </div>
          <Senaladas slug={slug} initiative={f.key} list={marks} />
        </>
      )}
      {/* PLA-I125-6: where the final version has no photo of a screen, the one taken while it was built, with its moment.
          Nothing is pointed at on it: that version is gone. */}
      {view.trabajo.length > 0 && (
        <div data-fotos-trabajo={view.trabajo.length}>
          <Label>{w.workTitle}</Label>
          <FotosCambio fotos={view.trabajo} compact />
        </div>
      )}
      {/* PLA-I121-1: what he saw before he last asked for changes: closed, never the photo the card opens on. */}
      {view.antes.length > 0 && (
        <details className="cor-fotos-antes" data-fotos-antes={view.antes.length}>
          <summary>{w.antes(view.antes.length)}</summary>
          <FotosCambio fotos={view.antes} compact />
        </details>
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
