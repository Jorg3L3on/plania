import { useQuery, useQueryClient } from "@tanstack/react-query";
import { forgetReads } from "@/lib/last-read";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Logo, ScreenHeaderNav, ScreenTabBar, type NavCounts } from "@/components/main-nav";
import { SCREEN_QUERY } from "@/components/pantalla/header";
import { useBriefToca } from "@/components/corriente/brief";
import { SCREEN_PATHS } from "@/lib/pantalla";
import { INVENTARIO_PATH, LIMPIAR_PATH } from "@/lib/plomeria";
import { Paleta, PedirFlotante, useAbrirPaleta, useAtajoPaleta } from "@/components/paleta/paleta";
import { navItems } from "@/lib/compania";
import { listedProjects } from "@/lib/proyectos-visibles";
import { STREAM_QUERY, readStream } from "@/lib/stream-query";
import { ThemeChoices } from "@/components/theme-toggle";
import { api, screenApi } from "@/lib/api";
import { disablePush, enablePush, PushError, pushHint, pushStatus, type PushStatus } from "@/lib/push";
import { LiveProvider, useLive } from "@/lib/live";
import { Ico } from "@/components/noche-ico";
import { words } from "@/lib/i18n";
import { SHELL } from "@/lib/shell-words";

// The live dot (board La barra), inside the bar's capsule. PLA-I124-1: its word opens beside it on hover or focus, like
// a place's name; it is its accessible name too. When the network or the stream is down for good, a banner under the
// bar says so in words (OfflineBanner, StaleBanner).
function LiveIndicator() {
  const { connected, online } = useLive();
  const w = words(SHELL);
  const label = !online ? w.offline : connected ? w.live : w.reconnecting;
  return (
    <span className="bi-place bi-abre bi-live" role="status" aria-label={label} tabIndex={0} data-live-state={!online ? "offline" : connected ? "live" : "reconnecting"}>
      <span aria-hidden className="bi-live-dot" />
      <span className="bi-abre-t" aria-hidden>
        {label}
      </span>
    </span>
  );
}

// Shown under the header while the device has no network; the cached app still opens (board BarraSinConexion).
function OfflineBanner() {
  const { online } = useLive();
  const w = words(SHELL);
  if (online) return null;
  return (
    <div className="bi-banner sin-red" role="status">
      <Ico name="warn" size={15} />
      {w.offlineBanner}
    </div>
  );
}

// PLA-273: the device has a network but the live stream has been down a while (lib/live-stream.ts): the screen says
// what it shows may be old, and a reload is one click away. The stream keeps trying on its own meanwhile.
function StaleBanner() {
  const { online, stale } = useLive();
  const w = words(SHELL);
  if (!online || !stale) return null;
  return (
    <div className="bi-banner sin-vivo" role="status" data-live="stale">
      <Ico name="warn" size={15} />
      <span>{w.staleBanner}</span>
      <button type="button" className="bi-b sm" onClick={() => window.location.reload()} data-control="live-reload">
        {w.reload}
      </button>
    </div>
  );
}

// PLA-356: Claude signed out stops every run of every project: one notice here, with what to do, instead of the same
// failure on each idea. The server reads it from the runs, so it goes away by itself after the next one that works.
function SignedOutBanner({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <div className="bi-banner sin-vivo" role="status" data-banner="signed-out">
      <Ico name="warn" size={15} />
      <span>{words(SHELL).signedOut}</span>
    </div>
  );
}

// 2.12: "Avisarme cuando me toque" — web push for this device. The tap itself asks for permission
// (iOS only prompts for a gesture); the item keeps the menu open so the switch shows the result.
function PushSwitch() {
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const w = words(SHELL);
  useEffect(() => {
    void pushStatus().then(setStatus).catch(() => setStatus({ state: "unsupported", reason: "browser" }));
  }, []);
  const on = status?.state === "on";
  const usable = status?.state === "on" || status?.state === "off";
  async function toggle() {
    if (!usable || busy) return;
    setBusy(true);
    try {
      const next = on ? await disablePush() : await enablePush();
      setStatus(next);
      if (next.state === "on") toast(w.pushOn, { className: "bi-toast", icon: <Ico name="check" size={16} /> });
      else if (!on && next.state !== "off") toast.error(pushHint(next) ?? w.pushNotOn, { className: "bi-toast" });
    } catch (e) {
      toast.error(e instanceof PushError ? e.message : w.pushFailed, { className: "bi-toast" });
    } finally {
      setBusy(false);
    }
  }
  const hint = status ? pushHint(status) : null;
  return (
    <DropdownMenuItem
      onSelect={(e) => {
        e.preventDefault();
        void toggle();
      }}
      disabled={!usable || busy}
      className="flex-wrap"
      role="menuitemcheckbox"
      aria-checked={on}
      data-menu="avisos"
    >
      <Ico name="bell" size={16} />
      <span className="flex-1">{w.pushLabel}</span>
      {/* PLA-I124-1: the menu draws its own switch (barra-inicio.css, bi-sw), 44 × 26 with the thumb inside the track. */}
      <span className="bi-sw" data-on={on || undefined} aria-hidden />
      {hint && <span className="bi-menu-hint">{hint}</span>}
    </DropdownMenuItem>
  );
}

// PLA-I30-2: everything that is not one of the four destinations lives in this menu, on every width:
// agent tokens (the old key icon), Plania Light, push, theme and logout.
// PLA-I86-11, PLA-373: Bandeja, Progreso and Máquina live here too (the header is Proyectos · Te toca · Brief).
// The night look (board BarraMas): a floating sheet under the «…», icons in the soft ink, the theme as three pills.
// PLA-I124-1 (canvas «Inicio, mejor», board «El menú Más»): a count is a chip with its words, the tokens have their key
// again, and the notify row and the theme sit together with no heading.
function MoreMenu({ onLogout, counts }: { onLogout: (all?: boolean) => void; counts: NavCounts }) {
  const navigate = useNavigate();
  const w = words(SHELL);
  const nav = new Map(navItems().map((x) => [x.to, x.label]));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="bi-place bi-abre bi-mas" aria-label={w.more} data-control="mas">
          <Ico name="more" size={16} />
          <span className="bi-abre-t" aria-hidden>
            {w.more}
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={14} className="bi-menu">
        <DropdownMenuItem onSelect={() => navigate("/inbox")} data-menu="bandeja">
          <Ico name="chat" size={16} /> <span className="flex-1">{nav.get("/inbox")}</span>
          {counts.inbox > 0 && <b className="bi-chip toca">{w.inboxWaiting(counts.inbox)}</b>}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate("/progreso")} data-menu="progreso">
          <Ico name="bolt" size={16} /> {nav.get("/progreso")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate("/machine")} data-menu="maquina">
          <Ico name="gear" size={16} /> <span className="flex-1">{nav.get("/machine")}</span>
          {counts.chores > 0 && <b className="bi-chip">{w.choresWaiting(counts.chores)}</b>}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {/* AUDIT-5: the quality scoreboard is not one of the five destinations, so it lives here. */}
        <DropdownMenuItem onSelect={() => navigate("/calidad")}>
          <Ico name="flag" size={16} /> {w.quality}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate("/tokens")}>
          <Ico name="key" size={16} /> {w.tokens}
        </DropdownMenuItem>
        {/* Plania Light: connect this Plania to the owner's own Light (src/light/settings.ts). */}
        <DropdownMenuItem onSelect={() => void navigate("/light")} data-menu="light">
          <Ico name="eye" size={16} /> {w.light}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <PushSwitch />
        <ThemeChoices pills />
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => onLogout()}>
          <Ico name="undo" size={16} /> {w.logout}
        </DropdownMenuItem>
        {/* PLA-394: when a device was lost, or he does not know who has his session. */}
        <DropdownMenuItem onSelect={() => onLogout(true)} data-menu="logout-all">
          <Ico name="undo" size={16} /> {w.logoutAll}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppShell() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // PLA-29: Proyectos (/, the home page) runs edge to edge under the header, with no gutter or
  // max width around it. The phone keeps room for the tab bar.
  // PLA-I62: La corriente (Compañía) and Plomería (/machine) too.
  // PLA-I86-11, PLA-I123: Te toca and Brief too. PLA-I125-5: and the live app of a review.
  const path = useLocation().pathname;
  const fullBleed = [SCREEN_PATHS.compania, "/machine", LIMPIAR_PATH, INVENTARIO_PATH, SCREEN_PATHS.brief, SCREEN_PATHS.teToca].includes(path) || path.startsWith("/ceo/sala/");
  // Te toca's count in the nav: the same read its page shows.
  const screenRead = useQuery({ queryKey: SCREEN_QUERY, queryFn: screenApi.read, refetchInterval: 30_000, staleTime: 5_000 });
  const waiting = screenRead.data?.waiting ?? 0;
  // PLA-I123-1: Brief's count, the one Proyectos' own header shows.
  const brief = useBriefToca();
  // The Bandeja badge and Máquina's quiet Limpieza count; live changes refresh them.
  const inbox = useQuery({ queryKey: ["inbox"], queryFn: () => api.inbox(), staleTime: 15_000, refetchInterval: 60_000 });
  const counts = { inbox: inbox.data?.count ?? 0, chores: inbox.data?.chores ?? 0 };
  // ADR 0008: the Pedir palette, from every screen (⌘K / Ctrl+K, `/`, or the floating button). It exists once there is a
  // project to ask; its projects are the ones Proyectos lists, its screens the main nav.
  // Only their slug and title, so the slim read (PLA-74), the one Proyectos keeps: this runs on every page and again on
  // every live change, and the full one builds each project's whole digest.
  const projects = useQuery({ queryKey: STREAM_QUERY, queryFn: readStream, staleTime: 15_000 });
  const proyectos = useMemo(() => listedProjects(projects.data ?? []).map((p) => ({ slug: p.slug, title: p.title ?? p.slug })), [projects.data]);
  const pantallas = useMemo(() => navItems(), []);
  const [paleta, setPaleta] = useState(false);
  const [borrador, setBorrador] = useState(false);
  const abrirPaleta = useCallback(() => setPaleta(true), []);
  const hayPaleta = proyectos.length > 0;
  useAtajoPaleta(paleta, setPaleta, hayPaleta);
  useAbrirPaleta(setPaleta, hayPaleta);

  async function logout(all = false) {
    await (all ? api.logoutAll() : api.logout());
    queryClient.clear();
    forgetReads(); // PLA-74
    navigate("/login", { replace: true });
  }

  return (
    <LiveProvider>
      <div className="bi-shell relative isolate min-h-svh overflow-x-clip">
        {/* In a home-screen app the page runs under the status bar and beside the notch: pad for both. */}
        <header className="bi-bar sticky top-0 z-10">
          <div className="bi-bar-in">
            <Logo />
            <span className="flex-1" />
            {/* PLA-31: a page may put its own control here (Compañía's Asistente on Oficina). */}
            <div id="shell-actions" className="flex items-center empty:hidden" />
            {/* PLA-I124-1: one capsule for the places, the live dot and «…». */}
            <div className="bi-capsula">
              <ScreenHeaderNav waiting={waiting} brief={brief} />
              <span className="bi-sep hidden sm:block" aria-hidden />
              <LiveIndicator />
              <MoreMenu onLogout={logout} counts={counts} />
            </div>
          </div>
          <OfflineBanner />
          <StaleBanner />
          <SignedOutBanner show={!!inbox.data?.signed_out} />
        </header>
        <main
          data-full-bleed={fullBleed || undefined}
          className={
            fullBleed
              ? "pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:pb-0"
              : "mx-auto max-w-[1480px] gutter pt-5 tiny:pt-2 pb-[calc(10rem+env(safe-area-inset-bottom))] sm:pb-[calc(6rem+env(safe-area-inset-bottom))]"
          }
        >
          <Outlet />
        </main>
        {/* PLA-I123-1: the one way to ask with a pointer, on every screen. */}
        {hayPaleta ? <PedirFlotante onAbrir={abrirPaleta} proyectos={proyectos} borrador={borrador} /> : null}
        <ScreenTabBar waiting={waiting} brief={brief} />
        {hayPaleta ? <Paleta abierta={paleta} onAbierta={setPaleta} onBorrador={setBorrador} proyectos={proyectos} pantallas={pantallas} /> : null}
      </div>
    </LiveProvider>
  );
}
