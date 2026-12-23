// PLA-I123: what Te toca shows under its three piles (components/pantalla/te-toca-abajo.tsx). Pure: tested without a
// browser (test/te-toca-abajo.test.ts).
import type { ConsultaAnswer, ConsultaView, Decision } from "./api.js";

type Answered = ConsultaView & { answer: ConsultaAnswer };

/** The newest answered questions across the projects given, newest first. */
export function newestAnswers<P>(reads: readonly { project: P; consultas: readonly ConsultaView[] }[], max = 3): { project: P; consulta: Answered }[] {
  return reads
    .flatMap(({ project, consultas }) => consultas.filter((c): c is Answered => !!c.answer).map((consulta) => ({ project, consulta })))
    .sort((a, b) => (b.consulta.answered_at ?? "").localeCompare(a.consulta.answered_at ?? ""))
    .slice(0, max);
}

/** The ideas left on Plania Light (id x-<its id>) that belong to no project here, so no project's page shows them. */
export function looseLightIdeas(decisions: readonly Decision[], slugs: readonly string[]): Decision[] {
  return decisions.filter((d) => d.id.startsWith("x-") && (!d.project || !slugs.includes(d.project)));
}
