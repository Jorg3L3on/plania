// La máquina, beside Proyectos' headline, drawn as a small city at night (canvas «La máquina: rediseño en Proyectos», A,
// approved 2026-12-23): a tower for the live ports, one for the databases and one for the working copies, with a window
// per thing. A window is amber when nobody owns the thing or it is stale, green for a live port, quiet when it is in use;
// what has nothing stays dark. Hovering one says its name; pressing it opens its card (la-maquina-ficha.tsx). «Ver la
// máquina» opens the machine's page. What each tower shows is lib/ciudad.ts. Styles: todos.css (tds-maq).
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { motionTokens } from "@/components/arc/lib/motion-tokens";
import { CnIcon } from "@/components/corriente/cn-icons";
import { api } from "@/lib/api";
import { avisosMaquina } from "@/lib/avisos-maquina";
import { CABEN, ciudadDe, vecina, type Torre, type Ventana } from "@/lib/ciudad";
import { HOME_PARTS } from "@/lib/home-pieces-words";
import { words } from "@/lib/i18n";
import { nameOf } from "@/lib/machine";
import { ago } from "@/lib/time";
import type { Machine } from "@/lib/types";
import { Cifra } from "./cifra";
import { MaquinaFicha, queEs } from "./la-maquina-ficha";

/** Text that crossfades when `clave` changes; still on first paint. Reduced motion: no blur. */
function Cambia({ clave, children }: { clave: string; children: ReactNode }) {
  const reducido = useReducedMotion() ?? false;
  return (
    <AnimatePresence initial={false} mode="popLayout">
      <motion.span
        key={clave}
        className="block"
        initial={{ opacity: 0, filter: reducido ? "none" : `blur(${motionTokens.blur.subtle}px)` }}
        animate={{ opacity: 1, filter: "blur(0px)", transitionEnd: { filter: "none" } }}
        exit={{ opacity: 0, transition: { duration: motionTokens.duration.exit, ease: [...motionTokens.ease.standard] } }}
        transition={{ duration: motionTokens.duration.standard, ease: [...motionTokens.ease.enter] }}
      >
        {children}
      </motion.span>
    </AnimatePresence>
  );
}

const Apagadas = ({ n }: { n: number }) => Array.from({ length: n }, (_, i) => <i key={i} className="tds-off-v" aria-hidden />);

/** The towers with every light off: while the machine is read, and when it could not be. */
const A_OSCURAS: Torre[] = (["puertos", "bases", "copias"] as const).map((id) => ({ id, total: 0, apagadas: CABEN[id], ventanas: [], mas: 0 }));

type Manos = {
  abierta: string | null;
  /** The one window Tab stops at; the arrows move between the rest. */
  parada: string | null;
  nowMs: number;
  abrir: (id: string) => void;
  leer: (id: string | null) => void;
  parar: (id: string) => void;
  boton: (id: string, el: HTMLButtonElement | null) => void;
};

const VentanaBoton = ({ v, manos }: { v: Ventana; manos: Manos }) => (
  <button
    ref={(el) => manos.boton(v.id, el)}
    type="button"
    className={`tds-v ${v.luz}`}
    aria-label={`${nameOf(v.item).name}. ${queEs(v.item, manos.nowMs)}`}
    aria-haspopup="dialog"
    aria-expanded={manos.abierta === v.id}
    tabIndex={manos.parada === v.id ? 0 : -1}
    onClick={() => manos.abrir(v.id)}
    // A finger leaves no hover behind, and a focus the mouse gave says nothing either.
    onPointerEnter={(e) => e.pointerType === "mouse" && manos.leer(v.id)}
    onPointerLeave={() => manos.leer(null)}
    onFocus={(e) => {
      manos.parar(v.id);
      if (e.currentTarget.matches(":focus-visible")) manos.leer(v.id);
    }}
    onBlur={() => manos.leer(null)}
    data-ventana={v.id}
  />
);

const TorreDibujo = ({ t, manos }: { t: Torre; manos?: Manos }) => {
  const w = words(HOME_PARTS);
  return (
    <div className={`tds-torre ${t.id}${t.total ? "" : " vacia"}`} data-torre={t.id} data-total={t.total}>
      <Apagadas n={t.apagadas} />
      {manos && t.ventanas.map((v) => <VentanaBoton key={v.id} v={v} manos={manos} />)}
      {t.mas > 0 && (
        <Link to="/machine" className="tds-v mas" aria-label={w.more(t.mas)}>
          +{t.mas}
        </Link>
      )}
    </div>
  );
};

/** The city drawn. No machine yet, or no answer: its towers are dark, so it never says «0 bases» before it knows. */
export function MaquinaFranja({ machine, nowMs, failed = false }: { machine: Machine | undefined; nowMs: number; failed?: boolean }) {
  const w = words(HOME_PARTS);
  const [caja, setCaja] = useState<HTMLElement | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [leida, setLeida] = useState<string | null>(null);
  const [ultima, setUltima] = useState<string | null>(null);
  const botones = useRef(new Map<string, HTMLButtonElement>());
  const revisar = useRef<HTMLButtonElement>(null);
  const lugar = useRef(0);

  const { torres, sueltas } = machine ? ciudadDe(machine.items) : { torres: A_OSCURAS, sueltas: [] };
  const dibujadas = torres.flatMap((t) => t.ventanas);
  const actual = sueltas.find((v) => v.id === abierta) ?? dibujadas.find((v) => v.id === abierta) ?? null;
  const en = actual ? sueltas.indexOf(actual) : -1;
  if (en >= 0) lugar.current = en;
  // The open one left the machine (he ran its command): the card goes on to the next that needs a look, or closes.
  const seFue = !!abierta && !actual;
  const siguiente = sueltas[Math.min(lugar.current, sueltas.length - 1)]?.id ?? null;
  useEffect(() => {
    if (seFue) setAbierta(siguiente);
  }, [seFue, siguiente]);

  const cerrar = () => {
    const boton = (abierta && botones.current.get(abierta)) || revisar.current;
    setAbierta(null);
    boton?.focus({ preventScroll: true });
  };
  const manos: Manos = {
    abierta,
    parada: dibujadas.some((v) => v.id === ultima) ? ultima : (dibujadas[0]?.id ?? null),
    nowMs,
    abrir: (id) => setAbierta((was) => (was === id ? null : id)),
    leer: setLeida,
    parar: setUltima,
    boton: (id, el) => {
      if (el) botones.current.set(id, el);
      else botones.current.delete(id);
    },
  };
  const teclas = (e: KeyboardEvent) => {
    const i = dibujadas.findIndex((v) => botones.current.get(v.id) === e.target);
    if (i < 0) return;
    const n = dibujadas.length;
    const a = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1 + n, ArrowUp: i - 1 + n, Home: 0, End: n - 1 }[e.key];
    if (a === undefined) return;
    e.preventDefault();
    botones.current.get(dibujadas[a % n]!.id)?.focus();
  };

  const avisos = machine ? avisosMaquina(machine) : null;
  const hallazgos = avisos?.hallazgos ?? 0;
  const seen = machine?.items.reduce((m, it) => (it.last_seen_at && it.last_seen_at > m ? it.last_seen_at : m), "");
  const nombre = leida ? dibujadas.find((v) => v.id === leida) : null;
  const obsoletas = sueltas.filter((v) => v.item.state === "stale").length;
  const pendiente = !obsoletas ? w.orphan(sueltas.length) : obsoletas === sueltas.length ? w.stale(obsoletas) : w.toReview(sueltas.length);
  // One sentence instead of the counts: nothing to count, or not known.
  const linea = !machine ? (failed ? w.failed : w.reading) : torres.every((t) => !t.total) ? w.nothing : null;
  const cuenta = (t: Torre) => (
    <span key={t.id} className={`tds-cuenta ${t.id}${t.ventanas.some((v) => v.luz === "viva") ? " viva" : ""}`}>
      <Cifra value={w.towers[t.id](t.total)} />
    </span>
  );

  return (
    <>
      <section
        ref={setCaja}
        aria-labelledby="la-mac-titulo"
        aria-busy={!machine && !failed}
        className={`tds-maq${torres.length > 3 ? " cuatro" : ""}`}
        // The card takes a press here as its own (corriente/ancla.tsx), so the empty part of the city closes it by hand.
        onPointerDown={(e) => actual && !(e.target as Element).closest("button, a") && cerrar()}
        data-maquina
      >
        <div className="tds-maq-h">
          <h2 id="la-mac-titulo">{w.machine}</h2>
          {seen && <span>{w.seen(ago(seen, nowMs))}</span>}
          {(machine || failed) && (
            <Link to="/machine" className="in-enlace" title={hallazgos ? avisos?.primero?.detail : undefined} data-control="ver-maquina">
              {hallazgos ? w.seeMachineFindings(hallazgos) : w.seeMachine}
              <CnIcon name="next" size={14} />
            </Link>
          )}
        </div>
        <div className="tds-ciudad" role={dibujadas.length ? "toolbar" : undefined} aria-label={dibujadas.length ? w.windows : undefined} onKeyDown={teclas}>
          {torres.map((t) => (
            <TorreDibujo key={t.id} t={t} manos={manos} />
          ))}
        </div>
        {linea ? (
          <p className={`tds-maq-l${failed ? " mal" : ""}`} role={failed ? "alert" : undefined}>
            {linea}
          </p>
        ) : (
          <div className="tds-maq-l">
            {torres.map((t) =>
              t.id !== "bases" ? (
                cuenta(t)
              ) : (
                <span key="bases" className="tds-cuenta-c">
                  {/* Under the pointer or the focus: the window's name, in the place of the count. */}
                  {nombre && <span className="tds-maq-n">{nameOf(nombre.item).name}</span>}
                  <span className={nombre ? "tds-callada" : undefined}>
                    {cuenta(t)}
                    {sueltas.length > 0 ? (
                      <button ref={revisar} type="button" className="tds-revisar" aria-haspopup="dialog" onClick={() => setAbierta(sueltas[0]!.id)} data-control="revisar-maquina">
                        <span>
                          <Cambia clave={pendiente}>{pendiente}</Cambia>
                          <CnIcon name="next" size={13} />
                        </span>
                      </button>
                    ) : (
                      !hallazgos && (
                        <span className="tds-orden">
                          <CnIcon name="check" size={13} />
                          {w.inOrder}
                        </span>
                      )
                    )}
                  </span>
                </span>
              ),
            )}
          </div>
        )}
      </section>
      {actual && caja && (
        <MaquinaFicha
          it={actual.item}
          lugar={en >= 0 ? { n: en + 1, total: sueltas.length } : null}
          nowMs={nowMs}
          anchor={caja}
          onMove={(n) => setAbierta(vecina(sueltas, actual.id, n))}
          onClose={cerrar}
        />
      )}
    </>
  );
}

export function LaMaquina({ nowMs }: { nowMs: number }) {
  const machine = useQuery({ queryKey: ["machine"], queryFn: api.machine, staleTime: 15_000 });
  return <MaquinaFranja machine={machine.data} nowMs={nowMs} failed={machine.isError && !machine.data} />;
}
