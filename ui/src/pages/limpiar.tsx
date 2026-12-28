// PLA-I126-3: «Limpiar tu Mac» (/machine/limpiar; canvas «Plomería, mejor», boards Limpiar … LimpiarTel). What each thing
// takes up; the copies no longer used, chosen from the start; those that need a look, never chosen for him; and what stays,
// with who uses it and the servers he can stop. He confirms once; the copies are deleted one by one and the server checks
// each again right before (src/maquinas/limpieza.ts). Words: lib/limpieza-words.ts. Styles: maquina-night.css.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, DatabaseIcon, ServerIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { PlomeriaMarco } from "@/components/corriente/plomeria";
import { Btn, BtnLink, Logo } from "@/components/corriente/parts";
import { api } from "@/lib/api";
import { words } from "@/lib/i18n";
import { liberado, pesoKb, porProyecto, sumKb, type BorradoRead, type Copia, type Servidor } from "@/lib/limpieza";
import { LIMPIEZA } from "@/lib/limpieza-words";
import { INVENTARIO_PATH } from "@/lib/plomeria";

const KEY = ["machine", "limpieza"] as const;
type Hecho = { copy: Copia; out: BorradoRead };

const Marca = ({ project, title }: { project: string | null; title: string }) => <Logo slug={project ?? title} title={title} size="sm" />;

/** One line of a list: what it is, why, what it weighs and what he can do. */
const Linea = ({ lead, title, why, size, act, children }: { lead: ReactNode; title: string; why?: string; size?: string; act?: ReactNode; children?: ReactNode }) => (
  <li>
    <div className="mqn-lp-row">
      {lead}
      <span className="txt">
        <span>{title}</span>
        {why && <small>{why}</small>}
      </span>
      {size && <span className="mqn-mono">{size}</span>}
      {act && <span className="act">{act}</span>}
    </div>
    {children}
  </li>
);

const Tarjeta = ({ title, sub, amber, block, children }: { title: string; sub: string; amber?: boolean; block: string; children: ReactNode }) => (
  <section className={`mqn-card mqn-lp-card ${amber ? "amber" : ""}`} aria-label={title} data-block={block}>
    <h2>{title}</h2>
    <p className="mqn-note">{sub}</p>
    <ul className="mqn-list">{children}</ul>
  </section>
);

const Check = ({ label, checked, some, onChange }: { label: string; checked: boolean; some?: boolean; onChange: (on: boolean) => void }) => {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!some && !checked;
  }, [some, checked]);
  return (
    <label className="mqn-lp-check">
      <input ref={ref} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
    </label>
  );
};

const Servidores = ({ list }: { list: Servidor[] }) => {
  const w = words(LIMPIEZA);
  const client = useQueryClient();
  const [asking, setAsking] = useState<string | null>(null);
  const stop = useMutation({
    mutationFn: (id: string) => api.detenerServidor(id),
    onSuccess: (r) => (r.stopped ? toast(w.stopped) : toast.error(w.stopFailed[r.reason])),
    onError: () => toast.error(w.stopFailed.failed),
    onSettled: () => (setAsking(null), void client.invalidateQueries({ queryKey: ["machine"] })),
  });
  return (
    <ul className="mqn-inset mqn-lp-inner">
      {list.map((s) => (
        <li key={s.id} data-servidor={s.kind}>
          <span className="txt">
            <span>{w.server(s)}</span>
            <small>{asking === s.id ? w.stopAsk : [w.serverSub(s), w.doors(s.ports)].filter(Boolean).join(" · ")}</small>
          </span>
          {asking === s.id ? (
            <>
              <Btn small onClick={() => setAsking(null)}>
                {w.cancel}
              </Btn>
              <Btn kind="danger" small disabled={stop.isPending} onClick={() => stop.mutate(s.id)} data-control="detener-si">
                {w.stopYes}
              </Btn>
            </>
          ) : (
            s.stoppable && (
              <Btn small onClick={() => setAsking(s.id)} data-control="detener-servidor">
                {w.stop}
              </Btn>
            )
          )}
        </li>
      ))}
    </ul>
  );
};

export function LimpiarPage() {
  const w = words(LIMPIEZA);
  const client = useQueryClient();
  // What he changed from what is proposed: a free copy he left out, a copy to look at that he chose.
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [doing, setDoing] = useState<{ i: number; n: number } | null>(null);
  const [done, setDone] = useState<Hecho[] | null>(null);
  // While he chooses, the list stays still: it is read again when he comes back to it and after deleting.
  const read = useQuery({ queryKey: KEY, queryFn: api.limpieza, staleTime: 60_000, enabled: !doing });

  const copies = read.data?.copies ?? [];
  const of = (g: Copia["group"]) => copies.filter((c) => c.group === g);
  const isChosen = (c: Copia) => !!c.stamp && (c.group === "free") !== flipped.has(c.id);
  const chosen = copies.filter(isChosen);
  const choose = (list: Copia[], on: boolean) =>
    setFlipped((prev) => {
      const next = new Set(prev);
      for (const c of list) if ((c.group === "free") === on) next.delete(c.id);
      else next.add(c.id);
      return next;
    });
  const toggle = (id: string) => setOpen((x) => (x === id ? null : id));

  const run = async () => {
    const list = chosen;
    setAsking(false);
    setDone(null);
    const out: Hecho[] = [];
    for (const [i, copy] of list.entries()) {
      setDoing({ i: i + 1, n: list.length });
      try {
        out.push({ copy, out: await api.borrarCopia(copy.id, copy.stamp!) });
      } catch {
        out.push({ copy, out: { deleted: false, reason: "failed" } });
      }
    }
    setDone(out);
    setFlipped(new Set());
    setDoing(null);
    await client.invalidateQueries({ queryKey: ["machine"] });
  };

  const free = of("free");
  const look = of("look");
  const use = of("use");
  const own = of("plania");
  const bases = read.data?.databases ?? { n: 0, kb: 0 };
  const servers = read.data?.servers ?? [];
  const segs = [
    { k: "free", kb: sumKb(free) },
    { k: "look", kb: sumKb(look) },
    { k: "use", kb: sumKb(use) },
    { k: "plania", kb: sumKb(own) },
    { k: "bases", kb: bases.kb },
  ] as const;
  const total = segs.reduce((n, s) => n + s.kb, 0);
  const gone = (done ?? []).flatMap((d) => (d.out.deleted ? [{ copy: d.copy, out: d.out }] : []));
  const still = (done ?? []).flatMap((d) => (d.out.deleted ? [] : [{ copy: d.copy, reason: d.out.reason }]));
  const weighed = sumKb(gone.map((d) => d.copy));
  const got = liberado(gone.map((d) => d.out), weighed);
  const heading = done ? (gone.length ? w.freed(got === null ? null : pesoKb(got)) : w.noneDeleted) : free.length ? w.free(pesoKb(sumKb(free))) : w.nothing;
  const sub = done && gone.length ? w.deleted(gone.length, pesoKb(weighed), got !== null && got < weighed * 0.9) : w.holds(pesoKb(total));

  return (
    <PlomeriaMarco>
      <div className="mqn mqn-pl mqn-lp nv-page" data-limpiar={done ? "hecho" : doing ? "borrando" : "lista"}>
        <Link to="/machine" className="mqn-link mqn-lp-back">
          ← {w.back}
        </Link>
        {read.isPending ? (
          <div className="mqn-col" style={{ gap: 16 }} role="status" aria-busy="true" aria-label={w.reading}>
            <span className="mqn-skel" style={{ width: 460, maxWidth: "100%", height: 40 }} />
            <span className="mqn-skel" style={{ height: 14 }} />
            <span className="mqn-skel" style={{ height: 220 }} />
          </div>
        ) : read.isError && !read.data ? (
          <div className="mqn-state" role="alert">
            <i className="red" aria-hidden>
              <TriangleAlertIcon />
            </i>
            <h2>{w.loadFailed}</h2>
            <Btn onClick={() => void read.refetch()}>{w.retry}</Btn>
          </div>
        ) : (
          <>
            <section className="mqn-pl-hero" aria-label={w.title}>
              <div>
                <h1>{heading}</h1>
                <p className="mqn-lead">{sub}</p>
              </div>
            </section>
            <div className="mqn-lp-bar">
              <div role="img" aria-label={w.bar}>
                {segs.filter((s) => s.kb > 0).map((s) => (
                  <i key={s.k} className={s.k} style={{ flexGrow: s.kb }} />
                ))}
              </div>
              <ul>
                {segs.filter((s) => s.kb > 0).map((s) => (
                  <li key={s.k}>
                    <i aria-hidden className={s.k} />
                    {w.seg[s.k]} <span className="mqn-mono">{pesoKb(s.kb)}</span>
                  </li>
                ))}
              </ul>
            </div>

            {gone.length > 0 && (
              <Tarjeta title={w.doneTitle} sub={w.doneSub} block="borrado">
                {porProyecto(gone.map((d) => d.copy)).map((g) => (
                  <Linea key={g.id} lead={<><CheckIcon aria-hidden className="ok" /><Marca {...g} /></>} title={w.copiesOf(g.copies.length, g.title)} act={<span className="mqn-note">{g.copies.length === 1 ? w.gone : w.goneMany}</span>} />
                ))}
              </Tarjeta>
            )}
            {still.length > 0 && (
              <Tarjeta title={w.stillTitle} sub={w.stillSub} block="no-borrado" amber>
                {still.map(({ copy, reason }) => (
                  <Linea key={copy.id} lead={<Marca {...copy} />} title={w.copyOf(copy.step, copy.title)} why={w.still[reason]} />
                ))}
              </Tarjeta>
            )}

            {free.length > 0 && (
              <Tarjeta title={w.freeTitle} sub={w.freeSub} block="ya-no-se-usa" amber>
                {porProyecto(free).map((g) => {
                  const n = g.copies.filter(isChosen).length;
                  const kinds = new Set(g.copies.map((c) => c.why));
                  const label = w.copiesOf(g.copies.length, g.title);
                  return (
                    <Linea
                      key={g.id}
                      lead={<><Check label={label} checked={n === g.copies.length} some={n > 0} onChange={(on) => choose(g.copies, on)} /><Marca {...g} /></>}
                      title={label}
                      why={g.copies.length === 1 ? w.why[g.copies[0]!.why](g.copies[0]!) : kinds.size > 1 ? w.whys.both : kinds.has("joined") ? w.whys.joined : w.whys.github}
                      size={pesoKb(g.kb)}
                      act={<Btn kind="link" aria-expanded={open === g.id} onClick={() => toggle(g.id)}>{open === g.id ? w.hide : w.seeWhich}</Btn>}
                    >
                      {open === g.id && (
                        <ul className="mqn-inset mqn-lp-inner">
                          {g.copies.map((c) => (
                            <li key={c.id}>
                              <Check label={w.copyOf(c.step, c.name)} checked={isChosen(c)} onChange={(on) => choose([c], on)} />
                              <span className="txt">
                                <span>{c.step ?? c.name}</span>
                                <small className="path">{c.path}</small>
                              </span>
                              <span className="mqn-mono">{pesoKb(c.size_kb)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </Linea>
                  );
                })}
              </Tarjeta>
            )}

            {look.length > 0 && (
              <Tarjeta title={w.lookTitle} sub={w.lookSub} block="miralo-antes">
                {look.map((c) => {
                  const label = w.copyOf(c.step, c.title);
                  return (
                    <Linea
                      key={c.id}
                      lead={<>{c.stamp ? <Check label={label} checked={isChosen(c)} onChange={(on) => choose([c], on)} /> : <span className="mqn-lp-check" aria-hidden />}<Marca {...c} /></>}
                      title={label}
                      why={w.why[c.why](c)}
                      size={pesoKb(c.size_kb)}
                      act={<Btn kind="link" aria-expanded={open === c.id} onClick={() => toggle(c.id)}>{open === c.id ? w.hide : w.seeWhere}</Btn>}
                    >
                      {open === c.id && <p className="mqn-inset mqn-lp-path">{c.path}</p>}
                    </Linea>
                  );
                })}
              </Tarjeta>
            )}

            {(chosen.length > 0 || doing) &&
              (doing ? (
                <div className="mqn-card mqn-lp-foot" role="status" data-borrando>
                  <span>{w.deleting(doing.i, doing.n)}</span>
                  <span className="mqn-lp-progress" aria-hidden>
                    <i style={{ width: `${((doing.i - 1) / doing.n) * 100}%` }} />
                  </span>
                </div>
              ) : asking ? (
                <section className="mqn-card mqn-lp-foot ask" role="alertdialog" aria-label={w.ask(chosen.length)} data-confirm="borrar">
                  <span>
                    <b>{w.ask(chosen.length)}</b>
                    {w.askBody(chosen.filter((c) => c.lost).map((c) => (c.step ? `«${c.step}»` : c.name)))}
                  </span>
                  <span className="acts">
                    <Btn autoFocus onClick={() => setAsking(false)}>
                      {w.cancel}
                    </Btn>
                    <Btn kind="danger" onClick={() => void run()} data-control="borrar-si">
                      {w.askYes(chosen.length)}
                    </Btn>
                  </span>
                </section>
              ) : (
                <div className="mqn-card mqn-lp-foot">
                  <span>
                    <b>{w.chosen(chosen.length)}</b> {w.chosenSub(pesoKb(sumKb(chosen)))}
                  </span>
                  <Btn kind="primary" className="big" onClick={() => setAsking(true)} data-control="borrar">
                    {w.del(chosen.length)}
                  </Btn>
                </div>
              ))}

            <Tarjeta title={w.keepTitle} sub={w.keepSub} block="se-queda">
              {use.length > 0 && (
                <Linea
                  lead={<Marca {...use[0]!} />}
                  title={w.inUse(use.length)}
                  why={w.inUseWhere(porProyecto(use).map((g) => w.ofProject(g.copies.length, g.title)).join(", ").replace(/, ([^,]*)$/, `${w.and}$1`))}
                  size={pesoKb(sumKb(use))}
                  act={<Btn kind="link" aria-expanded={open === "use"} onClick={() => toggle("use")}>{open === "use" ? w.hide : w.seeWho}</Btn>}
                >
                  {open === "use" && (
                    <ul className="mqn-inset mqn-lp-inner">
                      {use.map((c) => (
                        <li key={c.id}>
                          <span className="txt">
                            <span>{w.copyOf(c.step, c.title)}</span>
                            <small>{w.why[c.why](c)}</small>
                          </span>
                          <span className="mqn-mono">{pesoKb(c.size_kb)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Linea>
              )}
              {own.length > 0 && <Linea lead={<Marca project="plania" title="Plania" />} title={w.folders(own.length)} why={w.foldersSub} size={pesoKb(sumKb(own))} act={<span className="mqn-note">{w.protected}</span>} />}
              <Linea lead={<DatabaseIcon aria-hidden />} title={w.bases(bases.n)} why={w.basesSub} size={pesoKb(bases.kb)} act={<BtnLink kind="link" to={`${INVENTARIO_PATH}?tab=bases`}>{w.seeBases}</BtnLink>} />
              <Linea
                lead={<ServerIcon aria-hidden />}
                title={w.servers(servers.length)}
                act={servers.length > 0 && <Btn kind="link" aria-expanded={open === "servers"} onClick={() => toggle("servers")} data-control="ver-servidores">{open === "servers" ? w.hide : w.seeServers}</Btn>}
              >
                {open === "servers" && <Servidores list={servers} />}
              </Linea>
            </Tarjeta>
          </>
        )}
      </div>
    </PlomeriaMarco>
  );
}
