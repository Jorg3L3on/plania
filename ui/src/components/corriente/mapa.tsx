// PLA-I110-1: the Mapa door, between Todo and Equipo: how the project's app is built, read from its code. Its four
// states: not read yet, no screens, a failed read, a read map.
// PLA-I110-3: the read map drawn by the owner's rule (lib/mapa-layout.ts): the home page at the centre, the menu bar's
// tabs on a ring, each other part next to the tab that opens it most, outside and few-use parts in the corners; beside
// it a card with the bar, the biggest part, the most repeated pieces and the screens with no way in.
// PLA-I110-4: a part open (ver=parte:<key>) shows its groups, ways in and shared pieces; a screen open
// (ver=pantalla:<route>) its photo, address, files, ways in and out, what it shares and «Pedir un cambio aquí».
// The door never shows a change, step or initiative. Words: lib/mapa.ts and lib/mapa-door.ts.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";
import { mapaDoorCount, mapaHead, mapaState, mapaWords, type MapaFotos, type MapaRead } from "@/lib/mapa";
import { fotosLine, mainScreen, mapaDoorWords, mapaFacts, missingRoutes, namesUpTo, needsValue, partView, pedirFromScreen, photoTour, screenName, screenView, tourStep, type MapaFotoGrande, type MapaMap } from "@/lib/mapa-door";
import { mapaLayout, type MapaLayout, type MapaNode } from "@/lib/mapa-layout";
import type { PedirAqui } from "@/lib/pedir-aqui";

// PLA-I114-4: while photos are being taken the map is read every few seconds, so it fills in as they land.
export const useMapa = (slug: string) =>
  useQuery({ queryKey: ["mapa", slug], queryFn: () => api.mapa(slug), staleTime: 60_000, refetchInterval: (q) => (q.state.data?.fotos?.state === "taking" ? 4000 : 120_000) });

export type MapaOpen = { kind: "parte"; key: string } | { kind: "pantalla"; route: string } | null;
// PLA-I114-3: onPedirAqui opens the project's Pedir with the screen's card; without it, «Pedir un cambio aquí» is the
// old link to the Pedir page with the screen named in the box.
type Hrefs = { hrefOf: (ver: Exclude<MapaOpen, null> | null) => string; pedirHref: (texto: string) => string; onPedirAqui?: (a: PedirAqui) => void };

export function Mapa({ p, open = null, hrefOf, pedirHref, onPedirAqui }: { p: { slug: string; title: string }; open?: MapaOpen } & Hrefs) {
  const w = mapaWords();
  const q = useMapa(p.slug);
  if (!q.data) return <div className="mpa" data-mapa={p.slug} aria-busy={q.isLoading || undefined} />;
  const r = q.data;
  const state = mapaState(r);
  if (state === "map" && r.read) {
    const map = r.read;
    const route = open?.kind === "pantalla" && map.screens.some((s) => s.route === open.route) ? open.route : null;
    const partKey = route ? map.screens.find((s) => s.route === route)!.part : open?.kind === "parte" && map.parts.some((x) => x.key === open.key) ? open.key : null;
    if (partKey) return <Parte p={p} r={r} map={map} partKey={partKey} route={route} hrefOf={hrefOf} pedirHref={pedirHref} onPedirAqui={onPedirAqui} />;
    return <Dibujo p={p} r={r} map={map} hrefOf={hrefOf} pedirHref={pedirHref} />;
  }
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
      {state === "unread" && <Empty slug={p.slug} title={w.unread} line={w.unreadLine} />}
      {state === "none" && <Empty slug={p.slug} title={w.none} line={w.noneLine} />}
      {state === "failed" && <Empty slug={p.slug} title={w.failed} line={r.read?.error ?? ""} />}
    </div>
  );
}

/** PLA-I110-2: «Leer otra vez»: reads the start branch's code now and shows the new map. */
function Releer({ slug, className = "mp-b" }: { slug: string; className?: string }) {
  const w = mapaWords();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      client.setQueryData(["mapa", slug], await api.mapaLeer(slug));
    } catch (e) {
      setError(e instanceof ApiError && e.code === "MAP_NO_REPO" ? w.noRepo : w.failed);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className={className} onClick={() => void run()} disabled={busy} data-control="mapa-leer">
        {busy ? w.rereading : w.reread}
      </button>
      {error && (
        <p className="mp-p" role="alert" data-mapa-leer-error>
          {error}
        </p>
      )}
    </>
  );
}

function Empty({ slug, title, line }: { slug: string; title: string; line: string }) {
  const w = mapaWords();
  return (
    <section className="mpa-empty" data-empty>
      <span className="mpa-eye">{w.eyebrow}</span>
      <h2>{title}</h2>
      {line && <p>{line}</p>}
      <div className="mpa-acts">
        <Releer slug={slug} />
      </div>
    </section>
  );
}

/** The stage's size, measured, so the layout is drawn for the room the screen has. */
function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const b = el.getBoundingClientRect();
      setSize((s) => (s && Math.abs(s.w - b.width) < 1 && Math.abs(s.h - b.height) < 1 ? s : { w: Math.floor(b.width), h: Math.floor(b.height) }));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

function Head({ p, r, crumb, children }: { p: { title: string }; r: MapaRead; crumb?: { to: string; part: string }; children?: React.ReactNode }) {
  const w = mapaWords();
  const d = mapaDoorWords();
  const head = mapaHead(r);
  return (
    <header className="mp-head">
      <h1>
        {crumb ? (
          <>
            <Link className="mp-crumb" to={crumb.to} data-control="mapa-volver">
              {d.crumb(p.title)}
            </Link>
            <span className="mp-sl" aria-hidden="true">
              ›
            </span>
            {crumb.part}
          </>
        ) : (
          w.title(p.title)
        )}
      </h1>
      {children ?? (head && <span>{head.summary}</span>)}
      {!crumb && head?.from && <code>{head.from}</code>}
    </header>
  );
}

// ---- the drawing (PLA-I110-3)

function Dibujo({ p, r, map, hrefOf }: { p: { slug: string; title: string }; r: MapaRead; map: MapaMap } & Hrefs) {
  const d = mapaDoorWords();
  const [ref, size] = useSize<HTMLDivElement>();
  const layout = useMemo(
    () => (size && size.w > 200 && size.h > 200 ? mapaLayout(map, { w: size.w, h: size.h, words: { screens: d.screens, homeSub: d.homeSub, ringTag: d.ringTag, fueraTag: d.fueraTag, pocosTag: d.pocosTag } }) : null),
    [map, size, d],
  );
  return (
    <div className="mpa mp" data-mapa={p.slug} data-state="map">
      <div className="mp-stage">
        <Head p={p} r={r} />
        <div className="mp-field" ref={ref} data-mapa-field>
          {layout && <Field layout={layout} map={map} hrefOf={hrefOf} />}
        </div>
      </div>
      <Lado p={p} map={map} fotos={r.fotos ?? null} hrefOf={hrefOf} />
    </div>
  );
}

function Field({ layout, map, hrefOf }: { layout: MapaLayout; map: MapaMap } & Pick<Hrefs, "hrefOf">) {
  return (
    <>
      <svg className="mp-lines" width={layout.w} height={layout.h} aria-hidden="true">
        {layout.ring && <ellipse className="mp-bar" cx={layout.ring.cx} cy={layout.ring.cy} rx={layout.ring.rx} ry={layout.ring.ry} />}
        {layout.lines.map((l) => (
          <path key={`${l.a}-${l.b}`} d={l.d} className={l.weak ? "weak" : undefined} style={{ strokeWidth: l.weak ? undefined : l.width }} data-line={`${l.a}-${l.b}`} data-n={l.n} />
        ))}
      </svg>
      {layout.tags.map((t) => (
        <span key={t.kind} className={`mp-tag${t.kind === "barra" ? "" : " dim"}`} style={{ left: t.x, top: t.y, width: t.w, height: t.h }} data-tag={t.kind}>
          {t.text}
        </span>
      ))}
      {layout.nodes.map((n) => (
        <Part key={n.key} n={n} map={map} to={hrefOf({ kind: "parte", key: n.key })} />
      ))}
    </>
  );
}

/** A part's photo: its main screen's, else the newest of any of its screens. */
function partPhoto(map: MapaMap, key: string): string | null {
  const main = mainScreen(map, key);
  if (main && map.photos?.[main.route]) return map.photos[main.route]!.url;
  const all = map.screens.filter((s) => s.part === key && map.photos?.[s.route]).map((s) => map.photos![s.route]!);
  return all.sort((a, b) => b.takenAt.localeCompare(a.takenAt))[0]?.url ?? null;
}

function Part({ n, map, to }: { n: MapaNode; map: MapaMap; to: string }) {
  const d = mapaDoorWords();
  const photo = partPhoto(map, n.key);
  const main = mainScreen(map, n.key);
  const dots = Math.min(24, Math.max(0, n.screens - 1));
  const S = 2 * n.r;
  return (
    <>
      <Link className={`mp-o${n.home ? " home" : ""}`} to={to} style={{ left: n.x - n.r, top: n.y - n.r, width: S, height: S }} data-part={n.key} data-place={n.place} aria-label={`${n.name}, ${n.sub}`}>
        <span className="mp-ring" />
        {Array.from({ length: dots }, (_, i) => {
          const a = -Math.PI / 2 + ((i + 0.5) * 2 * Math.PI) / dots;
          return <i key={i} className="mp-dot" style={{ left: n.r + Math.cos(a) * n.r, top: n.r + Math.sin(a) * n.r }} />;
        })}
        <span className={`mp-tile${photo ? "" : " none"}`} style={{ width: n.tile.w, height: n.tile.h }}>
          {photo ? (
            <img alt="" src={photo} loading="lazy" />
          ) : main && map.redirects?.[main.route] ? (
            // PLA-I114-7: a part whose main screen only leads elsewhere says where.
            <>
              {d.llevaTile}
              <code>{map.redirects[main.route]}</code>
            </>
          ) : (
            <>
              {d.noPhoto}
              {main && <code>{main.route.split("/").slice(0, 2).join("/") || "/"}</code>}
            </>
          )}
        </span>
      </Link>
      <span className={`mp-name${n.home ? " home" : ""}`} style={{ left: n.label.x, top: n.label.y, width: n.label.w }} data-name={n.key} data-side={n.side} data-name-by={map.parts.find((x) => x.key === n.key)?.nameBy}>
        {n.name}
        <em>{n.sub}</em>
      </span>
    </>
  );
}

type SideMode = "facts" | "sin" | "renombrar";

function Lado({ p, map, fotos, hrefOf }: { p: { slug: string; title: string }; map: MapaMap; fotos: MapaFotos | null } & Pick<Hrefs, "hrefOf">) {
  const d = mapaDoorWords();
  const f = useMemo(() => mapaFacts(map), [map]);
  const [mode, setMode] = useState<SideMode>("facts");
  const partName = (k: string) => map.parts.find((x) => x.key === k)?.name ?? k;
  if (mode === "renombrar") return <Renombrar p={p} map={map} onClose={() => setMode("facts")} />;
  if (mode === "sin")
    return (
      <aside className="mp-side" data-side="sin">
        <div>
          <div className="mp-eye">{d.factSin}</div>
          <h2 className="mp-h">{d.sinTitle}</h2>
        </div>
        <p className="mp-p">
          <b>{d.sinCount(f.sin.length)}</b> {d.sinRest(f.sin.length)}
        </p>
        <ul className="mp-sin" data-sin-list>
          {f.sin.map((s) => (
            <li key={s.route}>
              <Link to={hrefOf({ kind: "pantalla", route: s.route })} data-sin={s.route}>
                <b>{screenName(s.route)}</b>
                <span>{partName(s.part)}</span>
                <code>{s.route}</code>
              </Link>
            </li>
          ))}
        </ul>
        <div className="mp-acts">
          <button type="button" className="mp-b" onClick={() => setMode("facts")} data-control="sin-volver">
            {d.sinBack}
          </button>
        </div>
      </aside>
    );
  return (
    <aside className="mp-side" data-side="facts">
      <div>
        <div className="mp-eye">{mapaWords().eyebrow}</div>
        <h2 className="mp-h">{d.sideTitle(p.title)}</h2>
      </div>
      <p className="mp-p">{d.sideLine(map.screens.length, map.parts.length)}</p>
      <div className="mp-sep" />
      <div className="mp-facts">
        <div className="mp-f" data-fact="barra">
          <span className="mp-eye">{d.factBar}</span>
          <p>{f.bar.length ? d.bar(f.bar) : d.noBar}</p>
        </div>
        {f.biggest && (
          <div className="mp-f" data-fact="grande">
            <span className="mp-eye">{d.factBiggest}</span>
            <p>{d.biggest(f.biggest.part.name, f.biggest.part.screens, f.biggest.from)}</p>
          </div>
        )}
        <div className="mp-f" data-fact="piezas">
          <span className="mp-eye">{d.factPieces}</span>
          <p>{f.pieces.length ? f.pieces.map((x) => d.piece(x.name, x.n)).join(" · ") : d.noPieces}</p>
        </div>
        <div className="mp-f warn" data-fact="sin">
          <span className="mp-eye">{d.factSin}</span>
          <p>
            {f.sin.length ? (
              <>
                <b>{d.sinCount(f.sin.length)}</b> {d.sinRest(f.sin.length)}
              </>
            ) : (
              d.sinNone
            )}
          </p>
        </div>
        <div className="mp-f" data-fact="fotos">
          <span className="mp-eye">{d.photos}</span>
          <p>
            {/* PLA-I114-7: a screen that only leads elsewhere is told apart, not counted as still missing. */}
            {d.photosLine(Object.keys(map.photos ?? {}).length, map.screens.length - Object.keys(map.redirects ?? {}).length)}
            {Object.keys(map.redirects ?? {}).length > 0 && `. ${d.llevanLine(Object.keys(map.redirects ?? {}).length)}`}
          </p>
        </div>
      </div>
      <TomarFotos slug={p.slug} fotos={fotos} missing={missingRoutes(map)} />
      <div className="mp-acts">
        {f.biggest && (
          <Link className="mp-b pri" to={hrefOf({ kind: "parte", key: f.biggest.part.key })} data-control="abrir-grande">
            {d.openPart(f.biggest.part.name)}
          </Link>
        )}
        {f.sin.length > 0 && (
          <button type="button" className="mp-b" onClick={() => setMode("sin")} data-control="ver-sin">
            {d.verSin(f.sin.length)}
          </button>
        )}
        <button type="button" className="mp-b" onClick={() => setMode("renombrar")} data-control="renombrar">
          {d.rename}
        </button>
        <Releer slug={p.slug} />
      </div>
    </aside>
  );
}

/** «Renombrar partes»: one field per part; Guardar sends the changed names in one call (POST …/mapa/partes). */
function Renombrar({ p, map, onClose }: { p: { slug: string }; map: MapaMap; onClose: () => void }) {
  const d = mapaDoorWords();
  const client = useQueryClient();
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries(map.parts.map((x) => [x.key, x.name])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = map.parts.filter((x) => (names[x.key] ?? "").trim() !== x.name);
  const save = async () => {
    if (changed.some((x) => !(names[x.key] ?? "").trim())) return setError(d.renameEmpty);
    setBusy(true);
    setError(null);
    try {
      // PLA-I110-5's endpoint takes every changed name in one call (POST …/mapa/partes {names}).
      await api.mapaRenombrar(p.slug, changed.map((x) => ({ part: x.key, name: (names[x.key] ?? "").trim() })));
      await client.invalidateQueries({ queryKey: ["mapa", p.slug] });
      onClose();
    } catch (e) {
      setError(e instanceof ApiError && e.code === "MAP_PART_NAME" ? d.renameEmpty : d.renameError);
    } finally {
      setBusy(false);
    }
  };
  return (
    <aside className="mp-side" data-side="renombrar">
      <div>
        <div className="mp-eye">{mapaWords().eyebrow}</div>
        <h2 className="mp-h">{d.renameTitle}</h2>
      </div>
      <p className="mp-p">{d.renameLine}</p>
      <form
        className="mp-rename"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="mp-rename-list">
          {map.parts.map((x) => (
            <label key={x.key}>
              <span>
                {mapaWords().place[x.place]} · {d.screens(x.screens)}
              </span>
              <input value={names[x.key] ?? ""} maxLength={60} onChange={(e) => setNames((n) => ({ ...n, [x.key]: e.target.value }))} data-rename={x.key} />
            </label>
          ))}
        </div>
        {error && (
          <p className="mp-error" role="alert">
            {error}
          </p>
        )}
        <div className="mp-acts">
          <button type="submit" className="mp-b pri" disabled={busy || !changed.length} data-control="renombrar-guardar">
            {busy ? d.saving : d.save}
          </button>
          <button type="button" className="mp-b" onClick={onClose} data-control="renombrar-cancelar">
            {d.cancel}
          </button>
        </div>
      </form>
    </aside>
  );
}

// ---- a part open, and a screen in it (PLA-I110-4)

function Parte({ p, r, map, partKey, route, hrefOf, pedirHref, onPedirAqui }: { p: { slug: string; title: string }; r: MapaRead; map: MapaMap; partKey: string; route: string | null } & Hrefs) {
  const d = mapaDoorWords();
  const v = useMemo(() => partView(map, partKey), [map, partKey]);
  const stageRef = useRef<HTMLDivElement>(null);
  const [paths, setPaths] = useState<string[]>([]);
  // The curves from the main screen's card to each group, drawn once the cards have their places.
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const draw = () => {
      const base = el.getBoundingClientRect();
      const hub = el.querySelector("[data-hub]")?.getBoundingClientRect();
      if (!hub) return setPaths([]);
      const x0 = hub.right - base.left;
      const y0 = hub.top + hub.height / 2 - base.top + el.scrollTop;
      setPaths(
        [...el.querySelectorAll("[data-group]")].map((g) => {
          const b = g.getBoundingClientRect();
          const x1 = b.left - base.left;
          const y1 = b.top + Math.min(22, b.height / 2) - base.top + el.scrollTop;
          const mx = (x0 + x1) / 2;
          return `M${x0.toFixed(1)} ${y0.toFixed(1)} C ${mx.toFixed(1)} ${y0.toFixed(1)}, ${mx.toFixed(1)} ${y1.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`;
        }),
      );
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(el);
    return () => ro.disconnect();
  }, [v, route]);
  // The open screen's row stays in view when the part's list is longer than the stage.
  useLayoutEffect(() => {
    if (route) stageRef.current?.querySelector(".mp-s.on")?.scrollIntoView({ block: "nearest" });
  }, [route]);
  if (!v) return null;
  const sv = route ? screenView(map, route, Date.now()) : null;
  const partTo = hrefOf({ kind: "parte", key: partKey });
  return (
    <div className="mpa mp" data-mapa={p.slug} data-state="map" data-parte={partKey}>
      <div className="mp-stage">
        <Head p={p} r={r} crumb={{ to: hrefOf(null), part: v.part.name }}>
          <span>{d.partHead(v.part.screens, v.groups.length)}</span>
        </Head>
        <div className="mp-pfield" ref={stageRef}>
          <svg className="mp-plines" aria-hidden="true">
            {paths.map((path, i) => (
              <path key={i} d={path} />
            ))}
          </svg>
          <div className="mp-pleft">
            <div className="mp-hub" data-hub>
              <div className="mp-eye">{d.hubEye}</div>
              <b>{v.part.name}</b>
              {v.main && <code>{v.main.route}</code>}
            </div>
            <p className="mp-from" data-from>
              <span className="mp-eye">{d.comeFrom}</span>
              {d.comeFromLine(namesUpTo(v.from, 4))}
            </p>
            {v.outside.length > 0 && (
              <p className="mp-from" data-outside>
                <span className="mp-eye">{d.fromOutside}</span>
                {d.outsideLine(namesUpTo(v.outside.map((s) => screenName(s.route)), 3))}
              </p>
            )}
          </div>
          <div className="mp-groups">
            {v.groups.map((g) => (
              <section key={g.key || "_rest"} className="mp-g" data-group={g.key || "rest"}>
                <h3>
                  {g.name}
                  <em>{g.screens.length}</em>
                </h3>
                {g.screens.map((s) => {
                  const photo = map.photos?.[s.route];
                  const out = v.outside.some((x) => x.route === s.route);
                  return (
                    <Link key={s.route} className={`mp-s${s.route === route ? " on" : ""}`} to={hrefOf({ kind: "pantalla", route: s.route })} data-screen={s.route} aria-current={s.route === route ? "true" : undefined}>
                      <span className={`mp-th${photo ? "" : " none"}`}>{photo && <img alt="" src={photo.url} loading="lazy" />}</span>
                      <span className="mp-sn">
                        {screenName(s.route)}
                        {out && <em className="mp-out">{d.outChip}</em>}
                      </span>
                      <code>{s.route}</code>
                    </Link>
                  );
                })}
              </section>
            ))}
            <section className="mp-share" data-shares>
              <h3 className="mp-eye">{d.shares}</h3>
              {v.pieces.length ? (
                <>
                  {v.pieces.slice(0, 5).map((x) => (
                    <div key={x.file} className="mp-pc" title={x.file}>
                      <b>{x.name}</b>
                      <span>{d.shareN(x.n)}</span>
                    </div>
                  ))}
                  <p className="mp-how">{d.shareHow}</p>
                </>
              ) : (
                <p className="mp-how">{d.noShares}</p>
              )}
            </section>
          </div>
        </div>
      </div>
      {sv ? (
        <Pantalla slug={p.slug} fotos={r.fotos ?? null} v={sv} map={map} partTo={partTo} pedirHref={pedirHref} hrefOf={hrefOf} onPedirAqui={onPedirAqui} />
      ) : (
        <aside className="mp-side" data-side="parte">
          <div>
            <div className="mp-eye">{d.partEye(v.part.name)}</div>
            <h2 className="mp-h">{d.partTitle(v.part.screens, v.groups.length)}</h2>
          </div>
          {v.main && <p className="mp-p">{d.partLine(v.main.route)}</p>}
          <div className="mp-sep" />
          <div className="mp-facts">
            <div className="mp-f" data-fact="desde">
              <span className="mp-eye">{d.comeFrom}</span>
              <p>{d.comeFromLine(v.from)}</p>
            </div>
            <div className="mp-f" data-fact="fuera">
              <span className="mp-eye">{d.fromOutside}</span>
              <p>{d.outsideLine(namesUpTo(v.outside.map((s) => screenName(s.route)), 4))}</p>
            </div>
            <div className="mp-f" data-fact="fotos">
              <span className="mp-eye">{d.photos}</span>
              <p>{d.photosLine(v.photos, v.part.screens)}</p>
            </div>
          </div>
          <TomarFotos slug={p.slug} fotos={r.fotos ?? null} missing={missingRoutes(map, partKey)} />
          <div className="mp-acts">
            {v.main && (
              <Link className="mp-b pri" to={hrefOf({ kind: "pantalla", route: v.main.route })} data-control="abrir-pantalla">
                {d.openScreen(screenName(v.main.route))}
              </Link>
            )}
            <Link className="mp-b" to={hrefOf(null)} data-control="volver-mapa">
              {d.backMap}
            </Link>
          </div>
        </aside>
      )}
    </div>
  );
}

/**
 * PLA-I114-4: «Tomar fotos». On the map and on a part: the screens without a photo (missing). On a screen (route): that
 * one, again if it has a photo; a screen with a value in its address takes an example address the owner types. The
 * pass goes on in the background on the test copy; its line shows here and the map fills in as it reads again.
 */
function TomarFotos({ slug, fotos, missing, route, has = false, fallo = null }: { slug: string; fotos: MapaFotos | null; missing?: string[]; route?: string; has?: boolean; fallo?: string | null }) {
  const d = mapaDoorWords();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [path, setPath] = useState("");
  const taking = fotos?.state === "taking";
  const ejemplo = !!route && !has && needsValue(route);
  const run = async (ask: { routes?: string[]; route?: string; path?: string }) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.mapaFotos(slug, ask);
      client.setQueryData<MapaRead>(["mapa", slug], (old) => (old ? { ...old, fotos: r.fotos } : old));
    } catch (e) {
      const code = e instanceof ApiError ? e.code : null;
      setError(code === "PHOTOS_RUNNING" ? d.fotosRunning : code === "PATH_NOT_ROUTE" ? d.ejemploBad : d.tomarError);
    } finally {
      setBusy(false);
    }
  };
  // PLA-I114-7: a screen's own failure is kept with its stills, so it is told after a restart too.
  const line = route && fallo && !taking ? d.fotoFalloPor(fallo) : fotosLine(fotos);
  // On a screen only its own news; on the map and a part, the pass's line.
  const mine = !route || taking || !!fallo || fotos?.needExample.includes(route) || fotos?.failedRoutes.includes(route);
  if (!route && !missing?.length && !line) return null;
  return (
    <div className="mp-tomar" data-mapa-fotos={fotos?.state ?? "none"}>
      {line && mine && (
        <p className="mp-p" role="status" data-fotos-line>
          {route && !taking && !fallo && fotos?.failedRoutes.includes(route) ? (fotos.failedWhy?.[route] ? d.fotoFalloPor(fotos.failedWhy[route]) : d.fotoFallo) : line}
        </p>
      )}
      {ejemplo ? (
        <form
          className="mp-ejemplo"
          onSubmit={(e) => {
            e.preventDefault();
            if (path.trim()) void run({ route, path: path.trim() });
          }}
        >
          <label className="mp-eye" htmlFor="mapa-ejemplo">
            {d.ejemploLabel}
          </label>
          <p className="mp-p">{d.ejemploHint(route)}</p>
          <input id="mapa-ejemplo" className="mp-in" value={path} onChange={(e) => setPath(e.target.value)} placeholder={route.replace(/\[([^\]]+)\]/g, "1")} spellCheck={false} autoComplete="off" />
          <button type="submit" className="mp-b" disabled={busy || taking || !path.trim()} data-control="tomar-ejemplo">
            {taking ? d.tomandoCorto : d.tomarUna}
          </button>
        </form>
      ) : route ? (
        <button type="button" className="mp-b" onClick={() => void run({ route })} disabled={busy || taking} data-control="tomar-una">
          {taking ? d.tomandoCorto : has ? d.tomarOtra : d.tomarUna}
        </button>
      ) : missing?.length ? (
        <>
          <button type="button" className="mp-b" onClick={() => void run({ routes: missing })} disabled={busy || taking} data-control="tomar-faltan">
            {taking ? d.tomandoCorto : d.tomarFaltan(missing.length)}
          </button>
          {!fotos && <p className="mp-cap">{d.tomarHint}</p>}
        </>
      ) : null}
      {error && (
        <p className="mp-p" role="alert" data-fotos-error>
          {error}
        </p>
      )}
    </div>
  );
}

/** PLA-I114-3: the screen as Pedir's card shows it. */
export const pedirAquiOf = (v: NonNullable<ReturnType<typeof screenView>>): PedirAqui => ({
  route: v.screen.route,
  name: v.name,
  part: v.part.name,
  where: mapaWords().place[v.part.place],
  photo: v.photo?.url ?? null,
});

function Pantalla({ slug, fotos, v, map, partTo, pedirHref, hrefOf, onPedirAqui }: { slug: string; fotos: MapaFotos | null; v: NonNullable<ReturnType<typeof screenView>>; map: MapaMap; partTo: string } & Hrefs) {
  const d = mapaDoorWords();
  const [files, setFiles] = useState(false);
  const [grande, setGrande] = useState(false);
  const photoBtn = useRef<HTMLButtonElement>(null);
  const names = (xs: { route: string }[]) => namesUpTo(xs.map((s) => screenName(s.route)), 4).join(", ");
  return (
    <aside className="mp-side" data-side="pantalla" data-route={v.screen.route}>
      <div>
        <div className="mp-eye">{d.screenEye(v.part.name)}</div>
        <h2 className="mp-h">{v.name}</h2>
      </div>
      {v.photo ? (
        // PLA-I114-2: the photo opens big.
        <button ref={photoBtn} type="button" className="mp-photo" onClick={() => setGrande(true)} aria-label={d.grandeOf(v.name)} data-control="foto-grande">
          <img alt="" src={v.photo.url} />
          <span className="mp-photo-big" aria-hidden="true">
            {d.verGrande}
          </span>
        </button>
      ) : v.leads ? (
        // PLA-I114-7: a screen that only leads elsewhere shows where, with that screen's photo.
        <div className="mp-leads" data-leads={v.leads.path}>
          <span className="mp-eye">{d.llevaEye}</span>
          {v.leads.screen ? (
            <Link to={hrefOf({ kind: "pantalla", route: v.leads.screen.route })} className="mp-leads-to" data-control="lleva-a">
              {v.leads.photo ? <img alt="" src={v.leads.photo} /> : <span className="mp-photo none">{d.noPhoto}</span>}
              <span>
                {d.llevaA} <b>{v.leads.name}</b> <code>{v.leads.path}</code>
              </span>
            </Link>
          ) : (
            <p className="mp-p">{d.llevaFuera(v.leads.path)}</p>
          )}
        </div>
      ) : (
        <div className="mp-photo none">{d.noPhoto}</div>
      )}
      <TomarFotos slug={slug} fotos={fotos} route={v.screen.route} has={!!v.photo || !!v.leads} fallo={v.fallo} />
      {grande && (
        <FotoGrande
          {...photoTour(map, v.screen.route, Date.now())}
          onClose={() => {
            setGrande(false);
            requestAnimationFrame(() => photoBtn.current?.focus());
          }}
        />
      )}
      {files ? (
        <ul className="mp-files" data-files>
          {v.screen.files.map((f) => (
            <li key={f}>
              <code>{f}</code>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <div className="mp-rows">
            <div className="mp-row">
              <span>{d.address}</span>
              <code>{v.screen.route}</code>
            </div>
            <div className="mp-row">
              <span>{d.madeOf}</span>
              <em>{d.filesLine(v.screen.files.length, v.own)}</em>
            </div>
            <div className="mp-row">
              <span>{d.lastPhoto}</span>
              <em>{v.photo ? v.photo.ago : d.noPhoto}</em>
            </div>
          </div>
          <div className="mp-sep" />
          <div className="mp-facts">
            <div className="mp-f" data-fact="desde">
              <span className="mp-eye">{d.arriveFrom}</span>
              <p>
                {v.from.length
                  ? v.from.slice(0, 4).map((s, i) => (
                      <span key={s.route}>
                        {i > 0 && ", "}
                        <Link to={hrefOf({ kind: "pantalla", route: s.route })}>{screenName(s.route)}</Link>
                      </span>
                    ))
                  : d.nothingIn}
                {v.from.length > 4 && `, ${d.andMore(v.from.length - 4)}`}
              </p>
            </div>
            <div className="mp-f" data-fact="lleva">
              <span className="mp-eye">{d.leadsTo}</span>
              <p>{v.to.length ? names(v.to) : d.nothingOut}</p>
            </div>
            <div className="mp-f" data-fact="comparte">
              <span className="mp-eye">{d.sharesWith}</span>
              <p>{v.shares.length ? v.shares.slice(0, 3).map((x) => d.shareLine(x.name, x.others)).join(" · ") : d.nothingShared}</p>
            </div>
          </div>
        </>
      )}
      <div className="mp-acts">
        {onPedirAqui ? (
          <button type="button" className="mp-b pri" onClick={() => onPedirAqui(pedirAquiOf(v))} data-control="pedir-aqui">
            {d.pedir}
          </button>
        ) : (
          <Link className="mp-b pri" to={pedirHref(pedirFromScreen(v.screen.route))} data-control="pedir-aqui">
            {d.pedir}
          </Link>
        )}
        <button type="button" className="mp-b" onClick={() => setFiles((x) => !x)} data-control="sus-archivos" aria-pressed={files}>
          {files ? d.hideFiles : d.itsFiles}
        </button>
        <Link className="mp-b" to={partTo} data-control="volver-parte">
          {d.backPart(v.part.name)}
        </Link>
      </div>
    </aside>
  );
}

/** PLA-I114-2: a screen's photo, big, stepping through the part's other photographed screens (← →, the arrows). */
function FotoGrande({ list, at, onClose }: { list: MapaFotoGrande[]; at: number; onClose: () => void }) {
  const d = mapaDoorWords();
  const [i, setI] = useState(at);
  const focus = useCallback((el: HTMLDivElement | null) => el?.focus(), []);
  const f = list[i];
  useEffect(() => setI(at), [at]);
  if (!f) return null;
  const many = list.length > 1;
  return createPortal(
    <div className="cor-portal">
      <div
        className="cor-lightbox mp-grande"
        role="dialog"
        aria-modal="true"
        aria-label={d.grandeOf(f.name)}
        tabIndex={-1}
        ref={focus}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          } else if (many && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
            e.preventDefault();
            setI((x) => tourStep(x, list.length, e.key === "ArrowRight" ? 1 : -1));
          }
        }}
        onClick={(e) => e.target === e.currentTarget && onClose()}
        data-mapa-grande={f.route}
      >
        <div className="cor-lightbox-bar">
          <b>{f.name}</b>
          <code className="mp-grande-route">{f.route}</code>
          <span className="cor-cap">
            {d.grandeAge(f.ago)}
            {many && ` · ${d.grandePos(i + 1, list.length)}`}
          </span>
          <button type="button" className="mp-b" onClick={onClose} data-control="grande-cerrar">
            {d.grandeClose}
          </button>
        </div>
        <div className="mp-grande-stage">
          {many && (
            <button type="button" className="mp-grande-arrow" aria-label={d.grandePrev} onClick={() => setI((x) => tourStep(x, list.length, -1))} data-control="grande-antes">
              ‹
            </button>
          )}
          <img src={f.url} alt={d.grandeOf(f.name)} />
          {many && (
            <button type="button" className="mp-grande-arrow" aria-label={d.grandeNext} onClick={() => setI((x) => tourStep(x, list.length, 1))} data-control="grande-despues">
              ›
            </button>
          )}
        </div>
        {many && <p className="cor-cap mp-grande-keys">{d.grandeKeys}</p>}
      </div>
    </div>,
    document.body,
  );
}

/** The count beside the door: «9 PANTALLAS» once read. */
export function MapaCount({ slug }: { slug: string }) {
  const q = useMapa(slug);
  const n = mapaDoorCount(q.data);
  return n ? <span className="n">{n}</span> : null;
}
