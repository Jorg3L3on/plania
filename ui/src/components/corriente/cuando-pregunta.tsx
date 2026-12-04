// PLA-I86-10 (I86-2 «Cuándo me pregunta», mockup pass 1): the owner's asking level per kind of work, in Ajustes,
// across both columns between «Planes» and «Cómo arranca la app». Each free kind is a channel from the team to the
// app with amber diamonds where a delivery stops for the owner; the fixed kinds are padlocked chips; the side lists what
// went in by itself (the sample, one by one, then the day's reel). Words and pure shaping: @/lib/cuando-pregunta.
// Server: src/api/asking.ts. Every write is the owner's click (cookie only); nothing here changes a level by itself.
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { ajustesWords } from "@/lib/ajustes";
import { words } from "@/lib/i18n";
import { LOCALE } from "@/lib/locale";
import {
  CUANDO_WORDS,
  FREE_KINDS,
  hasClip,
  PRESETS,
  stopsOf,
  kindRows,
  parseExpert,
  presetLevel,
  presetOf,
  type AskLevel,
  type AskingRead,
  type KindRead,
  type LandedChange,
  type PresetId,
  type WorkKind,
} from "@/lib/cuando-pregunta";
import { Logo, ReadError } from "./parts";
import { VideoPrueba } from "./video-prueba";

const LOCK = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="4" y="11" width="16" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
);

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const daysBack = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
};

// ---- The channel: particles walk from the team to the app and wait at each stop; under «Solo si falla» a red one
// leaves the rail for the owner's stop. Drawn once per level; the loop only moves points (no React renders).
const SPEED = 60;
const PAUSE = 0.9;
type Pt = { x: number; y: number; at?: string; hit?: boolean } | null;
function posAt(stops: number[], t: number, red: boolean): Pt {
  let x = 10;
  for (const gx of red ? [] : stops) {
    const d = (gx - x) / SPEED;
    if (t < d) return { x: x + t * SPEED, y: 22 };
    t -= d;
    x = gx;
    if (t < PAUSE) return { x, y: 22, at: String(gx) };
    t -= PAUSE;
  }
  if (red) {
    const d = (150 - x) / SPEED;
    if (t < d) return { x: x + t * SPEED, y: 22 };
    t -= d;
    if (t < 0.8) {
      const u = t / 0.8;
      const bx = (1 - u) ** 3 * 150 + 3 * (1 - u) ** 2 * u * 170 + 3 * (1 - u) * u * u * 175 + u ** 3 * 200;
      const by = (1 - u) ** 3 * 22 + 3 * (1 - u) ** 2 * u * 22 + 3 * (1 - u) * u * u * 42 + u ** 3 * 42;
      return { x: bx, y: by };
    }
    t -= 0.8;
    return t < 1.4 ? { x: 200, y: 42, at: "b" } : null;
  }
  const d = (232 - x) / SPEED;
  if (t < d) return { x: x + t * SPEED, y: 22 };
  t -= d;
  return t < 0.25 ? { x: 238, y: 22, hit: true } : null;
}

const Canal = ({ kind, level }: { kind: WorkKind; level: AskLevel }) => {
  const ref = useRef<SVGSVGElement>(null);
  const stops = stopsOf(level);
  const branch = level === "on_failure";
  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    const pts = [...svg.querySelectorAll<SVGCircleElement>(".pt")];
    const ss = [...svg.querySelectorAll<SVGRectElement>(".stop")];
    const app = svg.querySelector<SVGRectElement>(".app");
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const period = 222 / SPEED + PAUSE * stops.length + 1.4;
    const draw = (now: number) => {
      const T = now / 1000;
      const on = new Set<string>();
      let hit = false;
      pts.forEach((p, i) => {
        const red = p.classList.contains("red");
        const q = posAt(stops, (T + (i * period) / 4 + kind.length * 0.37) % period, red);
        if (!q) return p.classList.add("off");
        p.classList.remove("off");
        p.setAttribute("cx", q.x.toFixed(1));
        p.setAttribute("cy", q.y.toFixed(1));
        if (q.at !== undefined) on.add(q.at);
        if (q.hit) hit = true;
      });
      for (const g of ss) g.classList.toggle("on", on.has(g.dataset.sx ?? ""));
      app?.classList.toggle("hit", hit);
    };
    if (still) {
      draw(2600);
      return;
    }
    let id = requestAnimationFrame(function loop(now) {
      draw(now);
      id = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(id);
  }, [kind, level, stops.length]);
  return (
    <svg ref={ref} className="cp-ch" viewBox="0 0 250 50" preserveAspectRatio="none" aria-hidden="true" data-ch={kind}>
      <path className="rail" d="M10 22 H232" />
      {branch && <path className="rail br" d="M150 22 C170 22 175 42 196 42" />}
      <circle className="team" cx="8" cy="22" r="5" />
      {[70, 125, 180].map((x) => (
        <circle key={x} className="tick" cx={x} cy="22" r="3.2" />
      ))}
      {stops.map((x) => (
        <rect key={x} className="stop" data-sx={x} x={x - 5.5} y={16.5} width="11" height="11" transform={`rotate(45 ${x} 22)`} />
      ))}
      {branch && <rect className="stop" data-sx="b" x={194.5} y={36.5} width="11" height="11" transform="rotate(45 200 42)" />}
      <rect className="app" x="234" y="13" width="14" height="18" rx="4" />
      {[0, 1, 2, 3].map((i) => (
        <circle key={i} className={`pt off${branch && i === 1 ? " red" : ""}`} r="3.4" cx="10" cy="22" />
      ))}
    </svg>
  );
};

// ---- «ver costo»: known tokens per accepted change, by layer, behind a click.
const Costo = ({ k, label, onClose }: { k: KindRead; label: string; onClose: () => void }) => {
  const w = words(CUANDO_WORDS);
  const row = kindRows({ kinds: [k] } as AskingRead)[0]!;
  const known = Object.values(k.price.per_accepted).filter((x): x is number => x !== null);
  const total = known.length ? w.tokens(new Intl.NumberFormat(LOCALE).format(known.reduce((a, b) => a + b, 0))) : w.noPrice;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!ref.current?.contains(t) && !t.closest(`[data-cost="${k.kind}"]`)) onClose();
    };
    // Escape closes the popover only: caught first so the project door under it stays open.
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      e.preventDefault();
      onClose();
    };
    document.addEventListener("mousedown", away);
    window.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", away);
      window.removeEventListener("keydown", esc, true);
    };
  }, [k.kind, onClose]);
  return (
    <div ref={ref} className="cp-pop" role="dialog" aria-label={w.costLabel} data-pop={k.kind}>
      <h4>{w.costTitle(label)}</h4>
      <dl>
        {row.layers.map((l) => (
          <div key={l.layer} style={{ display: "contents" }}>
            <dt>{l.label}</dt>
            <dd>{l.value}</dd>
          </div>
        ))}
      </dl>
      <div className="tot">
        <span>{w.total}</span>
        <b>{total}</b>
      </div>
      {row.unknown && <p className="unk">{row.unknown}</p>}
    </div>
  );
};

const Carril = ({ k, onLevel, pending }: { k: KindRead; onLevel: (kind: WorkKind, level: AskLevel) => void; pending: boolean }) => {
  const w = words(CUANDO_WORDS);
  const [cost, setCost] = useState(false);
  const label = w.kinds[k.kind];
  const offer = k.offer && !k.fixed ? k.offer : null;
  const full = k.streak >= k.needed;
  const help = offer ? null : k.ignored === "world_off" ? w.worldOff : w.levelHelp[k.level];
  return (
    <div className="cp-lane" data-kind={k.kind}>
      <div className="cp-k">
        <b>{label}</b>
        <span>{w.subs[k.kind]}</span>
        <span className={`cp-beads${full ? " full" : ""}`} role="img" aria-label={w.streak(Math.min(k.streak, k.needed), k.needed)}>
          {Array.from({ length: k.needed }, (_, i) => (
            <i key={i} className={i < k.streak ? "on" : ""} />
          ))}
          <span>
            {Math.min(k.streak, k.needed)}/{k.needed}
          </span>
        </span>
      </div>
      <Canal kind={k.kind} level={k.level} />
      <div className="cp-seg" role="radiogroup" aria-label={w.radioLabel(label)}>
        {(["always", "at_end", "on_failure"] as AskLevel[]).map((l) => {
          const off = !k.choices.includes(l);
          return (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={k.stored === l}
              aria-disabled={off || undefined}
              title={off ? w.worldOff : w.levelHelp[l]}
              data-k={k.kind}
              data-l={l}
              disabled={pending && !off}
              onClick={() => {
                if (off) return void toast(w.worldOff);
                if (k.stored !== l) onLevel(k.kind, l);
              }}
            >
              {w.levels[l]}
            </button>
          );
        })}
      </div>
      <button type="button" className="cp-cost" data-cost={k.kind} aria-expanded={cost} onClick={() => setCost((c) => !c)}>
        {w.seeCost}
      </button>
      {offer ? (
        <p className="cp-help offer">
          <span>{w.offer(label, w.levels[offer], k.streak)}</span>
          <button type="button" className="cp-offer-b" data-offer={k.kind} disabled={pending} onClick={() => onLevel(k.kind, offer)}>
            {w.accept(w.levels[offer])}
          </button>
        </p>
      ) : (
        <p className={`cp-help${k.ignored === "world_off" ? " warn" : ""}`}>{help}</p>
      )}
      {cost && <Costo k={k} label={label} onClose={() => setCost(false)} />}
    </div>
  );
};

const Entradas = ({ slug, title, world }: { slug: string; title: string; world: boolean }) => {
  const w = words(CUANDO_WORDS);
  const client = useQueryClient();
  const sample = useQuery({ queryKey: ["asking-sample", slug], queryFn: () => api.askingSample(slug) });
  const days = useMemo(() => [0, 1, 2].map((n) => dayKey(daysBack(n))), []);
  const reels = useQueries({ queries: days.map((d) => ({ queryKey: ["asking-reel", slug, d], queryFn: () => api.askingReel(slug, d) })) });
  const [day, setDay] = useState(0);
  const [gone, setGone] = useState<string | null>(null);
  // PLA-I86-10: the sample row whose proof clip is playing (Plania's own, PLA-I84-4), at most one.
  const [open, setOpen] = useState<string | null>(null);
  const seen = useMutation({
    mutationFn: (id: string) => api.askingSeen(slug, id),
    onMutate: (id) => setGone(id),
    onSettled: () => {
      setGone(null);
      void client.invalidateQueries({ queryKey: ["asking-sample", slug] });
    },
    onError: () => void toast(w.saveFailed),
  });
  const items = sample.data?.changes ?? [];
  const label = (n: number) => (n === 0 ? w.days.today : n === 1 ? w.days.yesterday : new Intl.DateTimeFormat(LOCALE, { weekday: "short" }).format(daysBack(n)).replace(".", "").replace(/^./, (c) => c.toUpperCase()));
  const long = (n: number) => new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "long" }).format(daysBack(n));
  const list: LandedChange[] = reels[day]?.data?.changes ?? [];
  const ago = (iso: string) => w.ago(Math.round((Date.now() - new Date(iso).getTime()) / 3_600_000));
  return (
    <>
      <h4>
        {w.sampleTitle} <small>{items.length ? w.unseen(items.length).toUpperCase() : ""}</small>
      </h4>
      <p className="sub">{w.sampleSub}</p>
      <div className="cp-sample">
        {items.length ? (
          items.map((s) => {
            const clip = hasClip(s);
            const playing = open === s.id;
            return (
              <div key={s.id} className={`cp-item${gone === s.id ? " gone" : ""}${playing ? " open" : ""}`} data-landed={s.id}>
                <Logo slug={slug} title={title} size="sm" />
                <div className="tx">
                  <b title={s.title}>{s.title}</b>
                  <span>
                    {w.kinds[s.kind]} · {ago(s.landed_at)}
                  </span>
                </div>
                <div className="acts">
                  {clip ? (
                    <button type="button" className="cp-mini" aria-expanded={playing} aria-controls={`cp-clip-${s.id}`} onClick={() => setOpen(playing ? null : s.id)} data-video={s.id}>
                      {w.video}
                    </button>
                  ) : (
                    <a className="cp-mini" href={s.pr_url} target="_blank" rel="noreferrer" data-video={s.id}>
                      {w.pr}
                    </a>
                  )}
                  <button type="button" className="cp-mini pri" data-seen={s.id} disabled={seen.isPending} onClick={() => seen.mutate(s.id)}>
                    {w.seen}
                  </button>
                </div>
                {playing && (
                  <div className="cp-clip" id={`cp-clip-${s.id}`} data-clip-de={s.key}>
                    <VideoPrueba slug={slug} taskKey={s.key} heading="p" />
                  </div>
                )}
              </div>
            );
          })
        ) : (
          <div className="cp-empty">{world ? w.sampleEmpty : w.sampleOff}</div>
        )}
      </div>
      <h4 style={{ marginTop: 4 }}>{w.reelTitle(long(day))}</h4>
      <div className="cp-reel-days" role="group" aria-label={w.reelDayLabel}>
        {[0, 1, 2].map((n) => (
          <button key={n} type="button" data-day={n} aria-pressed={day === n} onClick={() => setDay(n)}>
            {label(n)}
            <small>{reels[n]?.data?.changes.length ?? "·"}</small>
          </button>
        ))}
      </div>
      {list.length ? (
        <div className="cp-reel" tabIndex={0} aria-label={w.reelTitle(long(day))}>
          {list.map((t) => (
            <div key={t.id}>
              <Logo slug={slug} title={title} size="sm" />
              <span className="t" title={t.title}>
                {t.title}
              </span>
              <span className="k">{w.shortKinds[t.kind]}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="cp-empty">{w.reelEmpty}</div>
      )}
    </>
  );
};

const Experto = ({ read, onSave }: { read: AskingRead; onSave: (levels: Record<string, AskLevel>) => Promise<void> }) => {
  const w = words(CUANDO_WORDS);
  const stored = Object.fromEntries(read.kinds.map((k) => [k.kind, k.stored]));
  const [text, setText] = useState(() => JSON.stringify({ asking: { levels: stored } }, null, 2));
  const [msg, setMsg] = useState<{ text: string; bad: boolean }>({ text: w.codeSynced, bad: false });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <>
      <h4>
        {w.expert} <small>settings.asking</small>
      </h4>
      <p className="sub">{w.expertSub}</p>
      <textarea
        className="cp-code"
        spellCheck={false}
        aria-label="settings.asking"
        value={text}
        onChange={(e) => {
          const v = e.target.value;
          setText(v);
          const out = parseExpert(v, read.world_on);
          clearTimeout(timer.current);
          if (!out.ok) return setMsg({ text: out.why, bad: true });
          timer.current = setTimeout(() => {
            onSave(out.levels)
              .then(() => setMsg({ text: w.codeSaved, bad: false }))
              .catch(() => setMsg({ text: w.saveFailed, bad: true }));
          }, 600);
        }}
      />
      <p className={`cp-code-msg${msg.bad ? " bad" : ""}`} role="status">
        {msg.text}
      </p>
      <div className="cp-facts">
        <div>
          {w.factOffer}
          <b>{w.factOfferValue(read.offer_after)}</b>
        </div>
        <div>
          {w.factSample}
          <b>{w.factSampleValue(read.sample_rate)}</b>
        </div>
        <div>
          {w.factFixed}
          <b>{read.fixed.join(", ")}</b>
        </div>
      </div>
    </>
  );
};

export const CuandoPregunta = ({ slug, title }: { slug: string; title: string }) => {
  const w = words(CUANDO_WORDS);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["asking", slug], queryFn: () => api.asking(slug) });
  const [expert, setExpert] = useState(false);
  const save = useMutation({
    // Several kinds at once (a preset, expert mode): one PUT per kind that changes, in order.
    mutationFn: async (levels: Partial<Record<WorkKind, AskLevel>>) => {
      let out: AskingRead | null = null;
      for (const [kind, level] of Object.entries(levels)) out = await api.setAskLevel(slug, kind, level!);
      return out;
    },
    onSuccess: (out) => {
      if (out) client.setQueryData(["asking", slug], out);
      void client.invalidateQueries({ queryKey: ["ajustes", slug] });
    },
  });
  const read = q.data;
  if (q.isError && !read) return <ReadError what={w.readWhat} onRetry={() => void q.refetch()} />;
  const changed = (levels: Partial<Record<WorkKind, AskLevel>>) =>
    Object.fromEntries(Object.entries(levels).filter(([k, l]) => read?.kinds.find((x) => x.kind === k)?.stored !== l)) as Partial<Record<WorkKind, AskLevel>>;
  const apply = (levels: Partial<Record<WorkKind, AskLevel>>, note?: string) => {
    const diff = changed(levels);
    if (!Object.keys(diff).length) return;
    save.mutate(diff, { onSuccess: () => void toast(note ?? ajustesWords().guardado), onError: () => void toast(w.saveFailed) });
  };
  const stored = Object.fromEntries((read?.kinds ?? []).map((k) => [k.kind, k.stored])) as Partial<Record<WorkKind, AskLevel>>;
  const preset = presetOf(stored);
  const free = (read?.kinds ?? []).filter((k) => !k.fixed);
  const fixed = (read?.kinds ?? []).filter((k) => k.fixed);
  return (
    <section className="cor-card cor-ajustes-sec cp" aria-labelledby="ajustes-pregunta" data-ajustes="pregunta">
      <header className="cp-head">
        <div>
          <h3 id="ajustes-pregunta" className="cor-ajustes-h">
            {ajustesWords().secciones.pregunta.titulo}
          </h3>
          <p className="cor-text">{ajustesWords().secciones.pregunta.texto}</p>
        </div>
        <div className="cp-head-r">
          <div className="cp-presets" role="radiogroup" aria-label={w.presetsLabel}>
            <span className="lbl" aria-hidden="true">
              {w.presetsLabel}
            </span>
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={preset === p.id}
                data-preset={p.id}
                disabled={!read || save.isPending}
                onClick={() => {
                  const levels = Object.fromEntries(FREE_KINDS.map((k) => [k, presetLevel(p.id as PresetId, k, !!read?.world_on)]));
                  apply(levels, !read?.world_on && p.id === "probado" ? w.presetNoWorld : undefined);
                }}
              >
                {w.presets[p.id]}
              </button>
            ))}
          </div>
          <button type="button" role="switch" className="cp-expert" aria-checked={expert} data-expert onClick={() => setExpert((e) => !e)}>
            <i aria-hidden="true" />
            {w.expert}
          </button>
        </div>
      </header>
      {!read ? (
        <div className="cor-skel" style={{ height: 420 }} role="status" aria-busy="true" />
      ) : (
        <div className="cp-body">
          <div className="cp-lanes">
            <div className="cp-cap" aria-hidden="true">
              <span>{w.capKind}</span>
              <span className="flow">
                <span>{w.capFlow}</span>
                <em>{w.capStop}</em>
              </span>
              <span>{w.capWhen}</span>
              <span />
            </div>
            {free.map((k) => (
              <Carril key={k.kind} k={k} pending={save.isPending} onLevel={(kind, level) => apply({ [kind]: level })} />
            ))}
            <div className="cp-lock">
              <div className="cp-k">
                <b>
                  <span className="cp-lock-i">{LOCK}</span>
                  {w.lockTitle}
                </b>
                <span>{w.lockSub}</span>
              </div>
              <div className="cp-chips">
                {fixed.map((k) => (
                  <button key={k.kind} type="button" className="cp-chip" aria-disabled="true" data-fixed={k.kind} title={w.fixed} onClick={() => void toast(w.fixed)}>
                    {LOCK}
                    {w.kinds[k.kind]}
                  </button>
                ))}
              </div>
            </div>
            {!read.world_on && (
              <p className="cp-world">
                {LOCK}
                {w.worldBanner}
              </p>
            )}
            <p className="cp-foot">
              {w.footBefore}
              <a
                className="cor-inline"
                href="#ajustes-avanzado"
                data-avanzado
                onClick={(e) => {
                  e.preventDefault();
                  const d = document.getElementById("ajustes-avanzado") as HTMLDetailsElement | null;
                  if (d) {
                    d.open = true;
                    d.scrollIntoView({ block: "start", behavior: "smooth" });
                  }
                }}
              >
                {w.footLink}
              </a>
              {w.footAfter}
            </p>
          </div>
          <div className="cp-side" role="region" aria-label={w.sideLabel}>
            {expert ? (
              <Experto read={read} onSave={(levels) => save.mutateAsync(changed(levels)).then(() => undefined)} />
            ) : (
              <Entradas slug={slug} title={title} world={read.world_on} />
            )}
          </div>
        </div>
      )}
    </section>
  );
};
