// PLA-I94-5 (PLA-IDEA44, canvas pass 2): a step's page inside the initiative ficha, and the Docs page.
// The step: its head («Paso 2 de 4 · PR #306 · abierto · 50 min», its title, its state chip); on the left what makes it
// done («Listo cuando»), how to try it («Para probarlo») and where its time went; on the right its Probador photos (a
// numbered list, the large photo with its address, Antes / Después), or why it has none and how it was verified.
// When the step waits on the owner: Aceptar el paso, Pedir cambios, Preguntar and «Abrir la copia de prueba ↗», the
// same calls as the delivery card (entrega.tsx: acts.decisions.decide, Ajuste, api.preguntar, the live copy).
// Docs: every doc of the initiative, who wrote it, its version and its time, opening the full-page reader.
// PasoEnSuIniciativa: the old step address (ver=paso) of a step that belongs to an initiative lands on this page.
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, Navigate } from "react-router";
import { api, type EntregaRead, type OrgProject, type VivoRead } from "@/lib/api";
import { copiaControl } from "@/lib/copia-vivo";
import { acceptWords } from "@/lib/evidencia";
import { words } from "@/lib/i18n";
import { FICHA_PASO_WORDS } from "@/lib/ficha-paso-words";
import { FICHA_RIEL_WORDS } from "@/lib/ficha-riel-words";
import { docsOf, fotoAt, fotosOf, miraOf, pasoOf, pasoParent, shownOf, sinFotosOf, turnoOf, type Lado, type PasoView } from "@/lib/ficha-paso";
import { pasoKey } from "@/lib/ficha-riel";
import type { TaskDetail } from "@/lib/types";
import { Ajuste } from "./ajuste";
import { Aqui } from "./aqui";
import { isDelivery, waitingOn } from "@/lib/aqui";
import { planWaits } from "@/lib/etapas";
import { PASO_FICHA_WORDS } from "@/lib/paso-ficha-words";
import { PALANCA } from "@/lib/corriente-parts-words";
import { useProbadorRead } from "./reads";
import { photoFailNote } from "@/lib/probador";
import { GastoCard } from "./gasto";
import type { FichaPageProps } from "./ficha-page";
import { hideBroken } from "./ficha-page";

const say = () => words(FICHA_PASO_WORDS);

// ---- the step page

// PLA-I101-5: a card that scrolls on a phone (Listo cuando, Para probarlo) is reachable by keyboard.
const Card = ({ title, children, className = "", scrolls = false }: { title: ReactNode; children: ReactNode; className?: string; scrolls?: boolean }) => (
  <section className={`fs-card ${className}`} {...(scrolls && typeof title === "string" ? { tabIndex: 0, "aria-label": title } : {})}>
    <h4 className="fi-mono fi-num fs-h">{title}</h4>
    {children}
  </section>
);

const Tiempo = ({ v }: { v: PasoView }) => {
  const w = say();
  return (
    <Card className="fs-time" title={`${w.tiempo}${v.time ? ` · ${v.time}` : ""}`}>
      {v.bars.length ? (
        <>
          <div className="fs-bar" role="img" aria-label={v.bars.map((b) => `${b.label} ${b.text}`).join(", ")}>
            {v.bars.map((b) => (
              <i key={b.tramo} className={`fs-seg ${b.tramo}`} style={{ width: `${b.pct}%` }} />
            ))}
          </div>
          <ul className="fs-legend">
            {v.bars.map((b) => (
              <li key={b.tramo} className="fs-leg">
                <i className={`fs-sw ${b.tramo}`} aria-hidden />
                {b.label} · {b.text}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="fs-muted">{w.noTiempo}</p>
      )}
    </Card>
  );
};

/** The owner's turn on a step: the delivery card's calls, here. */
const Turno = ({ p, v, acts, decisions, copia }: { p: OrgProject; v: PasoView; acts: FichaPageProps["acts"]; decisions: FichaPageProps["decisions"]; copia: ReactNode }) => {
  const w = say();
  const [open, setOpen] = useState<"cambios" | "preguntar" | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<"ok" | "bad" | null>(null);
  // The decision with its state, open or just answered (withActed), so the page never says «sin entrega» right after.
  const turno = turnoOf(v.key, acts.decisions.withActed(decisions));
  const dl = turno?.d ?? null;
  // PLA-327: a step held by a broken photo step leads with «Pedir cambios» (a retake fails the same way). The read is
  // the photos' own, already cached by the page.
  const photos = useProbadorRead(p.slug, dl ? v.key : null);
  const scriptHold = !!dl?.photos_note && !!photoFailNote(photos.data).script;
  const accept = dl?.actions.find((a): a is "fusionar" | "aceptar" => a === "fusionar" || a === "aceptar");
  const asked = waitingOn(v.key, decisions).some((x) => !isDelivery(x));
  const busy = !!dl && acts.decisions.busy?.id === dl.id;
  const error = dl ? acts.decisions.errors[dl.id] : null;
  const ask = async (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setSending(true);
    try {
      await api.preguntar(p.slug, v.key, t);
      setText("");
      setOpen(null);
      setSent("ok");
    } catch {
      setSent("bad");
    } finally {
      setSending(false);
    }
  };
  // PLA-303: it goes into the test copy by itself: no Aceptar, the line says so (and what it still waits on).
  if (turno?.state === "sola")
    return (
      <div className="fs-acts" data-paso-turno="sola">
        <p className="fs-ok" role="status">
          {w.entraSola(turno.d.sola?.motivo ?? null)}
        </p>
        <span className="fs-gap" />
        {copia}
      </div>
    );
  if (turno && turno.state !== "open")
    return (
      <div className="fs-acts" data-paso-turno={turno.state}>
        <p className={turno.state === "accepted" ? "fs-ok" : "fs-muted"} role="status">
          {turno.state === "accepted" ? w.aceptado : w.cambiosPedidos}
        </p>
        <span className="fs-gap" />
        {copia}
      </div>
    );
  return (
    <>
      {open === "cambios" && dl && (
        // A dialog, as Resumen's: Esc inside it closes the form, never the whole ficha.
        <div
          className="fs-form"
          role="dialog"
          aria-label={w.cambios}
          data-paso-form="cambios"
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.preventDefault();
            e.stopPropagation();
            setOpen(null);
          }}
        >
          <Ajuste d={dl} acts={acts} onDone={() => setOpen(null)} />
        </div>
      )}
      {open === "preguntar" && (
        <form className="fs-form fs-ask" onSubmit={(e) => void ask(e)} data-paso-form="preguntar">
          <input className="cor-input fs-ask-in" value={text} maxLength={1000} placeholder={w.preguntaPlaceholder} aria-label={w.preguntaLabel} onChange={(e) => setText(e.target.value)} autoFocus />
          <button type="submit" className="fs-b" disabled={sending || !text.trim()} data-control="paso-enviar-pregunta">
            {w.enviar}
          </button>
          <button type="button" className="fs-b quiet" onClick={() => setOpen(null)}>
            {w.cancelar}
          </button>
        </form>
      )}
      <div className="fs-acts" data-paso-turno={dl ? "entrega" : "sin-entrega"}>
        {accept && dl ? (
          <button type="button" className={dl.hold ? "fs-b" : "fs-b amber"} disabled={busy || !!dl.hold} title={dl.hold ?? acceptWords(dl).aria} aria-label={acceptWords(dl).aria} onClick={() => acts.decisions.decide(dl, { action: accept }, "aceptar")} data-control="paso-aceptar" data-action={accept}>
            <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden>
              <path d="M2.5 7.5 5.5 10.5 11.5 4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {busy && acts.decisions.busy?.key === "aceptar" ? w.aceptando : w.aceptar}
          </button>
        ) : (
          // PLA-296: a question waits instead (its card is above): no «su entrega ya no está abierta».
          !dl && !asked && <span className="fs-muted">{w.sinEntrega}</span>
        )}
        {dl?.actions.includes("cambios") && (
          <button type="button" className={scriptHold ? "fs-b amber" : "fs-b"} aria-expanded={open === "cambios"} disabled={busy} onClick={() => setOpen(open === "cambios" ? null : "cambios")} data-control="paso-cambios">
            {w.cambios}
          </button>
        )}
        <button type="button" className="fs-b" aria-expanded={open === "preguntar"} onClick={() => (setSent(null), setOpen(open === "preguntar" ? null : "preguntar"))} data-control="paso-preguntar">
          {w.preguntar}
        </button>
        <span className="fs-gap" />
        {copia}
      </div>
      {(error || sent) && (
        <p className={`fs-note ${error || sent === "bad" ? "bad" : "ok"}`} role={error || sent === "bad" ? "alert" : "status"}>
          {error || (sent === "ok" ? w.preguntado : w.noPregunta)}
        </p>
      )}
    </>
  );
};

const join = (base: string, path: string | null) => base.replace(/\/+$/, "") + (path ? (path.startsWith("/") ? path : `/${path}`) : "");

/** «Abrir la copia de prueba ↗»: a plain link once the copy answers (signed in when it can be); else the control that
 *  turns it on, as the delivery card's «Pruébala en vivo» does. */
const Copia = ({ p, k, entrega, path, refetch }: { p: OrgProject; k: string; entrega: EntregaRead | null; path: string | null; refetch: () => void }) => {
  const w = say();
  const [vivo, setVivo] = useState<VivoRead | null>(null);
  const [starting, setStarting] = useState(false);
  const live = entrega?.phase === "live";
  useEffect(() => {
    if (!live) return;
    let gone = false;
    void api
      .vivoEstado(p.slug)
      .then((x) => !gone && x.vivo?.url && setVivo(x.vivo))
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [live, p.slug]);
  const c = copiaControl({ live: entrega, vivo, path, askedAt: null, now: 0 });
  const href = c.kind === "link" ? c.href : live && entrega?.url ? join(entrega.url, path) : null;
  if (href)
    return (
      <a className="fs-link" href={href} target="_blank" rel="noopener noreferrer" data-control="paso-copia">
        {w.copia}
      </a>
    );
  const on = async () => {
    setStarting(true);
    try {
      await api.entregaEncender(p.slug, k);
    } catch {
      // the probador read says how it went
    } finally {
      setStarting(false);
      refetch();
    }
  };
  const wait = starting || entrega?.phase === "starting";
  return (
    <button type="button" className="fs-link" disabled={wait} onClick={() => void on()} data-control="paso-copia-encender">
      {wait ? w.copiaEncendiendo : w.copiaEncender}
    </button>
  );
};

const Fotos = ({ p, v, foto, acts, decisions }: { p: OrgProject; v: PasoView; foto: number | undefined; acts: FichaPageProps["acts"]; decisions: FichaPageProps["decisions"] }) => {
  const w = say();
  // A step not started has nothing to photograph: no read.
  const asks = v.icon !== "todo";
  const read = useProbadorRead(p.slug, asks ? v.key : null);
  const r = read.data;
  const fotos = fotosOf(r);
  const [picked, setPicked] = useState<number | null>(null);
  const [lado, setLado] = useState<Lado>("despues");
  const i = picked !== null && picked < fotos.length ? picked : fotoAt(fotos, foto);
  const f = fotos[i] ?? null;
  const shown = shownOf(f, lado);
  const none = !fotos.length;
  const reading = asks && read.isPending;
  const why = none && !reading ? sinFotosOf(r, v, { error: read.isError }) : null;
  // PLA-I105-4: while the delivery has no pairs, the photos the builder took of its own copy show here, named as such.
  const mira = none && !reading ? miraOf(r) : [];
  const [grande, setGrande] = useState<string | null>(null);
  const big = mira.find((m) => m.id === grande) ?? null;
  const copia = <Copia p={p} k={v.key} entrega={r?.entrega ?? null} path={f?.path ?? null} refetch={() => void read.refetch()} />;
  return (
    <section className="fs-card fs-fotos" aria-label={w.fotosTitle} data-fotos={fotos.length}>
      <div className="fs-fh">
        <h4 className="fs-ft">{none ? (reading ? w.fotosTitle : mira.length ? w.mira.title : w.sinFotos) : w.fotos(fotos.length)}</h4>
        {!none && (
          <div className="fs-seg2" role="group" aria-label={w.antesDespues}>
            {(["antes", "despues"] as const).map((l) => (
              <button key={l} type="button" className={`fs-sb${lado === l ? " on" : ""}`} aria-pressed={lado === l} onClick={() => setLado(l)} data-control={`paso-${l}`}>
                {l === "antes" ? w.antes : w.despues}
              </button>
            ))}
          </div>
        )}
      </div>
      {none && mira.length ? (
        <div className="fs-mira" data-mira={mira.length}>
          <div className="fs-mira-top">
            {why && <p className="fs-why">{why.why}</p>}
            {why?.how && <p className="fs-how">{why.how}</p>}
            <p className="fs-how">{w.mira.note}</p>
            {why?.retake && v.icon === "you" && <Retake slug={p.slug} k={v.key} refetch={() => void read.refetch()} />}
          </div>
          {big ? (
            <figure className="fs-shot fs-mira-big" data-mira-grande={big.id}>
              <div className="fs-chrome">
                <button type="button" className="fs-link" onClick={() => setGrande(null)} data-control="paso-mira-volver">
                  {w.mira.back}
                </button>
                <span className="fs-url" title={big.path}>
                  {big.path}
                </span>
                <span className="fs-mira-meta">{big.size}</span>
              </div>
              <div className="fs-img">
                <img className="fs-pic" onError={hideBroken} key={big.src} src={big.src} alt={big.alt} />
              </div>
              {big.stale && <figcaption className="fs-mira-stale fs-mira-cap">{big.stale}</figcaption>}
            </figure>
          ) : (
            <ul className="fs-mira-grid" aria-label={w.mira.list}>
              {mira.map((m) => (
                <li key={m.id} className="fs-mira-item">
                  <button type="button" className="fs-mira-btn" onClick={() => setGrande(m.id)} aria-label={w.mira.open(m.label, m.size)} title={m.path} data-control="paso-mira-abrir">
                    <span className="fs-mira-frame">
                      <img className="fs-mira-thumb" loading="lazy" onError={hideBroken} src={m.src} alt="" />
                    </span>
                    <span className="fs-mira-label">{m.label}</span>
                    <span className="fs-mira-meta">{m.size}</span>
                    {m.stale && <span className="fs-mira-stale">{m.stale}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : none ? (
        <div className="fs-none" data-sin-fotos={reading ? "leyendo" : ""}>
          {reading ? (
            <p className="fs-muted" role="status">
              {w.readingPhotos}
            </p>
          ) : (
            why && (
              <>
                <p className="fs-why">{why.why}</p>
                {why.how && <p className="fs-how">{why.how}</p>}
                {why.retake && v.icon === "you" && <Retake slug={p.slug} k={v.key} refetch={() => void read.refetch()} />}
              </>
            )
          )}
        </div>
      ) : (
        <div className="fs-view">
          <ol className="fs-list" aria-label={w.fotosList}>
            {fotos.map((x, j) => (
              <li key={x.key} className="fs-lii">
                <button type="button" className={`fs-li${j === i ? " on" : ""}`} aria-current={j === i ? "true" : undefined} onClick={() => setPicked(j)} title={x.path} data-control={`paso-foto-${x.n}`}>
                  <b className="fs-n">{x.n}</b>
                  <span className="fs-lt">{x.label}</span>
                </button>
              </li>
            ))}
          </ol>
          <figure className={`fs-shot ${lado}`} data-foto={f?.n} data-lado={lado}>
            <div className="fs-chrome">
              <i className="fs-dot" aria-hidden />
              <i className="fs-dot" aria-hidden />
              <i className="fs-dot" aria-hidden />
              <span className="fs-url" title={f?.path}>
                {f?.path}
              </span>
            </div>
            <div className="fs-img">{shown.src ? <img className="fs-pic" onError={hideBroken} key={shown.src} src={shown.src} alt={f ? w.photoAlt(f.label, lado === "antes" ? w.antes : w.despues) : ""} /> : <p className="fs-empty">{shown.empty}</p>}</div>
          </figure>
        </div>
      )}
      {/* PLA-303: a step going in by itself is no longer «te toca» on the rail; its line still shows here. */}
      {(v.waits || turnoOf(v.key, decisions)?.state === "sola") && <Turno p={p} v={v} acts={acts} decisions={decisions} copia={copia} />}
      {/* PLA-303: it went into the test copy by itself; nobody clicked Aceptar. */}
      {!v.waits && v.sola && (
        <div className="fs-acts" data-paso-sola>
          <p className="fs-ok" role="status">
            {v.sola}
          </p>
        </div>
      )}
    </section>
  );
};

const Paso = ({ props, k }: { props: FichaPageProps; k: string }) => {
  const { p, d, riel, head, acts, decisions, hint, compact } = props;
  const w = say();
  // The ticket's checks, the read the old step ficha uses; only needed when the plan does not say «Listo cuando».
  const needsTask = !d.plan?.steps?.length;
  const tq = useQuery({ queryKey: ["task", p.slug, k], queryFn: () => api.task(p.slug, k), enabled: needsTask, refetchInterval: 15_000 });
  const t = tq.data as TaskDetail | undefined;
  // PLA-I101-5: the sample's ways to try it, when the plan gives none (the same read the photos use).
  const pr = useProbadorRead(p.slug, k);
  const v = pasoOf(d, riel, k, t ? t.checks : null, props.fmt, pr.data?.muestra?.pasos ?? null);
  if (!v) return null;
  // PLA-301: the initiative was never started: no agent takes this step until the owner does, and he starts it here.
  const onBoard = (p.tablero?.initiatives ?? []).flatMap((i) => i.tickets).find((x) => x.key === v.key);
  const sinArranque = onBoard ? planWaits(onBoard) : null;
  return (
    <>
      {head(v.title, { eye: v.eye, chip: v.chip.text ? v.chip : null })}
      {sinArranque && (
        <div className="fs-acts" data-paso-turno="sin-arranque">
          <p className="fs-muted" role="status">
            {words(PASO_FICHA_WORDS).planWaits}
          </p>
          <span className="fs-gap" />
          <button type="button" className="fs-b amber" disabled={acts.busy === `empezar-${sinArranque}`} onClick={() => acts.empezar(p.slug, sinArranque)} data-control="paso-empezar-iniciativa">
            {words(PALANCA).start}
          </button>
        </div>
      )}
      {/* PLA-296: a question on this step is answered here; its delivery keeps the Turno row below. */}
      <Aqui p={p} k={v.key} decisions={decisions} acts={acts} asksOnly />
      <div className={`fs${compact ? " compact" : ""}`} data-paso={v.key} data-turno={v.waits ? "you" : undefined}>
        <div className="fs-left">
          <Card className="fs-listo" scrolls title={w.listo}>
            {v.listo.length === 0 ? (
              <p className="fs-muted">{needsTask && tq.isPending ? w.readingTask : w.noListo}</p>
            ) : v.listo.length === 1 && v.listo[0]!.done === null ? (
              <p className="fs-text">{v.listo[0]!.text}</p>
            ) : (
              <ul className="fs-checks">
                {v.listo.map((c, j) => (
                  <li key={j} className={`fs-check${c.done ? " done" : ""}${c.waived !== undefined ? " waived" : ""}`} data-waived={c.waived !== undefined ? "" : undefined}>
                    <i className="fs-tick" aria-hidden />
                    {c.text}
                    {/* PLA-I101-5: let go without proof; never the green of a done check. */}
                    {c.waived !== undefined && <span className="fs-waived">{c.waived ? w.waivedWhy(c.waived) : w.waived}</span>}
                    {c.waiting && <span className="fs-waived" data-waiting-photos>{w.waitingPhotos}</span>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="fs-probar" scrolls title={w.probar}>
            <p className={v.probar ? "fs-text fs-pre" : "fs-muted"}>{v.probar ?? w.noProbar}</p>
          </Card>
          <Tiempo v={v} />
          {/* PLA-I96-3: what the step spent, the runs behind a click. */}
          <GastoCard slug={p.slug} k={v.key} />
        </div>
        <Fotos key={v.key} p={p} v={v} foto={hint.foto} acts={acts} decisions={decisions} />
      </div>
    </>
  );
};

export const PasoPage = (props: FichaPageProps) => {
  const k = pasoKey(props.page);
  return k ? <Paso key={k} props={props} k={k} /> : null;
};

// ---- Docs

export const DocsPage = ({ d, head, links, fmt }: FichaPageProps) => {
  const w = say();
  const docs = docsOf(d);
  return (
    <>
      {head(words(FICHA_RIEL_WORDS).titles.docs, { eye: w.docsEye(docs.length) })}
      {docs.length ? (
        <ul className="fh-card fh-docs">
          {docs.map((x) => (
            <li key={x.id} className="fh-di">
              <Link className="fh-doc" to={links.doc(x.id)} data-control={`ficha-doc-${x.id}`}>
                <svg className="fh-doc-ic" viewBox="0 0 14 14" width="14" height="14" aria-hidden>
                  <path d="M3.5 1.5h5l2.5 2.5v8.5h-7.5z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
                </svg>
                <b className="fh-doc-t">{x.title}</b>
                <span className="fh-doc-m">{[x.stop, x.who, x.version ? w.version(x.version) : null, x.at ? fmt(x.at) : null].filter(Boolean).join(" · ")}</span>
                <span className="fh-read">{w.leer}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="fh-empty">{w.noDocs}</p>
      )}
    </>
  );
};

// ---- old step links

/** ver=paso of a step that belongs to an initiative opens the initiative's ficha at the step's page (to(parent) is that
 *  address); a loose ticket keeps the old step ficha (children). The board says it at once; a step off the board
 *  (a closed initiative) is known once its ticket is read. */
export const PasoEnSuIniciativa = ({ p, k, to, children }: { p: OrgProject; k: string; to: (parent: string) => string; children: ReactNode }) => {
  const board = pasoParent(k, p.tablero);
  const q = useQuery({ queryKey: ["task", p.slug, k], queryFn: () => api.task(p.slug, k), enabled: !board, refetchInterval: 15_000 });
  const t = q.data as TaskDetail | undefined;
  const parent = board ?? (t && t.kind === "ticket" ? (t.parent_key ?? null) : null);
  if (parent) return <Navigate replace to={to(parent)} />;
  return <>{children}</>;
};

/** PLA-310: «Volver a tomar las fotos» on the step itself, as the delivery card has it. */
function Retake({ slug, k, refetch }: { slug: string; k: string; refetch: () => void }) {
  const w = say();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    await api.probadorTomar(slug, k).catch(() => null);
    refetch();
    setBusy(false);
  };
  return (
    <button type="button" className="fs-b" disabled={busy} onClick={() => void go()} data-control="paso-tomar">
      {busy ? w.tomando : w.tomar}
    </button>
  );
}
