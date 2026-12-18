// PLA-I111-1 («La ruta a medida»): the page of a stop the idea's route leaves out (board IdeaSinDiseno). Its head says
// who left it out and when; the title is the reason in one line («Sin diseño: no cambia ninguna pantalla»); the card
// under it gives the reason whole and what skipping it meant. Data: lib/ficha-paradas.ts skipView.
import { skipView } from "@/lib/ficha-paradas";
import type { PedidoStop } from "@/lib/api";
import type { FichaPageProps } from "./ficha-page";
import { say } from "./ficha-paradas-parts";

export const SaltoPage = (props: FichaPageProps & { stop: PedidoStop }) => {
  const v = skipView(props.d, props.stop, props.fmt);
  if (!v) return null;
  const t = say();
  return (
    <>
      {props.head(v.title, { eye: v.eye })}
      <div className="fp-body" data-parada={props.stop} data-saltada>
        <section className="fp-card fp-salto">
          <h4 className="fi-mono fp-cap">{t.skipWhyCap}</h4>
          <p className="fp-txt">{v.why ?? t.skipNoWhy}</p>
          {v.line && <p className="fp-txt fp-salto-line">{v.line}</p>}
        </section>
      </div>
    </>
  );
};
