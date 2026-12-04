// PLA-I84-3 (Tu uso es la ley): «Grabar mi recorrido» on the delivery card, beside «Pruébala en vivo». The owner picks
// one approved behaviour of the change, the change's live copy opens in a new tab through Plania (src/api/walks.ts)
// with «Grabando tu recorrido», and «Así está bien» makes what he did that behaviour's test, which Plania replays
// itself. Per behaviour it also says «sin revisar» when a replay could not find a step, and every repair as before and
// now. Nothing shows when the project does not use El mundo (the world read answers WORLD_OFF). Words: lib/walk.ts.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";
import { repairLine, replayTrouble, statusWords, walkWords } from "@/lib/walk";
import { Btn, Label } from "./parts";

export const Recorrido = ({ slug, taskKey }: { slug: string; taskKey: string }) => {
  const W = walkWords();
  const world = useQuery({ queryKey: ["world", slug, taskKey], queryFn: () => api.world(slug, taskKey), retry: false, staleTime: 15_000 });
  const [pick, setPick] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<"start" | "ok" | "discard" | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const on = world.isSuccess;
  const walks = useQuery({ queryKey: ["walks", slug, taskKey], queryFn: () => api.walks(slug, taskKey), retry: false, enabled: on, staleTime: 5_000 });
  const recording = walks.data?.walks.find((w) => w.state === "recording") ?? null;
  // While a walk records, its step count follows what the owner does in the other tab.
  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => void walks.refetch(), 3000);
    return () => clearInterval(t);
  }, [recording?.id, walks.refetch]);

  if (!on) return null;
  const approved = world.data.behaviours.filter((b) => b.state === "approved");
  const chosen = pick && approved.some((b) => b.id === pick) ? pick : (approved[0]?.id ?? null);
  const fail = (e: unknown) => setNote(e instanceof ApiError && e.code === "WORLD_UNAVAILABLE" ? W.previewOff : W.failed);
  const done = () => Promise.all([walks.refetch(), world.refetch()]);

  // The tab opens inside the click (so the browser allows it) and goes to the walk's address once it is known.
  const start = async () => {
    if (!chosen) return;
    const tab = typeof window !== "undefined" ? window.open("about:blank", "_blank") : null;
    setBusy("start");
    setNote(null);
    try {
      const got = await api.walkStart(slug, taskKey, chosen);
      setUrl(got.url);
      if (tab) {
        tab.opener = null;
        tab.location.href = got.url;
      }
      await done();
    } catch (e) {
      tab?.close();
      fail(e);
    } finally {
      setBusy(null);
    }
  };
  const finish = async (how: "ok" | "discard") => {
    if (!recording) return;
    setBusy(how);
    setNote(null);
    try {
      if (how === "ok") await api.walkOk(slug, taskKey, recording.id);
      else await api.walkDiscard(slug, taskKey, recording.id);
      setUrl(null);
      if (how === "ok") setNote(W.saved);
      await done();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const steps = recording?.lines.length ?? 0;
  const shown = approved.map((b) => {
    const mine = (b.hidden ?? []).filter((h) => h.walk && !h.superseded);
    const walk = mine[mine.length - 1]?.walk ?? null;
    const saved = walk ? walks.data?.walks.find((w) => w.id === walk.id) : undefined;
    return { b, walk, trouble: saved ? replayTrouble(saved) : null };
  });

  return (
    <section className="cor-walk" aria-label={W.record} data-walk>
      <Label as="h3">{W.record}</Label>
      {!approved.length ? (
        <p className="cor-cap">{W.noBehaviours}</p>
      ) : recording ? (
        <div data-walk-state="recording">
          <p className="cor-state live" role="status">
            {W.recording} · {W.stepsSoFar(steps)}
          </p>
          <p className="cor-cap">{W.recordingHint}</p>
          {recording.stripped > 0 && <p className="cor-cap">{W.stripped(recording.stripped)}</p>}
          <div className="cor-acts">
            <Btn kind="primary" disabled={!!busy || steps === 0} title={steps === 0 ? W.empty : W.okHint} onClick={() => void finish("ok")} data-control="walk-ok">
              {busy === "ok" ? "…" : W.okButton}
            </Btn>
            <Btn kind="quiet" disabled={!!busy} onClick={() => void finish("discard")} data-control="walk-discard">
              {busy === "discard" ? "…" : W.discard}
            </Btn>
            {url && (
              <a className="cor-inline" href={url} target="_blank" rel="noreferrer" data-control="walk-open">
                {W.openAgain} ↗
              </a>
            )}
          </div>
        </div>
      ) : (
        <div data-walk-state="idle">
          <p className="cor-cap">{W.recordLead}</p>
          <div className="cor-acts">
            {approved.length > 1 && (
              <select className="cor-input" aria-label={W.recordFor} value={chosen ?? ""} onChange={(e) => setPick(e.target.value)} disabled={!!busy}>
                {approved.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.text}
                  </option>
                ))}
              </select>
            )}
            <Btn kind="secondary" disabled={!!busy || !chosen} onClick={() => void start()} data-control="walk-start">
              {busy === "start" ? W.opening : W.record}
            </Btn>
          </div>
        </div>
      )}
      {note && (
        <p className="cor-cap" role="status" data-walk-note>
          {note}
        </p>
      )}
      {shown.some((x) => x.walk) && (
        <ul className="cor-walk-list" aria-label={W.walksTitle}>
          {shown
            .filter((x) => x.walk)
            .map(({ b, walk, trouble }) => (
              <li key={b.id} data-walk-behaviour={b.status}>
                <span className="cor-text">{W.quoted(b.text)}</span> <span className={b.status === "needs_review" ? "cor-state bad" : b.status === "proven" ? "cor-state ok" : "cor-state"}>{statusWords(b.status)}</span>
                {walk!.review === "needs_review" && walk!.review_step !== null && (
                  <p className="cor-cap">
                    {W.needsReviewHint(walk!.review_step + 1)} {W.repairWait}
                  </p>
                )}
                {trouble === "secret" && <p className="cor-cap">{W.secretUnreplayable}</p>}
                {walk!.repairs.map((r) => (
                  <p className="cor-cap" key={`${r.step}-${r.at}`} data-walk-repair>
                    {repairLine(r)}
                  </p>
                ))}
              </li>
            ))}
        </ul>
      )}
    </section>
  );
};
