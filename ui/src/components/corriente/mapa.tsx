// PLA-I110-1: the Mapa door, between Todo and Equipo: how the project's app is built, read from its code. This step
// draws its four states (not read yet, no screens, a failed read, a read map as a plain list of parts); the drawing
// with the home page at the centre is PLA-I110-3. Words and shape: lib/mapa.ts.
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { mapaDoorCount, mapaHead, mapaState, mapaWords, type MapaPlace, type MapaRead } from "@/lib/mapa";

export const useMapa = (slug: string) => useQuery({ queryKey: ["mapa", slug], queryFn: () => api.mapa(slug), staleTime: 60_000, refetchInterval: 120_000 });

const PLACES: MapaPlace[] = ["inicio", "barra", "abre", "fuera", "pocos"];

export function Mapa({ p }: { p: { slug: string; title: string } }) {
  const w = mapaWords();
  const q = useMapa(p.slug);
  if (!q.data) return <div className="mpa" data-mapa={p.slug} aria-busy={q.isLoading || undefined} />;
  const r = q.data;
  const state = mapaState(r);
  const head = mapaHead(r);
  return (
    <div className="mpa" data-mapa={p.slug} data-state={state}>
      <header className="mpa-head">
        <h1>{w.title(p.title)}</h1>
        {head && (
          <p className="mpa-sub">
            {head.summary}
            {head.from && <span className="mpa-mono">{head.from}</span>}
          </p>
        )}
      </header>
      {state === "unread" && <Empty title={w.unread} line={w.unreadLine} />}
      {state === "none" && <Empty title={w.none} line={w.noneLine} />}
      {state === "failed" && <Empty title={w.failed} line={r.read?.error ?? ""} />}
      {state === "map" && <Parts r={r} />}
    </div>
  );
}

function Empty({ title, line }: { title: string; line: string }) {
  const w = mapaWords();
  return (
    <section className="mpa-empty" data-empty>
      <span className="mpa-eye">{w.eyebrow}</span>
      <h2>{title}</h2>
      {line && <p>{line}</p>}
    </section>
  );
}

/** Until the drawing lands (PLA-I110-3): the parts by where they sit, each with its screen count. */
function Parts({ r }: { r: MapaRead }) {
  const w = mapaWords();
  const parts = r.read?.parts ?? [];
  return (
    <div className="mpa-places">
      {PLACES.map((place) => {
        const here = parts.filter((x) => x.place === place);
        if (!here.length) return null;
        return (
          <section key={place} className="mpa-place" data-place={place}>
            <span className="mpa-eye">{w.place[place]}</span>
            <ul>
              {here.map((x) => (
                <li key={x.key} data-part={x.key} data-name-by={x.nameBy}>
                  <b title={x.nameBy === "po" ? w.proposed : undefined}>{x.name}</b>
                  <span>{w.screens(x.screens)}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** The count beside the door: «9 PANTALLAS» once read. */
export function MapaCount({ slug }: { slug: string }) {
  const q = useMapa(slug);
  const n = mapaDoorCount(q.data);
  return n ? <span className="n">{n}</span> : null;
}
