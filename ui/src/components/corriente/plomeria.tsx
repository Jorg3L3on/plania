// PLA-I62-8, PLA-I126-2: Plomería (/machine), what is under the work: whether Plania can work, what it spends and takes up,
// and the button that fixes it. When all is well it reads at a glance (canvas «Plomería, mejor»):
//   - the state in one sentence and «Parar todo», the same switch the other screens have;
//   - what needs him, each thing once with its button: failed starts (their repeats counted) and a late backup;
//   - each project in one row that says what happens in it, opened in place for what he can do there; the paused ones apart;
//   - the plan with its brake, and the Mac with what can be freed (/machine/limpiar);
//   - folded, what seldom changes: the log, the limits of a run, the accesses, his data and the version.
// Words: lib/plomeria-words.ts. The sentences of a row: lib/plomeria.ts. Styles: maquina-night.css, under .mqn.
import { useId, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, ExternalLinkIcon, PauseIcon, PlayIcon, SquareIcon, TriangleAlertIcon } from "lucide-react";
import { OWNER_CODE_WORDS, isOwnerCode } from "@/components/compania/sheets";
import { SCREEN_QUERY } from "@/components/pantalla/header";
import { ApiError, api, screenApi, type MachinePlumbing, type StopAllResult } from "@/lib/api";
import { planUnknownText, type CompanyProjectRow } from "@/lib/compania";
import { hrefOf, seatName, thousands } from "@/lib/corriente";
import { tableroView } from "@/lib/maquinas";
import { logWords } from "@/lib/calidad";
import { AYUDA, EXPORT_ALL_URL, HELP_REPORT_URL } from "@/lib/ayuda";
import { descarga } from "@/lib/llave";
import { ARRANQUE_WORDS } from "@/lib/arranque";
import { INVENTARIO_PATH, LIMPIAR_PATH, corridas, esperaDe, filaDe, macDe, parte, type Espera, type Fila, type PlomeriaAviso, type PlomeriaProyecto } from "@/lib/plomeria";
import { pesoKb } from "@/lib/limpieza";
import { PLOMERIA } from "@/lib/plomeria-words";
import { slowLine } from "@/lib/maquina-lenta";
import { getLanguage, words, type Language } from "@/lib/i18n";
import { NOVEDADES, versionLine } from "@/lib/version";
import { ACTUALIZAR, pendingKit } from "@/lib/actualizar";
import { ago } from "@/lib/time";
import type { Machine, MachineBackup } from "@/lib/types";
import { Btn, BtnLink, Logo } from "./parts";
import { Head } from "./header";
import { LIMITS_LINK, LIMITS_PATH } from "@/lib/limites";
import { LIMITES_WORDS } from "@/lib/limites-corrida";
import { PLANIA_LIGHT_WORDS, lightLine } from "@/lib/plania-light";
import { LanguageSwitch } from "@/components/language-sync";
import { LimitesCorrida } from "./limites-corrida";
import { CopyCommand } from "@/components/copy-command";
import { claudeMcpAddLine, conectarClaudeWords } from "@/lib/conectar-claude";

/** Plomería's frame, the one its pages share: the places above, the night ground behind. */
export const PlomeriaMarco = ({ children }: { children: ReactNode }) => (
  <div className="cor cn" data-corriente="plomeria">
    <Head view="plomeria" />
    <div className="cor-main">{children}</div>
  </div>
);

export const weekParts = (plumbing: MachinePlumbing) => {
  const w = plumbing.usage.week;
  const rows = [plumbing.usage.asistente, ...plumbing.usage.projects.map((p) => p.usage)];
  const sum = (k: "input" | "output" | "cache_read" | "cache_create") => (w ? (w[k] ?? 0) : rows.reduce((n, u) => n + (u[k] ?? 0), 0));
  return { main: w ? w.used : rows.reduce((n, u) => n + u.used, 0), cache_read: sum("cache_read"), cache_create: sum("cache_create") };
};

type Tone = "ok" | "warn" | "stop";
/**
 * The headline: whether Plania can work and, with nothing to fix, what waits in Te toca. needs: what is shown as a notice;
 * calm: nothing else holds the work (a slow machine does); stopped: what «Parar todo» just closed.
 */
export function plumbingHead(p: MachinePlumbing, language: Language = getLanguage(), more: { needs?: number; waiting?: number; calm?: boolean; stopped?: { closed: number; cancelled: number } | null } = {}): { title: string; sub: string; tone: Tone } {
  const w = words(PLOMERIA, language);
  const on = p.usage.projects.filter((x) => !x.paused).length;
  const can = w.canWork(on, p.usage.projects.length - on);
  const needs = more.needs ?? 0;
  const tail = needs ? ` ${w.needsYou(needs)}` : more.waiting ? ` ${w.whenYouWant(more.waiting)}` : "";
  if (p.company.paused) return { title: w.stoppedTitle, sub: more.stopped ? w.stoppedNow(more.stopped.closed, more.stopped.cancelled) : w.stoppedSub, tone: "stop" };
  if (p.plan.override) return { title: w.overrideTitle, sub: w.overrideSub, tone: "warn" };
  const pct = p.plan.five_hour_pct;
  // No reading of the plan stops new work too (src/runner/limits.ts).
  if (pct === null) return { title: w.unreadTitle, sub: w.unreadSub, tone: "warn" };
  if (pct >= p.plan.guard_pct) return { title: w.brakedTitle, sub: w.brakedSub(Math.round(pct), p.plan.guard_pct), tone: "warn" };
  return { title: needs || more.calm === false ? w.runningTitle : w.fineTitle, sub: `${can}${tail}`, tone: "ok" };
}

// The nightly copy is late after two days, or when its last try failed.
const BACKUP_LATE_MS = 48 * 3600_000;
export const backupLate = (b: MachineBackup | undefined, now = Date.now()): boolean => !!b && (!!b.error || (!!b.attempted_at && (!b.at || now - Date.parse(b.at) > BACKUP_LATE_MS)));

/** A seat by its whole name: this page also names who uses the plan. */
const puesto = (role: string) => (role === "product-owner" ? "Product Owner" : seatName(role));

const stepHref = (project: string, key: string) => `/p/${project}?task=${encodeURIComponent(key)}`;

// P5: «Conectar Claude Code». A token of its own, made on the press and shown this once inside the line to run.
const ConectarClaude = () => {
  const w = conectarClaudeWords();
  const make = useMutation({ mutationFn: api.connectClaudeCode, onError: () => toast.error(w.fallo) });
  return (
    <section className="mqn-col" style={{ gap: 12 }} aria-label={w.titulo} data-block="conectar-claude">
      <div className="mqn-row wrap">
        <div className="mqn-col" style={{ flex: "1 1 300px" }}>
          <b>{w.titulo}</b>
          <p className="mqn-note">{w.texto}</p>
        </div>
        <Btn kind="secondary" small disabled={make.isPending} onClick={() => make.mutate()} data-control="conectar-claude">
          {make.isPending ? w.creando : make.data ? w.otra : w.boton}
        </Btn>
      </div>
      {make.data && (
        <>
          <div className="mqn-cmd">
            <CopyCommand command={claudeMcpAddLine(make.data.url, make.data.secret)} />
          </div>
          <div className="mqn-row wrap">
            <p className="mqn-note mqn-grow">{w.unaVez}</p>
            <Link to="/tokens" className="mqn-link">
              {w.revocar}
            </Link>
          </div>
        </>
      )}
    </section>
  );
};

const OwnerCode = () => {
  const client = useQueryClient();
  const owner = useQuery({ queryKey: ["owner-code"], queryFn: api.ownerCode, staleTime: 60_000 });
  const enrol = useMutation({ mutationFn: api.enrolOwnerCode, onSuccess: () => void client.invalidateQueries({ queryKey: ["owner-code"] }) });
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const enrolled = owner.data?.enrolled ?? null;
  const w = words(PLOMERIA);
  const error = enrol.error instanceof ApiError ? (enrol.error.code === "INVALID_PASSWORD" ? w.wrongPassword : (OWNER_CODE_WORDS[enrol.error.code] ?? w.couldNot(enrol.error.code))) : null;
  return (
    <div className="mqn-col" style={{ gap: 12 }} data-owner-code-row={enrolled ? "1" : "0"}>
      <div className="mqn-row wrap">
        <b>{w.ownerCode}</b>
        <span className="mqn-note">{enrolled == null ? "…" : enrolled ? w.ownerEnrolled : w.ownerNotEnrolled}</span>
        <span className="mqn-grow" />
        <Btn kind="secondary" small className={open ? "blue" : undefined} aria-expanded={open} onClick={() => setOpen((x) => !x)} data-control="codigo-dueno">
          {enrolled ? w.change : w.configure}
        </Btn>
      </div>
      {open && (
        <div className="mqn-inset mqn-col" style={{ gap: 10, padding: 14 }}>
          {!enrol.data && (
            <form
              className="mqn-pl-owner"
              onSubmit={(e) => {
                e.preventDefault();
                if (password) enrol.mutate({ password, code: enrolled ? code : undefined });
              }}
            >
              <div className="mqn-field">
                <label htmlFor="dueno-clave">{w.yourPassword}</label>
                <input id="dueno-clave" type="password" className="mqn-input" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" aria-label={w.password} aria-invalid={error ? true : undefined} />
              </div>
              {enrolled && (
                <div className="mqn-field">
                  <label htmlFor="dueno-codigo">{w.currentCode}</label>
                  <input id="dueno-codigo" inputMode="numeric" maxLength={6} className="mqn-input mono" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="000000" />
                </div>
              )}
              <Btn kind="primary" className="tall" type="submit" disabled={enrol.isPending || !password || (!!enrolled && !isOwnerCode(code))}>
                {w.generateCode}
              </Btn>
            </form>
          )}
          {enrol.data && (
            <>
              <p className="mqn-note">{w.secretLead}</p>
              <p className="mqn-inset mqn-pl-secret" data-owner-secret>
                {enrol.data.secret_base32}
              </p>
            </>
          )}
          {error && <p className="mqn-note bad">{error}</p>}
        </div>
      )}
    </div>
  );
};

// PLA-I2-17: which release this is, with its notes one click away (words in lib/version.ts).
export const ReleaseLine = () => {
  const release = useQuery({ queryKey: ["release"], queryFn: api.releaseInfo, staleTime: 5 * 60_000 });
  if (!release.data) return null;
  const nw = words(NOVEDADES);
  const aw = words(ACTUALIZAR);
  return (
    <span className="cor-text" data-version={release.data.version}>
      <span data-version-line>{versionLine(release.data)}</span>{" "}
      <BtnLink kind="link" to="/novedades" data-control="novedades">
        {nw.link}
      </BtnLink>
      {/* PLA-I2-8: after an update, the owner's kit edits that the release also changed wait on Novedades. */}
      {pendingKit(release.data.last_update) > 0 && (
        <span className="cor-amber" data-kit-pending>
          {" "}· {aw.hint(pendingKit(release.data.last_update))}
        </span>
      )}
    </span>
  );
};

/** While /api/machine is on its way: the shape of the page, in bones. */
export const PlomeriaLeyendo = ({ label }: { label: string }) => (
  <div className="mqn mqn-pl-load" role="status" aria-busy="true" aria-label={label}>
    <span className="mqn-skel" style={{ width: 520, maxWidth: "100%", height: 40 }} />
    <span className="mqn-skel" style={{ width: 680, maxWidth: "100%", height: 18 }} />
    <div className="mqn-grid2">
      <span className="mqn-skel" style={{ height: 220 }} />
      <span className="mqn-skel" style={{ height: 220 }} />
    </div>
    <span className="mqn-skel" style={{ height: 200 }} />
  </div>
);

/** When /api/machine could not be read. */
export const PlomeriaError = ({ text }: { text: string }) => (
  <div className="mqn mqn-pl-error">
    <div className="mqn-state" role="alert">
      <i className="red" aria-hidden>
        <TriangleAlertIcon />
      </i>
      <h2>{text}</h2>
    </div>
  </div>
);

/** One thing that needs him: what happened, why, and the button. */
const Aviso = ({ title, body, children }: { title: string; body: string; children?: ReactNode }) => (
  <section className="mqn-card mqn-pl-alert" aria-label={title} data-aviso>
    <i aria-hidden>
      <TriangleAlertIcon />
    </i>
    <div>
      <h2>{title}</h2>
      <p>{body}</p>
    </div>
    {children && <span className="acts">{children}</span>}
  </section>
);

const AvisoArranque = ({ a }: { a: PlomeriaAviso }) => {
  const w = words(PLOMERIA);
  const said = (words(ARRANQUE_WORDS).fallos as Record<string, { por: string; arregla: string }>)[a.reason];
  const clash = a.held_by !== null;
  return (
    <Aviso title={clash ? w.clashTitle(a.agent, a.held_by!, a.title) : w.noStartTitle(a.agent, a.title)} body={clash ? w.clashBody(a.agent, a.held_by!, a.times) : w.noStartBody(said?.por ?? a.reason, said?.arregla ?? "", a.times)}>
      {a.step && (
        <BtnLink to={stepHref(a.project, a.step.key)} data-control="ver-paso">
          {w.seeStep}
        </BtnLink>
      )}
    </Aviso>
  );
};

/** A row that opens in place: its title, one line of what is inside, and the inside. */
const Plegado = ({ title, sum, block, children }: { title: string; sum?: string; block: string; children: ReactNode }) => {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li data-block={block}>
      <button type="button" className="mqn-pl-fold" aria-expanded={open} aria-controls={id} onClick={() => setOpen((x) => !x)}>
        <b>{title}</b>
        <span>{sum}</span>
        <ChevronDownIcon aria-hidden className={open ? "up" : undefined} />
      </button>
      {open && (
        <div id={id} className="mqn-pl-inside">
          {children}
        </div>
      )}
    </li>
  );
};

type AppRow = ReturnType<typeof tableroView>["rows"][number];
/** A project's app in one word, and in its detail in a sentence. */
function appWords(app: AppRow | undefined): { short: string; long: string; on: boolean } {
  const w = words(PLOMERIA);
  if (!app || app.phase === "no-code") return { short: w.appNone, long: w.appNoneLong, on: false };
  if (!app.configured) return { short: w.appUnset, long: w.appUnsetLong, on: false };
  if (app.phase === "failed") return { short: w.appFailedShort, long: w.appFailedShort, on: false };
  if (app.phase === "starting") return { short: w.appStarting, long: w.appStarting, on: true };
  if (!app.on) return { short: w.appOff, long: w.appOff, on: false };
  return { short: w.appOn, long: app.managed ? w.appOnMac : w.appElsewhere, on: true };
}

type ProyectoProps = {
  p: CompanyProjectRow;
  fila: Fila;
  now: PlomeriaProyecto | undefined;
  wait: Espera;
  app: AppRow | undefined;
  mac: { copies: number; servers: number };
  total: number;
  busy: string | null;
  /** null: no switch here (everything is stopped, or it is not his to change). */
  onPause: ((paused: boolean) => void) | null;
  pausing: boolean;
  onApp: (act: "encender" | "apagar" | "configurar") => void;
};

/** What he can see and do of one project without leaving the page. */
const Detalle = ({ p, now, wait, app, mac, total, busy, onApp }: Omit<ProyectoProps, "fila" | "onPause" | "pausing">) => {
  const w = words(PLOMERIA);
  const a = appWords(app);
  const spent = (now?.spent ?? []).map((s) => ({ who: puesto(s.role), pct: parte(s.used, total) })).filter((s) => s.pct > 0);
  return (
    <div className="mqn-inset mqn-pl-open" data-detalle={p.slug}>
      <dl>
        <div>
          <dt className="mqn-cap">{w.working}</dt>
          {now?.working.length ? (
            now.working.map((x) => (
              <dd key={x.who}>
                {x.who}
                {x.steps.map((s) => (
                  <Link key={s.key} to={stepHref(p.slug, s.key)} className="mqn-link">
                    {s.title}
                  </Link>
                ))}
              </dd>
            ))
          ) : (
            <dd>{w.nobody}</dd>
          )}
        </div>
        <div>
          <dt className="mqn-cap">{w.waitsYouTitle}</dt>
          <dd>
            {wait.n ? w.waitsYou(wait.n, wait.questions) : w.nothingWaits}
            {wait.n > 0 && (
              <Link to={hrefOf({ view: "tetoca" })} className="mqn-link" data-control="ir-te-toca">
                {w.goTeToca}
              </Link>
            )}
          </dd>
        </div>
        <div>
          <dt className="mqn-cap">{w.itsApp}</dt>
          <dd>
            {a.long}
            <span className="mqn-row" style={{ gap: 16 }}>
              {a.on && app?.url && (
                <a className="mqn-link" href={app.url} target="_blank" rel="noreferrer" data-control="abrir-app">
                  <ExternalLinkIcon aria-hidden /> {w.appOpen}
                </a>
              )}
              {app?.configured && (!a.on || app.managed) && (
                <Btn kind="link" disabled={busy === `app:${p.slug}`} onClick={() => onApp(a.on ? "apagar" : "encender")} data-control="app-switch">
                  {a.on ? w.appTurnOff : w.appTurnOn}
                </Btn>
              )}
              {app && !app.configured && app.phase !== "no-code" && (
                <Btn kind="link" disabled={busy === `app:${p.slug}`} onClick={() => onApp("configurar")} data-control="configurar-app">
                  {w.appConfigure}
                </Btn>
              )}
            </span>
          </dd>
        </div>
        <div>
          <dt className="mqn-cap">{w.onYourMac}</dt>
          <dd>
            {w.projectMac(mac.copies, mac.servers)}
            {mac.copies + mac.servers > 0 && (
              <Link to={LIMPIAR_PATH} className="mqn-link">
                {w.seeInClean}
              </Link>
            )}
          </dd>
        </div>
      </dl>
      <div className="mqn-pl-open-foot">
        <span className="mqn-note">{spent.length ? w.whoSpent(spent.map((s) => `${s.who} ${s.pct} %`).join(", ")) : w.nobodySpent}</span>
        <BtnLink to={`/p/${p.slug}`} className="small">
          {w.openProject(p.title)}
        </BtnLink>
      </div>
    </div>
  );
};

const Proyecto = ({ fila, onPause, pausing, ...rest }: ProyectoProps) => {
  const { p, total, app } = rest;
  const w = words(PLOMERIA);
  const [open, setOpen] = useState(false);
  const id = useId();
  const a = appWords(app);
  return (
    <li data-switch={p.slug} data-tone={fila.tone}>
      <div className={`mqn-pl-proj ${p.paused ? "paused" : ""}`}>
        <button type="button" className="row" aria-expanded={open} aria-controls={id} onClick={() => setOpen((x) => !x)}>
          <Logo slug={p.slug} title={p.title} size={p.paused ? "sm" : undefined} />
          <b>{p.title}</b>
          <span className="what">
            <i aria-hidden className={`mqn-dot ${fila.tone}`} />
            <span>
              <span>{fila.line}</span>
              {fila.sub && <small>{fila.sub}</small>}
            </span>
          </span>
          {!p.paused && (
            <>
              <span className="mqn-mono pct">
                <span className="mqn-sr">{w.thisWeek}: </span>
                {parte(p.usage.used, total)} %
              </span>
              <span className={`app ${a.on ? "on" : ""}`}>
                <span className="mqn-sr">{w.app}: </span>
                {a.short}
              </span>
            </>
          )}
          <ChevronDownIcon aria-hidden className={open ? "up" : undefined} />
        </button>
        {onPause && (
          <span className="act">
            <Btn kind={p.paused ? "link" : "secondary"} small={!p.paused} disabled={pausing} onClick={() => onPause(!p.paused)} aria-label={p.paused ? w.resumeOf(p.title) : w.pauseOf(p.title)} data-control={p.paused ? "reanudar-proyecto" : "pausar-proyecto"}>
              {p.paused ? <PlayIcon aria-hidden /> : <PauseIcon aria-hidden />}
              {p.paused ? w.resume : w.pause}
            </Btn>
          </span>
        )}
      </div>
      {open && (
        <div id={id}>
          <Detalle {...rest} />
        </div>
      )}
    </li>
  );
};

export const Plomeria = ({ plumbing, machine }: { plumbing: MachinePlumbing; machine: Pick<Machine, "items" | "findings" | "backup"> }) => {
  const client = useQueryClient();
  const w = words(PLOMERIA);
  const ayuda = words(AYUDA);
  const canEdit = plumbing.viewer?.can_edit_limits ?? true;
  const { company, plan } = plumbing;
  const [asking, setAsking] = useState(false);
  const [guard, setGuard] = useState<string | null>(null);
  const [logAll, setLogAll] = useState(false);
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["machine"] });
    void client.invalidateQueries({ queryKey: ["company"] });
    void client.invalidateQueries({ queryKey: ["maquinas-tablero"] });
  };
  const titles = new Map(plumbing.usage.projects.map((p) => [p.slug, p.title]));
  const stop = useMutation({ mutationFn: () => screenApi.stopAll(), onSuccess: () => setAsking(false), onError: () => toast.error(w.switchFailed), onSettled: refresh });
  const resume = useMutation({ mutationFn: () => api.setCompanyPaused(false), onSuccess: () => (toast(w.companyRunning), stop.reset()), onError: () => toast.error(w.switchFailed), onSettled: refresh });
  const projectSwitch = useMutation({
    mutationFn: ({ slug, paused }: { slug: string; paused: boolean }) => api.setProjectPaused(slug, paused),
    onSuccess: (r) => toast((r.paused ? w.projectPaused : w.projectResumed)(titles.get(r.project) ?? r.project)),
    onError: () => toast.error(w.switchFailed),
    onSettled: refresh,
  });
  const saveGuard = useMutation({
    mutationFn: (v: number) => api.setRunnerSettings({ plan_guard_pct: v }),
    onSuccess: () => (toast(w.saved), setGuard(null), refresh()),
    onError: () => toast.error(w.saveFailed),
  });
  const override = useMutation({ mutationFn: (on: boolean) => api.setRunnerSettings({ guard_override: on }), onSuccess: (_r, on) => (toast(on ? w.overrideOn : w.overrideOff), refresh()), onError: () => toast.error(w.saveFailed) });
  const tablero = useQuery({ queryKey: ["maquinas-tablero"], queryFn: () => api.tablero(), refetchInterval: 15_000, retry: 1 });
  const tv = tablero.data ? tableroView(tablero.data) : null;
  const [busy, setBusy] = useState<string | null>(null);
  const appRun = useMutation({
    mutationFn: async (x: { key: string; call: () => Promise<unknown> }) => x.call(),
    onMutate: (x) => setBusy(x.key),
    onError: () => toast.error(w.appFailed),
    onSettled: () => (setBusy(null), refresh(), void client.invalidateQueries({ queryKey: ["maquinas"] })),
  });
  // What waits on him is Te toca's own read: the same cards, the same count.
  const screen = useQuery({ queryKey: SCREEN_QUERY, queryFn: screenApi.read, refetchInterval: 30_000, staleTime: 5_000 });
  const cards = screen.data?.cards ?? [];

  const pct = plan.five_hour_pct;
  const high = pct !== null && pct >= plan.guard_pct;
  const braked = (high || pct === null) && !plan.override;
  const notices = company.paused ? [] : (plumbing.now?.notices ?? []);
  const late = backupLate(machine.backup);
  // PLA-I92-6: why runs wait when the machine is overloaded, and that clicks may take a while when writes stall.
  const slow = slowLine(plumbing.load);
  const head = plumbingHead(plumbing, undefined, { needs: notices.length + (late ? 1 : 0), waiting: screen.data?.waiting, calm: !slow, stopped: stop.data ? cuenta(stop.data) : null });
  // The title goes amber when nothing new starts: everything stopped, or the brake on (not when it is ignored).
  const amber = company.paused || braked;

  const total = [plumbing.usage.asistente.used, ...plumbing.usage.projects.map((p) => p.usage.used)].reduce((a, b) => a + b, 0);
  const mac = macDe(machine.items);
  const free = plumbing.cleanup;
  const rows = plumbing.usage.projects.map((p) => {
    const now = plumbing.now?.projects.find((x) => x.slug === p.slug);
    const wait = esperaDe(cards, p.slug);
    return { p, now, wait, fila: filaDe({ now, wait, paused: p.paused, stopped: company.paused && !p.paused, braked }) };
  });
  const project = ({ p, now, wait, fila }: (typeof rows)[number]) => (
    <Proyecto
      key={p.slug}
      p={p}
      now={now}
      wait={wait}
      fila={fila}
      app={tv?.rows.find((r) => r.project === p.slug)}
      mac={macDe(machine.items.filter((i) => i.project === p.slug))}
      total={total}
      busy={busy}
      pausing={projectSwitch.isPending && projectSwitch.variables.slug === p.slug}
      onPause={canEdit && !company.paused ? (paused) => projectSwitch.mutate({ slug: p.slug, paused }) : null}
      onApp={(act) => appRun.mutate({ key: `app:${p.slug}`, call: () => (act === "configurar" ? api.configurar(p.slug) : api.prueba(p.slug, act)) })}
    />
  );
  const on = rows.filter((r) => !r.p.paused);
  const paused = rows.filter((r) => r.p.paused);

  const gv = guard === null ? null : Number(guard);
  const guardValid = gv !== null && Number.isInteger(gv) && gv >= 0 && gv <= 100;
  const log = corridas(plumbing.log);
  const failed = plumbing.log.filter((x) => x.status === "fail" && !x.resolved).length;
  const first = notices[0];
  const logSum = !log.length ? w.nothingRan : first ? w.logNoStart(first.agent, first.times, first.title) : failed ? w.logFailed(failed) : w.logFine;
  const lightText = lightLine(plumbing.light ?? null);
  const s = plumbing.settings;
  const follow = (
    <label className="mqn-pl-over" data-inline-ok>
      <input type="checkbox" className="mqn-toggle" checked={plan.override === true} disabled={!canEdit || override.isPending} onChange={(e) => override.mutate(e.target.checked)} data-control="seguir-sin-guardia" />
      <span>{w.overrideLabel}</span>
    </label>
  );
  return (
    <div className="mqn mqn-pl nv-page" data-plomeria={head.tone}>
      <section className="mqn-pl-hero" aria-label={w.stateLabel}>
        <div>
          <h1 className={amber ? "amber" : undefined} data-pl-head>
            {head.title}
          </h1>
          <p className="mqn-lead">{head.sub}</p>
          {slow && (
            <p className="mqn-note" role="status" data-maquina-lenta>
              <b className="mqn-ink">{slow.label}</b>: {slow.text}
            </p>
          )}
        </div>
        {canEdit &&
          (company.paused ? (
            <Btn kind="primary" className="big" disabled={resume.isPending} onClick={() => resume.mutate()} data-control="reanudar-compania">
              <PlayIcon aria-hidden />
              {w.resumeCompany}
            </Btn>
          ) : (
            !asking && (
              <Btn kind="danger" className="big" onClick={() => setAsking(true)} data-control="parar-todo">
                <SquareIcon aria-hidden />
                {w.stopCompany}
              </Btn>
            )
          ))}
      </section>
      {asking && !company.paused && (
        <section className="mqn-card mqn-pl-confirm" role="alertdialog" aria-label={w.stopQuestion} data-confirm="company">
          <div>
            <h2>{w.stopQuestion}</h2>
            <p>{w.stopBody(plumbing.runs.live.length, plumbing.runs.queued.length)}</p>
          </div>
          <span className="acts">
            <Btn autoFocus onClick={() => setAsking(false)}>
              {w.cancel}
            </Btn>
            <Btn kind="danger" disabled={stop.isPending} onClick={() => stop.mutate()} data-control="parar-todo-si">
              {w.yesStop}
            </Btn>
          </span>
        </section>
      )}
      {notices.map((a) => (
        <AvisoArranque key={`${a.project}:${a.agent}:${a.step?.key ?? ""}`} a={a} />
      ))}
      {late && (
        <Aviso title={w.backupTitle} body={w.backupBody(machine.backup?.at ? ago(machine.backup.at, Date.now()) : null)}>
          <BtnLink to={INVENTARIO_PATH}>{w.backupSee}</BtnLink>
        </Aviso>
      )}
      <div className="mqn-pl-two">
        <section className="mqn-card mqn-pl-projs" aria-label={w.projectsTitle} data-block="proyectos">
          <h2 className="mqn-h3">{w.projectsTitle}</h2>
          {on.length > 0 && (
            <div className={`mqn-pl-cols ${canEdit && !company.paused ? "act" : ""}`} aria-hidden>
              <span>{w.thisWeek}</span>
              <span>{w.app}</span>
            </div>
          )}
          <ul className="mqn-list">{on.map(project)}</ul>
          {paused.length > 0 && (
            <>
              <h3>{w.paused(paused.length)}</h3>
              <ul className="mqn-list">{paused.map(project)}</ul>
            </>
          )}
          <div className="mqn-pl-projs-foot">
            <p className="mqn-note sm">{w.weekTotal(thousands(weekParts(plumbing).main), parte(plumbing.usage.asistente.used, total))}</p>
            {tv && tv.stoppable.length > 1 && (
              <Btn kind="link" disabled={busy === "todo"} onClick={() => appRun.mutate({ key: "todo", call: () => Promise.all(tv.stoppable.map((slug) => api.prueba(slug, "apagar"))) })} data-control="apagar-todo">
                {w.stopAllApps}
              </Btn>
            )}
          </div>
        </section>
        <div className="mqn-pl-side">
          <section className="mqn-card mqn-pl-sidecard" aria-label={w.planTitle} data-block="freno">
            <div className="mqn-row base">
              <h2 className="mqn-h3 mqn-grow">{w.planTitle}</h2>
              <span className="mqn-note">{w.planWindow}</span>
            </div>
            <p className={`mqn-pl-num ${high ? "amber" : ""}`}>
              {pct === null ? "—" : Math.round(pct)}
              {pct !== null && <small> %</small>}
            </p>
            <div className="mqn-pl-meter" role="img" aria-label={pct === null ? planUnknownText() : w.planBar(Math.round(pct), plan.guard_pct)}>
              <i className={high ? "amber" : undefined} style={{ width: `${Math.min(100, pct ?? 0)}%` }} />
              <u style={{ left: `${plan.guard_pct}%` }} />
            </div>
            <p className="mqn-txt">{pct === null ? planUnknownText() : company.paused ? w.planStopped : plan.override ? w.planOverride(plan.guard_pct) : high ? w.planHigh(plan.guard_pct) : w.planRoom(plan.guard_pct)}</p>
            {(high || plan.override || guard !== null) && follow}
            {guard === null ? (
              <div className="mqn-pl-line">
                <span className="mqn-note">{w.planWeek(plan.seven_day_pct === null ? null : Math.round(plan.seven_day_pct))}</span>
                {canEdit && (
                  <Btn small onClick={() => setGuard(String(plan.guard_pct))} data-control="mover-guardia">
                    {w.moveBrake}
                  </Btn>
                )}
              </div>
            ) : (
              <form
                className="mqn-pl-brakeform"
                aria-label={w.moveBrake}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (guardValid) saveGuard.mutate(gv!);
                }}
                data-guard-form
              >
                <div className="mqn-field">
                  <label htmlFor="freno-pct">{w.brakeField}</label>
                  <input id="freno-pct" inputMode="numeric" className="mqn-input mono" value={guard} onChange={(e) => setGuard(e.target.value)} aria-invalid={guardValid ? undefined : true} autoFocus />
                </div>
                <Btn className="tall blue" type="submit" disabled={!guardValid || saveGuard.isPending} data-control="guardar-freno">
                  {w.save}
                </Btn>
                <Btn kind="quiet" className="tall" onClick={() => setGuard(null)}>
                  {w.cancel}
                </Btn>
              </form>
            )}
          </section>
          <section className="mqn-card mqn-pl-sidecard" aria-label={w.macTitle} data-block="mac">
            <h2 className="mqn-h3">{w.macTitle}</h2>
            <p className="mqn-pl-num">
              {pesoKb(mac.kb).split(" ")[0]}
              <small> {pesoKb(mac.kb).split(" ")[1]}</small>
            </p>
            <p className="mqn-txt">{w.macHolds(mac.copies, mac.bases, mac.servers)}</p>
            {/* An older server does not say what is free: the page that cleans is still one click away. */}
            <div className="mqn-pl-line">
              <span>{free?.copies ? w.macFree(pesoKb(free.kb)) : w.macNothing}</span>
              <BtnLink to={LIMPIAR_PATH} kind={free?.copies ? "secondary" : "link"} className="small" data-control="limpiar">
                {free?.copies ? w.macClean : w.macSeeAll}
              </BtnLink>
            </div>
            {(machine.findings?.length ?? 0) > 0 && (
              <div className="mqn-pl-line">
                <span>{w.macNotices(machine.findings.length)}</span>
                <BtnLink to={INVENTARIO_PATH} kind="link">
                  {w.macSeeNotices}
                </BtnLink>
              </div>
            )}
            <p className={`mqn-pl-backup ${late ? "late" : ""}`}>
              {late ? <TriangleAlertIcon aria-hidden /> : <CheckIcon aria-hidden className={machine.backup?.at ? undefined : "none"} />}
              {late ? w.backupLate : machine.backup?.at ? w.backupOk : w.backupNone}
            </p>
          </section>
        </div>
      </div>
      <section className="mqn-pl-more" aria-label={w.moreLabel}>
        <ul>
          <Plegado title={w.logTitle} sum={logSum} block="bitacora">
            {log.length === 0 ? (
              <p className="mqn-note">{w.nothingRan}</p>
            ) : (
              <ul className="mqn-list">
                {(logAll ? log : log.slice(0, 5)).map(({ run, times }) => {
                  const bad = run.status === "fail" && !run.resolved;
                  const said: Record<string, string> = { ok: w.runOk, stopped: w.runStopped, skipped: w.runSkipped, running: w.runRunning };
                  const held = bad ? notices.find((a) => a.held_by && a.project === run.project && a.step?.key === run.ticket)?.held_by : null;
                  const what = held ? w.logHeld(held) : run.resolved ? w.runResolved : run.status === "fail" ? logWords(run.summary) : (said[run.status] ?? run.status);
                  return (
                    <li key={run.id} className="mqn-pl-log" data-run={run.status}>
                      <i aria-hidden className={`mqn-dot ${bad ? "amber" : run.status === "running" ? "violet" : run.status === "ok" ? "green" : ""}`} />
                      <span>
                        <span>
                          {puesto(run.role)} · {(titles.get(run.project) ?? run.project) || w.allProjects}
                        </span>
                        <small>
                          {what}
                          {times > 1 ? ` · ${w.times(times)}` : ""}
                        </small>
                      </span>
                      {run.ticket && titles.has(run.project) && (
                        <Link to={stepHref(run.project, run.ticket)} className="mqn-link">
                          {w.seeStep}
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {log.length > 5 && (
              <Btn kind="link" style={{ alignSelf: "flex-start" }} onClick={() => setLogAll((x) => !x)} data-control="bitacora">
                {logAll ? w.seeLess : w.seeAll}
              </Btn>
            )}
          </Plegado>
          <Plegado title={w.limitsTitle} sum={words(LIMITES_WORDS).resumen(s.max_turns, s.timeout_minutes, s.cooldown_minutes)} block="limites">
            <LimitesCorrida settings={s} canEdit={canEdit} onSaved={refresh} />
          </Plegado>
          <Plegado title={w.accessTitle} sum={w.accessSum} block="accesos">
            <ConectarClaude />
            <hr className="mqn-hr" />
            <OwnerCode />
          </Plegado>
          <Plegado title={w.dataTitle} sum={w.dataSum} block="datos">
            {/* PLA-I2-18: two downloads; the owner decides what to do with each file. */}
            <section className="mqn-col" style={{ gap: 10 }} aria-label={ayuda.title} data-block="ayuda">
              <div className="mqn-pl-downloads">
                <div>
                  <a className="mqn-link" {...descarga(EXPORT_ALL_URL)} data-control="exportar-todo">
                    {ayuda.exportAll}
                  </a>
                  <span className="mqn-note sm">{ayuda.exportAllCap}</span>
                </div>
                <div>
                  <a className="mqn-link" {...descarga(HELP_REPORT_URL)} data-control="informe-ayuda">
                    {ayuda.report}
                  </a>
                  <span className="mqn-note sm">{ayuda.reportCap}</span>
                </div>
              </div>
              <p className="mqn-note sm">{ayuda.leaveCap}</p>
            </section>
            <hr className="mqn-hr" />
            <div className="mqn-pl-meta">
              <ReleaseLine />
              {/* Plania Light: whether the read-only copy goes out, and what stopped the last send. */}
              {lightText && (
                <span className="cor-text" data-light={plumbing.light?.blocked.length ? "blocked" : plumbing.light?.error ? "failed" : "ok"}>
                  <b>{words(PLANIA_LIGHT_WORDS).title}</b> · {lightText}
                </span>
              )}
              {/* PLA-I2-10: one language for the screen and the brief. */}
              <LanguageSwitch />
            </div>
          </Plegado>
          <li>
            {/* PLA-I2-7: the page of limits. */}
            <Link to={LIMITS_PATH} className="mqn-pl-fold" data-control="limites">
              <b>{LIMITS_LINK}</b>
              <span />
              <ChevronRightIcon aria-hidden />
            </Link>
          </li>
        </ul>
      </section>
    </div>
  );
};

/** What «Parar todo» closed and what it took out of the line. */
const cuenta = (r: StopAllResult): { closed: number; cancelled: number } => {
  const cancelled = r.stopped.filter((x) => x.kind === "queued").length;
  return { closed: r.stopped.length - cancelled, cancelled };
};
