// PLA-I86-10 (fork PLA-I3-15) «Cuándo me pregunta»: the words and the pure shaping of the owner's data (GET /api/projects/:slug/asking,
// .../asking/sample, .../asking/reel), tested without a browser. Every word the owner reads here, in Spanish and in the
// English the repo keeps beside it. The page is ui/src/components/corriente/cuando-pregunta.tsx.
// Pure: no "@/" imports, because node tests import this file.
import { defineWords, words, type Language } from "./i18n.js";
import { FALLBACK_LOCALES } from "./locale.js";

export type WorkKind = "screen" | "behaviour" | "internal" | "research" | "payments" | "deleting_data" | "sign_in" | "releases";
export type AskLevel = "always" | "at_end" | "on_failure";
export type PresetId = "cuidado" | "final" | "probado";
export type Layer = "build" | "scenarios" | "verify" | "redo";
type LayerUse = { tokens: number; runs: number; unknown: number };
export type KindRead = {
  kind: WorkKind;
  fixed: boolean;
  level: AskLevel;
  stored: AskLevel;
  ignored: "fixed_kind" | "world_off" | null;
  choices: AskLevel[];
  streak: number;
  needed: number;
  offer: AskLevel | null;
  price: { kind: WorkKind; accepted: number; layers: Record<Layer, LayerUse>; per_accepted: Record<Layer, number | null>; unknown_runs: number };
};
export type AskingRead = { project: string; version: number; world_on: boolean; offer_after: number; sample_rate: number; fixed: string[]; kinds: KindRead[]; unknown_runs: number };
// A change Plania landed by itself (src/asking/read.ts LandedView), with Plania's own proof clips (PLA-I84-4).
export type LandedChange = { id: string; key: string; title: string; kind: WorkKind; pr_url: string; merge_sha: string | null; landed_at: string; sampled: boolean; seen_at: string | null; clips: { id: string; behaviour_id: string; current: boolean }[] };

/** Whether a landed change has a clip to show: one of Plania's that still cites the latest proof. */
export const hasClip = (c: Pick<LandedChange, "clips">): boolean => c.clips.some((x) => x.current);

export const CUANDO_WORDS = defineWords({
  es: {
    title: "Cuándo me pregunta",
    // PLA-I86-10: the page's own words (ui/src/components/corriente/cuando-pregunta.tsx), as mockup pass 1 shows them.
    lead: "Por tipo de trabajo, cuándo te llega una entrega para que la aceptes.",
    subs: {
      screen: "pantallas, textos y colores",
      behaviour: "lo que pasa al tocar algo",
      internal: "código por dentro, sin cambio a la vista",
      research: "investigaciones y planes",
    } as Partial<Record<WorkKind, string>>,
    presetsLabel: "Forma rápida",
    presets: { cuidado: "Todo me pregunta", final: "Al final", probado: "Confío en lo probado" } as Record<PresetId, string>,
    presetNoWorld: "Guardado. Sin la copia de prueba, «Solo si falla» queda en «Al final».",
    expert: "Modo experto",
    capKind: "Tipo de trabajo",
    capFlow: "equipo → tu app",
    capStop: "◆ te llega a ti",
    capWhen: "Cuándo te pregunta",
    radioLabel: (kind: string) => `Cuándo te pregunta: ${kind}`,
    seeCost: "ver costo",
    costTitle: (kind: string) => `Costo por cambio aceptado · ${kind}`,
    costLabel: "Costo por cambio aceptado",
    total: "Total",
    lockTitle: "Siempre",
    lockSub: "no se puede cambiar",
    worldBanner: "La copia de prueba está apagada: «Solo si falla» queda tachado hasta que la enciendas.",
    footBefore: "«Aceptar solo» y la revisión por módulo siguen en ",
    footLink: "Avanzado",
    footAfter: "; estos niveles no los cambian.",
    sampleSub: "Una de cada cinco cosas que entraron solas te llega aquí, una por una.",
    unseen: (n: number) => `${n} sin ver`,
    sampleEmpty: "Nada que ver por ahora. Cuando algo entre solo, una de cada cinco aparece aquí.",
    sampleOff: "Con la copia de prueba apagada nada entra solo.",
    video: "Video",
    pr: "Ver cambio",
    days: { today: "Hoy", yesterday: "Ayer" },
    reelDayLabel: "Día",
    sideLabel: "Lo que entró solo",
    expertSub: "El mismo ajuste en texto. Lo que escribas aquí mueve los canales; lo de los canales se escribe aquí.",
    codeSynced: "Al día con los canales.",
    codeSaved: "Guardado. Los canales ya lo muestran.",
    codeUnreadable: "No se puede leer: revisa comas y comillas.",
    codeNoLevels: "Falta asking.levels.",
    codeFixed: (kind: string) => `«${kind}» siempre te pregunta: no se puede bajar.`,
    codeUnknownKind: (k: string) => `«${k}» no es un tipo de trabajo.`,
    codeBadLevel: (l: string) => `«${l}» no es un nivel: always, at_end u on_failure.`,
    factOffer: "Oferta después de",
    factOfferValue: (n: number) => `${n} aceptadas`,
    factSample: "Muestra que te llega",
    factSampleValue: (rate: number) => `1 de cada ${Math.round(1 / rate)}`,
    factFixed: "Fijos en always",
    saveFailed: "No se pudo guardar. Vuelve a intentarlo.",
    readWhat: "cuándo te pregunta",
    locale: FALLBACK_LOCALES.es,
    ago: (h: number) => (h < 1 ? "hace un momento" : h < 24 ? `hace ${h} h` : h < 48 ? "ayer" : `hace ${Math.round(h / 24)} días`),
    shortKinds: { screen: "se ve", behaviour: "hace", internal: "adentro", research: "decide", payments: "pagos", deleting_data: "borra", sign_in: "sesión", releases: "publica" } as Record<WorkKind, string>,
    kinds: {
      screen: "Lo que se ve",
      behaviour: "Lo que hace la app",
      internal: "Lo de adentro",
      research: "Investigar y decidir",
      payments: "Pagos",
      deleting_data: "Borrar datos",
      sign_in: "Iniciar sesión",
      releases: "Publicar",
    } as Record<WorkKind, string>,
    levels: { always: "Siempre", at_end: "Al final", on_failure: "Solo si falla" } as Record<AskLevel, string>,
    levelHelp: {
      always: "Te llega cada entrega y tú la aceptas.",
      at_end: "Te llega la entrega ya terminada y tú la aceptas; es el paso antes de «Solo si falla».",
      on_failure: "Si todo lo que aprobaste se prueba y no falla nada, entra sola; si algo falla, te llega.",
    } as Record<AskLevel, string>,
    fixed: "Siempre te pregunta: no se puede cambiar.",
    worldOff: "«Solo si falla» necesita la copia de prueba encendida; mientras tanto funciona como «Al final».",
    offer: (kind: string, level: string, n: number) => `Aceptaste ${n} entregas seguidas de «${kind}» sin pedir cambios. ¿Pasar a «${level}»?`,
    accept: (level: string) => `Pasar a «${level}»`,
    streak: (n: number, needed: number) => `${n} de ${needed} entregas aceptadas sin cambios`,
    price: (tokens: string) => `${tokens} por cambio aceptado`,
    noPrice: "Sin datos todavía",
    unknown: (n: number) => (n === 1 ? "1 corrida sin datos de uso" : `${n} corridas sin datos de uso`),
    layers: { build: "Construir", scenarios: "Escribir las pruebas ocultas", verify: "Revisar y grabar el video", redo: "Rehacer tras pedir cambios" } as Record<Layer, string>,
    tokens: (n: string) => `${n} tokens`,
    sampleTitle: "Entró sola: échale un ojo",
    reelTitle: (day: string) => `Lo que entró solo el ${day}`,
    reelEmpty: "Hoy no entró nada solo.",
    seen: "Ya lo vi",
    holds: {
      not_in_review: "Ya no está en revisión.",
      not_code: "No es un cambio de código con su PR.",
      level: "Este tipo de trabajo te pregunta.",
      world_off: "La copia de prueba está apagada.",
      no_behaviours: "No tiene comportamientos aprobados que probar.",
      not_proven: "No todo lo que aprobaste está probado.",
      no_clip: "Falta el video de prueba.",
      clip_stale: "El video de prueba ya no muestra la última prueba.",
      photo_wrong: "Las fotos salieron en otra página.",
      waived: "Tiene un punto exento.",
      failing: "Algo falla.",
      ci: "Las pruebas en GitHub fallan o siguen corriendo.",
      no_pr: "Todavía no se lee el PR.",
      pr_closed: "El PR ya no está abierto.",
      wrong_base: "El PR no va a la rama de trabajo.",
      no_pass_on_head: "Falta una prueba que pase en el último commit.",
      stack: "Espera al paso que va debajo.",
    } as Record<string, string>,
  },
  en: {
    title: "When I am asked",
    lead: "Per kind of work, when a delivery reaches you for you to accept it.",
    subs: {
      screen: "screens, texts and colours",
      behaviour: "what happens when you tap something",
      internal: "code inside, no visible change",
      research: "research and plans",
    } as Partial<Record<WorkKind, string>>,
    presetsLabel: "Quick choice",
    presets: { cuidado: "Everything asks me", final: "At the end", probado: "I trust what is proven" } as Record<PresetId, string>,
    presetNoWorld: "Saved. Without the test copy, «Only if it fails» stays at «At the end».",
    expert: "Expert mode",
    capKind: "Kind of work",
    capFlow: "team → your app",
    capStop: "◆ reaches you",
    capWhen: "When it asks you",
    radioLabel: (kind: string) => `When it asks you: ${kind}`,
    seeCost: "see cost",
    costTitle: (kind: string) => `Cost per accepted change · ${kind}`,
    costLabel: "Cost per accepted change",
    total: "Total",
    lockTitle: "Always",
    lockSub: "cannot be changed",
    worldBanner: "The test copy is off: «Only if it fails» stays crossed out until you turn it on.",
    footBefore: "«Accept by itself» and the module review stay in ",
    footLink: "Advanced",
    footAfter: "; these levels do not change them.",
    sampleSub: "One in five things that went in by themselves reaches you here, one by one.",
    unseen: (n: number) => `${n} not seen`,
    sampleEmpty: "Nothing to see for now. When something goes in by itself, one in five shows here.",
    sampleOff: "With the test copy off nothing goes in by itself.",
    video: "Clip",
    pr: "See change",
    days: { today: "Today", yesterday: "Yesterday" },
    reelDayLabel: "Day",
    sideLabel: "What went in by itself",
    expertSub: "The same setting as text. What you write here moves the channels; what the channels show is written here.",
    codeSynced: "In step with the channels.",
    codeSaved: "Saved. The channels show it already.",
    codeUnreadable: "It cannot be read: check commas and quotes.",
    codeNoLevels: "asking.levels is missing.",
    codeFixed: (kind: string) => `«${kind}» always asks you: it cannot be lowered.`,
    codeUnknownKind: (k: string) => `«${k}» is not a kind of work.`,
    codeBadLevel: (l: string) => `«${l}» is not a level: always, at_end or on_failure.`,
    factOffer: "Offer after",
    factOfferValue: (n: number) => `${n} accepted`,
    factSample: "Sample that reaches you",
    factSampleValue: (rate: number) => `1 in ${Math.round(1 / rate)}`,
    factFixed: "Fixed at always",
    saveFailed: "It could not be saved. Try again.",
    readWhat: "when it asks you",
    locale: FALLBACK_LOCALES.en,
    ago: (h: number) => (h < 1 ? "just now" : h < 24 ? `${h} h ago` : h < 48 ? "yesterday" : `${Math.round(h / 24)} days ago`),
    shortKinds: { screen: "seen", behaviour: "does", internal: "inside", research: "decides", payments: "payments", deleting_data: "deletes", sign_in: "sign-in", releases: "publishes" } as Record<WorkKind, string>,
    kinds: {
      screen: "What you see",
      behaviour: "What the app does",
      internal: "What is inside",
      research: "Research and decisions",
      payments: "Payments",
      deleting_data: "Deleting data",
      sign_in: "Signing in",
      releases: "Publishing",
    } as Record<WorkKind, string>,
    levels: { always: "Always", at_end: "At the end", on_failure: "Only if it fails" } as Record<AskLevel, string>,
    levelHelp: {
      always: "Every delivery reaches you and you accept it.",
      at_end: "The finished delivery reaches you and you accept it; it is the step before «Only if it fails».",
      on_failure: "If everything you approved is proven and nothing fails, it goes in by itself; if something fails, it reaches you.",
    } as Record<AskLevel, string>,
    fixed: "It always asks you: this cannot be changed.",
    worldOff: "«Only if it fails» needs the test copy on; until then it works as «At the end».",
    offer: (kind: string, level: string, n: number) => `You accepted ${n} deliveries of «${kind}» in a row without asking for changes. Switch to «${level}»?`,
    accept: (level: string) => `Switch to «${level}»`,
    streak: (n: number, needed: number) => `${n} of ${needed} deliveries accepted without changes`,
    price: (tokens: string) => `${tokens} per accepted change`,
    noPrice: "No data yet",
    unknown: (n: number) => (n === 1 ? "1 run with no usage data" : `${n} runs with no usage data`),
    layers: { build: "Building", scenarios: "Writing the hidden tests", verify: "Reviewing and recording the clip", redo: "Redoing after changes were asked" } as Record<Layer, string>,
    tokens: (n: string) => `${n} tokens`,
    sampleTitle: "It went in by itself: take a look",
    reelTitle: (day: string) => `What went in by itself on ${day}`,
    reelEmpty: "Nothing went in by itself today.",
    seen: "I have seen it",
    holds: {
      not_in_review: "It is no longer in review.",
      not_code: "It is not a code change with its PR.",
      level: "This kind of work asks you.",
      world_off: "The test copy is off.",
      no_behaviours: "It has no approved behaviours to prove.",
      not_proven: "Not everything you approved is proven.",
      no_clip: "The proof clip is missing.",
      clip_stale: "The proof clip no longer shows the latest proof.",
      photo_wrong: "The photos were taken on another page.",
      waived: "It has a waived check.",
      failing: "Something fails.",
      ci: "The checks on GitHub fail or are still running.",
      no_pr: "The PR cannot be read yet.",
      pr_closed: "The PR is no longer open.",
      wrong_base: "The PR does not go to the working branch.",
      no_pass_on_head: "A passing test on the latest commit is missing.",
      stack: "It waits for the step under it.",
    } as Record<string, string>,
  },
});

const LAYERS: Layer[] = ["build", "scenarios", "verify", "redo"];
const fmt = (n: number, language: Language) => new Intl.NumberFormat(FALLBACK_LOCALES[language]).format(n);

export type KindRow = {
  kind: WorkKind;
  label: string;
  level: string;
  help: string;
  locked: string | null; // the fixed kinds' line
  note: string | null; // «Solo si falla» without the world
  choices: { level: AskLevel; label: string; current: boolean }[];
  offer: { level: AskLevel; text: string; button: string } | null;
  streak: string | null;
  price: string; // known tokens per accepted change, all layers
  layers: { layer: Layer; label: string; value: string }[];
  unknown: string | null;
};

/** One row per kind, in the server's order: its level, the owner's choices, the offer and its price. */
export function kindRows(read: AskingRead, language?: Language): KindRow[] {
  const w = words(CUANDO_WORDS, language);
  const lang = language ?? "es";
  return read.kinds.map((k) => {
    const per = LAYERS.map((l) => k.price.per_accepted[l]);
    const known = per.filter((x): x is number => x !== null);
    return {
      kind: k.kind,
      label: w.kinds[k.kind],
      level: w.levels[k.level],
      help: w.levelHelp[k.level],
      locked: k.fixed ? w.fixed : null,
      note: k.ignored === "world_off" ? w.worldOff : null,
      choices: k.choices.map((l) => ({ level: l, label: w.levels[l], current: l === k.level })),
      offer: k.offer && !k.fixed ? { level: k.offer, text: w.offer(w.kinds[k.kind], w.levels[k.offer], k.streak), button: w.accept(w.levels[k.offer]) } : null,
      streak: k.fixed ? null : w.streak(Math.min(k.streak, k.needed), k.needed),
      price: known.length ? w.price(w.tokens(fmt(known.reduce((a, b) => a + b, 0), lang))) : w.noPrice,
      layers: LAYERS.map((l) => ({ layer: l, label: w.layers[l], value: k.price.per_accepted[l] === null ? w.noPrice : w.tokens(fmt(k.price.per_accepted[l]!, lang)) })),
      unknown: k.price.unknown_runs > 0 ? w.unknown(k.price.unknown_runs) : null,
    };
  });
}

/** Why a delivery did not go in by itself, from the server's hold code; null for a code it does not know. */
export const holdText = (hold: string, language?: Language): string | null => words(CUANDO_WORDS, language).holds[hold] ?? null;

// PLA-I86-10: the quick choice, one decision for the four kinds the owner may change. «Confío en lo probado» lets what
// is proven go in by itself where the owner sees least risk (what is seen, what is inside); the rest asks at the end.
export const FREE_KINDS = ["screen", "behaviour", "internal", "research"] as const satisfies readonly WorkKind[];
export const PRESETS: { id: PresetId; levels: Record<(typeof FREE_KINDS)[number], AskLevel> }[] = [
  { id: "cuidado", levels: { screen: "always", behaviour: "always", internal: "always", research: "always" } },
  { id: "final", levels: { screen: "at_end", behaviour: "at_end", internal: "at_end", research: "at_end" } },
  { id: "probado", levels: { screen: "on_failure", behaviour: "at_end", internal: "on_failure", research: "at_end" } },
];
/** The level a preset sets for a kind, with «Solo si falla» kept at «Al final» while the test copy is off. */
export const presetLevel = (id: PresetId, kind: (typeof FREE_KINDS)[number], worldOn: boolean): AskLevel => {
  const l = PRESETS.find((p) => p.id === id)!.levels[kind];
  return l === "on_failure" && !worldOn ? "at_end" : l;
};
/** Which preset the stored levels match, if any. */
export const presetOf = (stored: Partial<Record<WorkKind, AskLevel>>): PresetId | null =>
  PRESETS.find((p) => FREE_KINDS.every((k) => (stored[k] ?? "always") === p.levels[k]))?.id ?? null;

/** Expert mode: the owner's text checked as the server checks it; the levels to store, or what is wrong in words. */
export function parseExpert(text: string, worldOn: boolean, language?: Language): { ok: true; levels: Record<(typeof FREE_KINDS)[number], AskLevel> } | { ok: false; why: string } {
  const w = words(CUANDO_WORDS, language);
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return { ok: false, why: w.codeUnreadable };
  }
  const lv = (v as { asking?: { levels?: unknown } } | null)?.asking?.levels;
  if (!lv || typeof lv !== "object" || Array.isArray(lv)) return { ok: false, why: w.codeNoLevels };
  const fixed = ["payments", "deleting_data", "sign_in", "releases"];
  for (const [k, l] of Object.entries(lv as Record<string, unknown>)) {
    if (fixed.includes(k)) {
      if (l !== "always") return { ok: false, why: w.codeFixed(w.kinds[k as WorkKind]) };
      continue;
    }
    if (!(FREE_KINDS as readonly string[]).includes(k)) return { ok: false, why: w.codeUnknownKind(k) };
    if (l !== "always" && l !== "at_end" && l !== "on_failure") return { ok: false, why: w.codeBadLevel(String(l)) };
    if (l === "on_failure" && !worldOn) return { ok: false, why: w.worldOff };
  }
  const levels = Object.fromEntries(FREE_KINDS.map((k) => [k, ((lv as Record<string, AskLevel>)[k] ?? "always") as AskLevel])) as Record<(typeof FREE_KINDS)[number], AskLevel>;
  return { ok: true, levels };
}

/** The stops a kind's channel draws: where a delivery stops for the owner at its effective level. */
export const stopsOf = (level: AskLevel): number[] => (level === "always" ? [70, 125, 180] : level === "at_end" ? [214] : []);
