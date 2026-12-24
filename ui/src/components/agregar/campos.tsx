import { Loader2Icon } from "lucide-react";
import { CopyCommand } from "@/components/copy-command";
import { Aviso } from "@/components/home/aviso";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { githubAvisoWords } from "@/lib/github-aviso";
import { HOJAS_WORDS } from "@/lib/hojas-words";
import { words } from "@/lib/i18n";
import { META_MAX, NOMBRE_MAX, agregarError, agregarWords, codigoOpciones } from "@/lib/nuevo-proyecto";
import { primeraEntregaWords } from "@/lib/primera-entrega";
import { cn } from "@/lib/utils";
import type { useAgregarProyecto } from "./use-agregar-proyecto";

// «Agregar un proyecto», its fields: where the code is, where to find it, its name and goal, and what GitHub or the
// server has to say. The two wizards that add a project draw these same ones: the first-delivery guide holds them in
// one step (components/home/guia-wizard.tsx) and «Agregar un proyecto» in two (agregar-wizard.tsx).
type Formulario = { a: ReturnType<typeof useAgregarProyecto> };

/** Where the code is: Local, Nube, SSH or Sin código, and what the chosen one does. */
export function CampoCodigo({ a }: Formulario) {
  const w = primeraEntregaWords().asistente;
  const opcion = codigoOpciones().find((o) => o.key === a.codigo);
  return (
    <>
      {/* A radio group the keyboard way: one Tab stop (the chosen option, else the first), arrows move and choose. */}
      <div
        className="grid grid-cols-2 gap-2 sm:grid-cols-4"
        role="radiogroup"
        aria-label={words(HOJAS_WORDS).whereCodeLabel}
        onKeyDown={(e) => {
          const paso = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
          if (!paso) return;
          e.preventDefault();
          const ops = codigoOpciones();
          // From the option in focus: with nothing chosen yet, → from the first moves to the second.
          const enFoco = (document.activeElement as HTMLElement | null)?.dataset.codigoOpcion;
          const i = ops.findIndex((o) => o.key === (enFoco ?? a.codigo));
          const sig = ops[(i + paso + ops.length) % ops.length]!;
          a.elegir(sig.key);
          e.currentTarget.querySelector<HTMLButtonElement>(`[data-codigo-opcion="${sig.key}"]`)?.focus();
        }}
      >
        {codigoOpciones().map((o, i) => (
          <button
            key={o.key}
            type="button"
            role="radio"
            aria-checked={a.codigo === o.key}
            tabIndex={a.codigo ? (a.codigo === o.key ? 0 : -1) : i === 0 ? 0 : -1}
            onClick={() => a.elegir(o.key)}
            data-codigo-opcion={o.key}
            className={cn(
              // Focus is a wider, offset ring in the focus colour, so a focused option never reads as the chosen one (a 1px ring).
              "grid min-h-14 content-center gap-0.5 rounded-lg border px-3 py-2 text-center outline-none transition-[color,background-color,border-color,box-shadow,scale,translate] duration-150 ease-out focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-popover active:scale-[0.97] motion-reduce:transition-none",
              a.codigo === o.key ? "border-foreground/70 bg-foreground/10 text-foreground ring-1 ring-foreground/40" : a.codigo ? "text-muted-foreground [@media(hover:hover)_and_(pointer:fine)]:hover:border-foreground/30 [@media(hover:hover)_and_(pointer:fine)]:hover:text-foreground" : "text-foreground [@media(hover:hover)_and_(pointer:fine)]:hover:border-foreground/30 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-foreground/5",
            )}
          >
            <span className="text-sm font-semibold">{o.label}</span>
            <span className={cn("text-xs", a.codigo === o.key ? "text-foreground/75" : "text-muted-foreground")}>{w.opcionCorta[o.key]}</span>
          </button>
        ))}
      </div>
      {/* Keyed by the option, so the hint fades in again when the choice changes. */}
      {opcion ? (
        <p key={opcion.key} className="text-xs text-pretty text-muted-foreground gw-aparece">
          {opcion.hint}
        </p>
      ) : null}
    </>
  );
}

/** Where to find it: the folder, the repository or the SSH address. Nothing before a choice, nor with no code. */
export function CampoUbicacion({ a, rotulo = false }: Formulario & { /** The label shows; off where a title above already says it. */ rotulo?: boolean }) {
  const h = words(HOJAS_WORDS);
  const ag = agregarWords();
  const etiqueta = rotulo ? undefined : "sr-only";
  if (a.codigo === "carpeta")
    return (
      <div key="carpeta" className="grid gap-2 gw-aparece">
        <Label htmlFor="agregar-carpeta" className={etiqueta}>
          {h.folder}
        </Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input id="agregar-carpeta" className="font-mono" value={a.carpeta} onChange={(e) => a.typeCarpeta(e.target.value)} placeholder={h.folderPlaceholder} autoComplete="off" spellCheck={false} data-campo="carpeta" />
          <Button type="button" variant="outline" disabled={a.ventana.isPending} onClick={() => a.ventana.mutate()} data-control="elegir-carpeta">
            {a.ventana.isPending ? ag.eligiendo : ag.elegir}
          </Button>
        </div>
        {a.sinVentana ? <p className="text-xs text-muted-foreground">{ag.sinVentana}</p> : null}
      </div>
    );
  if (a.codigo === "github")
    return (
      <div key="github" className="grid gap-2 gw-aparece">
        <Label htmlFor="agregar-repo" className={etiqueta}>
          {h.githubRepo}
        </Label>
        <Input id="agregar-repo" className="font-mono" value={a.repo} onChange={(e) => a.typeRepo(e.target.value)} placeholder={ag.nubePlaceholder} autoComplete="off" spellCheck={false} data-campo="repo" />
        {a.repo.trim() && !a.code ? <p className="text-xs text-muted-foreground">{ag.repoMal}</p> : null}
      </div>
    );
  if (a.codigo === "ssh")
    return (
      <div key="ssh" className="grid gap-2 gw-aparece">
        <Label htmlFor="agregar-ssh" className={etiqueta}>
          {ag.sshLabel}
        </Label>
        <Input id="agregar-ssh" className="font-mono" value={a.ssh} onChange={(e) => a.typeSsh(e.target.value)} placeholder={ag.sshPlaceholder} autoComplete="off" spellCheck={false} data-campo="ssh" />
        {a.ssh.trim() && !a.code ? <p className="text-xs text-muted-foreground">{ag.sshMal}</p> : null}
      </div>
    );
  return null;
}

/** Its name, which follows the folder or the repository until the owner types one, and its goal. foco: the wizard's step
 * starts on the name (components/wizard.tsx). */
export function CampoNombre({ a, foco }: Formulario & { foco?: boolean }) {
  const h = words(HOJAS_WORDS);
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_2fr] gw-aparece">
      <div className="grid gap-2">
        <Label htmlFor="agregar-nombre">{h.name}</Label>
        <Input id="agregar-nombre" value={a.name} maxLength={NOMBRE_MAX} onChange={(e) => a.typeName(e.target.value)} placeholder={h.namePlaceholder} data-campo="nombre" data-foco={foco || undefined} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="agregar-meta">{a.pideMeta ? h.goal : agregarWords().metaOpcional}</Label>
        <Input id="agregar-meta" value={a.goal} maxLength={META_MAX} onChange={(e) => a.setGoal(e.target.value)} placeholder={h.goalPlaceholder} data-campo="meta" />
      </div>
    </div>
  );
}

/** F2, only for Nube: whether gh can write to GitHub, and the fix. */
export function AvisoGithub({ a }: Formulario) {
  const gw = githubAvisoWords();
  if (a.usaGithub && a.github.isPending)
    return (
      <p className="flex items-center gap-2 text-xs text-muted-foreground gw-aparece" role="status">
        <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
        {gw.revisando}
      </p>
    );
  if (!a.aviso) return null;
  return (
    <Aviso tono="owner" titulo={`${gw.titulo} ${a.aviso.por}.`} accion={a.aviso.comando ? <CopyCommand command={a.aviso.comando} /> : undefined} className="gw-aparece" data-github-aviso>
      <p>{a.aviso.arregla}</p>
      <p>{gw.puedes}</p>
    </Aviso>
  );
}

/** Why the server did not add it. A missing working branch is an offer (the foot's button makes it), not a failure. */
export function AvisoRechazo({ a }: Formulario) {
  if (!a.make.isError) return null;
  return <Aviso tono={a.sinRama ? "info" : "bad"} titulo={a.err ? agregarError(a.err.code, a.err.detail) : agregarError(null)} className="gw-aparece" data-refusal={a.err?.code ?? "red"} />;
}
