// PLA-I123-3: the Morning brief on its own page (/brief). It was a tab of Proyectos (/ceo?v=brief, PLA-I63); that address
// still lands here (pages/ceo.tsx). The brief itself is components/corriente/brief.tsx, unchanged: this is its frame, with
// what the tab had around it (the company's read for Asistente's notices, and the line that says everything is stopped).
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { SLEEPY, useCorrienteActs } from "@/components/corriente/acts";
import { BriefPlace } from "@/components/corriente/brief";
import { Btn } from "@/components/corriente/parts";
import { ApiError, api, type OrgCompany } from "@/lib/api";
import { CORRIENTE_PAGE } from "@/lib/corriente-page-words";
import { words } from "@/lib/i18n";
import { keepRead, lastRead } from "@/lib/last-read";
import { useLive } from "@/lib/live";
import { pollMs } from "@/lib/refresco";
import { useMinute } from "@/lib/use-minute";

const LAST_READ_MS = 30 * 60_000;

export const BriefPage = () => {
  const w = words(CORRIENTE_PAGE);
  const now = useMinute();
  const { refresh } = useCorrienteActs();
  const { connected } = useLive();
  // The same read as Proyectos (one cache): the last one paints at once while the fresh one loads (PLA-74).
  const company = useQuery({
    queryKey: ["company"],
    queryFn: () => api.company().then((c) => (keepRead("company", c), c)),
    staleTime: 10_000,
    refetchInterval: pollMs(connected, 20_000),
    placeholderData: () => lastRead<OrgCompany>("company", LAST_READ_MS),
  }).data;
  const resume = useMutation({
    mutationFn: () => api.setCompanyPaused(false),
    onError: (e) => toast.error(e instanceof ApiError ? w.resumeFailed(e.code) : SLEEPY),
    onSettled: refresh,
  });
  return (
    <div className="cor cn" data-corriente="brief">
      <span className="cor-aura" aria-hidden />
      {company?.company.paused && (
        <div className="cor-notice amber" role="status" data-banner="paused">
          <span>{w.companyStopped}</span>
          <Btn kind="amber" small disabled={resume.isPending} onClick={() => resume.mutate()} data-control="reanudar-compania">
            {resume.isPending ? w.resuming : w.resumeCompany}
          </Btn>
        </div>
      )}
      <div className="cor-main">
        <BriefPlace now={now} timeZone={company?.week.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone} asistente={company?.asistente ?? null} />
      </div>
    </div>
  );
};
