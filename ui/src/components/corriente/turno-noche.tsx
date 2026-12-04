// PLA-I86-4 «Turno de noche» (fork PLA-I3-14 with 00-macbook M6): the Ajustes section. The Mac first («Deja la MacBook
// abierta y conectada», its power, whether Plania holds it awake, last night's sleeps and a night that did not start
// off power), then the owner's three choices (the week's share, the hours, the attempts per change), saved through the
// «Avanzado» route as settings.night with the version Ajustes read, then the missions with «Detener».
// Reads GET /api/projects/:slug/night (src/api/night.ts); words and shaping in @/lib/turno-noche.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import type { Ajustes as AjustesRead } from "@/lib/ajustes";
import { words } from "@/lib/i18n";
import { LOCALE } from "@/lib/locale";
import { ATTEMPT_CHOICES, HOURS, NOCHE_WORDS, canStop, missionLines, powerLine, shareChoices, shareLine, sleepLines, withNight, type NightRead } from "@/lib/turno-noche";
import { Falla, Seccion, useGuardar } from "./ajustes";
import { ReadError } from "./parts";

const browserTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function TurnoNoche({ a }: { a: AjustesRead }) {
  const w = words(NOCHE_WORDS);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["night", a.slug], queryFn: () => api.night(a.slug), refetchInterval: 60_000 });
  const save = useGuardar(a.slug, async (value: NightRead["settings"]) => {
    const out = await api.ajustesAvanzado(a.slug, { version: a.version, field: "night", value });
    void client.invalidateQueries({ queryKey: ["night", a.slug] });
    return out;
  });
  const stop = useMutation({
    mutationFn: (id: string) => api.stopNightMission(a.slug, id),
    onSuccess: () => {
      toast(w.stopped_toast);
      void client.invalidateQueries({ queryKey: ["night", a.slug] });
    },
    onError: () => toast(w.stopFailed),
  });

  const r = q.data;
  return (
    <Seccion id="noche" titulo={w.title} texto={w.nothingPublished}>
      {q.isError && !r ? (
        <ReadError what={w.readWhat} onRetry={() => void q.refetch()} />
      ) : !r ? (
        <div className="cor-skel" style={{ height: 160 }} role="status" aria-busy="true" />
      ) : (
        <div className="tn">
          <div className="tn-left">
          <div className={`tn-mac ${r.power}`} data-noche="mac">
            <svg className="tn-ico" viewBox="0 0 24 24" aria-hidden="true">
              <rect x="4" y="5" width="16" height="10" rx="1.5" />
              <path d="M2 18h20" />
            </svg>
            <div>
              <b>{w.keepOpen}</b>
              <span className="tn-power">
                <i aria-hidden="true" />
                {powerLine(r.power)}
                {r.awake ? ` · ${w.awake}` : ""}
              </span>
            </div>
          </div>
          {r.blocked_by_power && (
            <p className="tn-note" role="status" data-noche="bateria">
              {w.blocked}
            </p>
          )}
          {r.slept.length > 0 && (
            <ul className="tn-sleeps" data-noche="dormida">
              {sleepLines(r.slept, browserTz(), undefined, LOCALE).map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          )}

          <div className="tn-form">
            <div className="tn-field">
              <span className="tn-lbl" id="tn-share">
                {w.shareLabel}
              </span>
              <div className="tn-seg" role="radiogroup" aria-labelledby="tn-share">
                {shareChoices(r.settings.share_pct).map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={r.settings.share_pct === n}
                    disabled={save.isPending}
                    onClick={() => r.settings.share_pct !== n && save.mutate(withNight(r.settings, { share_pct: n }))}
                    data-control={`noche-parte-${n}`}
                  >
                    {n === 0 ? w.shareOff : w.sharePct(n)}
                  </button>
                ))}
              </div>
            </div>
            <div className="tn-field">
              <span className="tn-lbl">{w.hoursLabel}</span>
              <div className="tn-hours">
                <label>
                  <span>{w.fromLabel}</span>
                  <select className="cor-select" value={r.settings.from_hour} disabled={save.isPending} onChange={(e) => save.mutate(withNight(r.settings, { from_hour: Number(e.target.value) }))} data-campo="noche-desde">
                    {HOURS.map((h) => (
                      <option key={h} value={h}>
                        {w.hourOpt(h)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>{w.toLabel}</span>
                  <select className="cor-select" value={r.settings.to_hour} disabled={save.isPending} onChange={(e) => save.mutate(withNight(r.settings, { to_hour: Number(e.target.value) }))} data-campo="noche-hasta">
                    {HOURS.map((h) => (
                      <option key={h} value={h}>
                        {w.hourOpt(h)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
            <div className="tn-field">
              <label className="tn-lbl" htmlFor="tn-attempts">
                {w.attemptsLabel}
              </label>
              <select id="tn-attempts" className="cor-select tn-narrow" value={r.settings.attempts} disabled={save.isPending} onChange={(e) => save.mutate(withNight(r.settings, { attempts: Number(e.target.value) }))} data-campo="noche-intentos">
                {[...new Set([...ATTEMPT_CHOICES, r.settings.attempts])].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <p className="cor-text tn-share" data-noche="parte">
              {shareLine(r)}
              {r.settings.share_pct > 0 ? ` · ${w.hours(r.settings.from_hour, r.settings.to_hour)}` : ""}
            </p>
            <Falla error={save.error} />
          </div>
          </div>

          {r.settings.share_pct > 0 || r.missions.length > 0 ? (
            <div className="tn-missions">
              <h4 className="tn-lbl">{w.missions}</h4>
              {r.missions.length === 0 ? (
                <p className="cor-text">{w.empty}</p>
              ) : (
                <ul>
                  {r.missions.map((m) => {
                    const [state, ...rest] = missionLines(m);
                    const failing = rest.filter((line) => line.startsWith(w.stillFailing([]).split(":")[0]!));
                    const facts = rest.filter((line) => !failing.includes(line));
                    return (
                      <li key={m.id} className={`tn-m ${m.state}`} data-mision={m.state}>
                        <div className="tn-m-body">
                          <span className="tn-m-state">{state}</span>
                          <b>{m.title ?? state}</b>
                          {facts.length > 0 && <span className="tn-m-line">{facts.join(" · ")}</span>}
                          {failing.map((line, i) => (
                            <span key={i} className="tn-m-line fail">
                              {line}
                            </span>
                          ))}
                        </div>
                        {canStop(m) && (
                          <button type="button" className="cor-btn tn-stop" disabled={stop.isPending} onClick={() => stop.mutate(m.id)} data-control="noche-detener">
                            {w.stop}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : null}
        </div>
      )}
    </Seccion>
  );
}
