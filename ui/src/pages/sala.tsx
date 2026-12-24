// PLA-I125-5: /ceo/sala/<project>/<initiative>[?pedido=<asked thing>]: the live app of a final review, over the whole page.
// PLA-I125-4: with the review's own buttons under the thing being looked at, so he can decide without going back.
import { useEffect } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { useCorrienteActs } from "@/components/corriente/acts";
import { Elige, Veredicto } from "@/components/corriente/resultado";
import { Sala } from "@/components/corriente/sala/sala";
import { api } from "@/lib/api";
import { hrefOf, verOfKey } from "@/lib/corriente";
import { marcasDe } from "@/lib/marcas-revision";
import { resultadoDe } from "@/lib/resultado";

export function SalaPage() {
  const { slug = "", key = "" } = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const company = useQuery({ queryKey: ["company"], queryFn: () => api.company(), staleTime: 10_000 }).data;
  const acts = useCorrienteActs();
  // To the page he came from, by its address; without one, to the initiative, where its review is. Never one step back:
  // every page he opened inside the app is a step of this tab's history too.
  const from = (useLocation().state as { from?: string } | null)?.from;
  const close = () => void navigate(from ?? hrefOf({ slug, ver: verOfKey(key) }));
  const reviews = acts.decisions.withActed(company?.decisions ?? []).filter((x) => x.project === slug && x.resultado?.key === key);
  const d = reviews.find((x) => !x.state);
  const r = d && resultadoDe(d);
  // Answered from here: what he pointed at went with it, and there is nothing left to do on this page.
  const answered = !d && reviews.some((x) => company?.decisions.some((y) => y.id === x.id && !y.state));
  useEffect(() => {
    if (!answered) return;
    marcasDe(slug, key).clear();
    close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answered]);
  const error = d && acts.decisions.errors[d.id];
  return (
    <div className="cor cn" data-corriente="sala">
      <Sala
        key={`${slug}/${key}`}
        slug={slug}
        project={company?.projects.find((p) => p.slug === slug)?.title}
        initiative={key}
        asked={search.get("pedido")}
        onClose={close}
        actions={
          d && r
            ? (asked) => {
                const item = r.items.find((i) => i.key === asked.id && i.state !== "there");
                return (
                  <>
                    {item && <Elige slug={slug} r={r} item={item} />}
                    <Veredicto d={d} r={r} acts={acts} />
                    {error && (
                      <p className="cor-state bad" role="alert">
                        {error}
                      </p>
                    )}
                  </>
                );
              }
            : undefined
        }
      />
    </div>
  );
}
