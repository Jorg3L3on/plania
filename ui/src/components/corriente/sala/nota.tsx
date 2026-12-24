// PLA-I125-5: what to change in the thing just touched (canvas «Fotos V2», Señalar): beside it on a wide screen, at the
// foot of a narrow one.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Btn, Label } from "../parts";
import { nombreDe, salaWords, type Picked } from "@/lib/sala";

export function Nota({ picked, style, onSave, onCancel }: { picked: Picked; style?: CSSProperties; onSave: (note: string) => void; onCancel: () => void }) {
  const w = salaWords();
  const [note, setNote] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => area.current?.focus(), []);
  const start = (i: number) => {
    setNote(w.quickText[i] ?? "");
    area.current?.focus();
  };
  return (
    <form
      className="sala-nota"
      style={style}
      role="dialog"
      aria-label={nombreDe(picked)}
      onSubmit={(e) => {
        e.preventDefault();
        if (note.trim()) onSave(note.trim());
      }}
      onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onCancel())}
      data-nota
    >
      <Label>{w.picked}</Label>
      <p className="sala-nota-que">{nombreDe(picked)}</p>
      <div className="sala-chips">
        {w.quick.map((q, i) => (
          <button key={q} type="button" className="cor-opt" onClick={() => start(i)}>
            {q}
          </button>
        ))}
      </div>
      <textarea ref={area} className="cor-textarea" rows={2} maxLength={600} value={note} placeholder={w.note} aria-label={w.note} onChange={(e) => setNote(e.target.value)} />
      <div className="sala-nota-acts">
        <Btn kind="primary" type="submit" disabled={!note.trim()} data-control="marca-guardar">
          {w.save}
        </Btn>
        <Btn kind="quiet" onClick={onCancel}>
          {w.cancel}
        </Btn>
      </div>
    </form>
  );
}
