// PLA-I125-6: a project's camera, in Ajustes (canvas «Fotos V2», board 18): the screens Plania could not photograph, each
// with why and whose turn it is, and how Plania's own camera did in its last rehearsal. Words and rows: lib/camara.ts.
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { camaraWords, dura, ensayoDe, sinFotoDe } from "@/lib/camara";
import { words } from "@/lib/i18n";
import { PARTS } from "@/lib/corriente-parts-words";
import { cuandoProbo } from "@/lib/resultado";
import { Seccion } from "./ajustes";

export const useCamara = (slug: string) => useQuery({ queryKey: ["camara", slug], queryFn: () => api.camara(slug), staleTime: 30_000 });

export function Camara({ slug, title }: { slug: string; title: string }) {
  const q = useCamara(slug);
  const w = camaraWords();
  const c = q.data;
  const rows = c ? sinFotoDe(c) : [];
  return (
    <>
      <Seccion id="camara" titulo={w.titleOf(title)} texto={w.text}>
        {!c ? (
          q.isError ? (
            <div role="alert" data-error={w.title}>
              <p className="aj-p">{words(PARTS).readError(w.title)}</p>
              <div className="aj-acts">
                <button type="button" className="aj-btn sec" onClick={() => void q.refetch()}>
                  {words(PARTS).retry}
                </button>
              </div>
            </div>
          ) : (
            <div className="aj-skel" style={{ height: 160 }} role="status" aria-busy="true" aria-label={w.title} />
          )
        ) : (
          <>
            <p className="aj-p" data-camara-cuenta={`${c.ok}/${rows.length}`}>
              {!c.settings ? w.noSettings : !c.at && !rows.length ? w.never : [c.at && w.last(cuandoProbo(c.at)), c.ok > 0 && w.ok(c.ok) + (c.took && c.took >= 1000 ? ` ${w.took(dura(c.took))}` : "")].filter(Boolean).join(" · ")}
            </p>
            {rows.length > 0 ? (
              <>
                <h3 className="cam-h">
                  {w.line(c.failed.length, c.rooms.length, c.ok)} <small>{w.each}</small>
                </h3>
                <ul className="cam-lista">
                  {rows.map((r) => (
                    <li key={r.key} data-sin-foto={r.owner ?? ""}>
                      <div>
                        <b>{r.name}</b>
                        {r.where && <small>{r.where}</small>}
                        <p>{r.why}</p>
                      </div>
                      <span className="cam-chip" data-toca={r.owner ?? ""}>
                        {r.chip}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              c.ok > 0 && <p className="aj-p">{w.allOk}</p>
            )}
          </>
        )}
      </Seccion>
      {c && (
        <Seccion id="ensayo" titulo={w.rehearsal} texto={w.rehearsalText}>
          <p className="aj-p" data-ensayo={c.rehearsal ? (c.rehearsal.ok ? "ok" : "mal") : "nunca"}>
            <b>{ensayoDe(c)}</b>
          </p>
          {!!c.rehearsal?.failed.length && (
            <p className="aj-p">
              {w.rehearsalFailed} {c.rehearsal.failed.map((f) => f.name).join(", ")}
            </p>
          )}
        </Seccion>
      )}
    </>
  );
}
