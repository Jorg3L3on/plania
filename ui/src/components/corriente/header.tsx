// PLA-I62-1: the company's header under the app bar: its places.
// PLA-I120-2: it says each thing once. The page's name is the app bar's, so no title repeats it.
// PLA-I123-3: only Todos, Metas (ADR 0025) and Plomería. Te toca and Brief are pages of their own in the app bar, which
// also shows «En vivo»; the clock and the date are gone, and a stopped company is said by each page (its headline or its
// notice).
import { Link } from "react-router";
import { hrefOf, type View } from "@/lib/corriente";
import { HEADER_WORDS } from "@/lib/header-words";
import { words } from "@/lib/i18n";
import { CnIcon } from "./cn-icons";

export type HeadProps = {
  view: View | "plomeria" | null;
  /** On the Pedir page a button closes it (back to where he was). */
  closeTo?: string;
};

const Tab = ({ to, on, children }: { to: string; on: boolean; children: React.ReactNode }) => (
  <Link className="cor-tab cn-pill" to={to} aria-current={on ? "page" : undefined}>
    {children}
  </Link>
);

export const Head = ({ view, closeTo }: HeadProps) => {
  const w = words(HEADER_WORDS);
  return (
    <header className="cor-head cn-head" data-cor-head>
      <nav className="cor-head-left cn-nav" aria-label={w.company}>
        <Tab to={hrefOf({ view: "corriente" })} on={view === "corriente"}>
          {w.corriente}
        </Tab>
        {/* ADR 0025: the one place for goals, company and project. */}
        <Tab to={hrefOf({ view: "metas" })} on={view === "metas"}>
          {w.metas}
        </Tab>
        <Tab to="/machine" on={view === "plomeria"}>
          {w.plomeria}
        </Tab>
      </nav>
      {closeTo && (
        <div className="cor-head-right cn-right">
          <Link to={closeTo} className="cor-btn secondary" data-control="cerrar-pedir">
            <CnIcon name="x" size={15} />
            {w.close}
          </Link>
        </div>
      )}
    </header>
  );
};
