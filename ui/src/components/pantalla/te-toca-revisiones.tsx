// PLA-I125-4: the finished initiatives that wait on the owner, over Te toca's piles: the same large card their own page
// shows (Pendiente), with what Plania found. Which ones: the screen's own read; their content: the company's.
import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { useCorrienteActs } from "@/components/corriente/acts";
import { hereLinks } from "@/components/corriente/aqui";
import { Pendiente } from "@/components/corriente/pendiente";
import { api, type ScreenRead } from "@/lib/api";
import { isReview } from "@/lib/pantalla";
import { resultadoWords } from "@/lib/resultado";
import { useLive } from "@/lib/live";
import { pollMs } from "@/lib/refresco";
import { useLlegar } from "@/lib/use-llegar";

export const TeTocaRevisiones = ({ read, focus = null }: { read: ScreenRead; focus?: string | null }) => {
  const acts = useCorrienteActs();
  const ids = read.cards.filter(isReview).map((c) => c.id);
  const { connected } = useLive();
  const company = useQuery({ queryKey: ["company"], queryFn: api.company, staleTime: 10_000, refetchInterval: pollMs(connected, 20_000) }).data;
  const decisions = company?.decisions ?? [];
  // One answered here stays in place saying what was done, until the page is left.
  const shown = useRef(new Set<string>());
  for (const id of ids) shown.current.add(id);
  const list = acts.decisions.withActed(decisions).filter((d) => ids.includes(d.id) || (!!d.state && shown.current.has(d.id)));
  const box = useRef<HTMLElement>(null);
  const asked = !!focus && list.some((d) => d.id === focus);
  useLlegar(box, asked ? `[data-revision="${CSS.escape(focus!)}"]` : null, "start", (el) => el.focus({ preventScroll: true }));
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
