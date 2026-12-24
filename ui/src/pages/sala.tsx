// PLA-I125-5: /ceo/sala/<project>/<initiative>[?pedido=<asked thing>]: the live app of a final review, over the whole page.
import { useNavigate, useParams, useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Sala } from "@/components/corriente/sala/sala";
import { api } from "@/lib/api";
import { SCREEN_PATHS } from "@/lib/pantalla";

export function SalaPage() {
  const { slug = "", key = "" } = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const projects = useQuery({ queryKey: ["company"], queryFn: () => api.company(), staleTime: 10_000 }).data?.projects;
  // Back to where he came from; opened from a link of its own, to what waits for him.
  const close = () => void ((window.history.state as { idx?: number } | null)?.idx ? navigate(-1) : navigate(SCREEN_PATHS.teToca));
  return (
    <div className="cor cn" data-corriente="sala">
      <Sala key={`${slug}/${key}`} slug={slug} project={projects?.find((p) => p.slug === slug)?.title} initiative={key} asked={search.get("pedido")} onClose={close} />
    </div>
  );
}
