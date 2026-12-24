// PLA-I125-6: the words of «Detalles» (how one photo was taken, for whoever programs) and of a project's camera in
// Ajustes (canvas «Fotos V2», boards 19 and 18). What they say was read by the server (src/captures/detalles.ts); why and
// whose turn it is are the same sentences the review's card uses (lib/escalera.ts, lib/sala.ts). No "@/" imports: a test
// reads this file with node.
import { FALLBACK_LOCALES } from "./locale.js";
import { defineWords, getLanguage, words, type Language } from "./i18n.js";
import { escaleraWords } from "./escalera.js";
import { cuandoProbo } from "./resultado.js";
import { SALA_WORDS } from "./sala.js";
import type { SalaRead } from "./sala-types.js";

type Reason = NonNullable<SalaRead["reason"]>;
type Owner = NonNullable<SalaRead["owner"]>;
type Paso = "room" | "sign_in" | "open" | "ready" | "photo";

/** Mirror of the server's (src/captures/detalles.ts). */
export type Detalles = {
  id: string;
  page: string;
  path: string;
  taken_at: string;
  commit: string | null;
  confirmed: boolean;
  dirty: boolean;
  given: boolean;
  state: string | null;
  account?: string | null;
  data: string | null;
  size: { viewport: string; width: number | null; height: number | null; whole: boolean | null; full: number | null };
  error: string | null;
  reason: Reason | null;
  owner: Owner | null;
  page_errors: string[];
  failed_requests: { url: string; status: number | null; error: string | null }[];
  bars: number | null;
  timings: { what: Paso; ms: number }[];
  command: string | null;
};
export type SinFoto = { page: string; path: string; viewports: string[]; reason: Reason | null; owner: Owner | null; at: string };
export type CamaraRead = {
  settings: boolean;
  at: string | null;
  ok: number;
  took: number | null;
  failed: SinFoto[];
  rooms: { initiative: string; reason: Reason; owner: Owner; at: string }[];
  rehearsal: { at: string; ok: boolean; total: number; passed: number; error: boolean; failed: { name: string; owner: Owner | null }[] } | null;
};

const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;

export const CAMARA_WORDS = defineWords({
  es: {
    detalles: "Detalles",
    para: "Para quien programa: cómo se tomó esta foto",
    reading: "Leyendo cómo se tomó…",
    noRead: "No se pudo leer cómo se tomó esta foto.",
    shows: "Qué muestra",
    happened: "Qué pasó al tomarla",
    times: "Tiempos",
    again: "Repetirla tú",
    againText: "Toma la misma foto en una copia limpia de la misma versión y la deja en un archivo. La de Plania no cambia.",
    copy: "Copiar",
    copied: "Copiado",
    row: { version: "Versión", state: "Situación", account: "Cuenta", data: "Datos", size: "Tamaño", page: "Pantalla", taken: "Tomada", errors: "Errores de la página", requests: "Pedidos fallidos", bars: "Barras fijas", result: "Resultado" },
    confirmed: "confirmada en su propia copia",
    notConfirmed: "la tomó quien la construía, en su copia de trabajo",
    dirty: "con cambios sin entregar",
    given: "La entregó quien construye; no la tomó la cámara de Plania.",
    noCommit: "No se sabe de qué versión es.",
    noState: "La pantalla tal como abre",
    signedOut: "Sin entrar",
    unknown: "No quedó anotado",
    ownData: (id: string) => `Copia propia (huella ${id})`,
    sharedData: "La base de la copia de trabajo",
    whole: "página entera",
    window: "lo que cabe en la ventana",
    cut: (full: string) => `la página sigue hasta ${full}`,
    none: "Ninguno",
    noBars: "Ninguna",
    barsOnce: (k: number) => `${n(k, "dibujada", "dibujadas")} una sola vez, en su lugar`,
    ready: (s: string) => `Lista en ${s}`,
    failed: "Sin foto",
    noAnswer: "sin respuesta",
    step: { room: "Copia limpia y base nueva", sign_in: "Entrar", open: "Abrir la página", ready: "Esperar a que todo cargue", photo: "Dos cuadros iguales y foto" } as Record<Paso, string>,

    title: "La cámara",
    titleOf: (project: string) => `La cámara de ${project}`,
    text: "Las pantallas que Plania no pudo fotografiar, por qué, y a quién le toca. Un fallo de Plania nunca se le carga a tu app.",
    line: (bad: number, rooms: number, ok: number) => [bad && n(bad, "pantalla sin foto", "pantallas sin foto"), rooms && n(rooms, "copia no arrancó", "copias no arrancaron")].filter(Boolean).join(" · ") || (ok ? "Todo se ve bien" : "Sin fotos todavía"),
    last: (when: string) => `Última vez: ${when}`,
    never: "Todavía no ha tomado ninguna foto de este proyecto. Lo hace al terminar cada iniciativa.",
    noSettings: "Falta decirle a Plania cómo se enciende la app. Se dice en «Cómo arranca».",
    ok: (k: number) => `${n(k, "foto salió bien", "fotos salieron bien")}`,
    allOk: "Todas las pantallas salieron.",
    took: (t: string) => `en ${t}`,
    each: "Cada una dice por qué y a quién le toca.",
    noReason: "No quedó anotado por qué.",
    // The live app's sentence speaks of its first screen; here it is about the one in the row.
    pageNotFound: "La app dice que esta pantalla no existe.",
    noRoom: (initiative: string) => `«${initiative}»: la copia para probarla no se pudo preparar`,
    chip: { camera: "La cámara", setup: "Preparación", data: "Los datos", change: "La app" } as Record<Owner, string>,
    chipUnknown: "Sin anotar",
    size: { desktop: "Escritorio", phone: "Teléfono" } as Record<string, string>,
    rehearsal: "La cámara de Plania",
    rehearsalText: "Cada noche Plania ensaya con una app inventada, con los casos en que una foto suele salir mal.",
    rehearsed: (ok: number, total: number, when: string) => `${ok} de ${total} pruebas, ${when}`,
    rehearsalNone: "Todavía no ha ensayado en esta máquina.",
    rehearsalBroke: (when: string) => `El último ensayo no llegó a terminar (${when}). Le toca a Plania.`,
    rehearsalFailed: "No salió:",
  },
  en: {
    detalles: "Details",
    para: "For whoever programs: how this photo was taken",
    reading: "Reading how it was taken…",
    noRead: "How this photo was taken could not be read.",
    shows: "What it shows",
    happened: "What happened while taking it",
    times: "Times",
    again: "Take it yourself",
    againText: "Takes the same photo on a clean copy of the same version and leaves it in a file. Plania's own does not change.",
    copy: "Copy",
    copied: "Copied",
    row: { version: "Version", state: "State", account: "Account", data: "Data", size: "Size", page: "Screen", taken: "Taken", errors: "Page errors", requests: "Failed requests", bars: "Fixed bars", result: "Result" },
    confirmed: "confirmed in a copy of its own",
    notConfirmed: "taken by whoever built it, in their working copy",
    dirty: "with changes not delivered yet",
    given: "Handed in by whoever builds; Plania's camera did not take it.",
    noCommit: "Nobody knows which version it is of.",
    noState: "The screen as it opens",
    signedOut: "Signed out",
    unknown: "Not written down",
    ownData: (id: string) => `A copy of its own (fingerprint ${id})`,
    sharedData: "The working copy's database",
    whole: "whole page",
    window: "what fits in the window",
    cut: (full: string) => `the page goes on to ${full}`,
    none: "None",
    noBars: "None",
    barsOnce: (k: number) => `${k} drawn once, in place`,
    ready: (s: string) => `Ready in ${s}`,
    failed: "No photo",
    noAnswer: "no answer",
    step: { room: "Clean copy and new database", sign_in: "Signing in", open: "Opening the page", ready: "Waiting for everything to load", photo: "Two equal frames and the photo" } as Record<Paso, string>,

    title: "The camera",
    titleOf: (project: string) => `${project}'s camera`,
    text: "The screens Plania could not photograph, why, and whose turn it is. A failure of Plania's is never blamed on your app.",
    line: (bad: number, rooms: number, ok: number) => [bad && n(bad, "screen with no photo", "screens with no photo"), rooms && n(rooms, "copy did not start", "copies did not start")].filter(Boolean).join(" · ") || (ok ? "Everything looks fine" : "No photos yet"),
    last: (when: string) => `Last time: ${when}`,
    never: "It has not taken any photo of this project yet. It does when each initiative is finished.",
    noSettings: "Nobody has told Plania how the app starts. It is set in «How it starts».",
    ok: (k: number) => n(k, "photo came out", "photos came out"),
    allOk: "Every screen came out.",
    took: (t: string) => `in ${t}`,
    each: "Each one says why and whose turn it is.",
    noReason: "Why was not written down.",
    pageNotFound: "The app says this screen does not exist.",
    noRoom: (initiative: string) => `«${initiative}»: the copy to test it could not be prepared`,
    chip: { camera: "The camera", setup: "Setup", data: "The data", change: "The app" } as Record<Owner, string>,
    chipUnknown: "Not noted",
    size: { desktop: "Desktop", phone: "Phone" } as Record<string, string>,
    rehearsal: "Plania's camera",
    rehearsalText: "Every night Plania rehearses with a made-up app, on the cases where a photo tends to go wrong.",
    rehearsed: (ok: number, total: number, when: string) => `${ok} of ${total} tests, ${when}`,
    rehearsalNone: "It has not rehearsed on this machine yet.",
    rehearsalBroke: (when: string) => `The last rehearsal did not finish (${when}). It is Plania's turn.`,
    rehearsalFailed: "Did not come out:",
  },
});
export const camaraWords = (language: Language = getLanguage()) => words(CAMARA_WORDS, language);

/** «2,3 s», «800 ms», «6 min». */
export function dura(ms: number, language: Language = getLanguage()): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms >= 60_000) return `${Math.round(ms / 60_000)} min`;
  const s = (ms / 1000).toFixed(1);
  return `${language === "es" ? s.replace(".", ",") : s} s`;
}
const px = (k: number, language: Language) => k.toLocaleString(FALLBACK_LOCALES[language]);

/** Where a photo's details are, from its own address; null for a picture that is not one of the camera's. */
export const detallesUrl = (image: string): string | null => {
  const m = /^(.*\/api\/projects\/[^/]+\/captures\/[0-9a-f-]{36})\.png$/.exec(image);
  return m ? `${m[1]}/detalles` : null;
};

export type Fila = { key: string; label: string; value: string; list?: string[] };
/** The two tables, in the order they are read. */
export function filasDe(d: Detalles, language: Language = getLanguage()): { shows: Fila[]; happened: Fila[] } {
  const w = camaraWords(language);
  const { width, height, whole, full, viewport } = d.size;
  const version = d.commit ? `${d.commit.slice(0, 12)} · ${d.given ? w.given : d.dirty ? w.dirty : d.confirmed ? w.confirmed : w.notConfirmed}` : w.noCommit;
  const box = width && height ? `${px(width, language)} × ${px(height, language)}` : (w.size[viewport] ?? viewport);
  const taken = d.timings.filter((t) => t.what !== "room" && t.what !== "sign_in").reduce((a, t) => a + t.ms, 0);
  const s = words(SALA_WORDS, language);
  const list = (items: string[]) => (items.length ? { value: String(items.length), list: items } : { value: d.given ? w.unknown : w.none });
  return {
    shows: [
      { key: "version", label: w.row.version, value: version },
      { key: "page", label: w.row.page, value: `${d.page} · ${d.path}` },
      { key: "state", label: w.row.state, value: d.state ?? w.noState },
      { key: "account", label: w.row.account, value: d.account === undefined ? w.unknown : (d.account ?? w.signedOut) },
      { key: "data", label: w.row.data, value: d.data ? w.ownData(d.data) : w.sharedData },
      { key: "size", label: w.row.size, value: [box, whole === null ? null : whole ? w.whole : w.window, full ? w.cut(px(full, language)) : null].filter(Boolean).join(", ") },
      { key: "taken", label: w.row.taken, value: cuandoProbo(d.taken_at) },
    ],
    happened: [
      { key: "errors", label: w.row.errors, ...list(d.page_errors) },
      { key: "requests", label: w.row.requests, ...list(d.failed_requests.map((r) => `${r.status ?? r.error ?? w.noAnswer} · ${r.url}`)) },
      ...(d.bars === null ? [] : [{ key: "bars", label: w.row.bars, value: d.bars ? w.barsOnce(d.bars) : w.noBars }]),
      { key: "result", label: w.row.result, value: d.reason ? `${w.failed}. ${s.reasons[d.reason]} ${s.owners[d.owner!]}` : taken ? w.ready(dura(taken, language)) : w.unknown },
    ],
  };
}
/** How long each part took, with how much of the longest it is (0 to 1). */
export function tiemposDe(d: Detalles, language: Language = getLanguage()): { key: Paso; label: string; value: string; part: number }[] {
  const most = Math.max(1, ...d.timings.map((t) => t.ms));
  return d.timings.map((t) => ({ key: t.what, label: camaraWords(language).step[t.what], value: dura(t.ms, language), part: t.ms / most }));
}

export type FilaCamara = { key: string; name: string; where: string | null; why: string; chip: string; owner: Owner | null };
/** What could not be photographed: a copy that did not start first, then the screens. */
export function sinFotoDe(c: CamaraRead, language: Language = getLanguage()): FilaCamara[] {
  const w = camaraWords(language);
  const s = words(SALA_WORDS, language);
  const why = (reason: Reason | null, owner: Owner | null) => (reason ? `${reason === "page_not_found" ? w.pageNotFound : s.reasons[reason]} ${s.owners[owner!]}` : w.noReason);
  return [
    ...c.rooms.map((r, i) => ({ key: `r${i}`, name: w.noRoom(r.initiative), where: null, why: why(r.reason, r.owner), chip: w.chip[r.owner], owner: r.owner })),
    ...c.failed.map((f, i) => ({ key: `f${i}`, name: f.page, where: `${f.path} · ${f.viewports.map((v) => w.size[v] ?? v).join(", ")}`, why: why(f.reason, f.owner), chip: f.owner ? w.chip[f.owner] : w.chipUnknown, owner: f.owner })),
  ];
}

export const lineaCamara = (c: CamaraRead, language: Language = getLanguage()): string => (c.settings ? camaraWords(language).line(c.failed.length, c.rooms.length, c.ok) : escaleraWords(language).reasons.no_settings);
/** The last rehearsal, in one sentence. */
export function ensayoDe(c: CamaraRead, language: Language = getLanguage()): string {
  const w = camaraWords(language);
  const r = c.rehearsal;
  if (!r) return w.rehearsalNone;
  const when = cuandoProbo(r.at);
  return r.error ? w.rehearsalBroke(when) : w.rehearsed(r.passed, r.total, when);
}
