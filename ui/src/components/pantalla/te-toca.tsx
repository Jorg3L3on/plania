// PLA-I86-11 (fork PLA-I3-17; mockup pass 1, items 3 and 5): Te toca draws the life of a change as one current with three
// stations, «Antes de empezar» → «Listo para ver» → «Siempre me pregunta» → the app. Each station is a pile: its top card
// is open and decided in place, the rest are one-line peeks that open with a click. Each card's words, controls and
// rules come from @/lib/pantalla; every act goes through a route that already exists (the world's behaviours, a sketch
// round's keep, POST /api/company/decisions/:id, Compañía's Publicar sheet, Despliegue). No card has a coloured stripe
// on its edge; the project is its mark and its name, as on Inicio.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronRightIcon, DatabaseIcon, LockIcon, PlayIcon, PlusIcon, MinusIcon, UndoIcon, UploadIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { api, screenApi, type ScreenQuestionCard, type ScreenRead } from "@/lib/api";
import { linkTo } from "@/lib/corriente";
import { words } from "@/lib/i18n";
import {
  antesCard,
  deleteConfirmed,
  deshacerCard,
  listoCard,
  peekOf,
  placeOf,
  planCard,
  preguntaCard,
  publicarCard,
  siempreCard,
  ownerLine,
  type CardFacts,
  type Place,
} from "@/lib/pantalla";
import { PANTALLA_WORDS } from "@/lib/pantalla-words";
import { deliveryProof } from "@/lib/pantalla-prueba";
import { useProbadorRead } from "@/components/corriente/reads";
import { Btn, BtnLink } from "@/components/corriente/parts";
import { VideoPrueba } from "@/components/corriente/video-prueba";
import { ProjectMark } from "@/components/plania-mark";

type Narrow<K extends CardFacts["kind"]> = Extract<CardFacts, { kind: K }>;

const useAct = () => {
  const client = useQueryClient();
  return <V = void,>(fn: (v: V) => Promise<unknown>) => ({
    mutationFn: fn,
    onSettled: () => void client.invalidateQueries({ queryKey: ["company"] }),
  });
};

const Project = ({ slug, title }: { slug: string; title: string }) => (
  <span className="pan-project">
    <ProjectMark slug={slug} name={title} className="size-4 rounded-[4px]" />
    {ownerLine(title)}
  </span>
);

const Head = ({ c, title }: { c: CardFacts; title: string }) => (
  <div className="pan-card-head">
    <Project slug={c.project} title={c.project_title} />
    <h3 className="pan-card-title">{title}</h3>
  </div>
);

const Failed = ({ show, text }: { show: boolean; text?: string }) => (show ? <p className="pan-bad" role="alert">{text ?? words(PANTALLA_WORDS).failed}</p> : null);
const Done = () => <span className="cor-state ok" role="status">{words(PANTALLA_WORDS).done}</span>;

/** A closed part of a card (Qué va a pasar, Borradores) that opens with a click. */
const Fold = ({ label, id, children }: { label: string; id: string; children: ReactNode }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className={`pan-fold ${open ? "open" : ""}`}>
      <button type="button" className="pan-fold-btn" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} data-control={`fold-${id.replace(/-[^-]*$/, "")}`}>
        <span>{label}</span>
        {open ? <MinusIcon aria-hidden /> : <PlusIcon aria-hidden />}
      </button>
      {open && (
        <div className="pan-fold-body" id={id}>
          {children}
        </div>
      )}
    </div>
  );
};

// ---- «Antes de empezar»

const Behaviour = ({ c, b, controls }: { c: Narrow<"antes">; b: ReturnType<typeof antesCard>["behaviours"][number]; controls: ReturnType<typeof antesCard>["controls"] }) => {
  const w = words(PANTALLA_WORDS);
  const act = useAct();
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState("");
  const approve = useMutation(act(() => screenApi.decideBehaviour(c.project, c.key, b.id, "approved")));
  // «Así no»: his own words replace it (added approved, as the world adds the owner's words), or it is just retired.
  const sendBack = useMutation(
    act(async () => {
      if (text.trim()) await screenApi.addBehaviour(c.project, c.key, text.trim());
      await screenApi.decideBehaviour(c.project, c.key, b.id, "retired");
    }),
  );
  const mine = controls.filter((x) => x.behaviour === b.id);
  const done = approve.isSuccess ? w.approved : sendBack.isSuccess ? (text.trim() ? w.sentBack : w.retired) : b.status;
  return (
    <li className="pan-behaviour" data-behaviour={b.id}>
      <p className="pan-behaviour-text">{b.text}</p>
      {done ? (
        <span className="cor-state ok">{done}</span>
      ) : writing ? (
        <form
          className="pan-form"
          onSubmit={(e) => {
            e.preventDefault();
            sendBack.mutate();
          }}
        >
          <textarea autoFocus className="cor-textarea" value={text} onChange={(e) => setText(e.target.value)} placeholder={w.sendBackPlaceholder} aria-label={w.sendBackPlaceholder} maxLength={500} rows={2} data-control="asi-no-texto" />
          <div className="pan-acts">
            <Btn kind="secondary" small type="submit" disabled={sendBack.isPending} data-control="asi-no-enviar">
              {w.sendBackSave}
            </Btn>
            <Btn kind="quiet" small type="button" onClick={() => setWriting(false)} data-control="asi-no-cancelar">
              {w.stopNo}
            </Btn>
          </div>
        </form>
      ) : (
        <div className="pan-acts tight">
          {mine.map((x) =>
            x.action === "approve" ? (
              <Btn key="a" kind="secondary" small className="pan-yes" onClick={() => approve.mutate()} disabled={approve.isPending} data-control="aprobar-uno">
                {x.label}
              </Btn>
            ) : (
              <Btn key="s" kind="quiet" small className="pan-no" onClick={() => setWriting(true)} data-control="asi-no">
                {x.label}
              </Btn>
            ),
          )}
        </div>
      )}
      <Failed show={approve.isError || sendBack.isError} />
    </li>
  );
};

const AntesCard = ({ c }: { c: Narrow<"antes"> }) => {
  const w = words(PANTALLA_WORDS);
  const v = antesCard(c);
  const act = useAct();
  const keepOne = useMutation(act((sketch: string) => (c.round ? screenApi.keepSketch(c.project, c.round.id, sketch) : Promise.resolve())));
  const sketches = v.borradores?.sketches ?? [];
  return (
    <article className="cor-card pan-card" data-card="antes">
      <Head c={c} title={v.title} />
      {v.behaviours.length > 0 && (
        <>
          <p className="pan-lead">{v.lead}</p>
          <ul className="pan-behaviours">
            {v.behaviours.map((b) => (
              <Behaviour key={b.id} c={c} b={b} controls={v.controls} />
            ))}
          </ul>
        </>
      )}
      {v.more && <p className="pan-muted small" data-more>{v.more}</p>}
      {(v.whatHappens || sketches.length > 0) && (
        <div className="pan-folds">
          {v.whatHappens && (
            <Fold label={v.whatHappens.title} id={`qvp-${c.id}`}>
              {v.whatHappens.sections.map((s) => (
                <p key={s.title} className="pan-fold-line">
                  <b>{s.title}:</b> {s.text}
                </p>
              ))}
            </Fold>
          )}
          {sketches.length > 0 && (
            <Fold label={w.sketchesCount(sketches.length)} id={`bor-${c.id}`}>
              <div className="pan-sketches">
                {sketches.map((s) => (
                  <div key={s.id} className="pan-sketch">
                    <b>{s.title}</b>
                    {s.summary ? <span className="pan-muted small">{s.summary}</span> : null}
                    {s.keep && (
                      <Btn kind="secondary" small disabled={keepOne.isPending || keepOne.isSuccess} onClick={() => keepOne.mutate(s.id)} data-control="quedarme">
                        {s.keep}
                      </Btn>
                    )}
                  </div>
                ))}
              </div>
              {keepOne.isSuccess && <Done />}
              <Failed show={keepOne.isError} />
            </Fold>
          )}
        </div>
      )}
    </article>
  );
};

// ---- «Listo para ver»

const ChangesForm = ({ id, onDone }: { id: string; onDone: () => void }) => {
  const w = words(PANTALLA_WORDS);
  const act = useAct();
  const [text, setText] = useState("");
  const send = useMutation({ ...act(() => api.actDecision(id, { action: "cambios", text: text.trim() })), onSuccess: onDone });
  return (
    <form
      className="pan-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) send.mutate();
      }}
    >
      <textarea autoFocus className="cor-textarea" value={text} onChange={(e) => setText(e.target.value)} placeholder={w.changesPlaceholder} aria-label={w.changesPlaceholder} maxLength={2000} rows={2} data-control="cambios-texto" />
      <div className="pan-acts">
        <Btn kind="secondary" small type="submit" disabled={!text.trim() || send.isPending} data-control="cambios-enviar">
          {w.changesSend}
        </Btn>
        <Btn kind="quiet" small type="button" onClick={onDone} data-control="cambios-cancelar">
          {w.stopNo}
        </Btn>
      </div>
      <Failed show={send.isError} />
    </form>
  );
};

const Acts = ({ id, acts, extra }: { id: string; acts: { action: "aceptar" | "fusionar" | "cambios"; label: string }[]; extra?: ReactNode }) => {
  const act = useAct();
  const [changes, setChanges] = useState(false);
  const accept = acts.find((a) => a.action !== "cambios");
  const askChanges = acts.find((a) => a.action === "cambios");
  const run = useMutation(act(() => api.actDecision(id, { action: accept!.action })));
  if (run.isSuccess) return <Done />;
  return (
    <>
      {changes ? (
        <ChangesForm id={id} onDone={() => setChanges(false)} />
      ) : (
        <div className="pan-acts">
          {accept && (
            <Btn kind="primary" onClick={() => run.mutate()} disabled={run.isPending} data-control="aceptar">
              {accept.label}
            </Btn>
          )}
          {askChanges && (
            <Btn kind="secondary" onClick={() => setChanges(true)} data-control="pedir-cambios">
              {askChanges.label}
            </Btn>
          )}
          {extra}
        </div>
      )}
      <Failed show={run.isError} />
    </>
  );
};

/** PLA-271 (guided test): the delivery's photos (before and after), its test copy and its test counts, from the same
 *  reads Compañía's card uses. The card showed only Aceptar and Pedir cambios. */
const Prueba = ({ c, tests }: { c: Narrow<"listo"> | Narrow<"siempre">; tests: string | null }) => {
  const probador = useProbadorRead(c.project, c.key);
  const v = deliveryProof(probador.data);
  if (!v.pair && !v.taking && !v.live && !tests) return null;
  return (
    <div className="pan-prueba" data-prueba>
      {v.pair && (
        <figure className="pan-pair" data-pair>
          {[
            { side: "antes", label: v.pair.antesLabel, photo: v.pair.antes },
            { side: "despues", label: v.pair.despuesLabel, photo: v.pair.despues },
          ].map((x) =>
            x.photo ? (
              <span key={x.side} className="pan-shot" data-side={x.side}>
                <img src={x.photo.src} alt={x.photo.alt} loading="lazy" decoding="async" />
                <span className="pan-shot-cap">{x.label}</span>
              </span>
            ) : null,
          )}
        </figure>
      )}
      {v.taking && (
        <p className="pan-muted small" role="status">
          {v.taking}
        </p>
      )}
      <div className="pan-prueba-links">
        {v.see && (
          <BtnLink kind="secondary" className="small" to={linkTo({ slug: c.project, ver: { kind: "entrega", id: c.id } })} data-control="antes-despues">
            {v.see}
          </BtnLink>
        )}
        {v.live && (
          <a className="cor-btn secondary small" href={v.live.url} target="_blank" rel="noreferrer" data-control="en-vivo">
            <PlayIcon aria-hidden className="size-3.5" />
            {v.live.label}
          </a>
        )}
        {tests && (
          <span className="pan-muted small" data-tests>
            {tests}
          </span>
        )}
      </div>
    </div>
  );
};

const ListoCard = ({ c }: { c: Narrow<"listo"> }) => {
  const w = words(PANTALLA_WORDS);
  const v = listoCard(c);
  return (
    <article className="cor-card pan-card" data-card="listo">
      <Head c={c} title={v.title} />
      <p className="pan-lead">{v.lead}</p>
      <Prueba c={c} tests={v.tests} />
      {/* PLA-I84-4: El mundo's «Video de prueba», old beside new, when the project uses it; nothing otherwise. */}
      <VideoPrueba slug={c.project} taskKey={c.key} />
      {c.preview_url && v.previewLabel && (
        <a className="cor-btn secondary small pan-see" href={c.preview_url} target="_blank" rel="noreferrer" data-control="verlo">
          <PlayIcon aria-hidden className="size-3.5" />
          {v.previewLabel}
        </a>
      )}
      <Acts id={c.id} acts={v.acts} />
      <BtnLink kind="link" className="pan-more-link" to={linkTo({ slug: c.project, ver: { kind: "entrega", id: c.id } })} data-control="en-compania">
        {w.toCompania}
      </BtnLink>
    </article>
  );
};

// ---- «Siempre me pregunta»

const BorrarForm = ({ id, name, code, ask, act: label }: { id: string; name: string; code: string; ask: string; act: string }) => {
  const w = words(PANTALLA_WORDS);
  const act = useAct();
  const [typed, setTyped] = useState({ name: "", code: "" });
  const ok = deleteConfirmed(typed, name, id);
  const run = useMutation(act(() => screenApi.confirmDelete(id, typed)));
  if (run.isSuccess) return <Done />;
  return (
    <form
      className="pan-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) run.mutate();
      }}
      data-borrar
    >
      <p className="pan-lead">{ask}</p>
      <div className="pan-borrar-fields">
        <label>
          <span>{w.borrarName}</span>
          <input className="cor-input" value={typed.name} onChange={(e) => setTyped({ ...typed, name: e.target.value })} autoComplete="off" data-control="borrar-nombre" />
        </label>
        <label>
          <span>{w.borrarCode}</span>
          <input className="cor-input pan-code-input" value={typed.code} onChange={(e) => setTyped({ ...typed, code: e.target.value })} autoComplete="off" autoCapitalize="characters" maxLength={8} data-control="borrar-codigo" />
        </label>
      </div>
      <div className="pan-acts">
        <Btn kind="amber" className="pan-solid-amber" type="submit" disabled={!ok || run.isPending} data-control="borrar">
          {label}
        </Btn>
        <span className="pan-muted small">{w.borrarNoUndo}</span>
      </div>
      {run.isError && <p className="pan-bad" role="alert">{w.borrarWrong}</p>}
    </form>
  );
};

const Why = ({ text }: { text: string }) => (
  <p className="pan-why">
    <LockIcon aria-hidden />
    {text}
  </p>
);

const SiempreCard = ({ c }: { c: Narrow<"siempre"> }) => {
  const v = siempreCard(c);
  return (
    <article className="cor-card pan-card ask" data-card="siempre">
      <Head c={c} title={v.title} />
      <div className="pan-whys">
        {v.why.map((x) => (
          <Why key={x} text={x} />
        ))}
      </div>
      <Prueba c={c} tests={v.tests} />
      <VideoPrueba slug={c.project} taskKey={c.key} />
      {v.borrar && <BorrarForm id={c.id} {...v.borrar} />}
      {v.acts.length > 0 && <Acts id={c.id} acts={v.acts} />}
    </article>
  );
};

const PublicarCard = ({ c }: { c: Narrow<"publicar"> }) => {
  const w = words(PANTALLA_WORDS);
  const v = publicarCard(c);
  return (
    <article className="cor-card pan-card ask" data-card="publicar">
      <Head c={c} title={v.title} />
      <div className="pan-whys">
        <Why text={w.fixedWhy.releases} />
      </div>
      <ul className="pan-facts">
        <li>
          <UploadIcon aria-hidden />
          {v.steps}
        </li>
        {v.dbWarning && (
          <li className="warn" data-db-warning>
            <DatabaseIcon aria-hidden />
            {v.dbWarning}
          </li>
        )}
        <li className={v.canUndo ? "ok" : "bad"} data-undo={v.canUndo ? "si" : "no"}>
          <UndoIcon aria-hidden />
          {v.undo}
        </li>
      </ul>
      <div className="pan-acts spread">
        {/* Compañía's own Publicar sheet: the backup, the SQL review and the migration hold all live there. */}
        <BtnLink kind="amber" className="pan-solid-amber" to={`/ceo?hoja=${encodeURIComponent(`publicar:${c.project}`)}`} data-control="publicar">
          {v.act}
        </BtnLink>
        <BtnLink kind="link" to="/ceo" data-control="en-compania">
          {w.toCompania}
        </BtnLink>
      </div>
    </article>
  );
};

const DeshacerCard = ({ c, now }: { c: Narrow<"deshacer">; now: number }) => {
  const v = deshacerCard(c, now);
  if (!v) return null;
  const to = c.undo.env ? linkTo({ slug: c.project, tab: "camino", ver: { kind: "camino", sec: `env:${c.undo.env}` } }) : linkTo({ slug: c.project, tab: "camino" });
  return (
    <article className="cor-card pan-card" data-card="deshacer">
      <Head c={c} title={v.title} />
      <p className="pan-lead">{v.lead}</p>
      <p className="pan-ok">{v.undo}</p>
      <div className="pan-acts">
        <BtnLink kind="secondary" to={to} data-control="deshacer">
          {v.act}
        </BtnLink>
      </div>
    </article>
  );
};

const PreguntaCard = ({ c }: { c: ScreenQuestionCard }) => {
  const v = preguntaCard(c);
  const act = useAct();
  const [text, setText] = useState("");
  const answer = useMutation(act((n: number | null) => (n ? api.actDecision(c.id, { action: "elegir", option: n }) : api.actDecision(c.id, { action: "responder", text: text.trim() }))));
  return (
    <article className="cor-card pan-card ask" data-card="pregunta">
      <Head c={c} title={v.title} />
      {answer.isSuccess ? (
        <Done />
      ) : (
        <>
          {v.options.length > 0 && (
            <div className="pan-options">
              {v.options.map((o) => (
                <Btn key={o.n} kind="secondary" small disabled={answer.isPending} onClick={() => answer.mutate(o.n)} data-control="opcion">
                  {o.label}
                </Btn>
              ))}
            </div>
          )}
          <form
            className="pan-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) answer.mutate(null);
            }}
          >
            <textarea className="cor-textarea" value={text} onChange={(e) => setText(e.target.value)} placeholder={v.placeholder} aria-label={v.placeholder} maxLength={2000} rows={2} data-control="respuesta" />
            <div className="pan-acts">
              <Btn kind="secondary" small type="submit" disabled={!text.trim() || answer.isPending} data-control="responder">
                {v.send}
              </Btn>
            </div>
          </form>
        </>
      )}
      <Failed show={answer.isError} />
    </article>
  );
};

// PLA-I87-22: a plan for a request. «Empezar» is the plan's own empezar (its steps are made and Taller starts); «Así no»
// cancels the request, as Compañía's Cancelar does.
const PlanCard = ({ c }: { c: Narrow<"plan"> }) => {
  const v = planCard(c);
  const act = useAct();
  const decide = useMutation(act((action: "empezar" | "cancelar") => api.actDecision(c.id, { action })));
  return (
    <article className="cor-card pan-card" data-card="plan">
      <Head c={c} title={v.title} />
      <p className="pan-lead">{v.lead}</p>
      {v.understood && <p className="pan-behaviour-text">{v.understood}</p>}
      <ol className="pan-behaviours" data-plan-steps>
        {v.steps.map((x, i) => (
          <li key={i} className="pan-behaviour pan-plan-step">
            <p className="pan-behaviour-text">{x.title}</p>
            <p className="pan-plan-note">{x.doneWhen}</p>
          </li>
        ))}
      </ol>
      {v.cost && <p className="pan-plan-note">{v.cost}</p>}
      {decide.isSuccess ? (
        <Done />
      ) : (
        <div className="pan-acts">
          <Btn kind="secondary" small className="pan-yes" disabled={decide.isPending} onClick={() => decide.mutate("empezar")} data-control="plan-empezar">
            {v.start}
          </Btn>
          <Btn kind="quiet" small className="pan-no" disabled={decide.isPending} onClick={() => decide.mutate("cancelar")} data-control="plan-asi-no">
            {v.no}
          </Btn>
        </div>
      )}
      <Failed show={decide.isError} />
    </article>
  );
};

const CardView = ({ c, now }: { c: CardFacts; now: number }) => {
  switch (c.kind) {
    case "antes":
      return <AntesCard c={c} />;
    case "listo":
      return <ListoCard c={c} />;
    case "siempre":
      return <SiempreCard c={c} />;
    case "publicar":
      return <PublicarCard c={c} />;
    case "deshacer":
      return <DeshacerCard c={c} now={now} />;
    case "pregunta":
      return <PreguntaCard c={c} />;
    case "plan":
      return <PlanCard c={c} />;
  }
};

// ---- the piles

const Peek = ({ c, onOpen }: { c: CardFacts; onOpen: () => void }) => {
  const w = words(PANTALLA_WORDS);
  const p = peekOf(c);
  return (
    <button type="button" className="cor-card pan-peek" onClick={onOpen} aria-label={w.openCard(p.title)} data-peek={c.id} data-control="abrir">
      <ProjectMark slug={c.project} name={c.project_title} className="size-4 rounded-[4px]" />
      <span className="pan-peek-title">{p.title}</span>
      {p.tag && <span className={`pan-peek-tag ${placeOf(c)}`}>{p.tag}</span>}
      <ChevronRightIcon aria-hidden className="pan-peek-go" />
    </button>
  );
};

const Pile = ({ place, cards, now }: { place: Place; cards: CardFacts[]; now: number }) => {
  const w = words(PANTALLA_WORDS);
  const [openId, setOpenId] = useState<string | null>(null);
  // A deshacer card that can no longer be undone shows nothing, so it is not a card here either.
  const shown = cards.filter((c) => c.kind !== "deshacer" || deshacerCard(c, now));
  const top = shown.find((c) => c.id === openId) ?? shown[0];
  const rest = shown.filter((c) => c !== top);
  return (
    <section className={`pan-pile ${place}`} aria-labelledby={`pile-${place}`} data-place={place}>
      <div className="pan-pile-head">
        <h2 id={`pile-${place}`}>
          {w.kinds[place]}
          <span className={`pan-count ${place}`} aria-label={w.teTocaCount(shown.length)}>
            {shown.length}
          </span>
        </h2>
        <span className="pan-pile-hint">{w.kindHints[place]}</span>
      </div>
      <div className="pan-pile-body">
        {top ? <CardView key={top.id} c={top} now={now} /> : <p className="pan-pile-empty">{w.pileEmpty}</p>}
        {rest.map((c) => (
          <Peek key={c.id} c={c} onOpen={() => setOpenId(c.id)} />
        ))}
      </div>
    </section>
  );
};

/** The current: three stations and the app at its end. Decorative; it freezes while everything is stopped. */
const Current = () => (
  <div className="pan-current" aria-hidden>
    <span className="pan-station antes" />
    <span className="pan-station listo" />
    <span className="pan-station siempre" />
    <span className="pan-station app" />
  </div>
);

export const TeTocaPlace = ({ read }: { read: ScreenRead }) => {
  const w = words(PANTALLA_WORDS);
  const now = new Date(read.now).getTime();
  if (!read.cards.length)
    return (
      <div className="cor-card pan-empty" data-te-toca-empty>
        <p className="pan-producto-lead">{w.teTocaEmpty}</p>
        {read.elsewhere > 0 && (
          <BtnLink kind="link" to="/ceo" data-control="en-compania">
            {w.toCompania}
          </BtnLink>
        )}
      </div>
    );
  return (
    <div className="pan-tetoca" data-te-toca>
      <Current />
      <div className="pan-piles">
        {(["antes", "listo", "siempre"] as const).map((place) => (
          <Pile key={place} place={place} cards={read.cards.filter((c) => placeOf(c) === place)} now={now} />
        ))}
      </div>
    </div>
  );
};
