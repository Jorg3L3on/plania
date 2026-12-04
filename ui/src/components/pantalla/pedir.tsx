// PLA-I86-11 (fork PLA-I3-17; mockup pass 1, item 4): Pedir, the new screen's place to ask. One bar (La corriente's own
// PedirBar, with Preguntar in it) sends through the request route that already exists (POST
// /api/company/projects/:slug/ask). He may add one screenshot from the phone and tap it to put up to six pins, each with
// a note: the pins travel in the request's own words (lib/pantalla requestWithPins), shown as they will arrive in «Lo
// que le llega al equipo», and the picture is attached to the new request through the request pictures route.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ImagePlusIcon, XIcon } from "lucide-react";
import { useRef, useState } from "react";
import { api, uploadPedidoImage, type AskResult } from "@/lib/api";
import { ASK_MAX, hrefOf, type AskInput } from "@/lib/corriente";
import { words } from "@/lib/i18n";
import { pinAt, PIN_NOTE_MAX, PINS_MAX, requestWithPins, type Pin } from "@/lib/pantalla";
import { PANTALLA_WORDS } from "@/lib/pantalla-words";
import { listedProjects } from "@/lib/proyectos-visibles";
import { PedirBar } from "@/components/corriente/pedir-bar";
import { Btn } from "@/components/corriente/parts";

export const PedirPlace = ({ paused }: { paused: boolean }) => {
  const w = words(PANTALLA_WORDS);
  const client = useQueryClient();
  const company = useQuery({ queryKey: ["company"], queryFn: api.company, staleTime: 15_000 });
  const projects = listedProjects(company.data?.projects ?? []);
  const [shot, setShot] = useState<{ file: File; url: string } | null>(null);
  const [pins, setPins] = useState<Pin[]>([]);
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const img = useRef<HTMLImageElement>(null);

  const clear = () => {
    if (shot) URL.revokeObjectURL(shot.url);
    setShot(null);
    setPins([]);
    setFull(false);
  };
  const ask = async (slug: string, input: AskInput): Promise<AskResult> => {
    const question = input.mode === "pregunta";
    const withShot = !!shot && !question;
    const r = await api.askProject(slug, withShot ? { ...input, text: requestWithPins(input.text, pins, ASK_MAX) } : input);
    if (withShot && r.key) {
      try {
        await uploadPedidoImage(slug, r.key, shot.file);
        setNote(w.shotSent);
        clear();
      } catch {
        setNote(w.shotFailed);
      }
    } else if (shot && question) setNote(w.shotQuestion);
    void client.invalidateQueries({ queryKey: ["company"] });
    return r;
  };
  const sent = requestWithPins(text, pins, ASK_MAX).trim();

  return (
    <div className="pan-pedir" data-pedir-place>
      {projects.length > 0 && (
        <div className="pan-pedir-bar">
          <PedirBar projects={projects} disabled={paused} onAsk={ask} onText={setText} pedirTo={(slug) => hrefOf({ view: "pedir", extra: { p: slug } })} />
        </div>
      )}
      <input
        ref={file}
        className="pan-file"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label={w.shot}
        tabIndex={-1}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          clear();
          setNote(null);
          setShot({ file: f, url: URL.createObjectURL(f) });
        }}
        data-control="captura-archivo"
      />
      <div className="pan-pedir-grid">
        <section className="cor-card pan-sent" aria-labelledby="pan-sent-t">
          <h2 id="pan-sent-t">{w.sentTitle}</h2>
          <pre data-sent>{sent || w.pedirIntro}</pre>
        </section>
        <section className="pan-shot-col" aria-label={w.shot}>
          {!shot ? (
            <button type="button" className="pan-shot-add" onClick={() => file.current?.click()} data-control="captura">
              <ImagePlusIcon aria-hidden />
              <b>{w.shot}</b>
              <span>{w.shotHint}</span>
            </button>
          ) : (
            <div className="pan-phone">
              <div className="pan-shot">
                <img
                  ref={img}
                  src={shot.url}
                  alt={w.shot}
                  onClick={(e) => {
                    if (!img.current) return;
                    if (pins.length >= PINS_MAX) return setFull(true);
                    setPins([...pins, { ...pinAt(e.clientX, e.clientY, img.current.getBoundingClientRect()), note: "" }]);
                  }}
                  data-shot
                />
                {pins.map((p, i) => (
                  <span key={i} className="pan-pin" style={{ left: `${p.x}%`, top: `${p.y}%` }} aria-hidden>
                    <i>{i + 1}</i>
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>
        <section className="pan-pins-col" aria-labelledby="pan-pins-t">
          <div className="pan-pins-head">
            <h2 id="pan-pins-t">{w.pinsTitle}</h2>
            <span className="pan-muted small" data-pins-count>
              {w.pinsCount(pins.length, PINS_MAX)}
            </span>
          </div>
          <p className="pan-muted small">{w.shotHint}</p>
          <ol className="pan-pins">
            {pins.map((p, i) => (
              <li key={i} className="pan-pin-row">
                <span className="pan-pin-n" aria-hidden>
                  {i + 1}
                </span>
                <input
                  className="cor-input"
                  value={p.note}
                  maxLength={PIN_NOTE_MAX}
                  placeholder={w.pinPlaceholder}
                  aria-label={w.pinNote(i + 1)}
                  onChange={(e) => setPins(pins.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))}
                  data-control="marca-nota"
                />
                <button
                  type="button"
                  className="pan-x"
                  aria-label={w.pinRemove(i + 1)}
                  onClick={() => {
                    setPins(pins.filter((_, j) => j !== i));
                    setFull(false);
                  }}
                  data-control="marca-quitar"
                >
                  <XIcon aria-hidden />
                </button>
              </li>
            ))}
          </ol>
          {(full || pins.length >= PINS_MAX) && (
            <p className={`small ${full ? "pan-warn-text" : "pan-muted"}`} role={full ? "alert" : undefined} data-pins-max>
              {w.pinsMax(PINS_MAX)}
            </p>
          )}
          {shot && (
            <div className="pan-acts">
              <Btn kind="secondary" onClick={clear} data-control="captura-quitar">
                {w.shotRemove}
              </Btn>
            </div>
          )}
          {note ? (
            <p className="pan-muted small" role="status">
              {note}
            </p>
          ) : shot ? (
            <p className="pan-muted small">{w.shotSent}</p>
          ) : null}
        </section>
      </div>
    </div>
  );
};
