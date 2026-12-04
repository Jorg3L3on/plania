// PLA-I86-7 (fork PLA-I3-18): Producto, the map of the owner's product (docs/screen.md "Producto: el mapa"). One tile
// per part, read from GET /api/screen/producto (derived on the server from Plania's own scenario results; nothing here
// writes). Search runs in the page over what was read (lib/producto matchPart). Opening a tile shows only what is red
// or amber and this week's changes, with «Copia de prueba» opened the way Máquinas opens it. A self-contained view:
// the new screen (PLA-I86-11) places <ProductoMapa /> where «Producto» goes. Words and rules: @/lib/producto.
import "@/producto-mapa.css";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api, productoApi } from "@/lib/api";
import { linkTo } from "@/lib/corriente";
import { words } from "@/lib/i18n";
import { copiaLink, mapView, partDetail, type PartFacts } from "@/lib/producto";
import { PRODUCTO_WORDS } from "@/lib/producto-words";
import { Btn, BtnLink } from "@/components/corriente/parts";
import { hasProjectMark, ProjectMark } from "@/components/plania-mark";

export const PRODUCTO_QUERY = ["screen", "producto"] as const;

const Chip = ({ tone, children }: { tone: "ok" | "warn" | "bad"; children: React.ReactNode }) => (
  <span className={`pm-chip ${tone}`}>
    <span className="pm-dot" aria-hidden="true" />
    {children}
  </span>
);

const CopiaDePrueba = ({ slug }: { slug: string }) => {
  const q = useQuery({ queryKey: ["maquinas", slug, "copias"], queryFn: () => api.copias(slug), staleTime: 10_000 });
  if (q.isLoading) return null;
  const link = copiaLink(q.data, linkTo({ slug, tab: "maquinas" }));
  if (!link.href) return <p className="pm-line">{link.label}</p>;
  return link.external ? (
    <a className="cor-btn secondary" href={link.href} target="_blank" rel="noreferrer" data-control="copia-de-prueba">
      {link.label} <span aria-hidden="true">↗</span>
    </a>
  ) : (
    <BtnLink to={link.href} data-control="copia-de-prueba">
      {link.label}
    </BtnLink>
  );
};

const Detail = ({ part, slug, onBack }: { part: PartFacts; slug: string; onBack: () => void }) => {
  const v = partDetail(part);
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => head.current?.focus(), [part.id]);
  return (
    <article className="pm-detail" data-part-detail={part.id} aria-labelledby={`pm-d-${part.id}`}>
      <div className="pm-head">
        {v.kind && <span className="pm-kind">{v.kind}</span>}
        <h2 id={`pm-d-${part.id}`} ref={head} tabIndex={-1}>
          {v.name}
        </h2>
      </div>
      <div className="pm-detail-state">
        <Chip tone={v.tone}>{v.colorWord}</Chip>
        <span className="pm-count">{v.count}</span>
        <span className="pm-line">{v.clip}</span>
      </div>
      {v.why && <p className="pm-why">{v.why}</p>}
      <section className="pm-section">
        <h3>{v.attentionHead}</h3>
        {v.attentionEmpty && <p className="pm-ok">{v.attentionEmpty}</p>}
        {v.attention.length > 0 && (
          <ul className="pm-behaviours">
            {v.attention.map((b) => (
              <li key={b.id} className="pm-behaviour" data-behaviour={b.id}>
                <q>{b.text}</q>
                <span className="pm-why">{b.why}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="pm-section">
        <h3>{v.changesHead}</h3>
        {v.changesEmpty ? (
          <p className="pm-line">{v.changesEmpty}</p>
        ) : (
          <ul className="pm-changes">
            {v.changes.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        )}
      </section>
      <div className="pm-acts">
        <CopiaDePrueba slug={slug} />
        <Btn kind="quiet" onClick={onBack} data-control="volver-al-mapa">
          {v.back}
        </Btn>
      </div>
    </article>
  );
};

export const ProductoMapa = () => {
  const w = words(PRODUCTO_WORDS);
  const q = useQuery({ queryKey: PRODUCTO_QUERY, queryFn: productoApi.map, refetchInterval: 30_000, staleTime: 10_000 });
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<{ slug: string; id: string } | null>(null);
  const back = useRef<string | null>(null);
  const view = mapView(q.data, query);
  const opened = open ? q.data?.projects.find((p) => p.slug === open.slug)?.parts.find((p) => p.id === open.id) : undefined;
  // Back to the map puts the focus on the tile that was opened.
  useEffect(() => {
    if (open || !back.current) return;
    document.querySelector<HTMLButtonElement>(`[data-part="${CSS.escape(back.current)}"]`)?.focus();
    back.current = null;
  }, [open]);
  return (
    <section className="pm" aria-labelledby="pm-title" data-producto-mapa>
      <div className="pm-head">
        <h1 className="pm-title" id="pm-title">
          {view.title}
        </h1>
        <p className="pm-lead">{view.lead}</p>
      </div>
      {q.isError ? (
        <div className="pm-empty">
          <p>{w.readError}</p>
          <Btn kind="secondary" onClick={() => void q.refetch()}>
            {w.retry}
          </Btn>
        </div>
      ) : !q.data ? (
        <div className="cor-skel" style={{ height: 160 }} role="status" aria-busy="true" aria-label={w.loading} />
      ) : opened && open ? (
        <Detail part={opened} slug={open.slug} onBack={() => setOpen(null)} />
      ) : (
        <>
          <input className="cor-input pm-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={w.searchPlaceholder} aria-label={w.searchLabel} data-control="buscar-producto" />
          {view.empty && (
            <div className="pm-empty" role="status">
              <p>{view.empty}</p>
            </div>
          )}
          {view.projects.map((pr) => (
            <section key={pr.slug} className="pm-project" data-map-project={pr.slug} aria-labelledby={`pm-p-${pr.slug}`}>
              <div className="pm-project-head">
                {hasProjectMark(pr.slug) && <ProjectMark slug={pr.slug} className="pm-mark" />}
                <h2 id={`pm-p-${pr.slug}`}>{pr.title}</h2>
              </div>
              <div className="pm-grid">
                {pr.tiles.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className="pm-tile"
                    onClick={() => {
                      back.current = t.id;
                      setOpen({ slug: pr.slug, id: t.id });
                    }}
                    aria-label={`${t.open}: ${t.colorWord}, ${t.count}`}
                    data-part={t.id}
                  >
                    <span className="pm-tile-top">
                      <span className="pm-tile-name">{t.name}</span>
                      <Chip tone={t.tone}>{t.colorWord}</Chip>
                    </span>
                    {t.kind && <span className="pm-kind">{t.kind}</span>}
                    <span className="pm-count">{t.count}</span>
                    <span className="pm-line">{t.clip}</span>
                    {t.matched.map((m) => (
                      <span key={m} className="pm-line said">
                        {m}
                      </span>
                    ))}
                    {/* PLA-I86-8: the simulated users' number, never the tile's colour. */}
                    {t.people && <span className="pm-line pm-people">{t.people}</span>}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </>
      )}
    </section>
  );
};
