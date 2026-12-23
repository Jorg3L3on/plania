// ADR 0025: Metas, the one place for goals (/ceo?v=metas). Company goals with the project goals under them, then the
// project goals with no company goal, grouped by project; each with its level, its share done and Subir / Bajar.
// Closed goals hide behind one switch. Create and edit in the sheet below (MetaHoja); there is no delete.
// The order is the server's (src/mcp/goal-order.ts); the rules are in lib/metas.ts.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import type { Goal, GoalPriority, GoalStatus, GoalWrite } from "@/components/goals/model";
import { ApiError, api } from "@/lib/api";
import { dayText } from "@/lib/due";
import { porcentaje } from "@/lib/metas-linea";
import { NIVELES, iniciativasAbiertas, metasWords, puedeMover, vistaMetas } from "@/lib/metas";
import { Hoja } from "./hojas";
import { Btn, Label, Opt } from "./parts";

const cls = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

const Nivel = ({ g }: { g: Goal }) => {
  const w = metasWords();
  return (
    <span className="cor-meta-nivel" data-nivel={g.effective_priority}>
      {w.nivel[g.effective_priority]}
      {g.priority_from ? <span className="cor-meta-por"> · {w.porNivel(g.priority_from.title)}</span> : null}
    </span>
  );
};

const Avance = ({ g }: { g: Goal }) => {
  const w = metasWords();
  const { done, total } = g.progress;
  return (
    <span className="cor-meta-avance">
      {total > 0 ? (
        <>
          <b>{porcentaje(done, total)}%</b>
          <span>{w.tareas(done, total)}</span>
        </>
      ) : (
        <span>{w.sinTareas}</span>
      )}
      {total > 0 ? (
        <i aria-hidden className="cor-meta-barra">
          <i style={{ transform: `scaleX(${done / total})` }} />
        </i>
      ) : null}
    </span>
  );
};

type Mover = (g: Goal, parent: string | null, dir: "up" | "down") => void;

const Fila = ({ g, hermanas, parent, nombre, onEdit, onMove, moving, hija, sinTag }: { g: Goal; hermanas: Goal[]; parent: string | null; nombre: (slug: string) => string; onEdit: (g: Goal) => void; onMove: Mover; moving: boolean; hija?: boolean; sinTag?: boolean }) => {
  const w = metasWords();
  const cerrada = g.status !== "active";
  const detalle = [g.target_on && w.para(dayText(g.target_on)), g.initiatives.length > 0 && w.iniciativas(g.initiatives.length)].filter(Boolean).join(" · ");
  return (
    <li className={cls("cor-meta", hija && "hija", cerrada && "cerrada")} data-meta={g.id}>
      <div className="cor-meta-main">
        <span className="cor-meta-top">
          {g.project && hija && !sinTag ? <span className="cor-meta-proyecto">{nombre(g.project)}</span> : null}
          <Nivel g={g} />
          {cerrada ? <span className="cor-state">{w.estado[g.status]}</span> : null}
        </span>
        <span className="cor-meta-titulo">{g.title}</span>
        {g.why.trim() ? <span className="cor-meta-porque">{g.why}</span> : null}
        {detalle ? <span className="cor-cap">{detalle}</span> : null}
      </div>
      <Avance g={g} />
      <span className="cor-meta-acts">
        <button type="button" className="cor-meta-flecha" aria-label={w.subirDe(g.title)} title={w.subir} disabled={moving || !puedeMover(hermanas, g.id, "up")} onClick={() => onMove(g, parent, "up")} data-control="meta-subir">
          ↑
        </button>
        <button type="button" className="cor-meta-flecha" aria-label={w.bajarDe(g.title)} title={w.bajar} disabled={moving || !puedeMover(hermanas, g.id, "down")} onClick={() => onMove(g, parent, "down")} data-control="meta-bajar">
          ↓
        </button>
        <Btn kind="quiet" small aria-label={w.editarDe(g.title)} onClick={() => onEdit(g)} data-control="meta-editar">
          {w.editar}
        </Btn>
      </span>
    </li>
  );
};

export const Metas = ({ projects, nueva, onNuevaDone }: { projects: { slug: string; title: string }[]; nueva?: boolean; onNuevaDone?: () => void }) => {
  const w = metasWords();
  const client = useQueryClient();
  const list = useQuery({ queryKey: ["goals"], queryFn: () => api.goals() });
  const [verCerradas, setVerCerradas] = useState(false);
  const [hoja, setHoja] = useState<{ goal: Goal | null } | null>(nueva ? { goal: null } : null);
  const nombres = new Map(projects.map((p) => [p.slug, p.title]));
  const nombre = (slug: string) => nombres.get(slug) ?? slug;
  const move = useMutation({
    mutationFn: ({ g, parent, dir }: { g: Goal; parent: string | null; dir: "up" | "down" }) => api.moveGoal(g.id, { parent_id: parent, direction: dir }),
    onError: () => toast.error(w.noMovio),
    onSettled: () => void client.invalidateQueries({ queryKey: ["goals"] }),
  });
  const onMove: Mover = (g, parent, dir) => move.mutate({ g, parent, dir });
  const cerrar = () => {
    setHoja(null);
    onNuevaDone?.();
  };

  if (list.isError)
    return (
      <div className="cor-empty">
        <p className="cor-text">{w.noCargo}</p>
        <Btn kind="secondary" onClick={() => void list.refetch()}>
          {w.reintentar}
        </Btn>
      </div>
    );
  if (!list.data) return <div className="cor-skel" style={{ margin: "22px 32px", flex: 1 }} role="status" aria-busy="true" aria-label={w.titulo} />;

  const goals = list.data.goals;
  const v = vistaMetas(goals, verCerradas);
  const empresa = goals.filter((g) => g.project === null);
  const filaProps = { nombre, onEdit: (g: Goal) => setHoja({ goal: g }), onMove, moving: move.isPending };

  return (
    <div className="cor-metas" data-metas>
      <header className="cor-metas-head">
        <div>
          <h1>{w.titulo}</h1>
          <p className="cor-cap">{w.lema}</p>
        </div>
        <span className="cor-acts">
          {v.cerradas > 0 ? (
            <Btn kind="quiet" small onClick={() => setVerCerradas((x) => !x)} aria-pressed={verCerradas} data-control="metas-cerradas">
              {verCerradas ? w.ocultarCerradas : w.verCerradas(v.cerradas)}
            </Btn>
          ) : null}
          <Btn kind="primary" onClick={() => setHoja({ goal: null })} data-control="metas-nueva">
            {w.nueva}
          </Btn>
        </span>
      </header>

      {v.empresa.length === 0 && v.sueltas.length === 0 ? <p className="cor-text cor-metas-vacio">{w.vacio}</p> : null}

      {v.empresa.length > 0 ? (
        <ol className="cor-metas-lista" aria-label={w.titulo}>
          {v.empresa.map(({ meta, hijas }) => (
            <li key={meta.id} className="cor-metas-grupo">
              <ol>
                <Fila g={meta} hermanas={v.empresa.map((x) => x.meta)} parent={null} {...filaProps} />
              </ol>
              {hijas.length > 0 ? (
                <ol className="cor-metas-hijas" aria-label={meta.title}>
                  {hijas.map((h) => (
                    <Fila key={h.id} g={h} hermanas={hijas} parent={meta.id} hija {...filaProps} />
                  ))}
                </ol>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}

      {v.sueltas.length > 0 ? (
        <section className="cor-metas-sueltas" aria-labelledby="metas-sueltas">
          <Label as="h2" id="metas-sueltas">
            {w.sinEmpresa}
          </Label>
          <p className="cor-cap">{w.sinEmpresaNota}</p>
          {v.sueltas.map((s) => (
            <div key={s.project} className="cor-metas-grupo">
              <h3 className="cor-metas-proyecto">{nombre(s.project)}</h3>
              <ol className="cor-metas-hijas">
                {s.metas.map((g) => (
                  <Fila key={g.id} g={g} hermanas={s.metas} parent={null} hija sinTag {...filaProps} />
                ))}
              </ol>
            </div>
          ))}
        </section>
      ) : null}

      {hoja ? <MetaHoja goal={hoja.goal} projects={projects} empresa={empresa} onClose={cerrar} /> : null}
    </div>
  );
};

/** Create or edit one goal. The project is chosen when it is created; a project goal picks its company goals
 * (`empresa`: every company goal; the closed ones show only when the goal already sits under them). */
export const MetaHoja = ({ goal, projects, empresa, onClose }: { goal: Goal | null; projects: { slug: string; title: string }[]; empresa: Goal[]; onClose: () => void }) => {
  const w = metasWords();
  const client = useQueryClient();
  const [title, setTitle] = useState(goal?.title ?? "");
  const [why, setWhy] = useState(goal?.why ?? "");
  const [project, setProject] = useState<string | null>(goal ? goal.project : null);
  const [parents, setParents] = useState<string[]>(goal?.parent_ids ?? []);
  const [priority, setPriority] = useState<GoalPriority>(goal?.priority ?? "normal");
  const [date, setDate] = useState(goal?.target_on ?? "");
  const [status, setStatus] = useState<GoalStatus>(goal?.status ?? "active");
  const save = useMutation({
    mutationFn: (body: GoalWrite) => (goal ? api.patchGoal(goal.id, body) : api.createGoal(body)),
    onSuccess: () => {
      toast(goal ? w.guardada : w.creada);
      void client.invalidateQueries({ queryKey: ["goals"] });
      void client.invalidateQueries({ queryKey: ["company"] });
      onClose();
    },
    onError: (e) => toast.error(e instanceof ApiError ? w.falloCodigo(e.code) : w.fallo),
  });
  // The active company goals, and any it already sits under that is closed, so saving never drops one unseen.
  const opciones = empresa.filter((e) => e.status === "active" || (goal?.parent_ids ?? []).includes(e.id));
  const abiertas = goal && status !== "active" && goal.status === "active" ? iniciativasAbiertas(goal) : 0;
  const elevada = goal?.priority_from && goal.effective_priority !== priority ? goal.priority_from : null;
  return (
    <Hoja label={w.titulo} title={goal ? w.hojaEditar : w.hojaNueva} onClose={onClose} wide>
      <form
        className="cor-hoja-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          const body: GoalWrite = { title: title.trim(), why: why.trim(), priority, target_on: date.trim() ? date.trim() : null, status };
          if (!goal) body.project = project;
          if (project) body.parent_ids = parents;
          save.mutate(body);
        }}
      >
        <label className="hn-field">
          <span className="hn-fl">{w.campoTitulo}</span>
          <input className="cor-input" value={title} maxLength={240} onChange={(e) => setTitle(e.target.value)} required data-control="meta-titulo" />
        </label>
        <label className="hn-field">
          <span className="hn-fl">{w.campoPorque}</span>
          <textarea className="cor-textarea" rows={2} value={why} maxLength={1000} onChange={(e) => setWhy(e.target.value)} data-control="meta-porque" />
          <span className="hn-note">{w.porqueAyuda}</span>
        </label>
        {goal ? null : (
          <label className="hn-field">
            <span className="hn-fl">{w.campoDeQuien}</span>
            <select className="cor-select" value={project ?? ""} onChange={(e) => setProject(e.target.value || null)} data-control="meta-de-quien">
              <option value="">{w.deCompania}</option>
              {projects.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.title}
                </option>
              ))}
            </select>
          </label>
        )}
        {project ? (
          <fieldset className="cor-field">
            <legend className="hn-fl">{w.campoEmpresa}</legend>
            {opciones.length === 0 ? <span className="hn-note">{w.sinMetasEmpresa}</span> : null}
            {opciones.map((e) => (
              <label key={e.id} className="cor-check">
                <input type="checkbox" aria-label={e.title} checked={parents.includes(e.id)} onChange={(ev) => setParents((ps) => (ev.target.checked ? [...ps, e.id] : ps.filter((x) => x !== e.id)))} data-control="meta-empresa" />
                {e.title}
              </label>
            ))}
            <span className="hn-note">{w.empresaAyuda}</span>
          </fieldset>
        ) : null}
        <fieldset className="cor-field">
          <legend className="hn-fl">{w.campoNivel}</legend>
          <span className="cor-meta-niveles" role="radiogroup" aria-label={w.campoNivel}>
            {NIVELES.map((n) => (
              <Opt key={n} type="button" role="radio" aria-checked={priority === n} on={priority === n} onClick={() => setPriority(n)} data-control={`meta-nivel-${n}`}>
                {w.nivel[n]}
              </Opt>
            ))}
          </span>
          {elevada ? <span className="hn-note">{w.nivelHereda(w.nivel[goal!.effective_priority], elevada.title)}</span> : null}
        </fieldset>
        <span className="cor-hoja-two hn-two">
          <label className="hn-field">
            <span className="hn-fl">{w.campoFecha}</span>
            <input type="date" className="cor-input" value={date} onChange={(e) => setDate(e.target.value)} data-control="meta-fecha" />
            <span className="hn-note">{w.fechaAyuda}</span>
          </label>
          {goal ? (
            <label className="hn-field">
              <span className="hn-fl">{w.campoEstado}</span>
              <select className="cor-select" value={status} onChange={(e) => setStatus(e.target.value as GoalStatus)} data-control="meta-estado">
                {(["active", "done", "dropped"] as const).map((s) => (
                  <option key={s} value={s}>
                    {w.estado[s]}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </span>
        {abiertas > 0 ? (
          <p className="cor-state amber" role="status" data-meta-abiertas>
            {w.abiertas(abiertas)}
          </p>
        ) : null}
        <div className="cor-acts">
          <Btn kind="primary" type="submit" disabled={!title.trim() || save.isPending} data-control="meta-guardar">
            {goal ? w.guardar : w.crear}
          </Btn>
          <Btn kind="quiet" type="button" onClick={onClose}>
            {w.cancelar}
          </Btn>
        </div>
      </form>
    </Hoja>
  );
};
