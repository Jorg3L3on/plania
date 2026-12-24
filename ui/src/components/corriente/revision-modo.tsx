// PLA-I125-4: «Cómo revisas»: what a finished initiative opens with, kept with the owner on the server
// (src/screen/review-mode.ts). The hook every card reads, and the section of Ajustes that sets it.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { ajustesWords } from "@/lib/ajustes";
import { words } from "@/lib/i18n";
import { PARTS } from "@/lib/corriente-parts-words";
import { REVIEW_MODES, resultadoWords, type ReviewMode } from "@/lib/resultado";

const KEY = ["review-mode"];
const useRead = (enabled = true) => useQuery({ queryKey: KEY, queryFn: api.reviewMode, staleTime: 60_000, enabled });

/** The stored choice; null only while it is being read. One that could not be read is the default: the card never waits on it. */
export function useReviewMode(enabled = true): { mode: ReviewMode | null } {
  const q = useRead(enabled);
  return { mode: q.data?.review ?? (q.isError ? "wrong" : null) };
}

export function ComoRevisas() {
  const client = useQueryClient();
  const q = useRead();
  const w = resultadoWords();
  const save = useMutation({
    mutationFn: (m: ReviewMode) => api.setReviewMode(m),
    onSuccess: (r) => {
      client.setQueryData(KEY, r);
      toast(ajustesWords().guardado);
    },
  });
  // The one just tapped shows at once; a save that fails goes back to the stored one.
  const now = save.isPending ? save.variables : q.data?.review;
  return (
    <section className="aj-card" aria-labelledby="ajustes-revisar-h" id="ajustes-revisar" data-ajustes="revisar">
      <div className="aj-card-head">
        <div className="aj-card-tx">
          <h2 id="ajustes-revisar-h" className="aj-h2">
            {w.modeTitle}
          </h2>
          <p className="aj-lead">{w.modeText}</p>
        </div>
      </div>
      {q.isError && !now ? (
        <div role="alert" data-error={w.modeTitle}>
          <p className="aj-p">{words(PARTS).readError(w.modeTitle)}</p>
          <div className="aj-acts">
            <button type="button" className="aj-btn sec" onClick={() => void q.refetch()}>
              {words(PARTS).retry}
            </button>
          </div>
        </div>
      ) : (
        <div className="aj-modos" role="radiogroup" aria-label={w.modeTitle} aria-busy={q.isPending || save.isPending}>
          {REVIEW_MODES.map((m) => (
            <label key={m} className="aj-modo" data-modo={m}>
              <input type="radio" name="como-revisas" value={m} checked={now === m} disabled={!now || save.isPending} onChange={() => save.mutate(m)} />
              <span>
                <b>
                  {w.mode[m]}
                  {m === "wrong" && <small>{w.modeDefault}</small>}
                </b>
                <span>{w.modeHint[m]}</span>
              </span>
            </label>
          ))}
        </div>
      )}
      {save.isError && (
        <p className="aj-p" role="alert">
          {w.modeFailed}
        </p>
      )}
    </section>
  );
}
