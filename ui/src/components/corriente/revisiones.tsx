// PLA-I104: Equipo › Revisiones, a project's checks (frames B1, B2, B3 of the PLA-IDEA45 canvas). A check comes from a
// lesson that repeats; only the owner makes it active. This place reads them (src/api/company-revisiones.ts).
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { ApiError, api, type OrgProject, type ReviewCheckAction, type ReviewCheckEdit, type ReviewCheckView, type ReviewRunsOn } from "@/lib/api";
import { seatName } from "@/lib/corriente";
import { words } from "@/lib/i18n";
import { checkError, placesOf } from "@/lib/revisiones";
import { REVISIONES_WORDS } from "@/lib/revisiones-words";
import { Btn, Label, useSingleFlight } from "./parts";

export type RevisionesLinks = { check: (id: string) => string; home: string; lessons: string };

/** The empty stream: one band and a dashed grate where the first check will stand (frame B3). */
const EmptyStream = () => (
  <svg className="rev-empty-art" viewBox="0 0 280 120" aria-hidden="true">
    <rect x="20" y="48" width="240" height="24" rx="12" fill="rgba(139,92,246,.18)" />
    <rect x="134" y="38" width="12" height="44" rx="3" fill="none" stroke="rgba(255,255,255,.25)" strokeDasharray="3 4" />
  </svg>
);

export const RevisionesEmpty = ({ lessons }: { lessons: string }) => {
  const w = words(REVISIONES_WORDS);
  return (
    <section className="cor-card rev-state" data-rev-state="empty">
      <EmptyStream />
      <p className="rev-state-title">{w.emptyTitle}</p>
      <p className="cor-text">{w.emptyLine}</p>
      <Link className="cor-btn secondary" to={lessons} data-control="ver-lecciones">
        {w.seeLessons}
      </Link>
    </section>
  );
};

export const RevisionesLoading = () => {
  const w = words(REVISIONES_WORDS);
  return (
    <section className="cor-card rev-state" data-rev-state="loading" aria-busy="true">
      <span className="rev-skel" style={{ width: "70%" }} />
      <span className="rev-skel" />
      <span className="rev-skel" style={{ width: "85%" }} />
      <p className="cor-cap" role="status">
        {w.loading}
      </p>
    </section>
  );
};

export const RevisionesError = ({ onRetry }: { onRetry: () => void }) => {
  const w = words(REVISIONES_WORDS);
  return (
    <section className="cor-card rev-state" data-rev-state="error" role="alert">
      <p className="rev-state-title">{w.errorTitle}</p>
      <p className="cor-text">{w.errorLine}</p>
      <Btn kind="secondary" onClick={onRetry} data-control="revisiones-reintentar">
        {w.retry}
      </Btn>
    </section>
  );
};

/** One check, in short: name, state and where it runs. */
export const CheckRow = ({ c, to, selected }: { c: ReviewCheckView; to: string; selected: boolean }) => {
  const w = words(REVISIONES_WORDS);
  return (
    <li>
      <Link className={`rev-chk ${selected ? "sel" : ""}`} to={to} aria-current={selected ? "true" : undefined} data-check={c.id} data-state={c.state}>
        <span className={`rev-grate ${c.state === "active" ? (c.runs_on === "photo" ? "wait" : "") : "off"}`} aria-hidden="true" />
        <span className="rev-chk-body">
          <b>{c.name}</b>
          <span className="cor-cap">
            {w.state[c.state]} · {w.runsOn[c.runs_on]}
          </span>
        </span>
      </Link>
    </li>
  );
};

const seatOf = (c: ReviewCheckView) => seatName(c.seat_role ?? "taller");

/** PLA-I104-3 (frame A2): the PO's proposal. What it checks, where it runs (the owner may choose the other place),
 *  what the agent is told, what approving does and why. Only the text scrolls: the four decisions stay in view. */
export const ProposalCard = ({ c, project, slug, home }: { c: ReviewCheckView; project: string; slug: string; home: string }) => {
  const w = words(REVISIONES_WORDS);
  const client = useQueryClient();
  const seat = seatOf(c);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(c.name);
  const [what, setWhat] = useState(c.what);
  const [message, setMessage] = useState(c.message);
  const [command, setCommand] = useState(c.command ?? "");
  const [place, setPlace] = useState<ReviewRunsOn>(c.runs_on);
  const decide = useMutation({
    mutationFn: useSingleFlight(({ action, edit }: { action: ReviewCheckAction; edit?: ReviewCheckEdit }) => api.decideCheck(slug, c.id, action, edit)),
    onSuccess: (_d, v) => {
      if (v.action === "edit") setEditing(false);
      void client.invalidateQueries({ queryKey: ["revisiones", slug] });
      void client.invalidateQueries({ queryKey: ["lessons", slug] });
    },
  });
  const busy = decide.isPending;
  const err = decide.error ? checkError(decide.error instanceof ApiError ? decide.error.code : "NETWORK", decide.error instanceof ApiError && typeof decide.error.detail.field === "string" ? decide.error.detail.field : "") : null;
  const places = placesOf(c.runs_on);
  // The place travels with every decision that keeps the proposal, so choosing the other one needs no «Editar».
  const edit = (): ReviewCheckEdit => ({ runs_on: place, ...(editing ? { name, what, message } : {}), ...(place === "plania_step" ? { command: editing ? command : (c.command ?? command) } : {}) });
  const needsCommand = place === "plania_step" && !(editing ? command.trim() : (c.command ?? command).trim());
  const said = decide.isSuccess ? (decide.variables?.action === "postpone" ? w.postponed : null) : c.postponed ? w.postponed : null;
  return (
    <section className="cor-card rev-card proposal" aria-label={w.proposalHead} data-proposal={c.id}>
      <div className="rev-card-head">
        <div>
          <Label tone="amber">{w.proposalHead}</Label>
          <h3>{c.name}</h3>
        </div>
        <Link className="cor-btn quiet small" to={home} aria-label={w.close} data-control="cerrar-revision">
          ×
        </Link>
      </div>
      <div className="rev-card-scroll" tabIndex={0} aria-label={c.name}>
        {editing && (
          <div className="rev-field">
            <label htmlFor={`rev-name-${c.id}`}><Label>{w.nameLabel}</Label></label>
            <input id={`rev-name-${c.id}`} className="cor-input" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        )}
        <div className="rev-field">
          <label htmlFor={`rev-what-${c.id}`}><Label>{w.whatLabel}</Label></label>
          {editing ? <textarea id={`rev-what-${c.id}`} className="cor-textarea" rows={3} maxLength={600} value={what} onChange={(e) => setWhat(e.target.value)} /> : <p id={`rev-what-${c.id}`}>{c.what}</p>}
        </div>
        <div className="rev-field">
          <Label id={`rev-where-${c.id}`}>{w.whereLabel}</Label>
          <div className="rev-where" role="group" aria-labelledby={`rev-where-${c.id}`}>
            {places.map((r) =>
              places.length > 1 ? (
                <button key={r} type="button" className={`rev-where-opt ${place === r ? "on" : ""}`} aria-pressed={place === r} disabled={busy} onClick={() => setPlace(r as ReviewRunsOn)} data-control={`donde-${r}`}>
                  <b>{w.runsOn[r]}</b>
                  {r === c.runs_on && <span className="rev-where-tag">{w.recommended}</span>}
                  <span>{w.whereLine[r]!(seat, project)}</span>
                </button>
              ) : (
                <div key={r} className="rev-where-opt on">
                  <b>{w.runsOn[r]}</b>
                  <span>{w.whereLine[r]!(seat, project)}</span>
                </div>
              ),
            )}
          </div>
        </div>
        {place === "plania_step" && (
          <div className="rev-field">
            <label htmlFor={`rev-cmd-${c.id}`}><Label>{w.commandLabel}</Label></label>
            {editing || !c.command ? <input id={`rev-cmd-${c.id}`} className="cor-input" maxLength={400} value={command} onChange={(e) => setCommand(e.target.value)} data-control="comando" /> : <p id={`rev-cmd-${c.id}`} className="rev-code">{c.command}</p>}
          </div>
        )}
        <div className="rev-field">
          <label htmlFor={`rev-msg-${c.id}`}><Label>{w.messageLabel(seat)}</Label></label>
          {editing ? <textarea id={`rev-msg-${c.id}`} className="cor-textarea" rows={3} maxLength={600} value={message} onChange={(e) => setMessage(e.target.value)} /> : <p id={`rev-msg-${c.id}`}>{c.message}</p>}
        </div>
        <div className="rev-field">
          <Label>{w.ifApproved}</Label>
          <p>{[w.approveLine[place]!(seat), w.lessonStays(seat), w.autoOff].join("\n")}</p>
        </div>
        {(c.why || c.lesson) && (
          <div className="rev-field">
            <Label>{w.whyLabel}</Label>
            <p>{[c.why, c.lesson ? w.fromLesson(c.lesson.text.replace(/\.$/, "")) : null].filter(Boolean).join("\n")}</p>
          </div>
        )}
      </div>
      <div className="rev-card-foot">
        <p className="cor-cap" role="status">
          {busy ? w.saving : err ? <span className="cor-state bad">{err}</span> : (said ?? "")}
        </p>
        {editing ? (
          <div className="rev-card-acts">
            <Btn kind="primary" disabled={busy || needsCommand || name.trim().length < 3 || what.trim().length < 3 || message.trim().length < 3} onClick={() => decide.mutate({ action: "approve", edit: edit() })} data-control="aprobar-editada">
              {w.approveEdited}
            </Btn>
            <Btn kind="secondary" disabled={busy || name.trim().length < 3} onClick={() => decide.mutate({ action: "edit", edit: edit() })} data-control="guardar-revision">
              {w.saveEdit}
            </Btn>
            <Btn kind="quiet" disabled={busy} onClick={() => setEditing(false)} data-control="cancelar-edicion">
              {w.cancelEdit}
            </Btn>
          </div>
        ) : (
          <div className="rev-card-acts">
            <Btn kind="primary" disabled={busy || needsCommand} onClick={() => decide.mutate({ action: "approve", edit: edit() })} data-control="aprobar-revision">
              {w.approve}
            </Btn>
            <Btn kind="secondary" disabled={busy} onClick={() => setEditing(true)} data-control="editar-revision">
              {w.edit}
            </Btn>
            <Btn kind="link" disabled={busy} onClick={() => decide.mutate({ action: "postpone" })} data-control="todavia-no">
              {w.notYet}
            </Btn>
            <Btn kind="link" disabled={busy} onClick={() => decide.mutate({ action: "keep-lesson" })} data-control="siga-leccion">
              {w.keepLesson}
            </Btn>
          </div>
        )}
      </div>
    </section>
  );
};

/** A check that is not a proposal, in short (PLA-I104-5 draws its catches). */
export const CheckCard = ({ c, project, home }: { c: ReviewCheckView; project: string; home: string }) => {
  const w = words(REVISIONES_WORDS);
  const seat = seatOf(c);
  return (
    <section className="cor-card rev-card" aria-label={c.name} data-check-card={c.id} data-state={c.state}>
      <div className="rev-card-head">
        <div>
          <Label>{`${w.state[c.state]} · ${w.runsOn[c.runs_on]}`}</Label>
          <h3>{c.name}</h3>
        </div>
        <Link className="cor-btn quiet small" to={home} aria-label={w.close} data-control="cerrar-revision">
          ×
        </Link>
      </div>
      <div className="rev-card-scroll" tabIndex={0} aria-label={c.name}>
        <div className="rev-field">
          <Label>{w.whatLabel}</Label>
          <p>{c.what}</p>
        </div>
        <div className="rev-field">
          <Label>{w.whereLabel}</Label>
          <p>{w.whereLine[c.runs_on]!(seat, project)}</p>
        </div>
        <div className="rev-field">
          <Label>{w.messageLabel(seat)}</Label>
          <p>{c.message}</p>
        </div>
        {c.state === "active" && c.runs_on === "product_test" && !c.counts.caught && !c.counts.passed && <p className="cor-cap">{w.waitingTest(seat)}</p>}
      </div>
    </section>
  );
};

export const RevisionesBody = ({ checks, open, links, project = "", slug = "" }: { checks: ReviewCheckView[]; open: string | null; links: RevisionesLinks; project?: string; slug?: string }) => {
  const w = words(REVISIONES_WORDS);
  if (checks.length === 0) return <RevisionesEmpty lessons={links.lessons} />;
  const sel = checks.find((c) => c.id === open) ?? null;
  const list = (
    <ul className="rev-list" aria-label={w.listLabel}>
      {checks.map((c) => (
        <CheckRow key={c.id} c={c} to={c.id === open ? links.home : links.check(c.id)} selected={c.id === open} />
      ))}
    </ul>
  );
  if (!sel) return list;
  return (
    <div className="rev-split">
      {list}
      {sel.state === "proposed" ? <ProposalCard key={sel.id} c={sel} project={project} slug={slug} home={links.home} /> : <CheckCard c={sel} project={project} home={links.home} />}
    </div>
  );
};

export const RevisionesPage = ({ p, open, nav, links }: { p: OrgProject; open: string | null; nav: ReactNode; links: RevisionesLinks }) => {
  const w = words(REVISIONES_WORDS);
  const q = useQuery({ queryKey: ["revisiones", p.slug], queryFn: () => api.revisiones(p.slug), staleTime: 15_000 });
  return (
    <div className="rev" data-revisiones={p.slug}>
      <div className="eq-head">{nav}</div>
      <header className="rev-head">
        <Label as="h2">{w.title(p.title)}</Label>
        <p className="cor-cap">{w.sub}</p>
      </header>
      {q.isPending ? <RevisionesLoading /> : q.isError ? <RevisionesError onRetry={() => void q.refetch()} /> : <RevisionesBody checks={q.data.checks} open={open} links={links} project={p.title} slug={p.slug} />}
    </div>
  );
};
