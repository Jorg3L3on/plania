// PLA-I94-2: the initiative ficha's Resumen page. Stub until the ticket is built: the old Ahora and delivery.
import type { ReactNode } from "react";
import type { FichaPageProps } from "./ficha-page";

export const ResumenPage = ({ legacy, recorrido }: FichaPageProps & { recorrido: ReactNode }) => (
  <>
    {legacy.ahora}
    <div className="fi-scroll">
      {recorrido}
      {legacy.delivery}
    </div>
  </>
);
