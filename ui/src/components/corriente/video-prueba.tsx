// PLA-I84-4 (Video de prueba, the fork's PLA-I3-10): Plania's clip on the delivery card. Old version on the left
// failing, new on the right passing, played frame by frame from the clip's manifest (no video file: see docs/world.md).
// With reduced motion it does not play by itself: the first pair shows still, and the step button walks the frames.
// The block and its words come from ui/src/lib/video-prueba.ts; this file only plays it. Nothing shows without the
// world or a clip, except the no-video line when the delivery has no view to photograph.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { words } from "@/lib/i18n";
import { Label } from "./parts";
import { clipBlocks, clipMissingLine, frameAt, nextStart, VIDEO_WORDS, type ClipBlock } from "@/lib/video-prueba";

const TICK = 100;

const prefersReduced = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const ClipPlayer = ({ b }: { b: ClipBlock }) => {
  const w = words(VIDEO_WORDS);
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [reduced, setReduced] = useState(false);
  const [stepped, setStepped] = useState(false);
  useEffect(() => {
    if (prefersReduced()) {
      setReduced(true);
      setPlaying(false);
    }
  }, []);
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => {
      setElapsed((e) => {
        const next = e + TICK;
        if (next >= b.durationMs) setPlaying(false);
        return Math.min(next, b.durationMs);
      });
    }, TICK);
    return () => clearInterval(t);
  }, [playing, b.durationMs]);
  const i = frameAt(b, elapsed);
  const f = b.frames[i]!;
  const ended = elapsed >= b.durationMs;
  const play = () => (ended ? (setElapsed(0), setPlaying(true)) : setPlaying((x) => !x));
  const step = () => {
    setPlaying(false);
    setStepped(true);
    setElapsed(nextStart(b, i));
  };
  return (
    <figure className="cor-clip" data-clip={b.id} data-clip-playing={playing ? "1" : "0"} aria-label={b.aria}>
      <div className="cor-clip-pair" data-clip-pair>
        <div data-side="old">
          <img src={f.old.url} alt={b.left} width={f.old.width ?? undefined} height={f.old.height ?? undefined} />
          <span className="cor-clip-side bad">
            {b.left}
            {f.old.stuck ? ` · ${w.stuck}` : ""}
          </span>
        </div>
        <div data-side="new">
          <img src={f.new.url} alt={b.right} width={f.new.width ?? undefined} height={f.new.height ?? undefined} />
          <span className="cor-clip-side ok">
            {b.right}
            {f.new.stuck ? ` · ${w.stuck}` : ""}
          </span>
        </div>
      </div>
      <figcaption>
        <q>{b.caption}</q>
        <span className="cor-text cor-clip-bar">
          <span data-clip-frame>
            {w.frame(i + 1, b.frames.length)} · {b.length}
          </span>
          {!reduced && (
            <button type="button" className="cor-inline" onClick={play} data-control="clip-play">
              {ended ? w.again : playing ? w.pause : w.play}
            </button>
          )}
          <button type="button" className="cor-inline" onClick={step} data-control="clip-step">
            {reduced && !stepped ? w.step : w.next}
          </button>
        </span>
        <span className="cor-text" data-clip-reviewed>
          {b.reviewed}
        </span>
        {b.others && (
          <span className={`cor-state ${b.othersOk ? "ok" : "bad"}`} data-clip-others>
            {b.others}
          </span>
        )}
      </figcaption>
    </figure>
  );
};

/** The card's clip section: one player per behaviour with a clip that still proves it. */
// heading: the title's level where the block sits (PLA-I86-10 plays it inside an Ajustes section, under its h3).
export const VideoPrueba = ({ slug, taskKey, heading = "h2" }: { slug: string; taskKey: string | null | undefined; heading?: "h2" | "p" }) => {
  const w = words(VIDEO_WORDS);
  const q = useQuery({ queryKey: ["world-clips", slug, taskKey], queryFn: () => api.worldClips(slug, taskKey!), enabled: !!taskKey, staleTime: 30_000, retry: false });
  const blocks = clipBlocks(q.data);
  const missing = clipMissingLine(q.data);
  if (!blocks.length && !missing) return null;
  return (
    <section className="cor-ev cor-clips" aria-label={w.title} data-video-prueba>
      <Label as={heading}>{w.title}</Label>
      {blocks.map((b) => (
        <ClipPlayer key={b.id} b={b} />
      ))}
      {missing && (
        <p className="cor-text cor-clip-missing" data-clip-missing>
          {missing}
        </p>
      )}
    </section>
  );
};
