// PLA-I86-11 (fork PLA-I3-17; mockup pass 1, items 2 and 6): the bar above each of the new screen's places: the place's
// name and its line, the plan's use for the window and the week, «Nada atascado» from the watchdog's last pass, and
// «Parar todo» (asks once, then lists what it stopped). While everything is stopped the bar turns red with Reanudar
// (Compañía's own company switch). Words and logic: @/lib/pantalla.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, screenApi, type ScreenRead, type StopAllResult } from "@/lib/api";
import { words } from "@/lib/i18n";
import { planLine, stoppedLine, watchLine } from "@/lib/pantalla";
import { PANTALLA_WORDS } from "@/lib/pantalla-words";
import { Btn } from "@/components/corriente/parts";

export const SCREEN_QUERY = ["company", "screen"] as const;

// «revisado hace N s» moves every five seconds without a refetch.
const useNow = (ms = 5_000) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
};

export const ScreenHeader = ({ title, sub, read }: { title: string; sub?: string | null; read: ScreenRead | undefined }) => {
  const w = words(PANTALLA_WORDS);
  const client = useQueryClient();
  const now = useNow();
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<StopAllResult | null>(null);
  const yes = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const refresh = () => client.invalidateQueries({ queryKey: ["company"] });
  const stop = useMutation({
    mutationFn: () => screenApi.stopAll(),
    onSuccess: (r) => {
      setResult(r);
      setAsking(false);
    },
    onSettled: () => void refresh(),
  });
  const resume = useMutation({
    mutationFn: () => api.setCompanyPaused(false),
    onSuccess: () => setResult(null),
    onSettled: () => void refresh(),
  });
  useEffect(() => {
    if (asking) yes.current?.focus();
  }, [asking]);
  // Esc closes the question or the list, and focus goes back to where it came from.
  useEffect(() => {
    if (!asking && !result) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setAsking(false);
      setResult(null);
      opener.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [asking, result]);

  const plan = planLine(read?.plan);
  const watch = watchLine(read?.watch, now);
  const stopped = stoppedLine(read?.stopped);
  const pct = read?.plan.five_hour_pct;
  return (
    <header className={`pan-head ${stopped ? "stopped" : ""}`} data-screen-header data-stopped={stopped ? "1" : "0"}>
      {stopped ? (
        <p className="pan-head-stopped" role="status">
          <span className="pan-dot red" aria-hidden />
          <b>{stopped.split(/(?<=\.)\s/)[0]}</b> <span>{stopped.split(/(?<=\.)\s/).slice(1).join(" ")}</span>
        </p>
      ) : (
        <div className="pan-head-title">
          <h1>{title}</h1>
          {sub ? <p>{sub}</p> : null}
        </div>
      )}
      {!stopped && (
        <div className="pan-head-pills">
          <span className={`pan-pill ${plan.tone}`} data-plan-line title={plan.text}>
            <span className="pan-meter" aria-hidden>
              <i style={{ width: `${Math.max(0, Math.min(100, pct ?? 0))}%` }} />
            </span>
            <span className="pan-pill-text">{plan.text}</span>
          </span>
          <span className={`pan-pill ${watch.stuck ? "warn" : "ok"}`} data-watch-line title={watch.detail ? `${watch.text} · ${watch.detail}` : watch.text}>
            <span className={`pan-dot ${watch.stuck ? "amber" : "green"}`} aria-hidden />
            <span className="pan-pill-text">
              {watch.text}
              {watch.detail ? ` · ${watch.detail}` : ""}
            </span>
          </span>
        </div>
      )}
      <div className="pan-head-act">
        {stopped ? (
          <Btn ref={opener} kind="primary" onClick={() => resume.mutate()} disabled={resume.isPending} data-control="reanudar">
            {resume.isPending ? w.resuming : w.resume}
          </Btn>
        ) : (
          <Btn ref={opener} kind="danger" className="pan-stop" onClick={() => setAsking((x) => !x)} aria-expanded={asking} aria-haspopup="dialog" data-control="parar-todo">
            <span className="pan-dot red square" aria-hidden />
            {w.stop}
          </Btn>
        )}
        {asking && !stopped && (
          <div className="pan-pop" role="alertdialog" aria-modal="false" aria-labelledby="pan-stop-q" aria-describedby="pan-stop-why" data-stop-ask>
            <p id="pan-stop-q" className="pan-pop-title">
              {w.stopAsk}
            </p>
            <p id="pan-stop-why" className="pan-pop-text">
              {w.stopWhy}
            </p>
            <div className="pan-acts">
              <Btn ref={yes} kind="danger" onClick={() => stop.mutate()} disabled={stop.isPending} data-control="parar-todo-si">
                {stop.isPending ? w.stopping : w.stopYes}
              </Btn>
              <Btn
                kind="quiet"
                onClick={() => {
                  setAsking(false);
                  opener.current?.focus();
                }}
                disabled={stop.isPending}
                data-control="parar-todo-no"
              >
                {w.stopNo}
              </Btn>
            </div>
            {stop.isError && <p className="pan-bad">{w.stopFailed}</p>}
          </div>
        )}
        {result && (
          <div className="pan-pop wide" role="dialog" aria-labelledby="pan-stop-list" data-stop-result>
            <div className="pan-pop-row">
              <p id="pan-stop-list" className="pan-pop-title">
                {result.lines[0]}
              </p>
              <button type="button" className="pan-x" aria-label={w.close} onClick={() => setResult(null)} data-control="parar-todo-cerrar">
                <XIcon aria-hidden />
              </button>
            </div>
            {result.lines.length > 1 && (
              <ul className="pan-stop-list" aria-live="polite">
                {result.lines.slice(1).map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </header>
  );
};
