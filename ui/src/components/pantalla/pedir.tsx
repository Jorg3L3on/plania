// PLA-I86-11 (fork PLA-I3-17; mockup pass 1, item 4): Pedir, the new screen's place to ask. One bar (La corriente's own
// PedirBar, with Preguntar in it) sends through the request route that already exists (POST
// /api/company/projects/:slug/ask). He may add one screenshot from the phone and tap it to put up to six pins, each with
// a note: the pins travel in the request's own words (lib/pantalla requestWithPins), shown as they will arrive in «Lo
// que le llega al equipo», and the picture is attached to the new request through the request pictures route.
// Night look (boards PantallaPedir, PantallaPedirCaptura, PantallaPedirEnviado, MovilPantallaPedir): one glass card,
// 860 px wide, holds the bar with «Para» and the project, the words, the screenshot with its pins and the foot
// (Añadir captura, then the send button); «Lo que le llega al equipo» is a second card once there are words.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangleIcon, CheckIcon, ImagePlusIcon, XIcon } from "lucide-react";
import { useRef, useState } from "react";
import { api, uploadPedidoImage, type AskResult } from "@/lib/api";
import { ASK_MAX, hrefOf, type AskInput } from "@/lib/corriente";
import { words } from "@/lib/i18n";
import { pinAt, PIN_NOTE_MAX, PINS_MAX, requestWithPins, type Pin } from "@/lib/pantalla";
import { PANTALLA_WORDS } from "@/lib/pantalla-words";
import { listedProjects } from "@/lib/proyectos-visibles";
import { pedirFormLine } from "@/lib/pedir-picker";
import { PedirBar } from "@/components/corriente/pedir-bar";
import { Btn } from "@/components/corriente/parts";

type Note = "sent" | "failed" | "question";

export const PedirPlace = ({ paused }: { paused: boolean }) => {
  const w = words(PANTALLA_WORDS);
  const client = useQueryClient();
  const company = useQuery({ queryKey: ["company"], queryFn: api.company, staleTime: 15_000 });
  const projects = listedProjects(company.data?.projects ?? []);
  // PLA-I92-10 (F-5): the form is always drawn. It waited for the company read (up to seconds, or failed with no
  // retry), so /pedir sometimes showed no form at all; now the bar is there, held, with a line saying why.
  const formLine = pedirFormLine({ loading: company.isPending, failed: company.isError, count: projects.length });
  const [shot, setShot] = useState<{ file: File; url: string } | null>(null);
  const [pins, setPins] = useState<Pin[]>([]);
  const [text, setText] = useState("");
  const [note, setNote] = useState<Note | null>(null);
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
        setNote("sent");
        clear();
      } catch {
        setNote("failed");
      }
    } else if (shot && question) setNote("question");
    void client.invalidateQueries({ queryKey: ["company"] });
    return r;
  };
  const sent = requestWithPins(text, pins, ASK_MAX).trim();

  // The screenshot and its pins, inside the bar under the words. A pin's note never sends the request on Enter.
  const shotBlock = shot ? (
    <div className="pan-shot-box" data-shot-box>
      <div className="pan-shot-frame">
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
            {i + 1}
          </span>
        ))}
      </div>
      <section className="pan-pins-col" aria-labelledby="pan-pins-t">
        <div className="pan-pins-head">
          <h2 id="pan-pins-t">{w.pinsTitle}</h2>
          <span className="pan-pins-count" data-pins-count>
            {w.pinsCount(pins.length, PINS_MAX)}
          </span>
        </div>
        {pins.length > 0 && (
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
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.preventDefault();
                  }}
                  data-control="marca-nota"
                />
                <button
                  type="button"
                  className="pan-x round"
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
        )}
        <p className="pan-muted small">{w.shotHint}</p>
        {(full || pins.length >= PINS_MAX) && (
          <p className={`small ${full ? "pan-warn-text" : "pan-muted"}`} role={full ? "alert" : undefined} data-pins-max>
            {w.pinsMax(PINS_MAX)}
          </p>
        )}
        <p className="pan-muted small">{w.shotSent}</p>
        <Btn kind="link" className="pan-link" onClick={clear} data-control="captura-quitar">
          {w.shotRemove}
        </Btn>
      </section>
    </div>
  ) : null;

  const tools = (
    <span className="pan-pedir-tools">
      <Btn kind="secondary" className="pan-shot-add" onClick={() => file.current?.click()} data-control="captura">
        <ImagePlusIcon aria-hidden />
        {w.shot}
      </Btn>
      {note === "question" && (
        <span className="pan-muted small" role="status">
          {w.shotQuestion}
        </span>
      )}
    </span>
  );

  return (
    <div className="pan-pedir" data-pedir-place>
      {note === "sent" && (
        <p className="pan-sent-ok" role="status">
          <CheckIcon aria-hidden />
          {w.shotSent}
        </p>
      )}
      {note === "failed" && (
        <p className="pan-notice amber" role="status">
          <AlertTriangleIcon aria-hidden />
          <span>{w.shotFailed}</span>
        </p>
      )}
      <div className="cor-card pan-pedir-bar" data-pedir-form={formLine ? formLine.state : "ready"}>
        <PedirBar projects={projects} disabled={paused || !projects.length} onAsk={ask} onText={setText} pedirTo={(slug) => hrefOf({ view: "pedir", extra: { p: slug } })} pickLabel={w.forProject} slot={shotBlock} tools={tools} />
        {formLine && (
          <p className="cor-cap" role="status" data-pedir-form-line>
            {formLine.text}{" "}
            {formLine.state === "failed" && (
              <Btn kind="link" onClick={() => void company.refetch()} data-control="pedir-reintentar">
                {formLine.retry}
              </Btn>
            )}
          </p>
        )}
      </div>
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
      {sent && (
        <section className="cor-card pan-sent" aria-labelledby="pan-sent-t">
          <h2 id="pan-sent-t">{w.sentTitle}</h2>
          <pre data-sent>{sent}</pre>
        </section>
      )}
    </div>
  );
};
