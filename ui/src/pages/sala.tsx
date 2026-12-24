// PLA-I125-5: /ceo/sala/<project>/<initiative>[?pedido=<asked thing>]: the live app of a final review, over the whole page.
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Sala } from "@/components/corriente/sala/sala";
import { api } from "@/lib/api";
import { hrefOf, verOfKey } from "@/lib/corriente";

export function SalaPage() {
  const { slug = "", key = "" } = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const projects = useQuery({ queryKey: ["company"], queryFn: () => api.company(), staleTime: 10_000 }).data?.projects;
  // To the page he came from, by its address; without one, to the initiative, where its review is. Never one step back:
  // every page he opened inside the app is a step of this tab's history too.
  const from = (useLocation().state as { from?: string } | null)?.from;
  const close = () => void navigate(from ?? hrefOf({ slug, ver: verOfKey(key) }));
  return (
    <div className="cor cn" data-corriente="sala">
      <Sala key={`${slug}/${key}`} slug={slug} project={projects?.find((p) => p.slug === slug)?.title} initiative={key} asked={search.get("pedido")} onClose={close} />
    </div>
  );
}
