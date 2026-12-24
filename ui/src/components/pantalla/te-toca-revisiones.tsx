// PLA-I125-4: the finished initiatives that wait on the owner, over Te toca's piles: the same large card their own page
// shows (Pendiente), with what Plania found. Which ones: the screen's own read; their content: the company's.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useCorrienteActs } from "@/components/corriente/acts";
import { hereLinks } from "@/components/corriente/aqui";
import { Pendiente } from "@/components/corriente/pendiente";
import { api, type ScreenRead } from "@/lib/api";
import { isReview } from "@/lib/pantalla";
import { resultadoWords } from "@/lib/resultado";

export const TeTocaRevisiones = ({ read, focus = null }: { read: ScreenRead; focus?: string | null }) => {
  const acts = useCorrienteActs();
  const ids = read.cards.filter(isReview).map((c) => c.id);
  const company = useQuery({ queryKey: ["company"], queryFn: api.company, staleTime: 10_000, refetchInterval: 20_000 }).data;
  const decisions = company?.decisions ?? [];
  // One answered here stays in place saying what was done, until the page is left.
  const shown = useRef(new Set<string>());
  for (const id of ids) shown.current.add(id);
  const list = acts.decisions.withActed(decisions).filter((d) => ids.includes(d.id) || (!!d.state && shown.current.has(d.id)));
  const box = useRef<HTMLElement>(null);
  const asked = !!focus && list.some((d) => d.id === focus);
  useEffect(() => {
    const el = asked ? box.current?.querySelector<HTMLElement>(`[data-revision="${CSS.escape(focus!)}"]`) : null;
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "start" });
  }, [asked, focus]);
  if (!list.length)
    return ids.length ? (
      <p className="pan-watch-foot" role="status">
        {resultadoWords().loading}
      </p>
    ) : null;
  return (
    <section className="pan-revisiones" ref={box} aria-label={resultadoWords().kicker} data-revisiones={list.length}>
      {list.map((d) => (
        <div key={d.id} tabIndex={-1} data-revision={d.id}>
          <Pendiente d={d} p={company?.projects.find((p) => p.slug === d.project) ?? null} acts={acts} links={hereLinks(d.project ?? "")} big />
        </div>
      ))}
    </section>
  );
};
