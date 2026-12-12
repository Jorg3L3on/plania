// PLA-I104: Equipo › Revisiones, a project's checks (frames B1, B2, B3 of the PLA-IDEA45 canvas). A check comes from a
// lesson that repeats; only the owner makes it active. This place reads them (src/api/company-revisiones.ts).
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { api, type OrgProject, type ReviewCheckView } from "@/lib/api";
import { words } from "@/lib/i18n";
import { REVISIONES_WORDS } from "@/lib/revisiones-words";
import { Btn, Label } from "./parts";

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

export const RevisionesBody = ({ checks, open, links }: { checks: ReviewCheckView[]; open: string | null; links: RevisionesLinks }) => {
  const w = words(REVISIONES_WORDS);
  if (checks.length === 0) return <RevisionesEmpty lessons={links.lessons} />;
  return (
    <ul className="rev-list" aria-label={w.listLabel}>
      {checks.map((c) => (
        <CheckRow key={c.id} c={c} to={c.id === open ? links.home : links.check(c.id)} selected={c.id === open} />
      ))}
    </ul>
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
      {q.isPending ? <RevisionesLoading /> : q.isError ? <RevisionesError onRetry={() => void q.refetch()} /> : <RevisionesBody checks={q.data.checks} open={open} links={links} />}
    </div>
  );
};
