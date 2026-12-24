// PLA-I125-4: the final review's card, its pure part (canvas «Fotos V2», boards 1 to 4): Plania already tested what was
// asked for, says how many things are not right and shows each one; the owner says what to do about each. The words, what
// each number turns into, and what each button sends. The components (components/corriente/resultado.tsx) draw it and
// Plania Light sends the same words (src/light/cards.ts). No "@/" imports: a test and the server read this file with node.
import type { Foto } from "./fotos-cambio.js";
import { escaleraWords, porque, type Escalera } from "./escalera.js";
import { defineWords, getLanguage, words, type Language } from "./i18n.js";
import { LOCALE } from "./locale.js";
import type { Marca } from "./sala-types.js";

/** «Cómo revisas»: what the card opens with. */
export const REVIEW_MODES = ["wrong", "all", "live"] as const;
export type ReviewMode = (typeof REVIEW_MODES)[number];

type FotoLeida = Omit<Foto, "current" | "step">;
/** unsure: Plania could not check it; it counts neither as right nor as wrong (PLA-I125-7). */
export type ItemState = "there" | "half" | "missing" | "unsure";
export type ResultadoItem = {
  key: string;
  step: string;
  name: string;
  words: string;
  state: ItemState;
  sentence: string | null;
  /** Why it could not be checked, with state unsure. owner: whose turn it is. */
  unsure?: { reason: "not_named" | "no_page" | "not_opened"; owner: "you" } | null;
  photo: FotoLeida | null;
  photos: FotoLeida[];
  findings: { kind: string; sentence: string; viewports: string[]; photo: FotoLeida | null }[];
};
/** GET /api/projects/:slug/resultado/:key and a review's `resultado` (Result, src/captures/veredicto/tipos.ts). */
export type Resultado = {
  key: string;
  state: "ready" | "failed" | "waiting";
  commit: string | null;
  at: string | null;
  room: { id: string; commit: string; open: boolean } | null;
  count: { total: number; there: number; half: number; missing: number; unsure?: number };
  items: ResultadoItem[];
  reviewer: "pending" | "ran" | "no_report" | "none" | null;
  dropped: number;
  error: string | null;
  /** PLA-I125-6: which proof this is, and why there is none better (lib/escalera.ts says it). */
  proof?: Escalera;
  /** PLA-I125-6: what changed since they last answered (src/captures/veredicto/vuelta.ts); null on a first review. */
  round?: { n: number; at: string; commit: string | null; asked: string[]; changed: string[]; waived: string[] } | null;
};
/** What they chose about one thing that is not right. */
export type Eleccion = "fix" | "bien";
export type Elegidas = Readonly<Record<string, Eleccion>>;

const DOS_A_NUEVE = ["dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve"];
const TWO_TO_NINE = ["two", "three", "four", "five", "six", "seven", "eight", "nine"];
const enLetra = (n: number, list: string[]) => list[n - 2] ?? String(n);

export const RESULTADO_WORDS = defineWords({
  es: {
    kicker: "Te toca · solo tú",
    round: (n: number) => `vuelta ${n}`,
    again: (asked: number, total: number, wrong: number, waived: number, unsure: number) => {
      const left = unsure ? ` ${unsure === 1 ? "1 no la pude comprobar" : `${unsure} no las pude comprobar`}.` : "";
      const tried = total === 1 ? "volví a probarla" : `volví a probar las ${total}`;
      if (wrong) return `${tried[0]!.toUpperCase()}${tried.slice(1)} después de tu respuesta. ${wrong === 1 ? "1 no quedó" : `${wrong} no quedaron`}.${left}`;
      return `${asked === 0 ? "Hay cambios desde tu respuesta" : asked === 1 ? "Arreglé lo que pediste" : `Arreglé las ${asked}`} y ${tried}. ${left ? left.trim() : waived ? "Lo demás sigue como dijiste." : "Todo quedó."}`;
    },
    againText: "Solo te enseño lo que cambió desde tu respuesta. Lo demás ya lo habías visto y sigue igual.",
    againSame: "Nada de la lista salió distinto. Lo que pediste con tus palabras míralo en las fotos.",
    againRest: (n: number) => (n === 1 ? "La otra sigue bien, vuelta a comprobar" : `Las otras ${n} siguen bien, vueltas a comprobar`),
    againWaived: (n: number) => (n === 1 ? "1 se queda como dijiste" : `${n} se quedan como dijiste`),
    againLand: "Aprobar deja el cambio en la copia de prueba completa. Publicar sigue siendo tuyo.",
    tested: (time: string) => `Plania ya la probó · ${time}`,
    title: (total: number, wrong: number, unsure: number) =>
      unsure === total
        ? total === 1
          ? "Está construida, pero no pude comprobar lo que pediste."
          : `Está construida, pero no pude comprobar ninguna de las ${total} cosas.`
        : unsure
          ? `Está construida y ya la probé. De ${total} cosas, ${wrong === 0 ? (total - unsure === 1 ? "1 quedó bien" : `${total - unsure} quedaron bien`) : wrong === 1 ? "1 no quedó" : `${wrong} no quedaron`} y ${unsure === 1 ? "1 no la pude comprobar" : `${unsure} no las pude comprobar`}.`
        : wrong === 0
        ? total === 1
          ? "Está construida y ya la probé. Quedó bien."
          : `Está construida y ya la probé. Las ${total} cosas quedaron bien.`
        : total === 1
          ? "Está construida y ya la probé. No quedó bien."
          : wrong === total
            ? `Está construida y ya la probé. Ninguna de las ${total} cosas quedó bien.`
            : `Está construida y ya la probé. De ${total} cosas, ${wrong === 1 ? "1 no quedó" : `${wrong} no quedaron`}.`,
    lead: (wrong: number) => (wrong === 1 ? "No tienes que probar nada. Solo mira esta y dime qué hacemos." : `No tienes que probar nada. Solo mira estas ${enLetra(wrong, DOS_A_NUEVE)} y dime qué hacemos.`),
    leadUnsure: (wrong: number): string => (wrong ? "Mira lo que no quedó y dime qué hacemos." : ""),
    // PLA-398: said wherever approving takes them as good.
    takes: (unsure: number) => `${unsure === 1 ? "La que no pude comprobar te toca mirarla a ti: si apruebas, la das por buena." : "Las que no pude comprobar te toca mirarlas a ti: si apruebas, las das por buenas."}`,
    leadLive: "Úsala tú y decide. Lo que encontré está aquí por si te sirve.",
    waitingTitle: "Está construida, pero esta versión todavía no la he probado.",
    waitingText: "Cuando la pruebe verás aquí qué quedó y qué no. Si no quieres esperar, puedes decidir ya.",
    failedTitle: "Está construida, pero no pude probarla.",
    failedText: "No es algo que tengas que arreglar tú. Puedes decidir ya, o pedir cambios.",
    reviewer: {
      pending: "La segunda revisión sigue en marcha: puede aparecer algo más.",
      no_report: "La segunda revisión no llegó a terminar. Esto es lo que comprobé yo en cada página.",
      none: "Este proyecto no tiene segunda revisión. Esto es lo que comprobé yo en cada página.",
    },
    state: { there: "Está", half: "A medias", missing: "Falta", unsure: "Sin comprobar" } as Record<ItemState, string>,
    itemTitle: (name: string, state: ItemState) => (state === "there" ? name : `${name} · ${state === "half" ? "a medias" : state === "missing" ? "falta" : "sin comprobar"}`),
    unsure: {
      not_named: "No pude comprobarlo: el plan no dice con qué nombre sale en la página ni en qué parte está. Te toca a ti buscarlo en la foto.",
      no_page: "No pude comprobarlo: el plan no dice en qué página se ve. Te toca a ti buscarlo en la app.",
      not_opened: "No pude comprobarlo: su página no se dejó abrir y no sé por qué. Te toca a ti buscarlo en la app.",
    },
    notOnPage: "No está en la página",
    noPhoto: "Sin foto",
    checked: (desktop: boolean, phone: boolean): string => (desktop && phone ? "Está en la computadora y en el teléfono." : phone ? "Está en el teléfono." : desktop ? "Está en la computadora." : "Está en la página."),
    fixIt: "Arreglarlo",
    fine: "Así está bien",
    choose: (name: string) => `Qué hacemos con «${name}»`,
    more: (n: number) => (n === 1 ? "y 1 cosa más" : `y ${n} cosas más`),
    rest: (n: number) => (n === 1 ? "La otra está bien y comprobada" : `Las otras ${n} están bien y comprobadas`),
    restPhotos: (n: number): string => (n === 1 ? "ver su foto" : "ver sus fotos"),
    fixAll: (n: number, marks: number) => (n === 0 ? "Arreglar lo que señalé y avisarme" : `${n === 1 ? "Arreglarlo" : `Arreglar las ${n}`}${marks ? " y lo que señalé," : ""} y avisarme`),
    approve: "Aprobar",
    approveAnyway: "Aprobar así",
    other: "Quiero otros cambios",
    otherPlaceholder: "Escribe qué quieres cambiar",
    send: "Mandar",
    held: "Señalaste algo que cambiar. Mándalo a arreglar, o quítalo para aprobar.",
    heldOther: "Señalaste algo que cambiar. Dímelo con «Quiero otros cambios», o quítalo para aprobar.",
    ask: "¿Prefieres verla tú? No hace falta para aprobar.",
    seePhotos: "Ver las fotos",
    seeWrong: "Ver solo lo que no quedó",
    seeCard: "Volver al resultado",
    tryLive: "Probarla en vivo",
    found: (n: number) => (n === 1 ? "Lo que no quedó: 1 cosa" : `Lo que no quedó: ${n} cosas`),
    foundUnsure: (n: number) => (n === 1 ? "Sin comprobar: 1 cosa" : `Sin comprobar: ${n} cosas`),
    allTitle: (n: number) => (n === 1 ? "La foto de lo que pediste" : `Las ${n} cosas que pediste, una foto de cada una`),
    allHint: "Toca una foto para verla grande o señalar algo en ella. Todas son de la versión que vas a aprobar.",
    size: "Tamaño",
    desktop: "Escritorio",
    phone: "Teléfono",
    noSize: { desktop: "Sin foto en la computadora", phone: "Sin foto en el teléfono" },
    large: (name: string) => `Ver grande «${name}»`,
    point: "Señalar algo",
    pointing: "Toca lo que quieras cambiar",
    notes: "Más de esta iniciativa",
    notesAssumed: (n: number) => (n === 1 ? "Más de esta iniciativa · decidí 1 cosa por ti" : `Más de esta iniciativa · decidí ${n} cosas por ti`),
    doneTitle: { approved: "Aprobada.", fix: "Mandada a arreglar.", sent: "Le pasé al equipo lo que escribiste.", closed: "Pregunta cerrada." },
    doneText: { approved: "Entra completa a la copia de prueba.", fix: "Te aviso cuando esté arreglada y vuelta a probar.", sent: "Te aviso cuando haya algo que ver.", closed: null as string | null },
    loading: "Leyendo el resultado…",
    // The setting.
    modeTitle: "Cómo revisas",
    modeText: "Plania prueba y tú eliges cuánto quieres mirar. Las tres maneras llegan ya probadas y sirven para aprobar; en cada tarjeta puedes cambiar a otra. Vale para todos tus proyectos.",
    mode: { wrong: "Solo lo que no quedó", all: "Todas las fotos", live: "Probarla en vivo" } as Record<ReviewMode, string>,
    modeHint: {
      wrong: "El resultado y las cosas que necesitan tu decisión, con su foto.",
      all: "Una foto de cada cosa que pediste, bien o mal.",
      live: "La app funcionando, para usarla y señalar lo que quieras cambiar.",
    } as Record<ReviewMode, string>,
    modeDefault: "viene así",
    modeFailed: "No se pudo guardar. Vuelve a intentarlo.",
  },
  en: {
    kicker: "Your turn · only you",
    round: (n: number) => `round ${n}`,
    again: (asked: number, total: number, wrong: number, waived: number, unsure: number) => {
      const left = unsure ? ` I could not check ${unsure} of them.` : "";
      const tried = total === 1 ? "tested it again" : `tested all ${total} again`;
      if (wrong) return `I ${tried} after your answer. ${wrong === 1 ? "1 is not right" : `${wrong} are not right`}.${left}`;
      return `${asked === 0 ? "There are changes since your answer" : asked === 1 ? "I fixed what you asked for" : `I fixed the ${asked}`} and ${asked === 0 ? "I " : ""}${tried}. ${left ? left.trim() : waived ? "The rest stays as you said." : "It all came out right."}`;
    },
    againText: "I only show you what changed since your answer. You had already seen the rest and it is the same.",
    againSame: "Nothing on the list came out different. See what you asked for in your own words in the photos.",
    againRest: (n: number) => (n === 1 ? "The other one is still right, checked again" : `The other ${n} are still right, checked again`),
    againWaived: (n: number) => (n === 1 ? "1 stays as you said" : `${n} stay as you said`),
    againLand: "Approving puts the change in the whole test copy. Publishing is still yours.",
    tested: (time: string) => `Plania already tested it · ${time}`,
    title: (total: number, wrong: number, unsure: number) =>
      unsure === total
        ? total === 1
          ? "It is built, but I could not check what you asked for."
          : `It is built, but I could not check any of the ${total} things.`
        : unsure
          ? `It is built and I tested it. Of ${total} things, ${wrong === 0 ? (total - unsure === 1 ? "1 came out right" : `${total - unsure} came out right`) : wrong === 1 ? "1 is not right" : `${wrong} are not right`} and ${unsure} could not be checked.`
        : wrong === 0
        ? total === 1
          ? "It is built and I tested it. It came out right."
          : `It is built and I tested it. All ${total} things came out right.`
        : total === 1
          ? "It is built and I tested it. It did not come out right."
          : wrong === total
            ? `It is built and I tested it. None of the ${total} things came out right.`
            : `It is built and I tested it. Of ${total} things, ${wrong === 1 ? "1 is not right" : `${wrong} are not right`}.`,
    lead: (wrong: number) => (wrong === 1 ? "You don't have to test anything. Just look at this one and tell me what to do." : `You don't have to test anything. Just look at these ${enLetra(wrong, TWO_TO_NINE)} and tell me what to do.`),
    leadUnsure: (wrong: number): string => (wrong ? "Look at what is not right and tell me what to do." : ""),
    takes: (unsure: number) => `${unsure === 1 ? "The one I could not check is yours to look at: approving takes it as good." : "The ones I could not check are yours to look at: approving takes them as good."}`,
    leadLive: "Use it yourself and decide. What I found is here if it helps.",
    waitingTitle: "It is built, but I have not tested this version yet.",
    waitingText: "Once I test it you will see here what is right and what is not. If you would rather not wait, you can decide now.",
    failedTitle: "It is built, but I could not test it.",
    failedText: "It is nothing you have to fix. You can decide now, or ask for changes.",
    reviewer: {
      pending: "The second review is still running: something else may show up.",
      no_report: "The second review did not finish. This is what I checked on each page.",
      none: "This project has no second review. This is what I checked on each page.",
    },
    state: { there: "There", half: "Half done", missing: "Missing", unsure: "Not checked" } as Record<ItemState, string>,
    itemTitle: (name: string, state: ItemState) => (state === "there" ? name : `${name} · ${state === "half" ? "half done" : state === "missing" ? "missing" : "not checked"}`),
    unsure: {
      not_named: "I could not check it: the plan does not say what it is called on the page or which part it is. It is yours to look for in the photo.",
      no_page: "I could not check it: the plan does not say which page it shows on. It is yours to look for in the app.",
      not_opened: "I could not check it: its page would not open and I don't know why. It is yours to look for in the app.",
    },
    notOnPage: "Not on the page",
    noPhoto: "No photo",
    checked: (desktop: boolean, phone: boolean): string => (desktop && phone ? "It is there on the computer and on the phone." : phone ? "It is there on the phone." : desktop ? "It is there on the computer." : "It is on the page."),
    fixIt: "Fix it",
    fine: "Fine as it is",
    choose: (name: string) => `What to do with «${name}»`,
    more: (n: number) => (n === 1 ? "and 1 more thing" : `and ${n} more things`),
    rest: (n: number) => (n === 1 ? "The other one is right and checked" : `The other ${n} are right and checked`),
    restPhotos: (n: number): string => (n === 1 ? "see its photo" : "see their photos"),
    fixAll: (n: number, marks: number) => (n === 0 ? "Fix what I pointed at and tell me" : `${n === 1 ? "Fix it" : `Fix the ${n}`}${marks ? " and what I pointed at," : ""} and tell me`),
    approve: "Approve",
    approveAnyway: "Approve as it is",
    other: "I want other changes",
    otherPlaceholder: "Write what you want to change",
    send: "Send",
    held: "You pointed at something to change. Send it to be fixed, or remove it to approve.",
    heldOther: "You pointed at something to change. Tell me with «I want other changes», or remove it to approve.",
    ask: "Would you rather see it yourself? You don't need to, to approve.",
    seePhotos: "See the photos",
    seeWrong: "See only what is not right",
    seeCard: "Back to the result",
    tryLive: "Try it live",
    found: (n: number) => (n === 1 ? "What is not right: 1 thing" : `What is not right: ${n} things`),
    foundUnsure: (n: number) => (n === 1 ? "Not checked: 1 thing" : `Not checked: ${n} things`),
    allTitle: (n: number) => (n === 1 ? "The photo of what you asked for" : `The ${n} things you asked for, one photo each`),
    allHint: "Tap a photo to see it large or point at something on it. All of them are of the version you are about to approve.",
    size: "Size",
    desktop: "Desktop",
    phone: "Phone",
    noSize: { desktop: "No photo on the computer", phone: "No photo on the phone" },
    large: (name: string) => `See «${name}» large`,
    point: "Point at something",
    pointing: "Tap what you want to change",
    notes: "More about this initiative",
    notesAssumed: (n: number) => (n === 1 ? "More about this initiative · I decided 1 thing for you" : `More about this initiative · I decided ${n} things for you`),
    doneTitle: { approved: "Approved.", fix: "Sent to be fixed.", sent: "I passed on to the team what you wrote.", closed: "Question closed." },
    doneText: { approved: "It goes whole into the test copy.", fix: "I will tell you once it is fixed and tested again.", sent: "I will tell you when there is something to see.", closed: null as string | null },
    loading: "Reading the result…",
    modeTitle: "How you review",
    modeText: "Plania tests and you choose how much to look at. All three come already tested and are enough to approve; on each card you can change to another. It holds for all your projects.",
    mode: { wrong: "Only what is not right", all: "All the photos", live: "Try it live" } as Record<ReviewMode, string>,
    modeHint: {
      wrong: "The result and the things that need your decision, with their photo.",
      all: "A photo of each thing you asked for, right or wrong.",
      live: "The app running, to use it and point at what you want to change.",
    } as Record<ReviewMode, string>,
    modeDefault: "the default",
    modeFailed: "It could not be saved. Try again.",
  },
});
export const resultadoWords = (language: Language = getLanguage()) => words(RESULTADO_WORDS, language);

/** What is not right and waits for them: not what they already said was fine and is still the same. */
export const noQuedo = (r: Pick<Resultado, "items" | "round">): ResultadoItem[] => r.items.filter((i) => i.state !== "there" && i.state !== "unsure" && !r.round?.waived.includes(i.key));
/** PLA-I125-7: what Plania could not check, which is theirs to look at; never counted with what is right or wrong. */
export const sinComprobar = (r: Pick<Resultado, "items" | "round">): ResultadoItem[] => r.items.filter((i) => i.state === "unsure" && !r.round?.waived.includes(i.key));
/** PLA-I125-6: on a second round, what is different from what they already saw; null on a first one. */
export const cambiado = (r: Pick<Resultado, "items" | "round">): ResultadoItem[] | null => (r.round ? r.items.filter((i) => r.round!.changed.includes(i.key)) : null);
export const quedo = (r: Pick<Resultado, "items">): ResultadoItem[] => r.items.filter((i) => i.state === "there");

type ConFotos = { kind: string; state?: unknown; resultado?: Resultado | null; fotos?: { pasos?: readonly { se_ve: boolean | null }[] } | null };
/** The result a card is drawn from; null draws it as before: nothing about it can be seen on a screen, or a version
 *  tested with nothing on the list. */
export function resultadoDe(d: ConFotos): Resultado | null {
  const r = d.resultado;
  if (d.kind !== "question" || d.state || !r) return null;
  if (r.state === "ready") return r.items.length ? r : null;
  return d.fotos?.pasos?.some((p) => p.se_ve !== false) ? r : null;
}

/** The headline and the line under it. */
export function encabezado(r: Resultado, mode: ReviewMode = "wrong", language: Language = getLanguage()): { title: string; text: string | null } {
  const w = resultadoWords(language);
  if (r.state === "waiting") return { title: w.waitingTitle, text: w.waitingText };
  if (r.state === "failed") return { title: w.failedTitle, text: w.failedText };
  const wrong = noQuedo(r).length;
  const unsure = sinComprobar(r).length;
  const and = (text: string) => [text, unsure ? w.takes(unsure) : ""].filter(Boolean).join(" ");
  if (mode === "live" && r.proof?.live) {
    const e = escaleraWords(language);
    return { title: r.items.some((i) => i.photos.length) ? e.noLiveTitle : e.noLive, text: and(`${porque(r.proof.live, language)} ${e.noLiveText}`) };
  }
  if (r.round) {
    const { asked, changed, waived } = r.round;
    return { title: w.again(asked.length, r.items.length, wrong, waived.length, unsure), text: and(changed.length ? w.againText : w.againSame) };
  }
  return { title: w.title(r.items.length, wrong, unsure), text: !wrong && !unsure ? null : and(mode === "live" ? w.leadLive : unsure ? w.leadUnsure(wrong) : w.lead(wrong)) };
}

/** What an answered review says happens now; null when it is not one just answered here. */
export function respondida(d: { state?: { action: string; result?: unknown } | null; resultado?: Resultado | null; options?: readonly { n: number; label: string }[] | null }, language: Language = getLanguage()): { title: string; text: string | null } | null {
  if (!d.state || !d.resultado) return null;
  const w = resultadoWords(language);
  const answer = (d.state.result as { answer?: string } | undefined)?.answer;
  const how = d.state.action === "descartar" ? "closed" : d.state.action === "arreglar" ? "fix" : d.state.action === "elegir" || (!!answer && d.options?.some((o) => o.n === 1 && o.label === answer)) ? "approved" : answer && /^(Arreglar|Fix)\b/.test(answer) ? "fix" : "sent";
  return { title: w.doneTitle[how], text: w.doneText[how] };
}

/** When it was tested, short: the time today, the day before it any other. */
export function cuandoProbo(at: string, now = new Date(), timeZone?: string): string {
  const d = new Date(at);
  const day = (x: Date) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(x);
  const time = { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone } as const;
  return new Intl.DateTimeFormat(LOCALE, day(d) === day(now) ? time : { day: "numeric", month: "short", ...time }).format(d);
}

/** Said under the result when the second look did not happen, or has not yet; null when it did. */
export const notaRevisor = (r: Resultado, language: Language = getLanguage()): string | null => (r.state !== "ready" || !r.reviewer || r.reviewer === "ran" ? null : resultadoWords(language).reviewer[r.reviewer]);

/** What Plania says of one thing: what is wrong with it, or where it checked that it is right. */
export function comprobado(i: ResultadoItem, language: Language = getLanguage()): string {
  if (i.sentence) return i.sentence;
  if (i.state === "unsure") return resultadoWords(language).unsure[i.unsure?.reason ?? "not_named"];
  const at = (v: string) => i.photos.some((f) => f.viewport === v);
  return resultadoWords(language).checked(at("desktop"), at("phone"));
}

const comoFoto = (f: FotoLeida, i: ResultadoItem): Foto => ({ ...f, current: true, step: { key: i.step, title: i.name, frase: null } });
/** The photo of one thing on its row: only one framed on it. A whole page that does not have it proves nothing at a
 *  glance; for what could not be checked it is the page they have to look at. */
export const fotoDe = (i: ResultadoItem): Foto | null => (i.state !== "missing" && i.photo ? comoFoto(i.photo, i) : null);
/** The photo of one thing at one size, for the view of all of them. */
export function fotoEn(i: ResultadoItem, width: "desktop" | "phone"): Foto | null {
  const f = i.photos.find((x) => (x.viewport === "phone" ? "phone" : "desktop") === width);
  return f ? comoFoto(f, i) : null;
}
export const anchosDe = (r: Resultado): ("desktop" | "phone")[] => (["desktop", "phone"] as const).filter((w) => r.items.some((i) => fotoEn(i, w)));

/** Everything not right is to be fixed until they say otherwise; what they already said was fine stays that way. What
 *  could not be checked has no choice made for them: null until they look and say. */
export const eleccionDe = (e: Elegidas, key: string, r?: { round?: Resultado["round"]; items?: Pick<ResultadoItem, "key" | "state">[] }): Eleccion | null =>
  e[key] ?? (r?.round?.waived.includes(key) ? "bien" : r?.items?.find((i) => i.key === key)?.state === "unsure" ? null : "fix");

export type Respuesta =
  | { action: "elegir"; option: 1; commit?: string }
  | { action: "arreglar"; commit: string; fix: string[]; bien: string[]; marcas?: Marca[] }
  | { action: "responder"; text: string; commit?: string; bien?: string[]; marcas?: Marca[] };
export type Botones = {
  /** The one white button: what they chose, whole. approve: there is nothing left to fix. */
  main: { label: string; does: "fix" | "approve"; input: Respuesta };
  /** «Aprobar así», beside a fix; null when approving is the main button. */
  anyway: { label: string; input: Respuesta } | null;
  /** They pointed at something: approving would lose it. */
  held: boolean;
};
/** The buttons of the card, the photos and the live app, which are the same three. */
export function botones(r: Resultado, e: Elegidas, marcas: readonly Marca[], language: Language = getLanguage()): Botones {
  const w = resultadoWords(language);
  const wrong = noQuedo(r);
  const all = r.items.filter((i) => i.state !== "there").map((i) => i.key);
  const fix = all.filter((k) => eleccionDe(e, k, r) === "fix");
  const bien = all.filter((k) => eleccionDe(e, k, r) === "bien");
  const held = marcas.length > 0;
  const approve: Respuesta = { action: "elegir", option: 1, ...(r.commit ? { commit: r.commit } : {}) };
  // With no result there is nothing to send back by itself: what they pointed at goes in their own words.
  if (r.state !== "ready" || !r.commit || (!fix.length && !held)) return { main: { label: w.approve, does: "approve", input: approve }, anyway: null, held };
  return {
    main: { label: w.fixAll(fix.length, marcas.length), does: "fix", input: { action: "arreglar", commit: r.commit, fix, bien, ...(held ? { marcas: [...marcas] } : {}) } },
    anyway: { label: wrong.length ? w.approveAnyway : w.approve, input: approve },
    held,
  };
}
/** «Quiero otros cambios»: their own words, with what they already said was fine. */
export const conPalabras = (r: Resultado, e: Elegidas, marcas: readonly Marca[], text: string): Respuesta => {
  const bien = r.state === "ready" && r.commit ? r.items.filter((i) => i.state !== "there" && eleccionDe(e, i.key, r) === "bien").map((i) => i.key) : [];
  return { action: "responder", text, ...(r.commit ? { commit: r.commit } : {}), ...(bien.length ? { bien } : {}), ...(marcas.length ? { marcas: [...marcas] } : {}) };
};

/** What the card opens with. The live app has nothing of its own to open on when it cannot be offered. */
export const vistaInicial = (mode: ReviewMode | null | undefined, r: Resultado): ReviewMode => (r.state !== "ready" ? "wrong" : (mode ?? "wrong"));
