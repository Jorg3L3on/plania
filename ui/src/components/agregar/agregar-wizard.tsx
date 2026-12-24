import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Wizard, WizardTitulo, type WizardAccion } from "@/components/wizard";
import { api } from "@/lib/api";
import { HOJAS_WORDS } from "@/lib/hojas-words";
import { words } from "@/lib/i18n";
import { creadoTitulo } from "@/lib/listo";
import { PASOS_AGREGAR, agregarWords, nuevoProyectoSinTexto, pasosAgregar } from "@/lib/nuevo-proyecto";
import { AvisoGithub, AvisoRechazo, CampoCodigo, CampoNombre, CampoUbicacion } from "./campos";
import { ProyectoAgregado } from "./proyecto-agregado";
import { useAgregarProyecto } from "./use-agregar-proyecto";

/**
 * «Agregar un proyecto» (?hoja=nuevo, and the old ?nuevo), in the same step-by-step dialog as the first-delivery guide
 * (components/wizard.tsx) and with the same fields: 1, where its code is; 2, its name and goal, and what adding it does;
 * 3, the project with its team and what stops it, if anything. Step 3 comes only once the server made it, and there is
 * no way back from it. Each opening starts clean: an abandoned draft is not resumed silently.
 */
export function AgregarWizard({ open, onClose, onOpen }: { open: boolean; onClose: () => void; onOpen: (slug: string) => void }) {
  const a = useAgregarProyecto();
  const h = words(HOJAS_WORDS);
  const ag = agregarWords();
  const [paso, setPaso] = useState(0);
  const principal = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    setPaso(0);
    a.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const hecho = a.make.data;
  const actual = hecho ? PASOS_AGREGAR.length - 1 : paso;
  const id = PASOS_AGREGAR[actual]!;
  const busy = a.make.isPending;
  // The same read ProyectoAgregado shows (one cache key), here for the title: «está listo» only when nothing stops a run.
  const listo = useQuery({ queryKey: ["readiness", hecho?.slug], queryFn: () => api.readiness(hecho!.slug), enabled: !!hecho });
  // Going on to the name leaves an old refusal behind: it was about what was typed before.
  const ir = (i: number) => {
    if (i > paso) a.make.reset();
    setPaso(i);
  };

  const primary: WizardAccion =
    id === "codigo"
      ? { label: ag.continuar, form: "agregar-codigo", disabled: !a.code, control: "agregar-continuar" }
      : id === "nombre"
        ? { label: a.busy ?? (a.sinRama ? ag.crearRama : h.create), form: "agregar-nombre", disabled: busy || !a.puedeEnviar, control: a.sinRama ? "crear-rama-y-agregar" : "crear-proyecto", pending: busy }
        : { label: h.openProject, onClick: () => onOpen(hecho!.slug), control: "abrir-proyecto" };

  return (
    <Wizard
      nombre="agregar"
      open={open}
      onOpenChange={(v) => !v && onClose()}
      titulo={h.newProject}
      intro={ag.intro}
      pasos={pasosAgregar({ codigo: !!a.code, agregado: !!hecho }).map((p) => ({ ...p, etiqueta: ag.etiquetas[p.id] }))}
      actual={actual}
      onIr={ir}
      busy={busy}
      sinAtras={id !== "nombre"}
      primary={primary}
      secondary={id === "listo" ? { label: h.close, onClick: onClose, control: "agregar-cerrar" } : null}
      principal={principal}
      // NEWPROJ-8: a press outside closes it only while nothing is typed, so a stray click never throws text away. Once the
      // project is added there is nothing left to lose.
      fondoCierra={!!hecho || nuevoProyectoSinTexto([a.name, a.goal, a.carpeta, a.repo, a.ssh])}
    >
      {id === "codigo" ? (
        <>
          <WizardTitulo titulo={h.whereCode} texto={ag.codigoTexto} />
          <form
            id="agregar-codigo"
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (a.code) ir(1);
            }}
          >
            <div className="grid gap-2">
              <CampoCodigo a={a} />
            </div>
            <CampoUbicacion a={a} rotulo />
            <AvisoGithub a={a} />
          </form>
        </>
      ) : id === "nombre" ? (
        <>
          <WizardTitulo titulo={ag.nombreTitulo} texto={a.pideMeta ? ag.nombreTextoMeta : ag.nombreTexto} />
          <form
            id="agregar-nombre"
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              a.send(a.sinRama);
            }}
          >
            <CampoNombre a={a} foco />
            <AvisoRechazo a={a} />
            <section className="rounded-xl border bg-muted/20" aria-labelledby="agregar-que-pasa">
              <h3 id="agregar-que-pasa" className="border-b px-4 py-2.5 text-sm font-semibold">
                {ag.alAgregarlo}
              </h3>
              <dl className="grid gap-x-6 gap-y-3 px-4 py-3 sm:grid-cols-3">
                {(
                  [
                    [h.key, h.keyRow],
                    [h.po, h.poRow],
                    [h.paused, h.pausedRow],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k} className="grid content-start gap-0.5">
                    <dt className="text-sm font-medium">{k}</dt>
                    <dd className="text-xs text-pretty text-muted-foreground">{v}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </form>
        </>
      ) : (
        <>
          <WizardTitulo titulo={creadoTitulo(a.name.trim(), listo.data ?? null)} texto={ag.listoTexto} />
          <ProyectoAgregado slug={hecho!.slug} title={a.name.trim()} activo={false} clave={hecho!.key_prefix} />
        </>
      )}
    </Wizard>
  );
}
