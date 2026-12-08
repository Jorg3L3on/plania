// PLA-I94-4 (PLA-IDEA44, canvas pass 2): the pages of the initiative's stops. The idea's six (Buzón, Entendido,
// Investigación, Diseño, Plan, Lista: ficha-paradas-idea.tsx) and the initiative's two (Construcción, Publicado:
// ficha-paradas-obra.tsx). Each starts with the page head (who, when, how long, a link to the stop's doc) and fits
// 1440×800 and 1280×720 without a scroll: the data and the density are lib/ficha-paradas.ts.
import type { FichaPageProps } from "./ficha-page";
import { BuzonPage, DisenoPage, EntendidoPage, InvestigacionPage, ListaPage, PlanPage } from "./ficha-paradas-idea";
import { ObraPage, PublicadoPage } from "./ficha-paradas-obra";

export const ParadaPage = (props: FichaPageProps) => {
  switch (props.page) {
    case "buzon":
      return <BuzonPage {...props} />;
    case "entendido":
      return <EntendidoPage {...props} />;
    case "investigacion":
      return <InvestigacionPage {...props} />;
    case "diseno":
      return <DisenoPage {...props} />;
    case "plan":
      return <PlanPage {...props} />;
    case "lista":
      return <ListaPage {...props} />;
    case "construccion":
      return <ObraPage {...props} />;
    default:
      return <PublicadoPage {...props} />;
  }
};
