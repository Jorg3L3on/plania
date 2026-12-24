// The header's nav: the logo (the home page, Proyectos) and Proyectos · Te toca · Brief; on a phone they move to a bottom tab bar, so the
// header never overflows at 390 px. PLA-373: this is the only screen; the old nav (Compañía · Bandeja · Progreso ·
// Máquina) and the «Pantalla nueva» switch are gone, and Bandeja, Progreso and Máquina live in the «Más» menu.
// Presentational: the counts come in as props (test/compania-ui.test.ts renders it).
// The night look (canvas boards Barra and MovilBarra): a count in its own colour beside its icon, and
// on a phone a floating tab bar. Styles: barra-inicio.css (bi-).
import { Link, useLocation } from "react-router";
import { Cifra } from "@/components/home/cifra";
import { Ico, type IcoName } from "@/components/noche-ico";
import { PlaniaMark } from "@/components/plania-mark";
import { navPlace, screenNav, type NavPlace } from "@/lib/pantalla";
import { PANTALLA_WORDS } from "@/lib/pantalla-words";
import { words } from "@/lib/i18n";
import { SHELL } from "@/lib/shell-words";
import { cn } from "@/lib/utils";

export type NavCounts = { inbox: number; chores: number };


export const Logo = () => (
  <Link to="/" aria-label={words(SHELL).home} className="bi-logo" data-nav="logo">
    {/* PLA-370: the real mark, not the board's placeholder «P» tile. */}
    <PlaniaMark className="bi-p" />
    <b>Plania</b>
  </Link>
);


// PLA-I123-1 (boards La barra, Inicio en el teléfono): Proyectos · Te toca · Brief. On a computer they are three icons in
// the bar's capsule. PLA-I124-1: the name of the place he is in stays open beside its icon, another's opens while it is
// hovered or holds the keyboard's focus, and the capsule grows to the left. On a phone they are the tab bar's three tabs,
// with their names always there.
const SCREEN_ICON: Record<NavPlace, IcoName> = { teToca: "inbox", compania: "folder", brief: "brief" };

export type ScreenCounts = { /** What waits on the owner in Te toca. */ waiting: number; /** What still waits on him in today's brief. */ brief: number };

const ScreenBadge = ({ n, place, tab }: { n: number; place: NavPlace; tab?: boolean }) =>
  n > 0 ? (
    <b className={cn(tab ? "bi-tab-n" : "bi-n", "toca")} data-badge={place === "teToca" ? "te-toca" : place}>
      <Cifra value={n} />
    </b>
  ) : null;

/** The three places with their count, their accessible name and whether the screen is there now. */
const useScreenPlaces = ({ waiting, brief }: ScreenCounts) => {
  const w = words(PANTALLA_WORDS);
  const { pathname, search } = useLocation();
  const here = navPlace(pathname, search);
  return screenNav().map(({ to, label, place }) => {
    const n = place === "teToca" ? waiting : place === "brief" ? brief : 0;
    const name = n > 0 ? `${label}: ${place === "brief" ? w.briefCount(n) : w.teTocaCount(n)}` : label;
    return { to, label, place, n, name, current: here === place ? ("page" as const) : undefined };
  });
};

export const ScreenHeaderNav = (counts: ScreenCounts) => (
  <nav aria-label={words(PANTALLA_WORDS).navAria} className="bi-nav hidden sm:inline-flex" data-nav="screen">
    {useScreenPlaces(counts).map(({ to, label, place, n, name, current }) => (
      <Link key={to} to={to} aria-label={name} aria-current={current} className="bi-place bi-abre" data-nav-place={place}>
        <Ico name={SCREEN_ICON[place]} size={17} />
        <span className="bi-abre-t" aria-hidden>
          {label}
        </span>
        <ScreenBadge n={n} place={place} />
      </Link>
    ))}
  </nav>
);

export const ScreenTabBar = (counts: ScreenCounts) => (
  <nav aria-label={words(PANTALLA_WORDS).navAria} data-nav="screen-tabs" className="bi-tabs sm:hidden">
    <ul className="grid grid-cols-3">
      {useScreenPlaces(counts).map(({ to, label, place, n, name, current }) => (
        <li key={to}>
          <Link to={to} aria-label={name} aria-current={current} className="bi-tab" data-nav-place={place}>
            <Ico name={SCREEN_ICON[place]} size={19} />
            {label}
            <ScreenBadge n={n} place={place} tab />
          </Link>
        </li>
      ))}
    </ul>
  </nav>
);
