// PLA-I79-11: the read view of an environment («Ficha del entorno», outside Modo experto) and the path on the Entornos
// group. Pure, tested without a browser (test/i79-entornos.test.ts). One row per question the owner asks, each with a
// verdict that comes from a real read and the evidence under it; a row whose fix Plania knows carries the exact patch,
// so «Corregir» can list every write before anything is staged.
import { serviceName, runsText, SEV_ORDER, type Finding } from "./camino.js";
import {
  acceptableId,
  acceptedNow,
  acceptFp,
  detectedWhen,
  entornosWords,
  envChanges,
  healthSuggestion,
  missingFromRecord,
  notLiveYet,
  recordDisagrees,
  touch,
} from "./camino-entornos.js";
import { defineWords, getLanguage, words, type Language } from "./i18n.js";
import type { CaminoEnv, CaminoRead } from "./camino-types.js";

export type Verdict = "cierto" | "revisar" | "falta" | "supuesto" | "aceptado" | "activo" | "apagado";
export type FichaRow = { key: "corre" | "donde" | "datos" | "migra" | "migraciones" | "abre" | "antes"; label: string; value: string; evidence: string; verdict: Verdict; fix: Partial<CaminoEnv> | null };

export const FICHA_WORDS = defineWords({
  es: {
    title: "Ficha del entorno",
    lead: "Lo que Plania leyó, de dónde y si es cierto. Para cambiar algo, abre Modo experto.",
    rows: { corre: "Qué corre", donde: "Dónde", datos: "Con qué datos", migra: "Quién migra", migraciones: "Migraciones", abre: "¿Abre?", antes: "Antes de publicar" },
    verdict: { cierto: "cierto", revisar: "revisar", falta: "falta", supuesto: "supuesto", aceptado: "aceptado", activo: "activo", apagado: "apagado" } as Record<Verdict, string>,
    branchSeen: (b: string) => `La rama ${b} existe en GitHub.`,
    branchMissing: (b: string) => `La rama ${b} no está en GitHub.`,
    hostFile: (f: string) => `Lo dice ${f}.`,
    noServer: "Ningún servidor elegido.",
    noUrl: "Falta la dirección.",
    noDb: "Falta elegir la base.",
    dataGuess: "Plania no sabe qué datos tiene: confírmalo.",
    dataChosen: "Lo elegiste.",
    migraSeen: (f: string) => `${f} lo hace.`,
    migraDiffers: (f: string, seen: string) => `Pero ${f} migra «${seen}».`,
    migraAccepted: (reason: string) => `Aceptado: «${reason}».`,
    migraGuess: "Nadie lo confirmó.",
    countOnBranch: (n: number, b: string) => `${n} en ${b}`,
    countRecord: (n: number) => `${n} según el registro`,
    countMissing: (n: number) => `Faltan ${n} en el registro.`,
    countOff: "El registro no cuadra consigo mismo.",
    countOk: "El registro coincide con el código.",
    countUnread: "No hay registro de este entorno.",
    healthSet: (u: string) => u,
    healthSeen: (u: string) => `El código sirve ${u}; nadie lo revisa al publicar.`,
    healthNone: "Ni ruta de salud ni páginas que abrir.",
    healthPages: (n: number) => `${n} ${n === 1 ? "página" : "páginas"} que abrir`,
    before: (sql: boolean, approve: boolean, copy: boolean) =>
      [approve ? "pide tu aprobación si una migración borra datos" : null, sql ? "revisa el SQL" : "no revisa el SQL", copy ? "copia la base en esta Mac" : null].filter(Boolean).join(" · "),
    beforeEv: "Lo elegiste.",
    fixN: (n: number) => (n === 1 ? "Corregir 1" : `Corregir las ${n}`),
    fixTitle: "Esto se va a cambiar",
    fixLead: "Se prepara como un cambio; nada se guarda hasta que lo revises abajo.",
    fixDo: "Preparar estos cambios",
    fixCancel: "Cancelar",
    open: (n: number, ok: number) => `${n} ${n === 1 ? "cosa" : "cosas"} por revisar${ok ? ` · ${ok} ${ok === 1 ? "aceptada" : "aceptadas"} con razón` : ""}`,
    pathTitle: "De tu rama a la gente",
    pathBranch: "rama",
    pathOpen: "Por revisar en los entornos",
    pathNothing: "Nada por revisar en los entornos.",
  },
  en: {
    title: "Environment card",
    lead: "What Plania read, where from and whether it holds. To change something, open Expert mode.",
    rows: { corre: "What runs", donde: "Where", datos: "Which data", migra: "Who migrates", migraciones: "Migrations", abre: "Does it open?", antes: "Before releasing" },
    verdict: { cierto: "holds", revisar: "check", falta: "missing", supuesto: "assumed", aceptado: "accepted", activo: "on", apagado: "off" } as Record<Verdict, string>,
    branchSeen: (b: string) => `Branch ${b} exists on GitHub.`,
    branchMissing: (b: string) => `Branch ${b} is not on GitHub.`,
    hostFile: (f: string) => `${f} says so.`,
    noServer: "No server picked.",
    noUrl: "The address is missing.",
    noDb: "The database is not picked.",
    dataGuess: "Plania does not know which data it holds: confirm it.",
    dataChosen: "You chose it.",
    migraSeen: (f: string) => `${f} does it.`,
    migraDiffers: (f: string, seen: string) => `But ${f} migrates «${seen}».`,
    migraAccepted: (reason: string) => `Accepted: «${reason}».`,
    migraGuess: "Nobody confirmed it.",
    countOnBranch: (n: number, b: string) => `${n} on ${b}`,
    countRecord: (n: number) => `${n} per the record`,
    countMissing: (n: number) => `${n} missing from the record.`,
    countOff: "The record does not add up.",
    countOk: "The record matches the code.",
    countUnread: "No record for this environment.",
    healthSet: (u: string) => u,
    healthSeen: (u: string) => `The code serves ${u}; nobody checks it after releasing.`,
    healthNone: "No health route and no pages to open.",
    healthPages: (n: number) => `${n} ${n === 1 ? "page" : "pages"} to open`,
    before: (sql: boolean, approve: boolean, copy: boolean) =>
      [approve ? "asks for your approval when a migration deletes data" : null, sql ? "reviews the SQL" : "does not review the SQL", copy ? "copies the database on this Mac" : null].filter(Boolean).join(" · "),
    beforeEv: "You chose it.",
    fixN: (n: number) => (n === 1 ? "Fix 1" : `Fix all ${n}`),
    fixTitle: "This will change",
    fixLead: "It is staged as a change; nothing is saved until you review it below.",
    fixDo: "Stage these changes",
    fixCancel: "Cancel",
    open: (n: number, ok: number) => `${n} ${n === 1 ? "thing" : "things"} to check${ok ? ` · ${ok} accepted with a reason` : ""}`,
    pathTitle: "From your branch to people",
    pathBranch: "branch",
    pathOpen: "To check in the environments",
    pathNothing: "Nothing to check in the environments.",
  },
});
export const fichaWords = (language: Language = getLanguage()) => words(FICHA_WORDS, language);

const PROBLEM: Verdict[] = ["falta", "revisar", "supuesto"];
export const isProblem = (v: Verdict) => PROBLEM.includes(v);

export function fichaRows(e: CaminoEnv, r: CaminoRead, now: Date, language: Language = getLanguage()): FichaRow[] {
  const w = fichaWords(language);
  const ew = entornosWords(language);
  const g = r.discovery?.github.ok ? r.discovery.github : null;
  const branch = e.runs.kind === "branch" ? e.runs.branch : null;
  const facts = branch ? r.discovery?.repo?.[branch] : null;
  const rows: FichaRow[] = [];
  const prod = e.kind === "produccion";

  // Qué corre
  const exists = branch && g ? g.branches.some((b) => b.name === branch) : null;
  const host = facts?.ok ? facts.hosting.find((h) => h.host === e.server.provider) : null;
  rows.push({
    key: "corre",
    label: w.rows.corre,
    value: runsText(e.runs, language),
    evidence: host ? w.hostFile(host.file) : branch ? (exists === false ? w.branchMissing(branch) : exists ? w.branchSeen(branch) : "") : "",
    verdict: exists === false ? "revisar" : "cierto",
    fix: null,
  });

  // Dónde
  const server = e.server.provider ? serviceName(e.server.provider, language) : null;
  rows.push({
    key: "donde",
    label: w.rows.donde,
    value: [server ?? "—", e.url?.replace(/^https?:\/\//, "")].filter(Boolean).join(" · "),
    evidence: !server ? w.noServer : !e.url && e.server.provider !== "mac_service" ? w.noUrl : "",
    verdict: !server ? "falta" : !e.url && e.server.provider !== "mac_service" ? "falta" : "cierto",
    fix: null,
  });

  // Con qué datos
  const d = e.database;
  if (d) {
    const at = d.provider === "local_postgres" && d.name ? `${d.port ? `:${d.port}/` : ""}${d.name}` : d.name;
    const guessed = d.data === "sin_confirmar" || !!e.assumed?.includes("data");
    rows.push({
      key: "datos",
      label: w.rows.datos,
      value: [d.provider ? serviceName(d.provider, language) : "—", at, ew.dataOpts[d.data]].filter(Boolean).join(" · "),
      evidence: !d.provider ? w.noDb : guessed ? w.dataGuess : w.dataChosen,
      verdict: !d.provider ? "falta" : guessed ? "supuesto" : "cierto",
      fix: null,
    });

    // Quién migra
    const seen = detectedWhen(e, r);
    const kind = d.migrate_when === "build" ? "build-lock" : d.migrate_when === "mano" ? "by-hand" : null;
    const acc = kind && prod ? acceptedNow(r.config.accepted, acceptableId(kind, e.id), acceptFp(kind, e, r.config.envs, seen?.value ?? null), now) : null;
    const differs = !!seen?.file && seen.value !== d.migrate_when;
    rows.push({
      key: "migra",
      label: w.rows.migra,
      value: ew.whenOpts[d.migrate_when].name,
      evidence: differs ? w.migraDiffers(seen!.file!, ew.whenOpts[seen!.value].name) : acc ? w.migraAccepted(acc.reason) : seen?.file ? w.migraSeen(seen.file) : seen ? ew.whenPlania : e.assumed?.includes("when") ? w.migraGuess : "",
      verdict: differs ? "revisar" : acc ? "aceptado" : seen ? "cierto" : e.assumed?.includes("when") ? "supuesto" : "cierto",
      fix: differs || (seen && e.assumed?.includes("when") && seen.value !== d.migrate_when) ? { database: { ...d, migrate_when: seen!.value } } : null,
    });

    // Migraciones
    const rec = e.record ? r.plania.envs.find((x) => x.env === e.record) : null;
    const code = facts?.ok ? facts.migrations : null;
    if (code || rec) {
      const missing = rec && code ? missingFromRecord(rec, code.names) : [];
      const off = rec ? recordDisagrees(rec) : null;
      rows.push({
        key: "migraciones",
        label: w.rows.migraciones,
        value: [code && branch ? w.countOnBranch(code.count, branch) : null, rec?.migrations_applied != null ? w.countRecord(rec.migrations_applied) : null].filter(Boolean).join(" · ") || "—",
        evidence: off ? w.countOff : missing.length ? w.countMissing(missing.length) : rec ? w.countOk : w.countUnread,
        verdict: off || missing.length ? "revisar" : "cierto",
        fix: null,
      });
    }
  }

  // ¿Abre?
  if (e.kind !== "versiones") {
    const suggestion = healthSuggestion(e, r);
    const has = !!e.health.url || e.health.pages.length > 0;
    rows.push({
      key: "abre",
      label: w.rows.abre,
      value: [e.health.url, e.health.pages.length ? w.healthPages(e.health.pages.length) : null].filter(Boolean).join(" · ") || "—",
      evidence: has ? "" : suggestion ? w.healthSeen(suggestion) : w.healthNone,
      verdict: has ? "cierto" : "falta",
      fix: !e.health.url && suggestion ? { health: { ...e.health, url: suggestion } } : null,
    });
  }

  // Antes de publicar (production)
  if (prod && d?.provider) {
    const copy = d.backup === "dump" || !!e.assumed?.includes("backup");
    const any = d.sql_review || d.approve_destructive || copy;
    rows.push({ key: "antes", label: w.rows.antes, value: w.before(d.sql_review, d.approve_destructive, copy), evidence: w.beforeEv, verdict: any ? "activo" : "apagado", fix: null });
  }
  return rows;
}

/** The environment after every known fix, and one plain line per write (the same lines the change review shows). */
export function fichaFix(e: CaminoEnv, rows: FichaRow[], language: Language = getLanguage(), nameOf?: (id: string) => string): { next: CaminoEnv; lines: string[] } {
  let next = e;
  for (const row of rows) if (row.fix) next = touch(next, { ...next, ...row.fix });
  return { next, lines: envChanges([e], [next], language, nameOf) };
}

// ---- the path on the Entornos group
export type PathNode = { kind: "branch"; name: string; protected: boolean } | { kind: "env"; id: string; name: string; where: string; db: string; dot: "ok" | "warn" | "bad" | "off"; notLive: boolean };
/** Branch → environment → branch → environment…, in the order of the environments, each branch once. */
export function envPath(r: CaminoRead, F: Finding[], language: Language = getLanguage()): PathNode[] {
  const g = r.discovery?.github.ok ? r.discovery.github : null;
  const out: PathNode[] = [];
  const seen = new Set<string>();
  const ew = entornosWords(language);
  for (const e of r.config.envs) {
    const branch = e.runs.kind === "branch" ? e.runs.branch : null;
    if (branch && !seen.has(branch)) {
      seen.add(branch);
      out.push({ kind: "branch", name: branch, protected: !!g?.branches.find((b) => b.name === branch)?.protected });
    }
    const d = e.database;
    const own = F.filter((f) => f.sec === `env:${e.id}`);
    const live = notLiveYet(e, r.plania.envs);
    out.push({
      kind: "env",
      id: e.id,
      name: e.name,
      where: live ? ew.notLive : [e.server.provider ? serviceName(e.server.provider, language) : "—", e.url?.replace(/^https?:\/\//, "").replace(/\/$/, "")].filter(Boolean).join(" · "),
      db: d?.provider ? [serviceName(d.provider, language), d.provider === "local_postgres" && d.name ? `${d.port ? `:${d.port}/` : ""}${d.name}` : d.name].filter(Boolean).join(" ") : "",
      dot: live ? "off" : own.some((f) => f.sev === "bad") ? "bad" : own.some((f) => f.sev === "warn") ? "warn" : "ok",
      notLive: live,
    });
  }
  return out;
}

/** The environments' open findings, failing first (bad, warn, then info). */
export const envOpen = (F: Finding[]): Finding[] => F.filter((f) => f.sec.startsWith("env:") && f.sev !== "ok").sort((a, b) => SEV_ORDER[a.sev] - SEV_ORDER[b.sev]);
