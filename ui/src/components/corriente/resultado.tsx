// PLA-I125-4: a finished initiative's card (canvas «Fotos V2», boards 1 to 3). Plania already tested it: the card shows
// each thing that is not right, with its photo framed on it, one sentence and what to do about it; what is right folds
// into one line. «Ver las fotos» swaps the rows for one photo per asked thing. The same buttons close the three ways of
// looking at it: here, over the photos, and beside the live app (pages/sala.tsx). Logic and words: lib/resultado.ts.
import { useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import type { Decision } from "@/lib/api";
import { AL_FINAL_WORDS } from "@/lib/al-final";
import { elegir, useElegidas } from "@/lib/elegidas";
import type { Foto, Width } from "@/lib/fotos-cambio";
import { escaleraWords, queVes } from "@/lib/escalera";
import { words } from "@/lib/i18n";
import { marcasDe, paraMandar, useMarcas } from "@/lib/marcas-revision";
import {
  anchosDe,
  botones,
  cambiado,
  comprobado,
  conPalabras,
  eleccionDe,
  fotoDe,
  fotoEn,
  noQuedo,
  notaRevisor,
  quedo,
  resultadoWords,
  sinComprobar,
  vistaInicial,
  type ItemState,
  type Resultado,
  type ResultadoItem,
  type ReviewMode,
} from "@/lib/resultado";
import { salaHref, salaWords } from "@/lib/sala";
import type { CorrienteActs } from "./acts";
import { Cerca, Grande, type FotoPin } from "./fotos-cambio";
import { FotosFinal } from "./fotos-final";
import { Btn, BtnLink, Opt } from "./parts";
import { Senaladas } from "./sala/senaladas";

const ICONO: Record<ItemState, string> = { there: "✓", half: "!", missing: "×", unsure: "?" };
const Marca = ({ state }: { state: ItemState }) => (
  <i className="res-marca" data-state={state} role="img" aria-label={resultadoWords().state[state]}>
    {ICONO[state]}
  </i>
);

/** What to do about one thing that is not right. The card, the photos and the live app share the choice. */
export function Elige({ slug, r, item, disabled }: { slug: string; r: Resultado; item: ResultadoItem; disabled?: boolean }) {
  const w = resultadoWords();
  const now = eleccionDe(useElegidas(slug, r), item.key, r);
  return (
    <div className="res-elige" role="group" aria-label={w.choose(item.name)}>
      <Opt on={now === "fix"} disabled={disabled} onClick={() => elegir(slug, r, item.key, "fix")} data-elige="fix">
        {w.fixIt}
      </Opt>
      <Opt on={now === "bien"} disabled={disabled} onClick={() => elegir(slug, r, item.key, "bien")} data-elige="bien">
        {w.fine}
      </Opt>
    </div>
  );
}

/** The verdict: fix what they chose, approve as it is, or say something else. */
export function Veredicto({ d, r, acts, publicar = null }: { d: Decision; r: Resultado; acts: CorrienteActs; publicar?: string | null }) {
  const w = resultadoWords();
  const navigate = useNavigate();
  const slug = d.project ?? "";
  const marks = paraMandar(useMarcas(slug, r.key));
  const chosen = useElegidas(slug, r);
  const [own, setOwn] = useState(false);
  const [text, setText] = useState("");
  const busy = acts.decisions.busy?.id === d.id;
  const b = botones(r, chosen, marks);
  const approves = b.main.does === "approve";
  const said = text.trim();
  return (
    <div className="res-veredicto">
      <div className="cor-acts">
        <Btn kind="primary" disabled={busy || (approves && b.held)} onClick={() => acts.decisions.decide(d, b.main.input, "resultado")} data-action={approves ? "aprobar" : "arreglar"}>
          {busy ? "…" : b.main.label}
        </Btn>
        {b.anyway && (
          <Btn kind="secondary" disabled={busy || b.held} onClick={() => acts.decisions.decide(d, b.anyway!.input, "resultado")} data-action="aprobar">
            {b.anyway.label}
          </Btn>
        )}
        {approves && publicar && (
          <Btn
            kind="secondary"
            disabled={busy || b.held}
            title={words(AL_FINAL_WORDS).aprobarPublicarHint}
            onClick={() => {
              acts.decisions.decide(d, b.main.input, "aprobar-publicar");
              void navigate(publicar);
            }}
            data-action="aprobar-publicar"
          >
            {words(AL_FINAL_WORDS).aprobarPublicar}
          </Btn>
        )}
        <Btn kind="secondary" aria-expanded={own} disabled={busy} onClick={() => setOwn((x) => !x)} data-action="otros">
          {w.other}
        </Btn>
      </div>
      {b.held && (
        <p className="cor-cap" role="status" data-marcas-pendientes={marks.length}>
          {b.main.does === "fix" ? w.held : w.heldOther}
        </p>
      )}
      {own && (
        <form
          className="cor-ajuste-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (said.length >= 2) acts.decisions.decide(d, conPalabras(r, chosen, marks, said), "resultado");
          }}
        >
          <textarea className="cor-textarea" rows={2} value={text} maxLength={2000} placeholder={w.otherPlaceholder} aria-label={w.otherPlaceholder} onChange={(e) => setText(e.target.value)} autoFocus />
          <Btn kind="secondary" type="submit" disabled={busy || said.length < 2} data-action="mandar-otros">
            {w.send}
          </Btn>
        </form>
      )}
    </div>
  );
}

// The shape of every photo on the card, so they line up (boards 1 and 2).
const FORMA = 2;
const Marco = ({ f, name, pins, onOpen }: { f: Foto; name: string; pins: FotoPin[]; onOpen: (f: Foto, el: HTMLElement) => void }) => (
  <button type="button" className="fc-marco" aria-label={resultadoWords().large(name)} onClick={(e) => onOpen(f, e.currentTarget)} data-control="fotos-grande">
    <Cerca f={f} pins={pins} shape={FORMA} />
  </button>
);
/** Where a photo would go. One that shows the page without the thing opens large, to see it is not there. */
const SinFoto = ({ text, f = null, name, falta = false, onOpen }: { text: string; f?: Foto | null; name: string; falta?: boolean; onOpen: (f: Foto, el: HTMLElement) => void }) =>
  f ? (
    <button type="button" className="res-sinfoto" data-falta={falta || undefined} aria-label={`${text}. ${resultadoWords().large(name)}`} onClick={(e) => onOpen(f, e.currentTarget)} data-control="fotos-grande">
      {text}
    </button>
  ) : (
    <div className="res-sinfoto" data-falta={falta || undefined}>
      {text}
    </div>
  );

export function CardResultado({ d, r, mode, acts, publicar = null, children }: { d: Decision; r: Resultado; mode: ReviewMode; acts: CorrienteActs; publicar?: string | null; children?: ReactNode }) {
  const w = resultadoWords();
  const page = useLocation();
  const slug = d.project ?? "";
  const marks = useMarcas(slug, r.key);
  const [view, setView] = useState<ReviewMode>(() => vistaInicial(mode, r));
  const [width, setWidth] = useState<Width>("desktop");
  const [large, setLarge] = useState<Foto | null>(null);
  const from = useRef<HTMLElement | null>(null);
  const busy = acts.decisions.busy?.id === d.id;
  const tested = r.state === "ready";
  const wrong = noQuedo(r);
  // PLA-I125-6: on a second round, only what is different from what they had already seen; the rest is one line.
  const again = cambiado(r);
  const right = again ? quedo(r).filter((i) => !again.includes(i)) : quedo(r);
  // PLA-I125-7: what could not be checked goes after what is not right: it is theirs to look at.
  const unsure = sinComprobar(r);
  const shown = again ?? [...wrong, ...unsure];
  const waived = r.round?.waived.length ?? 0;
  const noLive = r.proof?.live ?? null;
  const widths = anchosDe(r);
  const at: Width = widths.includes(width) ? width : (widths[0] ?? "desktop");
  const nota = notaRevisor(r);
  const e = escaleraWords();
  const conFoto = r.items.find((i) => fotoDe(i)) ?? null;
  const primera = conFoto && fotoDe(conFoto);
  const live = { to: salaHref(slug, r.key), state: { from: page.pathname + page.search } };

  const sizeOf = (f: Foto): Width => (f.viewport === "phone" ? "phone" : "desktop");
  const pinsOf = (f: Foto): FotoPin[] => marks.flatMap((m, i) => (m.selector || m.vista !== f.key || m.width !== sizeOf(f) ? [] : [{ vista: m.vista, width: m.width, x: m.x, y: m.y, step: m.step, n: i + 1 }]));
  const open = (f: Foto, el: HTMLElement) => {
    from.current = el;
    setLarge(f);
  };
  const close = () => {
    setLarge(null);
    const el = from.current;
    requestAnimationFrame(() => el?.focus());
  };
  const pin = (f: Foto) => (x: number, y: number) => {
    if (!marcasDe(slug, r.key).add({ vista: f.key, width: sizeOf(f), x, y, note: "", route: f.path, ...(f.step ? { step: f.step.key } : {}) })) toast.error(salaWords().full);
  };
  const sinFoto = (i: ResultadoItem) => (i.state === "missing" ? w.notOnPage : w.noPhoto);

  const rows = (
    <ul className="res-filas" data-no-quedo={wrong.length} data-sin-comprobar={unsure.length || undefined} data-cambiado={again?.length}>
      {shown.map((i) => {
        const f = fotoDe(i);
        return (
          <li key={i.key} className="res-fila" data-item={i.key} data-state={i.state}>
            {f ? <Marco f={f} name={i.name} pins={pinsOf(f)} onOpen={open} /> : <SinFoto f={fotoEn(i, "desktop") ?? fotoEn(i, "phone")} name={i.name} falta={i.state === "missing"} onOpen={open} text={sinFoto(i)} />}
            <div className="res-que">
              <h3>
                <Marca state={i.state} />
                <span>{w.itemTitle(i.name, i.state)}</span>
              </h3>
              <p>{comprobado(i)}</p>
              {i.findings.length > 1 && (
                <details className="res-mas">
                  <summary>{w.more(i.findings.length - 1)}</summary>
                  <ul>
                    {i.findings
                      .filter((x) => x.sentence !== i.sentence)
                      .map((x) => (
                        <li key={x.sentence}>{x.sentence}</li>
                      ))}
                  </ul>
                </details>
              )}
              {i.state !== "there" && <Elige slug={slug} r={r} item={i} disabled={busy} />}
            </div>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="res" data-resultado={r.state} data-vista={view}>
      {!tested && d.fotos && <FotosFinal f={d.fotos} slug={slug} />}

      {/* PLA-I125-6 (board 14): they asked for the live app and it cannot start: the photos are of the same version. */}
      {tested && view === "live" && noLive && (
        <div className="res-vivo" data-sin-vivo={noLive.reason}>
          {primera && <Marco f={primera} name={primera.step?.title ?? primera.label} pins={pinsOf(primera)} onOpen={open} />}
          <div className="cor-acts">
            <Btn kind="primary" onClick={() => setView("all")} data-control="usar-fotos">
              {e.usePhotos}
            </Btn>
            <BtnLink kind="secondary" {...live} data-control="probar-en-vivo">
              {e.tryLive}
            </BtnLink>
          </div>
          <p className="res-nota">{e.noLiveFoot}</p>
        </div>
      )}
      {tested && view === "live" && !noLive && (
        <div className="res-vivo">
          <BtnLink kind="amber" {...live} data-control="probar-en-vivo">
            {w.tryLive}
          </BtnLink>
          {wrong.length + unsure.length > 0 && (
            <details className="res-pliegue">
              <summary>{[wrong.length && w.found(wrong.length), unsure.length && w.foundUnsure(unsure.length)].filter(Boolean).join(" · ")}</summary>
              {rows}
            </details>
          )}
        </div>
      )}

      {tested && view === "wrong" && (
        <>
          {shown.length > 0 && rows}
          {shown.length > 0 && (right.length > 0 || waived > 0) && (
            <details className="res-pliegue res-resto" data-quedo={right.length}>
              <summary>
                <Marca state="there" />
                <span>
                  {[right.length > 0 && (again ? w.againRest(right.length) : w.rest(right.length)), waived > 0 && w.againWaived(waived)].filter(Boolean).join(" · ")}
                  {right.length > 0 && (
                    <>
                      {" · "}
                      <u>{w.restPhotos(right.length)}</u>
                    </>
                  )}
                </span>
              </summary>
              <ul className="res-mini">
                {right.map((i) => {
                  const f = fotoDe(i);
                  return (
                    <li key={i.key} data-item={i.key}>
                      {f ? <Marco f={f} name={i.name} pins={pinsOf(f)} onOpen={open} /> : <SinFoto name={i.name} onOpen={open} text={sinFoto(i)} />}
                      <span>{i.name}</span>
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
        </>
      )}

      {tested && view === "all" && (
        <section className="fc-todas" aria-label={w.allTitle(r.items.length)}>
          <div className="res-barra">
            <h3>{w.allTitle(r.items.length)}</h3>
            {widths.length > 1 && (
              <span className="cor-segbox" role="group" aria-label={w.size}>
                {widths.map((x) => (
                  <Opt key={x} on={at === x} onClick={() => setWidth(x)} data-width={x}>
                    {w[x]}
                  </Opt>
                ))}
              </span>
            )}
          </div>
          <ul className="res-rejilla" data-width={at}>
            {r.items.map((i) => {
              const f = fotoEn(i, at);
              return (
                <li key={i.key} className="res-foto" data-item={i.key} data-state={i.state}>
                  {f && i.state !== "missing" ? <Marco f={f} name={i.name} pins={pinsOf(f)} onOpen={open} /> : <SinFoto f={f} name={i.name} falta={i.state === "missing"} onOpen={open} text={i.state === "missing" ? w.notOnPage : w.noSize[at]} />}
                  <div className="res-que">
                    <h4>
                      <Marca state={i.state} />
                      <span>{w.itemTitle(i.name, i.state)}</span>
                    </h4>
                    <p>{comprobado(i)}</p>
                  </div>
                  {i.state !== "there" && <Elige slug={slug} r={r} item={i} disabled={busy} />}
                </li>
              );
            })}
          </ul>
          <p className="res-nota">{w.allHint}</p>
        </section>
      )}

      {nota && (
        <p className="res-nota" role="status" data-revisor={r.reviewer}>
          {nota}
        </p>
      )}
      {tested && <Senaladas slug={slug} initiative={r.key} list={marks} />}
      {r.proof && !(tested && view === "live" && noLive) && (
        <p className="res-nota" data-escalon={r.proof.rung} data-fotos-de={r.proof.photos}>
          <b>{e.label}</b> · {queVes(r.proof)}
        </p>
      )}
      {!(tested && view === "live" && noLive) && <Veredicto d={d} r={r} acts={acts} publicar={publicar} />}
      {tested && r.round && view === "wrong" && <p className="res-nota">{w.againLand}</p>}

      {tested && (
        <div className="res-pie">
          <p>{w.ask}</p>
          <span>
            {view !== "wrong" && (
              <Btn kind="quiet" onClick={() => setView("wrong")} data-control="ver-resultado">
                {wrong.length ? w.seeWrong : w.seeCard}
              </Btn>
            )}
            {view !== "all" && (
              <Btn kind="quiet" onClick={() => setView("all")} data-control="ver-fotos">
                {w.seePhotos}
              </Btn>
            )}
            {view !== "live" && (
              <BtnLink kind="quiet" {...live} data-control="probar-en-vivo">
                {w.tryLive}
              </BtnLink>
            )}
          </span>
        </div>
      )}
      {children && (
        <details className="res-pliegue res-notas">
          <summary>{d.final?.assumed.length ? w.notesAssumed(d.final.assumed.length) : w.notes}</summary>
          <div>{children}</div>
        </details>
      )}
      {large && <Grande f={large} pins={pinsOf(large)} onClose={close} onPin={pin(large)} pinWords={[w.point, w.pointing]} caption={large.step?.title} />}
    </div>
  );
}
