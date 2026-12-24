// PLA-I120-3: a question of Todos answered in its own row, with the calls Te toca already makes: a plain question is one
// field and «Responder»; a choice, a plan, a step of his or a lesson brings its own card (pendiente.tsx).
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { OrgProject } from "@/lib/api";
import { words } from "@/lib/i18n";
import type { TodoItem } from "@/lib/todos";
import { TODOS_WORDS } from "@/lib/todos-words";
import type { CorrienteActs } from "./acts";
import { Pendiente, type PendLinks } from "./pendiente";

const ANSWER_MAX = 2000;

export const Responder = ({ p, item, acts, links, text, onText, onDone }: { p: OrgProject; item: TodoItem; acts: CorrienteActs; links: PendLinks; text: string; onText: (text: string) => void; onDone: () => void }) => {
  const w = words(TODOS_WORDS);
  const [sent, setSent] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;
  const d = item.decisions[0] ?? null;
  const lever = item.cosa?.palanca ?? null;
  // A request's own question is no decision: it is answered on the request.
  const ask = !d && lever?.kind === "responder" ? lever : null;
  const key = ask ? `pedido-${ask.key}:answer` : null;
  const plain = !!ask || (d?.kind === "question" && !d.options?.length && d.actions.includes("responder"));
  const busy = ask ? acts.busy === key : acts.decisions.busy?.id === d?.id;
  const error = (key ? acts.failed[key] : d ? acts.decisions.errors[d.id] : null) || null;
  // Once the answer is in, the row closes; a refusal keeps it open with the words he wrote.
  useEffect(() => {
    if (sent && !busy) {
      if (error) setSent(false);
      else if (ask || !d || d.state) done.current();
    }
  }, [sent, busy, error, ask, d]);
  if (!plain)
    return d ? (
      <div className="tds-tarjeta">
        <Pendiente d={d} p={p} acts={acts} links={links} here />
      </div>
    ) : null;
  const send = (e: FormEvent) => {
    e.preventDefault();
    const said = text.trim();
    if (said.length < 2 || busy) return;
    if (ask) acts.answerQuestion(p.slug, ask.key, ask.question, said);
    else if (d) acts.decisions.decide(d, { action: "responder", text: said }, "responder");
    setSent(true);
  };
  const body = ask ? item.hint : d?.body?.trim() || d?.title;
  const aside = d?.detail && d.detail !== body ? d.detail : null;
  return (
    <form className="tds-forma" onSubmit={send} data-answer={item.id}>
      {body && body !== item.title && <p>{body}</p>}
      {aside && <p className="aparte">{aside}</p>}
      <textarea className="cor-textarea" rows={2} value={text} maxLength={ANSWER_MAX} placeholder={w.yourAnswerHint} aria-label={w.yourAnswer} onChange={(e) => onText(e.target.value)} disabled={busy} data-campo />
      <button type="submit" className="tds-act" disabled={busy || text.trim().length < 2} data-action="responder">
        {busy ? "…" : w.send}
      </button>
      {error && (
        <p className="bad" role="alert">
          {error}
        </p>
      )}
    </form>
  );
};
