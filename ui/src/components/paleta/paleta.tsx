// The Pedir palette: one field, from any screen, to ask a project for something or go somewhere (ADR 0008). Its keys,
// rows and starting project are pure and tested in ui/src/lib/paleta.ts; this file draws them and sends. PLA-I123-1: it is
// the app's one Pedir, so it does what the bar at the foot of Proyectos did: a paused project is resumed and asked, a
// request takes pictures (chosen, pasted or dropped), and «Lo pedido» is one press away.
//
// Motion. On a computer it opens with ⌘K many times a day, so it opens and closes with no animation at all, and the
// chosen row moves with no transition: anything else would make the key feel slow. On a phone it opens from a tap, so
// it rises as a sheet from the bottom edge (300ms on the drawer curve, 200ms down); reduced motion keeps the fade only.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2Icon } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import { ProjectMark } from "@/components/plania-mark";
import { Ico } from "@/components/noche-ico";
import { IMAGE_TYPES, pastedFiles, pickImages } from "@/components/corriente/images";
import { Dialog, DialogOverlay, DialogPortal } from "@/components/ui/dialog";
import { api, uploadPedidoImages, type AskResult } from "@/lib/api";
import { ASK_MAX, hrefOf, modesOf, nextMode, pedirPast, pedirPicture, pedirPlaceholder, slashFocuses, type AskMode } from "@/lib/corriente";
import { askedLine } from "@/lib/edificio";
import { words } from "@/lib/i18n";
import { IMAGES_WORDS } from "@/lib/images-words";
import { isPausedProject, pedirPickerWords, resumesOnSend } from "@/lib/pedir-picker";
import { PEDIR } from "@/lib/pedir-words";
import { TODOS_WORDS } from "@/lib/todos-words";
import { agrupar, atajo, esMac, filasDe, hayBorrador, mover, paletaWords, proyectoDeRuta, proyectoInicial, type Fila, type Lugar, type ProyectoLista } from "@/lib/paleta";
import { cn } from "@/lib/utils";

// PLA-I2-10: the ask modes in the screen's language (fixed for the page load).
const MODES = modesOf();
// The project asked last on this device; the same key Inicio's field used, so nobody loses their choice.
const ULTIMO = "plania.pedir.project";
// The field grows with the words up to this height, then scrolls.
const MAX_CAMPO_PX = 160;

const mac = typeof navigator !== "undefined" && esMac(navigator.platform || navigator.userAgent);

function leerUltimo(): string | null {
  try {
    return localStorage.getItem(ULTIMO);
  } catch {
    return null;
  }
}

function guardarUltimo(slug: string) {
  try {
    localStorage.setItem(ULTIMO, slug);
  } catch {
    // Private mode: the palette starts on the screen's project or the first one.
  }
}

/** ⌘K / Ctrl+K anywhere in the app: opens the palette, or closes it; never over another dialog. `/` opens it too, when
 *  no field has the focus (the key the Pedir bar and the project's button had). */
export function useAtajoPaleta(abierta: boolean, setAbierta: (v: boolean) => void, activo: boolean) {
  useEffect(() => {
    if (!activo) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      const otroDialogo = !!document.querySelector('[role="dialog"]:not([data-paleta]), [role="alertdialog"]');
      const a = document.activeElement;
      const campo = a instanceof HTMLElement && a !== document.body ? { tag: a.tagName, editable: a.isContentEditable } : null;
      if (!abierta && slashFocuses({ key: e.key, meta: e.metaKey, ctrl: e.ctrlKey, alt: e.altKey }, campo, otroDialogo)) {
        e.preventDefault();
        setAbierta(true);
        return;
      }
      const que = atajo({ key: e.key, meta: e.metaKey, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey }, mac, { abierta, otroDialogo });
      if (!que) return;
      e.preventDefault();
      setAbierta(que === "abrir");
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [abierta, setAbierta, activo]);
}

// Another place that asks (an empty project, Te toca) opens the shell's one palette with this event. PLA-I123: modo
// opens it in that mode («Hacer una pregunta» in Preguntar); without it the palette opens in the mode it is in.
const ABRIR = "plania:paleta-abrir";
export const abrirPaleta = (modo?: AskMode) => window.dispatchEvent(new CustomEvent<AskMode | null>(ABRIR, { detail: modo ?? null }));
export function useAbrirPaleta(setAbierta: (v: boolean) => void, activo: boolean) {
  useEffect(() => {
    if (!activo) return;
    const abre = () => setAbierta(true);
    window.addEventListener(ABRIR, abre);
    return () => window.removeEventListener(ABRIR, abre);
  }, [setAbierta, activo]);
}

/** «Lo pedido» for a project: the Pedir page, with what was asked before and each question's answer. */
const pedidoHref = (slug: string | null, pregunta?: string) => hrefOf({ view: "pedir", extra: { ...(slug ? { p: slug } : {}), ...(pregunta ? { pregunta } : {}) } });

/** PLA-I123-1 (boards Inicio, InicioMovil): the one way to ask with a pointer, on every screen: a round button at the
 *  bottom right, and «Lo pedido» beside it. PLA-I124-1: each opens its name beside its icon while pointed at or focused, growing to the left; at rest they are icons. On a phone it sits over the tab bar and
 *  «Lo pedido» is inside the palette. It hides while a dialog is open (barra-inicio.css), so it covers no sheet.
 *  borrador: words or pictures wait unsent in the palette; a dot marks it and the name says it. */
export function PedirFlotante({ onAbrir, proyectos, borrador = false }: { onAbrir: () => void; proyectos: ProyectoLista[]; borrador?: boolean }) {
  const w = paletaWords();
  const { pathname, search } = useLocation();
  const slug = proyectoInicial(proyectos.map((p) => p.slug), proyectoDeRuta(pathname, search), leerUltimo());
  return (
    <div className="bi-flota" data-pedir-flotante>
      <Link to={pedidoHref(slug)} className="bi-flota-past bi-abre" aria-label={pedirPast()} data-control="lo-pedido">
        <Ico name="historial" size={18} />
        <span className="bi-abre-t" aria-hidden>
          {pedirPast()}
        </span>
      </Link>
      <button type="button" className="bi-flota-b bi-abre" onClick={onAbrir} aria-label={borrador ? w.abrirBorrador : w.abrir} aria-haspopup="dialog" aria-keyshortcuts={`${mac ? "Meta+K" : "Control+K"} /`} data-control="paleta-abrir">
        <Ico name="pedir" size={22} />
        <span className="bi-abre-t" aria-hidden>
          {w.abrir}
        </span>
        {borrador ? <span className="bi-flota-dot" aria-hidden data-borrador /> : null}
      </button>
    </div>
  );
}

/** The request's pictures as thumbs, each with its way out. */
function Fotos({ fotos, onQuitar, apagadas }: { fotos: File[]; onQuitar: (f: File) => void; apagadas: boolean }) {
  const w = words(IMAGES_WORDS);
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    const next = fotos.map((f) => URL.createObjectURL(f));
    setUrls(next);
    return () => next.forEach((u) => URL.revokeObjectURL(u));
  }, [fotos]);
  return (
    <ul className="pl-fotos" aria-label={w.list} data-off={apagadas || undefined}>
      {fotos.map((f, n) => (
        <li key={`${f.name}-${n}`}>
          {urls[n] ? <img src={urls[n]} alt={w.image(n + 1)} /> : null}
          <button type="button" aria-label={w.remove(n + 1)} onClick={() => onQuitar(f)}>
            <span aria-hidden>×</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

// A row as the canvas draws it (board Paleta): an icon, the title over its caption, and «Enter» on the chosen one.
function FilaVista({ f, modo, texto, enviando, nombre, elegida, enPausa, parada }: { f: Fila; modo: AskMode; texto: string; enviando: boolean; nombre: (slug: string) => string; elegida: boolean; enPausa: (slug: string) => boolean; parada: boolean }) {
  const w = paletaWords();
  const pw = pedirPickerWords();
  let icono: ReactNode;
  let titulo: ReactNode;
  let pie: ReactNode = null;
  if (f.kind === "pedir") {
    icono = enviando ? <Loader2Icon className="size-4 animate-spin" aria-hidden /> : <Ico name="pedir" size={16} />;
    titulo = enviando ? w.enviando : modo === "pregunta" ? w.preguntarEn(nombre(f.slug)) : resumesOnSend(enPausa(f.slug), modo) ? `${pw.resumeAndAsk} · ${nombre(f.slug)}` : w.pedirEn(nombre(f.slug));
    pie = parada ? words(TODOS_WORDS).resumeToAsk : f.listo ? <span className="pl-dicho">{texto.trim()}</span> : w.escribe;
  } else if (f.kind === "pantalla") {
    icono = <Ico name="next" size={16} />;
    titulo = f.label;
    pie = w.pagina;
  } else {
    icono = <ProjectMark slug={f.slug} className="size-4 shrink-0" />;
    titulo = f.kind === "destino" ? pw.option(f.title, enPausa(f.slug)) : f.title;
    pie = f.kind === "destino" ? w.usar : w.proyecto;
  }
  return (
    <>
      <span className={cn("pl-ico", f.kind === "pedir" && "azul")}>{icono}</span>
      <span className="pl-txt">
        <span className="pl-t">{titulo}</span>
        <span className="pl-s">{pie}</span>
      </span>
      {elegida ? (
        <kbd className="bi-kbd" aria-hidden>
          Enter
        </kbd>
      ) : null}
    </>
  );
}

export function Paleta({ abierta, onAbierta, onBorrador, proyectos, pantallas }: { abierta: boolean; onAbierta: (v: boolean) => void; onBorrador?: (v: boolean) => void; proyectos: ProyectoLista[]; pantallas: Lugar[] }) {
  const w = paletaWords();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const campo = useRef<HTMLTextAreaElement>(null);
  const listaId = useId();
  const [texto, setTexto] = useState("");
  const [modo, setModo] = useState<AskMode>("forma");
  const [destino, setDestino] = useState<string | null>(null);
  const [activa, setActiva] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [fotos, setFotos] = useState<File[]>([]);
  const elegir = useRef<HTMLInputElement>(null);
  const p = words(PEDIR);
  const pw = pedirPickerWords();
  // Who is paused, and whether the whole company is: the company's own read (the same cache Proyectos fills).
  const compania = useQuery({ queryKey: ["company"], queryFn: api.company, enabled: abierta, staleTime: 10_000 });
  const parada = !!compania.data?.company.paused;
  const enPausa = (slug: string) => {
    const x = compania.data?.projects.find((y) => y.slug === slug);
    return !!x && isPausedProject(x);
  };

  // Each opening starts on the screen's project (or the last one asked); an unsent draft stays.
  useEffect(() => {
    if (!abierta) return;
    setDestino(proyectoInicial(proyectos.map((p) => p.slug), proyectoDeRuta(location.pathname, location.search), leerUltimo()));
    setActiva(0);
    setFallo(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierta]);

  // PLA-I123: opened in a mode (abrirPaleta), it keeps the words already there. The mode it had comes back on closing,
  // unless he wrote or chose a mode meanwhile: a draft for «Hacerlo ya» does not become a question by itself.
  const modoAntes = useRef<AskMode | null>(null);
  useEffect(() => {
    const abre = (e: Event) => {
      const pedido = (e as CustomEvent<AskMode | null>).detail;
      if (!pedido) return;
      modoAntes.current = modo;
      setModo(pedido);
    };
    window.addEventListener(ABRIR, abre);
    return () => window.removeEventListener(ABRIR, abre);
  }, [modo]);
  useEffect(() => {
    if (abierta || !modoAntes.current) return;
    setModo(modoAntes.current);
    modoAntes.current = null;
  }, [abierta]);

  // PLA-I123: the floating button marks a draft left here.
  const borrador = hayBorrador(texto, fotos.length);
  useEffect(() => onBorrador?.(borrador), [borrador, onBorrador]);

  // The field grows with the words, as Inicio's did.
  useLayoutEffect(() => {
    const el = campo.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_CAMPO_PX)}px`;
  }, [texto, abierta]);

  const filas = filasDe(texto, proyectos, pantallas, destino);
  const i = Math.min(activa, Math.max(filas.length - 1, 0));
  const nombre = (slug: string) => proyectos.find((p) => p.slug === slug)?.title ?? slug;
  const linea = MODES.find((m) => m.id === modo)?.line ?? "";

  function anadirFotos(nuevas: File[]) {
    if (!nuevas.length || enviando) return;
    const r = pickImages(nuevas, fotos);
    setFallo(r.error);
    setFotos(r.files);
  }

  /** The pictures go once the request has its key. The request is in by then, so a picture that fails is said, not retried. */
  async function subirFotos(slug: string, r: AskResult): Promise<string> {
    if (modo === "pregunta" || !fotos.length || !r.key) return "";
    try {
      const up = await uploadPedidoImages(slug, r.key, fotos);
      if (!up.error) return "";
      const m = up.error.detail.message;
      return p.picturesLost(fotos.length, typeof m === "string" ? m : p.tryFromRequest);
    } catch {
      return p.picturesLost(fotos.length, p.tryFromRequest);
    }
  }

  async function enviar(slug: string) {
    const dicho = texto.trim();
    if (!dicho || enviando || parada) return;
    setEnviando(true);
    setFallo(null);
    // PLA-I92-9: a paused project is resumed first; if that fails nothing is sent and the words stay.
    if (resumesOnSend(enPausa(slug), modo)) {
      try {
        await api.setProjectPaused(slug, false);
      } catch {
        setFallo(pw.resumeFailed(nombre(slug)));
        setEnviando(false);
        return;
      }
    }
    try {
      const r = await api.askProject(slug, { text: dicho, mode: modo });
      const perdidas = await subirFotos(slug, r);
      const linea = modo === "pregunta" ? p.askedPo(nombre(slug)) : askedLine({ ...r, mode: r.mode ?? modo }, nombre(slug));
      // PLA-67: a question's toast opens that question, where its answer arrives.
      toast(linea + perdidas, modo === "pregunta" ? { action: { label: p.seeAnswer, onClick: () => void navigate(pedidoHref(slug, r.consulta)) } } : undefined);
      guardarUltimo(slug);
      setTexto("");
      setFotos([]);
      modoAntes.current = null;
      setModo("forma");
      onAbierta(false);
      void queryClient.invalidateQueries({ queryKey: ["project", slug] });
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
      void queryClient.invalidateQueries({ queryKey: ["company"] });
      void queryClient.invalidateQueries({ queryKey: ["consultas", slug] });
    } catch {
      // It stays open with the words, so nothing typed is lost.
      setFallo(w.fallo);
    } finally {
      setEnviando(false);
    }
  }

  function activar(f: Fila | undefined) {
    if (!f) return;
    if (f.kind === "pedir") return void enviar(f.slug);
    if (f.kind === "destino") {
      setDestino(f.slug);
      setTexto("");
      setActiva(0);
      campo.current?.focus();
      return;
    }
    // The words found a place to go: they were a search, not a draft.
    setTexto("");
    onAbierta(false);
    navigate(f.to);
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Tab" && e.shiftKey) {
      e.preventDefault();
      modoAntes.current = null;
      setModo((m) => nextMode(m));
      return;
    }
    // Arrows choose a row while the words are one line; inside a longer text they move the caret.
    if (!texto.includes("\n")) {
      const j = mover(i, filas.length, e.key);
      if (j !== null) {
        e.preventDefault();
        setActiva(j);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      activar(filas[i]);
    }
  }

  const filaId = (n: number) => `${listaId}-${n}`;
  // The chosen row stays in view as the arrows move it (instantly: the key must feel immediate).
  useEffect(() => {
    if (abierta) document.getElementById(filaId(i))?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, abierta]);
  const enArroba = texto.startsWith("@");

  return (
    <Dialog open={abierta} onOpenChange={(v) => !enviando && onAbierta(v)}>
      <DialogPortal>
        <DialogOverlay className="bi-pal-velo data-open:animate-none data-closed:animate-none max-sm:data-open:animate-in max-sm:data-open:fade-in-0 max-sm:data-closed:animate-out max-sm:data-closed:fade-out-0 max-sm:duration-200" />
        <DialogPrimitive.Content
          data-paleta
          onDragOver={(e) => {
            if (modo !== "pregunta" && Array.from(e.dataTransfer?.types ?? []).includes("Files")) e.preventDefault();
          }}
          onDrop={(e) => {
            const soltadas = Array.from(e.dataTransfer?.files ?? []);
            if (!soltadas.length) return;
            e.preventDefault();
            if (modo !== "pregunta") anadirFotos(soltadas);
          }}
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            campo.current?.focus();
          }}
          className={cn(
            // The night look (boards Paleta, PaletaNada): a floating sheet, 640px, radius 28. Styles: barra-inicio.css.
            "bi-pal outline-none",
            // A phone: a sheet on the bottom edge, full width, clear of the home indicator.
            "max-sm:data-open:animate-in max-sm:data-open:slide-in-from-bottom max-sm:data-open:duration-300 max-sm:data-closed:animate-out max-sm:data-closed:slide-out-to-bottom max-sm:data-closed:duration-200 max-sm:ease-[cubic-bezier(0.32,0.72,0,1)]",
            "motion-reduce:max-sm:data-open:slide-in-from-bottom-0 motion-reduce:max-sm:data-closed:slide-out-to-bottom-0 motion-reduce:max-sm:data-open:fade-in-0 motion-reduce:max-sm:data-closed:fade-out-0",
          )}
        >
          <DialogPrimitive.Title className="sr-only">{w.titulo}</DialogPrimitive.Title>

          <div className="pl-cabeza">
            <span className="pl-ico azul pl-ico-campo">
              <Ico name="pedir" size={18} />
            </span>
            {/* Where the words go. A press (or typing @) lists the projects in the rows. */}
            {destino && !enArroba ? (
              <button
                type="button"
                className="pl-chip"
                aria-label={w.cambiarProyecto(nombre(destino))}
                onClick={() => {
                  setTexto("@");
                  setActiva(0);
                  campo.current?.focus();
                }}
                data-control="paleta-proyecto"
              >
                <ProjectMark slug={destino} className="size-5 shrink-0" />
                <span className="truncate">{pw.option(nombre(destino), enPausa(destino))}</span>
              </button>
            ) : null}
            <textarea
              ref={campo}
              rows={1}
              value={texto}
              maxLength={ASK_MAX}
              onChange={(e) => {
                modoAntes.current = null;
                setTexto(e.target.value);
                setActiva(0);
                setFallo(null);
              }}
              onPaste={(e) => {
                const pegadas = pastedFiles(e.clipboardData);
                if (!pegadas.length || modo === "pregunta") return;
                e.preventDefault();
                anadirFotos(pegadas);
              }}
              onKeyDown={onKey}
              placeholder={enArroba ? w.placeholderDestino : pedirPlaceholder(modo)}
              aria-label={w.campo}
              role="combobox"
              aria-expanded={filas.length > 0}
              aria-controls={listaId}
              aria-activedescendant={filas.length ? filaId(i) : undefined}
              aria-autocomplete="list"
              enterKeyHint={filas[i]?.kind === "pedir" ? "send" : "go"}
              className="pl-campo"
              data-campo="paleta"
            />
            {!enArroba && modo !== "pregunta" ? (
              <button type="button" className="pl-foto" aria-label={pedirPicture()} title={pedirPicture()} disabled={enviando} onClick={() => elegir.current?.click()} data-control="paleta-imagen">
                <Ico name="imagen" size={18} />
              </button>
            ) : null}
            <input
              ref={elegir}
              type="file"
              accept={IMAGE_TYPES.join(",")}
              multiple
              hidden
              onChange={(e) => {
                anadirFotos(Array.from(e.target.files ?? []));
                e.target.value = "";
                campo.current?.focus();
              }}
              data-control="paleta-imagen-input"
            />
            <kbd className="bi-kbd max-sm:hidden" aria-hidden>
              Esc
            </kbd>
          </div>

          {fotos.length ? (
            <div className="pl-fotos-fila">
              <Fotos fotos={fotos} onQuitar={(f) => setFotos((v) => v.filter((x) => x !== f))} apagadas={modo === "pregunta"} />
              {modo === "pregunta" ? <span className="pl-linea">{p.noPictures}</span> : null}
            </div>
          ) : null}

          {/* How: the three modes, as La corriente's bar has them. Shift+Tab steps through them from the field. */}
          {!enArroba ? (
            <div className="pl-modos">
              <span role="group" aria-label={w.como} className="bi-seg">
                {MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={modo === m.id}
                    data-mode={m.id}
                    onClick={() => {
                      modoAntes.current = null;
                      setModo(m.id);
                      campo.current?.focus();
                    }}
                    className="bi-seg-b"
                  >
                    {m.name}
                  </button>
                ))}
              </span>
              <span className="pl-linea">{linea}</span>
              {texto.length > ASK_MAX * 0.9 ? (
                <span aria-live="polite" className="pl-linea tabular-nums">
                  {texto.length} / {ASK_MAX}
                </span>
              ) : null}
            </div>
          ) : null}

          {/* One listbox; each section (projects, pages) is a group under its own title. Pedir heads it, untitled. */}
          <div id={listaId} role="listbox" aria-label={w.titulo} className="pl-lista">
            {filas.length === 0 ? (
              <p className="pl-nada">{w.nada}</p>
            ) : (
              agrupar(filas).map((g) => {
                const tituloId = g.seccion ? `${listaId}-${g.seccion}` : undefined;
                return (
                  <div key={`${g.seccion ?? "pedir"}-${g.filas[0]!.n}`} role="group" aria-labelledby={tituloId} className="pl-grupo" data-seccion-paleta={g.seccion ?? "pedir"}>
                    {g.seccion ? (
                      <p id={tituloId} className="pl-kicker">
                        {g.seccion === "paginas" ? w.paginas : w.proyectos}
                      </p>
                    ) : null}
                    {g.filas.map(({ fila: f, n }) => (
                      <div
                        key={`${f.kind}-${"slug" in f ? f.slug : f.to}`}
                        id={filaId(n)}
                        role="option"
                        aria-selected={n === i}
                        aria-disabled={f.kind === "pedir" && (!f.listo || enviando || parada) ? true : undefined}
                        onMouseMove={() => n !== i && setActiva(n)}
                        onClick={() => activar(f)}
                        className="pl-fila"
                        data-fila={f.kind}
                      >
                        <FilaVista f={f} modo={modo} texto={texto} enviando={enviando} nombre={nombre} elegida={n === i} enPausa={enPausa} parada={parada} />
                      </div>
                    ))}
                  </div>
                );
              })
            )}
          </div>

          {/* A send that failed (board PaletaNada): the words stay in the field, and Enter sends them again. */}
          {fallo ? (
            <p role="alert" className="pl-fallo" data-paleta-fallo>
              <Ico name="warn" size={16} />
              <span>{fallo}</span>
            </p>
          ) : null}

          {/* PLA-I123-1: what was asked before, and each answer, for the project chosen above. */}
          <Link to={pedidoHref(destino)} className="pl-pasado" onClick={() => onAbierta(false)} data-control="paleta-lo-pedido">
            <Ico name="historial" size={16} />
            {pedirPast()}
          </Link>

          {/* The keys, on a computer only. */}
          <p className="pl-teclas" aria-hidden>
            <span>{w.teclas.enter}</span>
            <span>{w.teclas.flechas}</span>
            {!enArroba ? <span>{w.teclas.modo}</span> : null}
            <span>{w.teclas.arroba}</span>
            <span>{w.teclas.esc}</span>
          </p>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
