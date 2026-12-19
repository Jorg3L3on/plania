import { useQuery, useQueryClient } from "@tanstack/react-query";
import { forgetReads } from "@/lib/last-read";
import { BellIcon, CloudOffIcon, CpuIcon, EllipsisIcon, FlameIcon, GaugeIcon, InboxIcon, KeyRoundIcon, LogOutIcon, SmartphoneIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { HeaderNav, Logo, ScreenHeaderNav, ScreenTabBar, TabBar, type NavCounts } from "@/components/main-nav";
import { ScreenSwitch, useNewScreen } from "@/components/pantalla/setting";
import { SCREEN_QUERY } from "@/components/pantalla/header";
import { SCREEN_PATHS } from "@/lib/pantalla";
import { Paleta, PaletaBoton, useAtajoPaleta } from "@/components/paleta/paleta";
import { navItems } from "@/lib/compania";
import { paletaWords } from "@/lib/paleta";
import { listedProjects } from "@/lib/proyectos-visibles";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ThemeChoices } from "@/components/theme-toggle";
import { api, screenApi } from "@/lib/api";
import { disablePush, enablePush, PushError, pushHint, pushStatus, type PushStatus } from "@/lib/push";
import { LiveProvider, useLive } from "@/lib/live";
import { cn } from "@/lib/utils";
import { words } from "@/lib/i18n";
import { SHELL } from "@/lib/shell-words";

// On a phone only the dot shows; the label stays for screen readers.
function LiveIndicator() {
  const { connected, online } = useLive();
  const w = words(SHELL);
  const label = !online ? w.offline : connected ? w.live : w.reconnecting;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="flex min-h-9 items-center gap-1.5 px-1 text-xs text-muted-foreground" role="status">
          <span className={cn("size-2 rounded-full", connected && online ? "bg-status-done" : "bg-status-idle")}>
            {connected && online && <span className="block size-2 animate-ping rounded-full bg-status-done/60" />}
          </span>
          <span className="sr-only sm:not-sr-only">{label}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>
        {!online
          ? w.offlineTip
          : connected ? w.liveTip : w.reconnectingTip}
      </TooltipContent>
    </Tooltip>
  );
}

// Shown under the header while the device has no network; the cached app still opens.
function OfflineBanner() {
  const { online } = useLive();
  const w = words(SHELL);
  if (online) return null;
  return (
    <div className="flex items-center justify-center gap-2 border-b bg-status-idle/15 px-4 py-1.5 text-xs text-muted-foreground" role="status">
      <CloudOffIcon className="size-3.5" aria-hidden />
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
    <div className="flex items-center justify-center gap-3 border-b bg-status-idle/15 px-4 py-1.5 text-xs text-muted-foreground" role="status" data-live="stale">
      <span>{w.staleBanner}</span>
      <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => window.location.reload()} data-control="live-reload">
        {w.reload}
      </Button>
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
      if (next.state === "on") toast(w.pushOn);
      else if (!on && next.state !== "off") toast.error(pushHint(next) ?? w.pushNotOn);
    } catch (e) {
      toast.error(e instanceof PushError ? e.message : w.pushFailed);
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
    >
      <BellIcon />
      <span className="flex-1">{w.pushLabel}</span>
      <Switch checked={on} tabIndex={-1} aria-hidden className="pointer-events-none" />
      {hint && <span className="basis-full pl-6 text-xs text-muted-foreground">{hint}</span>}
    </DropdownMenuItem>
  );
}

// PLA-I30-2: everything that is not one of the four destinations lives in this menu, on every width:
// agent tokens (the old key icon), Plania Light, push, theme and logout.
// PLA-I86-11: with «Pantalla nueva» on, Bandeja, Progreso and Máquina live here too; the switch is here either way.
function MoreMenu({ onLogout, moved, counts }: { onLogout: () => void; moved: boolean; counts: NavCounts }) {
  const navigate = useNavigate();
  const w = words(SHELL);
  const nav = new Map(navItems().map((x) => [x.to, x.label]));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={w.more}>
          <EllipsisIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-64">
        {moved && (
          <>
            <DropdownMenuItem onSelect={() => navigate("/inbox")} data-menu="bandeja">
              <InboxIcon /> <span className="flex-1">{nav.get("/inbox")}</span>
              {counts.inbox > 0 && <span className="rounded-full bg-orange-500 px-1.5 text-[11px] font-semibold text-white tabular-nums">{counts.inbox}</span>}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate("/progreso")} data-menu="progreso">
              <FlameIcon /> {nav.get("/progreso")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate("/machine")} data-menu="maquina">
              <CpuIcon /> <span className="flex-1">{nav.get("/machine")}</span>
              {counts.chores > 0 && <span className="rounded-full bg-muted px-1.5 text-[11px] text-muted-foreground tabular-nums">{counts.chores}</span>}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        {/* AUDIT-5: the quality scoreboard is not one of the five destinations, so it lives here. */}
        <DropdownMenuItem onSelect={() => navigate("/calidad")}>
          <GaugeIcon /> {w.quality}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate("/tokens")}>
          <KeyRoundIcon /> {w.tokens}
        </DropdownMenuItem>
        {/* Plania Light: connect this Plania to the owner's own Light (src/light/settings.ts). */}
        <DropdownMenuItem onSelect={() => void navigate("/light")} data-menu="light">
          <SmartphoneIcon /> {w.light}
        </DropdownMenuItem>
        <PushSwitch />
        <ScreenSwitch />
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{w.theme}</DropdownMenuLabel>
        <ThemeChoices />
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onLogout}>
          <LogOutIcon /> {w.logout}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppShell() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // PLA-29: Compañía (/ceo) is the building itself: it runs edge to edge under the header, with no gutter or
  // max width around it. The phone keeps room for the tab bar.
  // PLA-I62: La corriente (Compañía) and Plomería (/machine) too.
  // PLA-I86-11: the new screen's three places too.
  const path = useLocation().pathname;
  const fullBleed = ["/ceo", "/machine"].includes(path) || ([SCREEN_PATHS.teToca, SCREEN_PATHS.pedir] as string[]).includes(path);
  const nueva = useNewScreen();
  // Te toca's count in the nav: the same read its page shows (only fetched with the switch on).
  const screenRead = useQuery({ queryKey: SCREEN_QUERY, queryFn: screenApi.read, enabled: nueva, refetchInterval: 30_000, staleTime: 5_000 });
  const waiting = screenRead.data?.cards.length ?? 0;
  // The Bandeja badge and Máquina's quiet Limpieza count; live changes refresh them.
  const inbox = useQuery({ queryKey: ["inbox"], queryFn: () => api.inbox(), staleTime: 15_000 });
  const counts = { inbox: inbox.data?.count ?? 0, chores: inbox.data?.chores ?? 0 };
  // ADR 0008: the Pedir palette, from every screen (⌘K / Ctrl+K, or the header's button). It exists once there is a
  // project to ask; its projects are Inicio's (the same cache), its screens Inicio and the main nav.
  const projects = useQuery({ queryKey: ["projects"], queryFn: api.projects });
  const proyectos = useMemo(() => listedProjects(projects.data ?? []).map((p) => ({ slug: p.slug, title: p.title })), [projects.data]);
  const pantallas = useMemo(() => [{ to: "/", label: paletaWords().inicio }, ...navItems()], []);
  const [paleta, setPaleta] = useState(false);
  const abrirPaleta = useCallback(() => setPaleta(true), []);
  const hayPaleta = proyectos.length > 0;
  useAtajoPaleta(paleta, setPaleta, hayPaleta);

  async function logout() {
    await api.logout();
    queryClient.clear();
    forgetReads(); // PLA-74
    navigate("/login", { replace: true });
  }

  return (
    <LiveProvider>
      <div className="relative isolate min-h-svh overflow-x-clip bg-background">
        {/* Two slow, blurred colour fields give the ground some depth. Decorative only. */}
        <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
          <div className="absolute -top-44 -left-36 size-[620px] animate-orb-drift rounded-full bg-[radial-gradient(closest-side,var(--orb-1),transparent)]" />
          <div className="absolute top-32 -right-52 size-[700px] animate-orb-drift rounded-full bg-[radial-gradient(closest-side,var(--orb-2),transparent)] [animation-delay:-4s]" />
        </div>
        {/* In a home-screen app the page runs under the status bar and beside the notch: pad for both. */}
        <header className="sticky top-0 z-10 border-b bg-background/70 pt-[env(safe-area-inset-top)] backdrop-blur-md">
          <div className="mx-auto flex h-12 max-w-[1480px] items-center justify-between gap-2 gutter">
            <Logo />
            <div className="flex min-w-0 items-center gap-1 sm:gap-2">
              {nueva ? <ScreenHeaderNav waiting={waiting} /> : <HeaderNav counts={counts} />}
              {/* PLA-I86-11: with the new screen on, its own Pedir tab carries ⌘K; one Pedir in the header, not two. */}
              {hayPaleta && !nueva ? <PaletaBoton onAbrir={abrirPaleta} /> : null}
              {/* PLA-31: a page may put its own control here (Compañía's Asistente on Oficina). */}
              <div id="shell-actions" className="flex items-center empty:hidden" />
              <LiveIndicator />
              <MoreMenu onLogout={logout} moved={nueva} counts={counts} />
            </div>
          </div>
          <OfflineBanner />
          <StaleBanner />
        </header>
        <main
          data-full-bleed={fullBleed || undefined}
          className={
            fullBleed
              ? "pb-[calc(4.5rem+env(safe-area-inset-bottom))] sm:pb-0"
              : "mx-auto max-w-[1480px] gutter pt-5 tiny:pt-2 pb-[calc(4.5rem+env(safe-area-inset-bottom))] sm:pb-[max(1.25rem,env(safe-area-inset-bottom))]"
          }
        >
          <Outlet />
        </main>
        {nueva ? <ScreenTabBar waiting={waiting} /> : <TabBar counts={counts} />}
        {hayPaleta ? <Paleta abierta={paleta} onAbierta={setPaleta} proyectos={proyectos} pantallas={pantallas} /> : null}
      </div>
    </LiveProvider>
  );
}
