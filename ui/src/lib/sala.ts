// PLA-I125-5: the live app inside the review, the pure part: its words, which address the frame opens, what is said to
// the app's page and what is heard from it (src/captures/vivo-overlay.ts is the other side), and a pin made of what was
// touched. The components are in components/corriente/sala/; tests feed these plain objects.
import type { Marca, SalaRead } from "./sala-types.js";
import { defineWords, getLanguage, words, type Language } from "./i18n.js";

export type Width = "desktop" | "phone";
export type Kind = "button" | "link" | "field" | "image" | "title" | "text" | "part";
type Lugar = SalaRead["asked"][number]["places"][number];

export const SALA_WORDS = defineWords({
  es: {
    title: "La app en vivo",
    open: "Probarla en vivo",
    live: "En vivo · versión final",
    off: "Sin encender",
    turningOn: "Encendiendo…",
    close: "Cerrar",
    size: "Tamaño",
    desktop: "Escritorio",
    phone: "Teléfono",
    frame: (project: string) => `${project} · la app de verdad, puedes usarla`,
    asked: (n: number, of: number) => `Lo que pediste · ${n} de ${of}`,
    askedAll: "Todo lo que pediste",
    noAsked: "Esta entrega no trae partes que señalar en la pantalla. Puedes usar la app con calma.",
    places: "Dónde verlo",
    optional: "Esto es opcional: puedes decidir solo con las fotos. Usa la app con calma; nada toca datos reales.",
    state: { ok: "Comprobado", half: "A medias", missing: "Falta" },
    goingTo: (label: string) => `Buscando «${label}»…`,
    notFound: "Esta parte aparece después de usar la pantalla. Búscala desde aquí.",
    doing: { room: "Preparando una copia de la versión final. La primera vez puede tardar unos minutos.", app: "Encendiendo la app…", session: "Entrando con la cuenta de prueba…" },
    cannot: "En vivo, ahora no se puede.",
    reasons: {
      camera_not_ready: "El navegador de Plania no está listo.",
      camera_crashed: "El navegador de Plania se cerró.",
      setup_failed: "La app no encendió en esta máquina.",
      data_failed: "No se pudieron preparar los datos de prueba.",
      page_error: "La app respondió con un error.",
      page_not_found: "La app no encontró su primera pantalla.",
      login_required: "La cuenta de prueba no pudo entrar.",
      wrong_address: "La app abrió otra pantalla.",
      change_broke_page: "Este cambio dejó la pantalla sin abrir.",
    },
    owners: {
      camera: "Lo arregla Plania; tu app está bien.",
      setup: "Es de esta máquina o de los ajustes del proyecto, no del cambio.",
      data: "Es de la copia de los datos, no del cambio.",
      change: "Lo tiene que arreglar quien hizo el cambio.",
    },
    usePhotos: "Revisar con las fotos",
    retry: "Intentar en vivo",
    turnOn: "Encenderla",
    stopped: {
      none: "La app no está encendida.",
      left: "Se apagó sola porque esta página dejó de estar a la vista.",
      idle: "Se apagó porque nadie la usó en 20 minutos.",
      limit: "Se apagó porque llevaba 2 horas encendida.",
      closed: "La app está apagada.",
      needed: "Plania está usando esta copia para revisar. Inténtalo en un rato.",
      other: "Se apagó al abrir la de otra entrega. Solo hay una encendida a la vez.",
      ended: "La app se cerró sola.",
    },
    newer: "Hay una versión más nueva que la que estás viendo.",
    openNewer: "Ver la nueva",
    noSession: (user: string | null) => (user ? `Plania no pudo entrar con la cuenta de prueba (${user}). Puedes usar lo que se ve sin entrar.` : "Plania no pudo entrar con la cuenta de prueba."),
    refused: "Esta app no se deja ver dentro de otra página.",
    refusedHint: "Ábrela en otra pestaña: es la misma copia y ya entraste. Para señalar algo, usa las fotos.",
    newTab: "Abrir en otra pestaña",
    away: "La app abrió una página que aquí no se puede ver.",
    awayHint: "Puede ser otro sitio o un archivo. La app sigue encendida, con lo que hiciste.",
    backToApp: "Volver a la app",
    tabLink: "Ese enlace abre otra pestaña, y desde aquí no se abre.",
    noPhone: "Para verla desde aquí, la máquina donde corre Plania necesita Tailscale.",
    failedRead: "No se pudo leer la app en vivo.",
    // Señalar
    point: "Señalar algo",
    pointing: "Dejar de señalar",
    pointHint: "Toca cualquier cosa de la pantalla para pedir un cambio.",
    pointTitle: "Toca lo que no te convence.",
    pointText: "Plania sabe qué tocaste: no hay que describir dónde está ni cómo se llama.",
    picked: "Señalaste",
    kinds: { button: "El botón", link: "El enlace", field: "El campo", image: "La imagen", title: "El título", text: "El texto", part: "Esta parte" },
    named: (kind: string, text: string) => `${kind} «${text}»`,
    quick: ["Quitarla", "Moverla", "Cambiar el texto", "Otra cosa"],
    quickText: ["Quitar esto.", "Mover esto a ", "Cambiar el texto por: "],
    note: "¿Qué cambiarías?",
    save: "Guardar",
    cancel: "Cancelar",
    marks: (n: number) => (n === 1 ? "1 cosa señalada" : `${n} cosas señaladas`),
    markNote: (n: number) => `Qué cambiar en la marca ${n}`,
    markRemove: (n: number) => `Quitar la marca ${n}`,
    onPhoto: "en la foto",
    inApp: "en la app",
    savingPhoto: "guardando su foto…",
    full: "Ya señalaste 12 cosas. Manda estas primero.",
    marksGo: "Se mandan cuando pidas los cambios en la revisión.",
    backWith: (n: number) => (n === 1 ? "Volver a la revisión con 1 cosa señalada" : `Volver a la revisión con ${n} cosas señaladas`),
    okHeld: "Señalaste algo que cambiar. Elige «Quiero cambios», o quita lo señalado para aprobar.",
  },
  en: {
    title: "The live app",
    open: "Try it live",
    live: "Live · final version",
    off: "Not on",
    turningOn: "Starting…",
    close: "Close",
    size: "Size",
    desktop: "Desktop",
    phone: "Phone",
    frame: (project: string) => `${project} · the real app, go ahead and use it`,
    asked: (n: number, of: number) => `What you asked for · ${n} of ${of}`,
    askedAll: "Everything you asked for",
    noAsked: "This delivery has no parts to show on the screen. Use the app as long as you like.",
    places: "Where to see it",
    optional: "This is optional: you can decide from the pictures alone. Take your time; nothing touches real data.",
    state: { ok: "Checked", half: "Half done", missing: "Missing" },
    goingTo: (label: string) => `Looking for «${label}»…`,
    notFound: "This part shows after using the screen. Look for it from here.",
    doing: { room: "Preparing a copy of the final version. The first time can take a few minutes.", app: "Starting the app…", session: "Signing in with the test account…" },
    cannot: "Live is not possible right now.",
    reasons: {
      camera_not_ready: "Plania's browser is not ready.",
      camera_crashed: "Plania's browser closed.",
      setup_failed: "The app did not start on this machine.",
      data_failed: "The test data could not be prepared.",
      page_error: "The app answered with an error.",
      page_not_found: "The app did not find its first screen.",
      login_required: "The test account could not sign in.",
      wrong_address: "The app opened another screen.",
      change_broke_page: "This change left the screen unable to open.",
    },
    owners: {
      camera: "Plania fixes this; your app is fine.",
      setup: "It is this machine or the project's settings, not the change.",
      data: "It is the copy of the data, not the change.",
      change: "Whoever made the change has to fix it.",
    },
    usePhotos: "Review with the pictures",
    retry: "Try live",
    turnOn: "Turn it on",
    stopped: {
      none: "The app is not on.",
      left: "It went off by itself because this page was out of sight.",
      idle: "It went off because nobody used it for 20 minutes.",
      limit: "It went off because it had been on for 2 hours.",
      closed: "The app is off.",
      needed: "Plania is using this copy to review. Try again in a while.",
      other: "It went off when another delivery's was opened. Only one is on at a time.",
      ended: "The app closed by itself.",
    },
    newer: "There is a newer version than the one you are looking at.",
    openNewer: "See the new one",
    noSession: (user: string | null) => (user ? `Plania could not sign in with the test account (${user}). You can use what shows without signing in.` : "Plania could not sign in with the test account."),
    refused: "This app does not let itself be shown inside another page.",
    refusedHint: "Open it in another tab: it is the same copy, already signed in. To point at something, use the pictures.",
    newTab: "Open in another tab",
    away: "The app opened a page that cannot be seen here.",
    awayHint: "It may be another site or a file. The app is still on, with what you did.",
    backToApp: "Back to the app",
    tabLink: "That link opens another tab, and it does not open from here.",
    noPhone: "To see it from here, the machine Plania runs on needs Tailscale.",
    failedRead: "The live app could not be read.",
    point: "Point at something",
    pointing: "Stop pointing",
    pointHint: "Touch anything on the screen to ask for a change.",
    pointTitle: "Touch what does not convince you.",
    pointText: "Plania knows what you touched: no need to describe where it is or what it is called.",
    picked: "You pointed at",
    kinds: { button: "The button", link: "The link", field: "The field", image: "The image", title: "The title", text: "The text", part: "This part" },
    named: (kind: string, text: string) => `${kind} «${text}»`,
    quick: ["Remove it", "Move it", "Change the text", "Something else"],
    quickText: ["Remove this.", "Move this to ", "Change the text to: "],
    note: "What would you change?",
    save: "Save",
    cancel: "Cancel",
    marks: (n: number) => (n === 1 ? "1 thing pointed at" : `${n} things pointed at`),
    markNote: (n: number) => `What to change in mark ${n}`,
    markRemove: (n: number) => `Remove mark ${n}`,
    onPhoto: "on the picture",
    inApp: "in the app",
    savingPhoto: "saving its picture…",
    full: "You already pointed at 12 things. Send these first.",
    marksGo: "They go when you ask for the changes in the review.",
    backWith: (n: number) => (n === 1 ? "Back to the review with 1 thing pointed at" : `Back to the review with ${n} things pointed at`),
    okHeld: "You pointed at something to change. Choose the changes, or remove the marks to approve.",
  },
});
export const salaWords = (language: Language = getLanguage()) => words(SALA_WORDS, language);

/** Where an initiative's live app opens: /ceo/sala/<project>/<initiative>, on one asked thing when it is given. */
export const SALA_PATH = "/ceo/sala/:slug/:key";
export const salaHref = (slug: string, initiative: string, asked?: string | null): string => `/ceo/sala/${encodeURIComponent(slug)}/${encodeURIComponent(initiative)}${asked ? `?pedido=${encodeURIComponent(asked)}` : ""}`;

/** The address the frame opens: this machine's when Plania's page is, else the tailnet's. null: there is none from here. */
export function direccionDe(s: Pick<SalaRead, "local_url" | "tailnet_url">, at: { hostname: string }): string | null {
  return /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/.test(at.hostname) ? s.local_url : s.tailnet_url;
}

// ---- Heard from the app's page. It runs the app's own code, so everything in it is checked and cut to size.
export type Rect = { x: number; y: number; w: number; h: number };
export type Picked = { route: string; selector: string; text: string; kind: Kind; box: Rect; seen: Rect; page: { w: number; h: number }; viewport: { w: number; h: number } };
export type Heard = { type: "ready" | "route" | "used" | "hidden" | "escape" | "tab"; route: string } | { type: "part"; route: string; id: string; ok: boolean } | ({ type: "picked" } & Picked);

const KINDS: readonly string[] = Object.keys(SALA_WORDS.es.kinds);
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[\s\p{C}\p{Zl}\p{Zp}]+/gu, " ").trim().slice(0, max) : "");
const sizes = <K extends string>(v: unknown, keys: readonly K[]): Record<K, number> | null => {
  const o = (v ?? {}) as Record<string, unknown>;
  return keys.every((k) => typeof o[k] === "number" && Number.isFinite(o[k])) ? (Object.fromEntries(keys.map((k) => [k, Math.round(o[k] as number)])) as Record<K, number>) : null;
};
// PLA-394: as the server cuts them (windowOf in src/captures/preguntas.ts): a window a person has, a place on a page there can be.
const between = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const far = (n: number) => between(n, -100_000, 100_000);
const rect = (r: Rect): Rect => ({ x: far(r.x), y: far(r.y), w: between(r.w, 0, 100_000), h: between(r.h, 0, 100_000) });
const RECT = ["x", "y", "w", "h"] as const;
const SIZE = ["w", "h"] as const;

/** A message of the overlay's, or null for anything else. from: the frame's own window and address; any other is not it. */
export function oir(e: { data: unknown; origin: string; source: unknown }, from: { origin: string | null; window: unknown }): Heard | null {
  if (!from.origin || !from.window || e.origin !== from.origin || e.source !== from.window) return null;
  const m = e.data as Record<string, unknown> | null;
  if (!m || typeof m !== "object" || m.plania !== 1 || typeof m.route !== "string" || !/^\/(?!\/)\S*$/.test(m.route)) return null;
  const route = m.route.slice(0, 500);
  switch (m.type) {
    case "ready":
    case "route":
    case "used":
    case "hidden":
    case "escape":
    case "tab":
      return { type: m.type, route };
    case "part":
      return { type: "part", route, id: text(m.id, 80), ok: m.ok === true };
    case "picked": {
      const box = sizes(m.box, RECT);
      const seen = sizes(m.seen, RECT);
      const page = sizes(m.page, SIZE);
      const viewport = sizes(m.viewport, SIZE);
      const selector = text(m.selector, 500);
      if (!box || !seen || !page || !viewport || !selector) return null;
      return { type: "picked", route, selector, text: text(m.text, 200), kind: (KINDS.includes(String(m.kind)) ? m.kind : "part") as Kind, box: rect(box), seen: rect(seen), page: { w: between(page.w, 0, 100_000), h: between(page.h, 0, 100_000) }, viewport: { w: between(viewport.w, 240, 3840), h: between(viewport.h, 240, 4320) } };
    }
    default:
      return null;
  }
}

/** PLA-394: whether a message is the owner's doing now. The app's page can send any of them at any time: a thing touched, or
 *  the wish to stop, counts only while he is pointing. While he points the app hears no touch, so no link of it is his. */
export const leToca = (m: Heard, pointing: boolean): boolean => (pointing ? m.type !== "tab" : m.type !== "picked" && m.type !== "escape");

/** What to tell the page so it shows a place, once it has spoken at route. followed: its link was already taken. */
export function pasoHacia(place: Lugar, id: string, route: string | null, followed: boolean): ({ type: string } & Record<string, unknown>) | null {
  const bare = (r: string) => r.split("#")[0];
  if (!followed && (route === null || bare(route) !== bare(place.path))) return { type: "go", path: place.path };
  if (!followed && place.follow) return { type: "follow", selector: place.follow, id };
  return place.part ? { type: "part", selector: place.part, byId: place.by_id, id } : null;
}

/** «El botón «Guardar»», for the owner. */
export function nombreDe(p: Pick<Picked, "kind" | "text">, language: Language = getLanguage()): string {
  const w = salaWords(language);
  const t = p.text.length > 60 ? `${p.text.slice(0, 57).trimEnd()}…` : p.text;
  return t ? w.named(w.kinds[p.kind], t) : w.kinds[p.kind];
}

/** A pin of what was touched. asked: the view of the asked thing he was on, for the note's own order. */
export function marcaDe(p: Picked, o: { width: Width; note: string; view: string | null; commit: string | null; account: string | null }): Marca {
  const share = (at: number, of: number) => Math.max(0, Math.min(1, of > 0 ? at / of : 0));
  return {
    vista: o.view ?? "en-vivo",
    width: o.width,
    x: share(p.box.x + p.box.w / 2, p.page.w),
    y: share(p.box.y + p.box.h / 2, p.page.h),
    note: o.note.trim(),
    route: p.route,
    selector: p.selector,
    ...(p.text ? { text: p.text } : {}),
    box: p.box,
    viewport: p.viewport,
    ...(o.account ? { account: o.account } : {}),
    ...(o.commit ? { commit: o.commit } : {}),
  };
}

export const TAMANO: Record<Width, { w: number; h: number }> = { desktop: { w: 1440, h: 800 }, phone: { w: 390, h: 844 } };
/** How the app's window is drawn in the room there is: its own width in CSS pixels, scaled down, never up. */
export function encajar(width: Width, room: { w: number; h: number }): { w: number; h: number; scale: number } {
  const t = TAMANO[width];
  if (room.w <= 0 || room.h <= 0) return { ...t, scale: 1 };
  const scale = width === "phone" ? Math.min(1, room.w / t.w, room.h / t.h) : Math.min(1, room.w / t.w);
  return { w: t.w, h: width === "phone" ? t.h : Math.max(400, Math.round(room.h / scale)), scale };
}

/** Where the note opens beside what was touched, inside the frame's room. */
export function lugarNota(seen: Rect, scale: number, room: { w: number; h: number }, note: { w: number; h: number }): { left: number; top: number } {
  const gap = 12;
  const inside = (at: number, max: number) => Math.max(gap, Math.min(at, max - gap));
  const below = (seen.y + seen.h) * scale + gap;
  const top = below + note.h + gap <= room.h ? below : seen.y * scale - note.h - gap;
  return { left: inside(seen.x * scale, room.w - note.w), top: inside(top, room.h - note.h) };
}

// ---- Leaving it. PLA-394: the copy goes off when he leaves the page, once the pictures of what he pointed at are taken
// (they are taken on that same copy); not when he is back before that.
const leaving = new Map<string, object>();
export const salida = {
  back: (name: string): void => void leaving.delete(name),
  leave(name: string, saves: Iterable<Promise<unknown>>, close: () => Promise<unknown>): Promise<void> {
    const mine = {};
    leaving.set(name, mine);
    return Promise.allSettled(saves).then(async () => {
      if (leaving.get(name) !== mine) return;
      leaving.delete(name);
      await close().catch(() => undefined); // the server turns it off by itself later
    });
  },
};

/** What a page that shows the app tells the server: here (every HERE_MS), gone (closed, loading again, put away by the
 *  phone), and back when the browser brings it from its memory. The server gives up on one that says nothing (PAGE_MS). */
export const HERE_MS = 20_000;
type Page = Pick<Window, "addEventListener" | "removeEventListener">;
export function presente(page: Page, say: { here: () => void; gone: () => void; back: () => void }, every: (fn: () => void) => () => void = (fn) => ((t) => () => clearInterval(t))(setInterval(fn, HERE_MS))): () => void {
  const stop = every(say.here);
  const show = (e: Event) => {
    if (!(e as PageTransitionEvent).persisted) return;
    say.here();
    say.back();
  };
  page.addEventListener("pagehide", say.gone);
  page.addEventListener("pageshow", show);
  return () => {
    stop();
    page.removeEventListener("pagehide", say.gone);
    page.removeEventListener("pageshow", show);
  };
}
