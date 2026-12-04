// PLA-I86-11 (fork PLA-I3-17): the owner's new screen, three places under one header (docs/screen.md). Reached only with
// the switch on (lib/pantalla SCREEN_PATHS); with it off these routes go home and every other page is unchanged. The
// home is Inicio with either screen.
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { screenApi } from "@/lib/api";
import { words } from "@/lib/i18n";
import { teTocaHead } from "@/lib/pantalla";
import { PANTALLA_WORDS } from "@/lib/pantalla-words";
import { ScreenHeader, SCREEN_QUERY } from "@/components/pantalla/header";
import { TeTocaPlace } from "@/components/pantalla/te-toca";
import { PedirPlace } from "@/components/pantalla/pedir";
import { ProductoPlace } from "@/components/pantalla/producto";
import { Btn } from "@/components/corriente/parts";

export const useScreenRead = () => useQuery({ queryKey: SCREEN_QUERY, queryFn: screenApi.read, refetchInterval: 15_000, staleTime: 5_000 });

const Frame = ({ place, title, sub, children }: { place: string; title: string; sub?: string | null; children: ReactNode }) => {
  const q = useScreenRead();
  return (
    <div className={`cor pan ${q.data?.stopped.paused ? "frozen" : ""}`} data-pantalla={place}>
      <div className="pan-col">
        <ScreenHeader title={title} sub={sub} read={q.data} />
        {children}
      </div>
    </div>
  );
};

export function TeTocaPage() {
  const w = words(PANTALLA_WORDS);
  const q = useScreenRead();
  return (
    <Frame place="te-toca" title={w.teTocaTitle} sub={q.data ? teTocaHead(q.data.cards) : null}>
      {q.data ? (
        <TeTocaPlace read={q.data} />
      ) : q.isError ? (
        <div className="cor-card pan-empty">
          <p className="pan-producto-lead">{w.readError}</p>
          <Btn kind="secondary" onClick={() => void q.refetch()} data-control="reintentar">
            {w.retry}
          </Btn>
        </div>
      ) : (
        <div className="cor-skel pan-skel" role="status" aria-busy="true" aria-label={w.loading} />
      )}
    </Frame>
  );
}

export function PedirPage() {
  const w = words(PANTALLA_WORDS);
  const q = useScreenRead();
  return (
    <Frame place="pedir" title={w.pedirTitle} sub={w.pedirIntro}>
      <PedirPlace paused={!!q.data?.stopped.paused} />
    </Frame>
  );
}

export function ProductoPage() {
  const w = words(PANTALLA_WORDS);
  return (
    <Frame place="producto" title={w.productoTitle}>
      <ProductoPlace />
    </Frame>
  );
}
