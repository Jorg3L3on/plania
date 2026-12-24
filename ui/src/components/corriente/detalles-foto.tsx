// PLA-I125-6: «Detalles» on any photo (canvas «Fotos V2», board 19): how it was taken, for whoever programs. Closed until
// asked for, under the large photo; read only then. Words and rows: lib/camara.ts.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { camaraWords, detallesUrl, filasDe, tiemposDe, type Fila } from "@/lib/camara";
import { Btn } from "./parts";

const Tabla = ({ filas }: { filas: Fila[] }) => (
  <dl className="det-tabla">
    {filas.map((f) => (
      <div key={f.key} data-fila={f.key}>
        <dt>{f.label}</dt>
        <dd>
          {f.value}
          {f.list && (
            <ul>
              {f.list.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          )}
        </dd>
      </div>
    ))}
  </dl>
);

export function DetallesFoto({ image }: { image: string }) {
  const w = camaraWords();
  const url = detallesUrl(image);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const q = useQuery({ queryKey: ["detalles", url], queryFn: () => api.detalles(url!), enabled: open && !!url, staleTime: Infinity });
  if (!url) return null;
  const d = q.data;
  const rows = d && filasDe(d);
  const times = d ? tiemposDe(d) : [];
  return (
    <details className="det" onToggle={(e) => setOpen(e.currentTarget.open)} data-detalles={d ? "listo" : undefined}>
      <summary data-control="detalles">
        <b>{w.detalles}</b>
        <span>{w.para}</span>
      </summary>
      {!d || !rows ? (
        <p role={q.isError ? "alert" : "status"}>{q.isError ? w.noRead : w.reading}</p>
      ) : (
        <div className="det-cuerpo">
          <section aria-label={w.shows}>
            <h3>{w.shows}</h3>
            <Tabla filas={rows.shows} />
          </section>
          <section aria-label={w.happened}>
            <h3>{w.happened}</h3>
            <Tabla filas={rows.happened} />
          </section>
          {times.length > 0 && (
            <section aria-label={w.times}>
              <h3>{w.times}</h3>
              <ul className="det-tiempos">
                {times.map((t) => (
                  <li key={t.key} data-tiempo={t.key}>
                    <span>{t.label}</span>
                    <b>{t.value}</b>
                    <i aria-hidden style={{ width: `${Math.max(2, t.part * 100)}%` }} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {d.command && (
            <section aria-label={w.again}>
              <h3>{w.again}</h3>
              <p>{w.againText}</p>
              <div className="det-orden">
                <code>{d.command}</code>
                <Btn kind="secondary" small onClick={() => void navigator.clipboard.writeText(d.command!).then(() => setCopied(true), () => undefined)} data-control="copiar-orden">
                  {copied ? w.copied : w.copy}
                </Btn>
              </div>
            </section>
          )}
        </div>
      )}
    </details>
  );
}
