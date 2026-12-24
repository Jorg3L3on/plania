// PLA-I125-5: the app itself, in a frame at its own size (desktop or phone) scaled to the room there is. It tells the
// app's page where to go and what to outline, and hears what was touched (lib/sala.ts). An app that does not let itself be
// framed never speaks: the frame says so and offers a tab. One that spoke and then opened something that does not (another
// site, a file) is only away: the frame offers the way back (PLA-397).
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import type { SalaRead } from "@/lib/api";
import { encajar, leToca, lugarNota, oir, pasoHacia, salaWords, type Picked, type Width } from "@/lib/sala";
import { CnIcon } from "../cn-icons";
import { Btn } from "../parts";
import { Nota } from "./nota";

type Lugar = SalaRead["asked"][number]["places"][number];
export type MarcoRef = { show: (place: Lugar, id: string) => void };
/** How long a page may take to speak once it has loaded. */
const SPEAK_MS = 2_500;
const NOTE = { w: 340, h: 304 };

type Props = {
  ref?: Ref<MarcoRef>;
  url: string;
  title: string;
  width: Width;
  /** The place it opens on. */
  first: { place: Lugar; id: string } | null;
  pointing: boolean;
  onPointing: (on: boolean) => void;
  onPart: (id: string, ok: boolean) => void;
  onUsed: () => void;
  /** He pressed a link that opens a tab, which the frame does not allow. */
  onTab: () => void;
  onPicked: (p: Picked, note: string) => void;
  /** Whether the app lets itself be seen here. */
  onRefused: (refused: boolean) => void;
};

export function Marco({ ref, url, title, width, first, pointing, onPointing, onPart, onUsed, onTab, onPicked, onRefused }: Props) {
  const w = salaWords();
  const origin = new URL(url).origin;
  const frame = useRef<HTMLIFrameElement>(null);
  const room = useRef<HTMLDivElement>(null);
  const [space, setSpace] = useState({ w: 0, h: 0 });
  const [refused, setRefused] = useState<false | "never" | "away">(false);
  const [picked, setPicked] = useState<Picked | null>(null);
  // Fixed for the life of the frame: another src would load the app again and lose what he was doing.
  const [src] = useState(() => origin + (first?.place.path ?? "/"));
  const going = useRef<{ place: Lugar; id: string; followed: boolean } | null>(first ? { ...first, followed: false } : null);
  const route = useRef<string | null>(null);
  const spoke = useRef(false);
  const spokeOnce = useRef(false);
  // Where the last asked part was looked for.
  const arrivedAt = useRef<string | null>(null);
  const wait = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useLayoutEffect(() => {
    const el = room.current;
    if (!el) return;
    const see = new ResizeObserver(() => setSpace({ w: el.clientWidth, h: el.clientHeight }));
    see.observe(el);
    return () => see.disconnect();
  }, []);

  const tell = useCallback((m: Record<string, unknown>) => frame.current?.contentWindow?.postMessage({ ...m, plania: 1 }, origin), [origin]);
  // arrived: a page just opened. Wherever the app took it (a redirect, a sign-in), it is not asked to go again.
  const step = useCallback((arrived = false) => {
    const g = going.current;
    if (!g) return;
    const m = pasoHacia(g.place, g.id, arrived ? g.place.path : route.current, g.followed);
    if (m) tell(m);
    if (m?.type === "part") arrivedAt.current = route.current?.split("#")[0] ?? null;
    // The page it leads to speaks when it is there, and the next step is told then.
    if (m?.type === "follow") g.followed = true;
    else if (m?.type !== "go") {
      going.current = null;
      if (!m) onPart(g.id, true);
    }
  }, [tell, onPart]);

  /** Puts the app back in the frame; its page speaks when it is there. */
  const load = (path: string) => {
    if (frame.current) frame.current.src = origin + path;
  };
  const back = () => {
    going.current = shown.current && { ...shown.current, followed: false };
    load(shown.current?.place.path ?? "/");
  };

  useImperativeHandle(ref, () => ({
    show(place, id) {
      going.current = { place, id, followed: false };
      shown.current = { place, id };
      setPicked(null);
      // Where it is now, nothing of the app is there to be told.
      if (refused === "away") load(place.path);
      else step();
    },
  }));

  useEffect(() => {
    const hear = (e: MessageEvent) => {
      const m = oir(e, { origin, window: frame.current?.contentWindow });
      if (!m || !leToca(m, pointing)) return;
      route.current = m.route;
      if (m.type === "ready") {
        clearTimeout(wait.current);
        spoke.current = spokeOnce.current = true;
        setRefused(false);
        setPicked(null);
        if (pointing) tell({ type: "point", on: true });
        step(true);
      } else if (m.type === "hidden") setRefused("never");
      else if (m.type === "tab") onTab();
      else if (m.type === "part") onPart(m.id, m.ok);
      else if (m.type === "used") onUsed();
      else if (m.type === "escape") {
        setPicked(null);
        onPointing(false);
      } else if (m.type === "picked") setPicked(m);
    };
    window.addEventListener("message", hear);
    return () => window.removeEventListener("message", hear);
  }, [origin, pointing, tell, step, onPart, onUsed, onTab, onPointing]);

  useEffect(() => {
    tell({ type: "point", on: pointing });
    if (!pointing) setPicked(null);
  }, [pointing, tell]);
  useEffect(() => () => clearTimeout(wait.current), []);
  useEffect(() => onRefused(!!refused), [refused, onRefused]);
  // At another size the page is laid out again: the part he was looking at comes back into view, if he is still there.
  const shown = useRef<{ place: Lugar; id: string } | null>(first);
  useEffect(() => {
    const s = shown.current;
    if (!s?.place.part || !spokeOnce.current) return;
    const t = setTimeout(() => {
      if (route.current?.split("#")[0] === arrivedAt.current) tell({ type: "part", selector: s.place.part, byId: s.place.by_id, id: s.id });
    }, 150);
    return () => clearTimeout(t);
  }, [width, tell]);

  const fit = encajar(width, space);
  const drop = () => {
    setPicked(null);
    tell({ type: "drop" });
  };
  return (
    <div className="sala-marco" data-width={width}>
      <div className="sala-barra" aria-hidden>
        <i />
        <i />
        <i />
        <span>{w.frame(title)}</span>
      </div>
      <div className="sala-hueco" ref={room}>
        <iframe
          ref={frame}
          src={src}
          title={w.frame(title)}
          // The app may do what it does in a tab, except take Plania's own page elsewhere or open tabs: one on the name
          // Plania is on would be given the owner's cookie (PLA-394).
          sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-downloads"
          style={{ width: fit.w, height: fit.h, transform: `translateX(-50%) scale(${fit.scale})`, ...(refused ? { visibility: "hidden" } : {}) }}
          onLoad={() => {
            clearTimeout(wait.current);
            if (!spoke.current) wait.current = setTimeout(() => setRefused(spokeOnce.current ? "away" : "never"), SPEAK_MS);
            spoke.current = false;
          }}
          data-frame={width}
        />
        {refused === "away" && (
          <div className="sala-aviso" role="status" data-refused="away">
            <h2>{w.away}</h2>
            <p>{w.awayHint}</p>
            <Btn kind="primary" onClick={back} data-control="sala-regresar">
              {w.backToApp}
            </Btn>
          </div>
        )}
        {refused === "never" && (
          <div className="sala-aviso" role="status" data-refused="never">
            <h2>{w.refused}</h2>
            <p>{w.refusedHint}</p>
            <a className="cor-btn primary" href={src} target="_blank" rel="noreferrer">
              <CnIcon name="launch" size={15} />
              {w.newTab}
            </a>
          </div>
        )}
        {picked && !refused && (
          <Nota
            // Another thing is another note: what he wrote about one never goes with the next (PLA-394).
            key={JSON.stringify(picked)}
            picked={picked}
            style={((at) => ({ "--x": `${at.left}px`, "--y": `${at.top}px` }) as React.CSSProperties)(lugarNota({ ...picked.seen, x: picked.seen.x + (space.w / fit.scale - fit.w) / 2 }, fit.scale, space, NOTE))}
            onSave={(note) => {
              onPicked(picked, note);
              drop();
            }}
            onCancel={drop}
          />
        )}
      </div>
    </div>
  );
}
