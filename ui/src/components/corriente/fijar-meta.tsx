// A project whose PO waits for a goal sets it in its own row: one sentence. The date, the why and the company goals it
// serves stay in the sheet Meta, one press away.
import type { FormEvent } from "react";
import type { OrgProject } from "@/lib/api";
import { words } from "@/lib/i18n";
import { TODOS_WORDS } from "@/lib/todos-words";
import { Btn } from "./parts";
import { useGuardarMeta } from "./use-guardar-meta";

const GOAL_MAX = 240;

export const FijarMeta = ({ p, text, onText, onMore, onDone }: { p: OrgProject; text: string; onText: (text: string) => void; onMore: () => void; onDone: () => void }) => {
  const w = words(TODOS_WORDS);
  const save = useGuardarMeta(p, onDone);
  const title = text.trim();
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (title && !save.isPending) save.mutate({ title, status: "active" });
  };
  return (
    <form className="tds-forma" onSubmit={send} data-goal={p.slug}>
      <label>
        <span>{w.goalField}</span>
        <input className="cor-input" value={text} maxLength={GOAL_MAX} onChange={(e) => onText(e.target.value)} disabled={save.isPending} data-campo />
      </label>
      <button type="submit" className="tds-act" disabled={save.isPending || !title} data-act="meta">
        {save.isPending ? "…" : w.act.meta}
      </button>
      <Btn kind="link" className="tds-forma-mas" onClick={onMore} data-act="meta-completa">
        {w.goalMore}
      </Btn>
    </form>
  );
};
