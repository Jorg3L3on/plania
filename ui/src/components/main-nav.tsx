// PLA-I30-2: the nav is Inicio (the logo) · Compañía · Bandeja · Progreso · Máquina (PLA-I63-5: Brief moved into Compañía). On the machine the four sit in
// the header; on a phone they move to a bottom tab bar, so the header never overflows at 390 px.
// Presentational: the counts come in as props (test/compania-ui.test.ts renders it).
// The night look (canvas boards Barra and MovilBarra): pills in the bar, a count in its own colour beside the word, and
// on a phone a floating tab bar. Styles: barra-inicio.css (bi-).
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Link, NavLink } from "react-router";
import { motionTokens } from "@/components/arc/lib/motion-tokens";
import { Cifra } from "@/components/home/cifra";
import { Ico, type IcoName } from "@/components/noche-ico";
import { PlaniaMark } from "@/components/plania-mark";
import { navItems } from "@/lib/compania";
import { screenNav } from "@/lib/pantalla";
import { PANTALLA_WORDS } from "@/lib/pantalla-words";
import { words } from "@/lib/i18n";
import { SHELL } from "@/lib/shell-words";
import { cn } from "@/lib/utils";

const ICON: Record<string, IcoName> = { "/ceo": "folder", "/inbox": "chat", "/progreso": "bolt", "/machine": "gear" };

export type NavCounts = { inbox: number; chores: number };

// The counts watched all day. A new count rolls in (Cifra, 200ms); the count grows in from 0.9 in 150ms when the first
// one arrives and leaves in 120ms when the last one goes. Once, never a loop: a ping on a page open all day wears.
// In the bar it is a number in its own colour (amber: Bandeja waits on the owner); on the tab bar, an amber dot with it.
const Badge = ({ to, counts, tab }: { to: string; counts: NavCounts; tab?: boolean }) => {
  const w = words(SHELL);
  const reducido = useReducedMotion() ?? false;
  const bandeja = to === "/inbox";
  const n = bandeja ? counts.inbox : to === "/machine" ? counts.chores : 0;
  return (
    <AnimatePresence initial={false}>
      {n > 0 ? (
        <motion.b
          key="badge"
          className={cn(tab ? "bi-tab-n" : "bi-n", bandeja ? "toca" : "quieto")}
          aria-label={bandeja ? w.inboxWaiting(n) : w.choresWaiting(n)}
          initial={reducido ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1, transition: { duration: 0.15, ease: [...motionTokens.ease.enter] } }}
          exit={{ opacity: 0, scale: reducido ? 1 : 0.9, transition: { duration: 0.12, ease: [...motionTokens.ease.standard] } }}
          data-badge={bandeja ? "bandeja" : "limpieza"}
        >
          <Cifra value={n} />
        </motion.b>
      ) : null}
    </AnimatePresence>
  );
};

export const Logo = () => (
  <Link to="/" aria-label={words(SHELL).home} className="bi-logo" data-nav="logo">
    {/* PLA-370: the real mark, not the board's placeholder «P» tile. */}
    <PlaniaMark className="bi-p" />
    <b>Plania</b>
  </Link>
);

// The machine header's four links. Hidden on phones, where TabBar takes over.
export const HeaderNav = ({ counts }: { counts: NavCounts }) => (
  <nav aria-label={words(SHELL).navMain} className="bi-nav hidden sm:flex" data-nav="header">
    {navItems().map(({ to, label }) => (
      <NavLink key={to} to={to} className="bi-pill">
        {label}
        <Badge to={to} counts={counts} />
      </NavLink>
    ))}
  </nav>
);

// The phone's bottom tab bar: four destinations, no "Más" (it is in the bar above), floating over the page.
export const TabBar = ({ counts }: { counts: NavCounts }) => (
  <nav aria-label={words(SHELL).navMain} data-nav="tabs" className="bi-tabs sm:hidden">
    <ul className="grid grid-cols-4">
      {navItems().map(({ to, label }) => (
        <li key={to}>
          <NavLink to={to} className="bi-tab">
            <Ico name={ICON[to]!} size={18} />
            {label}
            <Badge to={to} counts={counts} tab />
          </NavLink>
        </li>
      ))}
    </ul>
  </nav>
);

// PLA-I86-11 (mockup pass 1, item 1): with «Pantalla nueva» on, the header is Te toca (with its count) · Pedir (⌘K) ·
// Compañía (PLA-I93 took Producto out); Bandeja, Progreso and Máquina move into the «…» menu. The logo still goes to Inicio. With the
// switch off neither of these renders and the nav above is exactly as before.
const SCREEN_ICON: Record<"teToca" | "pedir" | "compania", IcoName> = { teToca: "inbox", pedir: "pedir", compania: "folder" };

const ScreenBadge = ({ n, tab }: { n: number; tab?: boolean }) =>
  n > 0 ? (
    <b className={cn(tab ? "bi-tab-n" : "bi-n", "toca")} data-badge="te-toca">
      <Cifra value={n} />
    </b>
  ) : null;

export const ScreenHeaderNav = ({ waiting }: { waiting: number }) => {
  const nav = screenNav("nueva")!;
  const w = words(PANTALLA_WORDS);
  return (
    <nav aria-label={w.navAria} className="bi-nav hidden sm:flex" data-nav="screen">
      {nav.map(({ to, label, place }) => (
        <NavLink
          key={to}
          to={to}
          aria-label={place === "teToca" && waiting > 0 ? `${label}: ${w.teTocaCount(waiting)}` : undefined}
          className="bi-pill"
          data-nav-place={place}
        >
          {label}
          {place === "teToca" && <ScreenBadge n={waiting} />}
          {place === "pedir" && (
            <kbd className="bi-kbd hidden lg:inline" aria-hidden>
              ⌘K
            </kbd>
          )}
        </NavLink>
      ))}
    </nav>
  );
};

export const ScreenTabBar = ({ waiting }: { waiting: number }) => {
  const nav = screenNav("nueva")!;
  const w = words(PANTALLA_WORDS);
  return (
    <nav aria-label={w.navAria} data-nav="screen-tabs" className="bi-tabs sm:hidden">
      <ul className="grid grid-cols-4">
        {nav.map(({ to, label, place }) => (
          <li key={to}>
            <NavLink to={to} className="bi-tab">
              <Ico name={SCREEN_ICON[place]} size={18} />
              {label}
              {place === "teToca" && <ScreenBadge n={waiting} tab />}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
};
