// PLA-I62-1: the global header under the app bar (header B of the kit): Compañía, the four global places, the live
// clock, what waits on the owner in amber, and Pedir (always secondary: the white button is each page's own action).
// The night look (canvas «Compañía redesign», companyHead): the company's white mark and name, the places as the
// same flat pills as a project's doors (counts in their tone), the live dot or «Detenida», the amber «N te esperan»
// pill with its rhombus, and Pedir as a ghost pill. On a phone the places go to a second row and the clock and Pedir
// leave (compania-night.css).
import { Link } from "react-router";
import { headerClock, hrefOf, type View } from "@/lib/corriente";
import { HEADER_WORDS } from "@/lib/header-words";
import { words } from "@/lib/i18n";
import { CnIcon, CnMark, CnRh } from "./cn-icons";

export type HeadProps = {
  view: View | "plomeria" | null;
  /** Pending decisions across the company. */
  waiting: number;
  asistenteUnread?: number;
  now: number;
  /** Where Pedir goes (the Pedir page, or the building's ask box until it exists). */
  pedirTo: string;
  /** Where «N te esperan» goes. */
  tocaTo: string;
  /** On the Pedir page the button closes it instead (back to where he was). */
  closeTo?: string;
  /** What still waits on the owner in today's brief (open blockers and «te toca»). */
  briefToca?: number;
  /** The company is stopped: the live dot turns amber and says so. */
  paused?: boolean;
  /** The company is still loading or could not be read: no counts yet. */
  quiet?: boolean;
};

const Tab = ({ to, on, children }: { to: string; on: boolean; children: React.ReactNode }) => (
  <Link className="cor-tab cn-pill" to={to} aria-current={on ? "page" : undefined}>
    {children}
  </Link>
);

export const Head = ({ view, waiting, asistenteUnread = 0, now, pedirTo, tocaTo, closeTo, briefToca = 0, paused = false, quiet = false }: HeadProps) => {
  const w = words(HEADER_WORDS);
  return (
    <header className="cor-head cn-head" data-cor-head>
      <Link className="cn-co" to={hrefOf({ view: "corriente" })}>
        <CnMark />
        <span className="cor-head-name">{w.company}</span>
      </Link>
      <nav className="cor-head-left cn-nav" aria-label={w.company}>
        <Tab to={hrefOf({ view: "corriente" })} on={view === "corriente"}>
          {w.corriente}
        </Tab>
        <Tab to={hrefOf({ view: "tetoca" })} on={view === "tetoca"}>
          {w.tetoca}
          {!quiet && waiting > 0 && <span className="cor-count amber">{waiting}</span>}
        </Tab>
        <Tab to={hrefOf({ view: "asistente" })} on={view === "asistente"}>
          {w.asistente}
          {!quiet && asistenteUnread > 0 && (
            <span className="cor-unread" aria-label={w.unread(asistenteUnread)}>
              {asistenteUnread}
            </span>
          )}
        </Tab>
        {/* PLA-I63-5: the Morning brief; its count is what still waits on the owner in today's brief. */}
        <Tab to={hrefOf({ view: "brief" })} on={view === "brief"}>
          {w.brief}
          {!quiet && briefToca > 0 && <span className="cor-count amber">{briefToca}</span>}
        </Tab>
        <Tab to="/machine" on={view === "plomeria"}>
          {w.plomeria}
        </Tab>
      </nav>
      <div className="cor-head-right cn-right">
        <span className={`cor-clock cn-clock ${paused ? "stopped" : ""}`} data-clock>
          <span className="cn-dot" aria-hidden />
          <b>{paused ? w.stopped : w.live}</b>
          <span className="cn-time">{headerClock(now)}</span>
        </span>
        {!quiet && waiting > 0 && (
          <Link to={tocaTo} className="cor-btn amber cn-wait" data-te-esperan={waiting}>
            <CnRh />
            <span className="cn-long">{w.waiting(waiting)}</span>
            <span className="cn-short" aria-hidden>
              {waiting}
            </span>
          </Link>
        )}
        {closeTo ? (
          <Link to={closeTo} className="cor-btn secondary" data-control="cerrar-pedir">
            <CnIcon name="x" size={15} />
            {w.close}
          </Link>
        ) : (
          <Link to={pedirTo} className="cor-btn secondary" data-pedir>
            <CnIcon name="pedir" size={15} />
            {w.pedir}
          </Link>
        )}
      </div>
    </header>
  );
};
