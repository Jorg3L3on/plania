// PLA-I125-5: what to change in the thing just touched (canvas «Fotos V2», Señalar): beside it on a wide screen, at the
// foot of a narrow one.
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Btn, Label } from "../parts";
import { nombreDe, salaWords, type Picked } from "@/lib/sala";

export function Nota({ picked, style, onSave, onCancel }: { picked: Picked; style?: CSSProperties; onSave: (note: string) => void; onCancel: () => void }) {
  const w = salaWords();
  const [note, setNote] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  // It opens over the app: the keyboard stays in it, and goes back where it was (PLA-394).
  const box = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const before = document.activeElement;
    area.current?.focus();
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
  const keep = (e: KeyboardEvent) => {
    const all = [...(box.current?.querySelectorAll<HTMLElement>("button:not(:disabled), textarea") ?? [])];
    const edge = e.shiftKey ? all[0] : all.at(-1);
    if (document.activeElement !== edge) return;
    e.preventDefault();
    (e.shiftKey ? all.at(-1) : all[0])?.focus();
  };
  const start = (i: number) => {
    setNote(w.quickText[i] ?? "");
    area.current?.focus();
  };
  return (
    <form
      ref={box}
      className="sala-nota"
      style={style}
      role="dialog"
      aria-modal="true"
      aria-label={nombreDe(picked)}
      onSubmit={(e) => {
        e.preventDefault();
        if (note.trim()) onSave(note.trim());
      }}
      onKeyDown={(e) => {
        if (e.key === "Tab") keep(e);
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onCancel();
      }}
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
