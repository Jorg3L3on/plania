// PLA-I125-5: what the owner has pointed at on this review, on its photos and on the live app: one list, each with what to
// change, until his answer sends it.
import type { ReactNode } from "react";
import { Btn, Label } from "../parts";
import { marcasDe, type MarcaPuesta } from "@/lib/marcas-revision";
import { salaWords } from "@/lib/sala";

export function Senaladas({ slug, initiative, list, children }: { slug: string; initiative: string; list: MarcaPuesta[]; children?: ReactNode }) {
  const w = salaWords();
  if (!list.length) return null;
  const marcas = marcasDe(slug, initiative);
  return (
    <section className="sala-marcas" aria-label={w.marks(list.length)} data-marcas-list={list.length}>
      <Label as="h3">{w.marks(list.length)}</Label>
      <ol className="cor-marcas">
        {list.map((m, i) => (
          <li key={m.id} data-marca={m.selector ? "vivo" : "foto"}>
            <b aria-hidden>{i + 1}</b>
            <div className="sala-marca">
              <input className="cor-input" value={m.note} maxLength={600} placeholder={w.note} aria-label={w.markNote(i + 1)} onChange={(e) => marcas.set(m.id, { note: e.target.value })} />
              <span className="sala-marca-de">
                {m.text ? `«${m.text.length > 60 ? `${m.text.slice(0, 57)}…` : m.text}» · ` : ""}
                {m.selector ? w.inApp : w.onPhoto}
                {m.saving && ` · ${w.savingPhoto}`}
              </span>
            </div>
            <Btn kind="quiet" small aria-label={w.markRemove(i + 1)} onClick={() => marcas.remove(m.id)}>
              ×
            </Btn>
          </li>
        ))}
      </ol>
      {children}
    </section>
  );
}
