// PLA-I125-5: the live app of a final review (canvas «Fotos V2», Sala and Señalar): the app on one side, what was asked for
// on the other. Choosing an asked thing takes the app to its part; pointing at anything in the app asks for a change. It is
// optional: the review decides the same without it.
//   <Sala slug="tienda" initiative="TND-I9" asked="TND-I9-2" onClose={…} />
//   actions   what to offer on the asked thing being looked at (the review's own verdict buttons go here).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, type SalaRead } from "@/lib/api";
import { marcasDe, paraMandar, useMarcas } from "@/lib/marcas-revision";
import { direccionDe, marcaDe, presente, salaWords, salida, type Picked, type Width } from "@/lib/sala";
import { CnIcon } from "../cn-icons";
import { Btn, Label, Logo, Opt, ReadError } from "../parts";
import { Marco, type MarcoRef } from "./marco";
import { Senaladas } from "./senaladas";

type Pedido = SalaRead["asked"][number];
const NARROW = "(max-width: 760px)";
const POLL_MS = { starting: 1_500, running: 10_000, failed: false, stopped: false } as const;
const STATE_ICON = { ok: "✓", half: "⚠", missing: "✕" } as const;

export type SalaProps = { slug: string; project?: string; initiative: string; asked?: string | null; onClose: () => void; actions?: (asked: Pedido) => ReactNode };

export function Sala({ slug, project = slug, initiative, asked, onClose, actions }: SalaProps) {
  const w = salaWords();
  const cache = useQueryClient();
  const key = ["sala", slug, initiative];
  const read = useQuery({ queryKey: key, queryFn: () => api.sala(slug, initiative), refetchInterval: (q) => POLL_MS[q.state.data?.phase ?? "starting"] });
  const [pagina] = useState(() => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
  const open = useMutation({ mutationFn: () => api.salaAbrir(slug, initiative, pagina), onSuccess: (s) => cache.setQueryData(key, s) });
  // Opening this page is asking for the app; the server also learns from it which page may frame it.
  const start = open.mutate;
  // Leaving it, by whatever way, turns it off (PLA-394).
  const saves = useRef(new Set<Promise<unknown>>());
  useEffect(() => {
    const name = `${slug}/${initiative}`;
    const pending = saves.current;
    salida.back(name);
    start();
    return () => void salida.leave(name, pending, () => api.salaCerrar(slug, initiative, pagina));
  }, [start, slug, initiative, pagina]);
  // It goes off too when no page shows it any more: this one says it is here, and says so when it goes away (PLA-394).
  useEffect(
    () =>
      presente(window, {
        here: () => void api.salaSigo(slug, initiative, pagina).catch(() => undefined),
        gone: () => void api.salaSalir(slug, initiative, pagina).catch(() => undefined),
        back: () => void cache.invalidateQueries({ queryKey: ["sala", slug, initiative] }),
      }),
    [cache, slug, initiative, pagina],
  );

  // PLA-397: it opens at its top. The card is long on a phone and its scroll stayed, below the app.
  // A block, not its value: where scrollTo answers a promise React would call it on the way out, and the screen goes blank.
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  const s = read.data;
  const marks = useMarcas(slug, initiative);
  const [chosen, setChosen] = useState<string | null>(asked ?? null);
  const [place, setPlace] = useState(0);
  const [width, setWidth] = useState<Width>(() => (window.matchMedia(NARROW).matches ? "phone" : "desktop"));
  const [pointing, setPointing] = useState(false);
  const [refused, setRefused] = useState(false);
  const [part, setPart] = useState<{ id: string; state: "going" | "here" | "missing" } | null>(null);
  const marco = useRef<MarcoRef>(null);
  // On a narrow screen the list is under the app: what he chose there shows up there.
  const app = useRef<HTMLDivElement>(null);
  const seeApp = () => {
    if (window.matchMedia(NARROW).matches) app.current?.scrollIntoView({ block: "start" });
  };

  const list = s?.asked ?? [];
  const at = Math.max(0, list.findIndex((x) => x.id === chosen));
  const now = list[at];
  const where = now?.places[place] ?? now?.places[0];
  const url = s && open.isSuccess ? direccionDe(s, window.location) : null;

  const go = (p: Pedido, i = 0) => {
    setChosen(p.id);
    setPlace(i);
    const to = p.places[i];
    if (!to || s?.phase !== "running") return;
    const id = `${p.id}/${to.view}`;
    setPart({ id, state: "going" });
    marco.current?.show(to, id);
    seeApp();
  };
  const onPart = useCallback((id: string, ok: boolean) => setPart((p) => (!p || p.id === id ? { id, state: ok ? "here" : "missing" } : p)), []);
  const onUsed = useCallback(() => void api.salaUsar(slug, initiative).catch(() => undefined), [slug, initiative]);
  const onTab = useCallback(() => void toast.info(salaWords().tabLink, { id: "sala-tab" }), []);
  const onPicked = (p: Picked, note: string) => {
    if (!s) return;
    const marca = marcaDe(p, { width, note, view: where?.view ?? null, commit: s.commit, account: s.signed_in ? s.user : null });
    const marcas = marcasDe(slug, initiative);
    const id = marcas.add(marca, true);
    if (!id) return void toast.error(w.full);
    // Its picture comes a few seconds later; the pin is whole without it.
    const save = api
      .salaMarcar(slug, initiative, marca)
      .then(({ marca: m }) => marcas.set(id, { saving: undefined, ...(m.still ? { still: m.still } : {}) }))
      .catch(() => marcas.set(id, { saving: undefined }))
      .finally(() => saves.current.delete(save));
    saves.current.add(save);
  };

  if (read.isError && !s) return <ReadError what={w.title.toLowerCase()} onRetry={() => void read.refetch()} />;
  const phase = open.isPending && s?.phase !== "running" ? "starting" : (s?.phase ?? "starting");
  const live = phase === "running";
  // One that needs a click first says so at once: looking for it takes a few seconds.
  const here = part && part.id === `${now?.id}/${where?.view}` ? part.state : "going";
  const missing = !!where && (here === "missing" || (here === "going" && where.steps));

  return (
    <div className="sala" data-sala={phase}>
      <header className="sala-top">
        <Logo slug={slug} title={project} size="sm" />
        <h1>{s?.title ?? w.title}</h1>
        <span className="sala-viva" data-on={live || undefined} role="status">
          {live ? w.live : phase === "starting" ? w.turningOn : w.off}
        </span>
        <span className="cor-segbox" role="group" aria-label={w.size}>
          {(["desktop", "phone"] as const).map((x) => (
            <Opt key={x} on={width === x} onClick={() => setWidth(x)} data-width={x}>
              {w[x]}
            </Opt>
          ))}
        </span>
        <Btn kind="secondary" onClick={onClose} data-control="sala-cerrar">
          {w.close}
        </Btn>
      </header>
      <div className="sala-cuerpo">
        <div className="sala-app" ref={app}>
          {live && s?.newer && (
            <div className="sala-linea" role="status">
              <span>{w.newer}</span>
              <Btn kind="secondary" small onClick={() => start()}>
                {w.openNewer}
              </Btn>
            </div>
          )}
          {live && s && !s.signed_in && (
            <p className="sala-linea" role="status">
              {w.noSession(s.user)}
            </p>
          )}
          {live && url ? (
            <Marco
              key={url + (s?.commit ?? "")}
              ref={marco}
              url={url}
              title={project}
              width={width}
              first={now && where ? { place: where, id: `${now.id}/${where.view}` } : null}
              pointing={pointing}
              onPointing={setPointing}
              onPart={onPart}
              onUsed={onUsed}
              onTab={onTab}
              onPicked={onPicked}
              onRefused={setRefused}
            />
          ) : (
            <Apagada s={s} phase={phase} live={live} failed={open.isError} onClose={onClose} onStart={() => start()} />
          )}
        </div>
        <aside className="sala-lado">
          {pointing && !refused ? (
            <section data-senalar>
              <Label>{w.point}</Label>
              <h2>{w.pointTitle}</h2>
              <p>{w.pointText}</p>
            </section>
          ) : now ? (
            <section data-pedido={now.id}>
              <Label>{w.asked(at + 1, list.length)}</Label>
              <h2>{now.title}</h2>
              {now.sentence && <p>{now.sentence}</p>}
              {now.places.length > 1 && (
                <div className="sala-chips" role="group" aria-label={w.places}>
                  {now.places.map((p, i) => (
                    <Opt key={p.view} on={p === where} onClick={() => go(now, i)} data-lugar={p.view}>
                      {p.label}
                    </Opt>
                  ))}
                </div>
              )}
              {live && missing && (
                <p className="sala-aqui" role="status">
                  {w.notFound}
                </p>
              )}
              {actions?.(now)}
            </section>
          ) : (
            s && <p>{w.noAsked}</p>
          )}
          {live && url && !refused && (
            <div className="sala-senalar">
              <Btn kind={pointing ? "amber" : "secondary"} aria-pressed={pointing} onClick={() => {
                  if (!pointing) seeApp();
                  setPointing(!pointing);
                }} data-control="senalar">
                {pointing ? w.pointing : w.point}
              </Btn>
              {!pointing && <span>{w.pointHint}</span>}
            </div>
          )}
          <Senaladas slug={slug} initiative={initiative} list={marks}>
            <p className="sala-nota-pie">{w.marksGo}</p>
            <Btn kind="secondary" onClick={onClose} data-control="sala-volver">
              {w.backWith(paraMandar(marks).length)}
            </Btn>
          </Senaladas>
          {list.length > 1 && (
            <nav aria-label={w.askedAll}>
              <ol className="sala-lista">
                {list.map((p) => (
                  <li key={p.id}>
                    <button type="button" aria-current={p === now ? "true" : undefined} onClick={() => (setPointing(false), go(p))} data-pedido-ir={p.id}>
                      <i data-state={p.state ?? undefined} role="img" aria-label={p.state ? w.state[p.state] : undefined} aria-hidden={!p.state}>
                        {p.state ? STATE_ICON[p.state] : "○"}
                      </i>
                      {p.title}
                    </button>
                  </li>
                ))}
              </ol>
            </nav>
          )}
          <p className="sala-nota-pie">{w.optional}</p>
        </aside>
      </div>
    </div>
  );
}

/** The place of the app while there is none to show: what is being done, or why not and what to do instead. */
function Apagada({ s, phase, live, failed, onClose, onStart }: { s: SalaRead | undefined; phase: SalaRead["phase"]; live: boolean; failed: boolean; onClose: () => void; onStart: () => void }) {
  const w = salaWords();
  if (phase === "starting" && !failed)
    return (
      <div className="sala-aviso" role="status" data-doing={s?.doing ?? "room"}>
        <span className="cor-agent" aria-hidden />
        <h2>{w.turningOn}</h2>
        <p>{w.doing[s?.doing ?? "room"]}</p>
      </div>
    );
  const title = live ? w.noPhone : failed ? w.failedRead : phase === "failed" ? w.cannot : w.stopped[s?.stopped ?? "none"];
  return (
    <div className="sala-aviso" role="status" data-reason={s?.reason ?? s?.stopped ?? undefined}>
      <h2>{title}</h2>
      {phase === "failed" && s?.reason && (
        <p>
          {w.reasons[s.reason]} {s.owner && w.owners[s.owner]}
        </p>
      )}
      <div className="sala-chips">
        {phase === "failed" || live ? (
          <Btn kind="primary" onClick={onClose}>
            <CnIcon name="img" size={15} />
            {w.usePhotos}
          </Btn>
        ) : null}
        {!live && (
          <Btn kind={phase === "failed" ? "secondary" : "primary"} onClick={onStart} data-control="sala-encender">
            {phase === "failed" ? w.retry : w.turnOn}
          </Btn>
        )}
      </div>
    </div>
  );
}
