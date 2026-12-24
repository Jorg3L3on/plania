// ADR 0025: saving a project's main goal. The sheet Meta (hojas.tsx) calls it.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { GoalWrite } from "@/components/goals/model";
import { ApiError, api, type OrgProject } from "@/lib/api";
import { HOJAS_WORDS } from "@/lib/hojas-words";
import { words } from "@/lib/i18n";

export function useGuardarMeta(p: OrgProject, onDone: () => void) {
  const w = words(HOJAS_WORDS);
  const client = useQueryClient();
  const goalId = p.rumbo?.goal_id ?? null;
  return useMutation({
    mutationFn: (body: GoalWrite) => (goalId ? api.patchGoal(goalId, body) : api.createGoal({ ...body, project: p.slug })),
    onSuccess: () => {
      toast(goalId ? w.goalUpdated : w.goalCreated);
      void client.invalidateQueries({ queryKey: ["company"] });
      void client.invalidateQueries({ queryKey: ["goals"] });
      onDone();
    },
    onError: (e) => toast.error(e instanceof ApiError ? w.goalFailedCode(e.code) : w.goalFailed),
  });
}
