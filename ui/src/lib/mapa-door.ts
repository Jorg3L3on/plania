// PLA-I110-3/4: what the Mapa door says about a read map, pure and tested without a browser (test/i110-3-mapa-door.test.ts).
// The side card's facts (the menu bar, the biggest part, the most repeated pieces, the screens nothing leads to), a
// part opened (its groups, its ways in, its shared pieces) and a screen opened (its address, files, ways in and out,
// what it shares, «Pedir un cambio aquí»). The door shows how the app is built, never a change, step or initiative.
// Where the parts sit is lib/mapa-layout.ts.
import { defineWords, getLanguage, words, type Language } from "./i18n.js";
import type { MapaPart, MapaRead, MapaScreen } from "./mapa.js";

export type MapaMap = NonNullable<MapaRead["read"]>;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const listEs = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}`);
const listEn = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

export const MAPA_DOOR_WORDS = defineWords({
  es: {
    noPhoto: "sin foto todavía",
    ringTag: "La barra de la app",
    fueraTag: "Llega desde fuera",
    pocosTag: "Para pocos",
    homeSub: "la pantalla de inicio",
    screens: (n: number) => plural(n, "pantalla", "pantallas"),
    sideTitle: (project: string) => `Cómo está hecha ${project}`,
    sideLine: (screens: number, parts: number) =>
      `${plural(screens, "pantalla", "pantallas")} en ${plural(parts, "parte", "partes")}, leídas del código. En el centro, la pantalla de inicio. En el anillo, las pestañas de la barra de la app. Junto a cada pestaña, lo que se abre desde ella. En las esquinas, lo que llega desde fuera y lo que usan pocos. El tamaño es cuántas pantallas tiene; las líneas, los enlaces entre partes.`,
    factBar: "La barra",
    factBiggest: "Lo más grande",
    factPieces: "Piezas que más se repiten",
    factSin: "Sin camino",
    bar: (names: string[]) => names.join(" · "),
    noBar: "Esta app no tiene barra de pestañas que Plania vea.",
    biggest: (name: string, n: number, from: string[]) =>
      `${name}, ${plural(n, "pantalla", "pantallas")}${from.length ? `: se abre sobre todo desde ${from[0]}${from.length > 1 ? `, y también desde ${listEs(from.slice(1, 3))}` : ""}` : ""}`,
    piece: (name: string, n: number) => `${name}, en ${plural(n, "pantalla", "pantallas")}`,
    noPieces: "Ninguna pieza se repite en varias pantallas.",
    sinCount: (n: number) => plural(n, "pantalla", "pantallas"),
    sinRest: (n: number) =>
      `${n === 1 ? "no tiene" : "no tienen"} ningún enlace ni pestaña que lleve a ${n === 1 ? "ella" : "ellas"}: se llega por un enlace que alguien manda, un aviso o un paso de otro flujo.`,
    sinNone: "Todas las pantallas tienen un enlace o una pestaña que lleva a ellas.",
    verSin: (n: number) => `Ver las ${n} sin camino`,
    sinTitle: "Pantallas sin camino",
    sinBack: "Volver",
    openPart: (name: string) => `Abrir ${name}`,
    rename: "Renombrar partes",
    // A part opened
    crumb: (project: string) => `Mapa de ${project}`,
    partHead: (screens: number, groups: number) => `${plural(screens, "pantalla", "pantallas")} · ${plural(groups, "grupo", "grupos")}`,
    partEye: (name: string) => `${name} · parte`,
    partTitle: (screens: number, groups: number) => `${plural(screens, "pantalla", "pantallas")} en ${plural(groups, "grupo", "grupos")}`,
    partLine: (main: string) => `Su pantalla principal es ${main}. Cada grupo junta las pantallas que comparten el principio de la dirección.`,
    hubEye: "La pantalla principal",
    comeFrom: "Cómo se llega",
    comeFromLine: (names: string[]) => (names.length ? `Llegan desde ${listEs(names)}` : "Ninguna otra parte enlaza aquí"),
    fromOutside: "Desde fuera",
    outsideLine: (names: string[]) => (names.length ? `Sin enlace que lleve: ${listEs(names)}. Se llega por un enlace que alguien manda o un aviso.` : "Todas sus pantallas tienen un camino dentro de la app."),
    photos: "Fotos",
    photosLine: (withPhoto: number, total: number) =>
      withPhoto === 0 ? "Ninguna pantalla tiene foto todavía" : withPhoto === total ? "Todas sus pantallas tienen foto" : `${plural(withPhoto, "pantalla tiene", "pantallas tienen")} foto; las otras ${total - withPhoto} todavía no`,
    shares: "Piezas que comparten",
    shareN: (n: number) => plural(n, "pantalla", "pantallas"),
    shareHow: "Cambiar una de estas cambia todas esas pantallas a la vez.",
    noShares: "Sus pantallas no comparten piezas entre ellas.",
    othersGroup: "Las demás pantallas",
    ownGroup: "Sus pantallas",
    outChip: "sin enlace",
    backMap: "Volver al mapa",
    openScreen: (name: string) => `Abrir ${name}`,
    // A screen opened
    screenEye: (part: string) => `${part} · pantalla`,
    address: "Dirección",
    madeOf: "La forman",
    filesLine: (n: number, own: number) => `${plural(n, "archivo", "archivos")} · ${own} solo ${own === 1 ? "suyo" : "suyos"}`,
    lastPhoto: "Última foto",
    arriveFrom: "Se llega desde",
    leadsTo: "Lleva a",
    sharesWith: "Comparte",
    shareLine: (name: string, others: number) => (others ? `${name}, con ${plural(others, "pantalla", "pantallas")} más` : name),
    nothingIn: "Ningún enlace lleva aquí",
    nothingOut: "No enlaza a otra pantalla",
    nothingShared: "Ninguna pieza compartida",
    andMore: (n: number) => `y ${n} más`,
    pedir: "Pedir un cambio aquí",
    pedirText: (name: string, route: string) => `En la pantalla «${name}» (${route}): `,
    itsFiles: "Sus archivos",
    hideFiles: "Ocultar archivos",
    backPart: (name: string) => `Volver a ${name}`,
    home: "Inicio",
    eachOne: (name: string) => `Ficha de ${name.toLowerCase()}`,
    // Renaming the parts
    renameTitle: "Renombrar partes",
    renameLine: "El nombre es solo para ti y los agentes: no cambia nada de la app. Plania lo guarda aunque vuelva a leer el código.",
    save: "Guardar",
    saving: "Guardando…",
    cancel: "Cancelar",
    renameError: "No se pudo guardar el nombre. Prueba otra vez.",
    renameMissing: "Este servidor aún no sabe renombrar partes. Llegará con la próxima versión.",
    renameEmpty: "El nombre no puede quedar vacío.",
  },
  en: {
    noPhoto: "no photo yet",
    ringTag: "The app's menu bar",
    fueraTag: "Arrives from outside",
    pocosTag: "For a few",
    homeSub: "the home page",
    screens: (n: number) => plural(n, "screen", "screens"),
    sideTitle: (project: string) => `How ${project} is built`,
    sideLine: (screens: number, parts: number) =>
      `${plural(screens, "screen", "screens")} in ${plural(parts, "part", "parts")}, read from the code. In the centre, the home page. On the ring, the tabs of the app's menu bar. Next to each tab, what opens from it. In the corners, what arrives from outside and what few people use. Size is how many screens a part has; lines are the links between parts.`,
    factBar: "The menu bar",
    factBiggest: "The biggest",
    factPieces: "Most repeated pieces",
    factSin: "No way in",
    bar: (names: string[]) => names.join(" · "),
    noBar: "This app has no tab bar Plania can see.",
    biggest: (name: string, n: number, from: string[]) =>
      `${name}, ${plural(n, "screen", "screens")}${from.length ? `: opened mostly from ${from[0]}${from.length > 1 ? `, and also from ${listEn(from.slice(1, 3))}` : ""}` : ""}`,
    piece: (name: string, n: number) => `${name}, in ${plural(n, "screen", "screens")}`,
    noPieces: "No piece repeats across screens.",
    sinCount: (n: number) => plural(n, "screen", "screens"),
    sinRest: (n: number) => `${n === 1 ? "has" : "have"} no link or tab that leads to ${n === 1 ? "it" : "them"}: you get there through a link someone sends, a notice or a step of another flow.`,
    sinNone: "Every screen has a link or a tab that leads to it.",
    verSin: (n: number) => `See the ${n} with no way in`,
    sinTitle: "Screens with no way in",
    sinBack: "Back",
    openPart: (name: string) => `Open ${name}`,
    rename: "Rename parts",
    crumb: (project: string) => `${project}'s map`,
    partHead: (screens: number, groups: number) => `${plural(screens, "screen", "screens")} · ${plural(groups, "group", "groups")}`,
    partEye: (name: string) => `${name} · part`,
    partTitle: (screens: number, groups: number) => `${plural(screens, "screen", "screens")} in ${plural(groups, "group", "groups")}`,
    partLine: (main: string) => `Its main screen is ${main}. Each group gathers the screens whose address starts the same way.`,
    hubEye: "The main screen",
    comeFrom: "How you get here",
    comeFromLine: (names: string[]) => (names.length ? `From ${listEn(names)}` : "No other part links here"),
    fromOutside: "From outside",
    outsideLine: (names: string[]) => (names.length ? `No link leads to: ${listEn(names)}. You get there through a link someone sends or a notice.` : "Every screen has a way in from inside the app."),
    photos: "Photos",
    photosLine: (withPhoto: number, total: number) =>
      withPhoto === 0 ? "No screen has a photo yet" : withPhoto === total ? "Every screen has a photo" : `${plural(withPhoto, "screen has", "screens have")} a photo; the other ${total - withPhoto} not yet`,
    shares: "Pieces they share",
    shareN: (n: number) => plural(n, "screen", "screens"),
    shareHow: "Changing one of these changes all those screens at once.",
    noShares: "Its screens share no pieces.",
    othersGroup: "The other screens",
    ownGroup: "Its screens",
    outChip: "no link",
    backMap: "Back to the map",
    openScreen: (name: string) => `Open ${name}`,
    screenEye: (part: string) => `${part} · screen`,
    address: "Address",
    madeOf: "Made of",
    filesLine: (n: number, own: number) => `${plural(n, "file", "files")} · ${own} used by no other screen`,
    lastPhoto: "Latest photo",
    arriveFrom: "You get here from",
    leadsTo: "Leads to",
    sharesWith: "Shares",
    shareLine: (name: string, others: number) => (others ? `${name}, with ${plural(others, "more screen", "more screens")}` : name),
    nothingIn: "No link leads here",
    nothingOut: "Links to no other screen",
    nothingShared: "No shared piece",
    andMore: (n: number) => `and ${n} more`,
    pedir: "Ask for a change here",
    pedirText: (name: string, route: string) => `On the screen “${name}” (${route}): `,
    itsFiles: "Its files",
    hideFiles: "Hide files",
    backPart: (name: string) => `Back to ${name}`,
    home: "Home",
    eachOne: (name: string) => `${name} page`,
    renameTitle: "Rename parts",
    renameLine: "The name is only for you and the agents: nothing in the app changes. Plania keeps it when it reads the code again.",
    save: "Save",
    saving: "Saving…",
    cancel: "Cancel",
    renameError: "The name could not be saved. Try again.",
    renameMissing: "This server cannot rename parts yet. It comes with the next version.",
    renameEmpty: "The name cannot be empty.",
  },
});

export const mapaDoorWords = (language: Language = getLanguage()) => words(MAPA_DOOR_WORDS, language);

// ---- routes

const segs = (route: string) => route.split("/").filter(Boolean);
const dynamic = (seg: string) => /^\[.*\]$/.test(seg) || seg.startsWith(":") || seg === "*";

/** A readable name for a screen from its address: its last fixed word («/cuenta/pedidos» → «Pedidos»); one that ends in
 *  a value is one of many («/producto/[id]» → «Ficha de producto»); the root is the home. */
export function screenName(route: string, language: Language = getLanguage()): string {
  const w = mapaDoorWords(language);
  const s = segs(route).filter((x) => !/^\(.*\)$/.test(x));
  if (!s.length) return w.home;
  const fixed = s.filter((x) => !dynamic(x));
  if (!fixed.length) return route;
  const last = fixed[fixed.length - 1]!.replace(/[-_]+/g, " ");
  const name = last.charAt(0).toUpperCase() + last.slice(1);
  return dynamic(s[s.length - 1]!) ? w.eachOne(name) : name;
}

/** The screen a part opens on, the one its tab or link opens: the shortest address (fewest words, fewest values),
 *  and among those the one whose first word most of the part's screens share («/estantes» before «/diario»). */
export function mainScreen(map: MapaMap, part: string): MapaScreen | null {
  const own = map.screens.filter((s) => s.part === part);
  const firsts = new Map<string, number>();
  for (const s of own) firsts.set(segs(s.route)[0] ?? "", (firsts.get(segs(s.route)[0] ?? "") ?? 0) + 1);
  const weight = (r: string) => [segs(r).length, segs(r).filter(dynamic).length, -(firsts.get(segs(r)[0] ?? "") ?? 0)] as const;
  return (
    [...own].sort((a, b) => {
      const [la, da, fa] = weight(a.route);
      const [lb, db, fb] = weight(b.route);
      return la - lb || da - db || fa - fb || a.route.localeCompare(b.route);
    })[0] ?? null
  );
}

/** The part at the centre: the home page's part (place inicio), else the part of the read's home route. */
export function homePart(map: MapaMap): MapaPart | null {
  return map.parts.find((p) => p.place === "inicio") ?? (map.home ? (map.parts.find((p) => p.key === map.screens.find((s) => s.route === map.home)?.part) ?? null) : null);
}

/** The tabs of the menu bar, in their order. */
export const barParts = (map: MapaMap): MapaPart[] => {
  const home = homePart(map);
  return map.parts.filter((p) => p.place === "barra" && p.key !== home?.key).sort((a, b) => (a.menuOrder ?? 1e9) - (b.menuOrder ?? 1e9) || a.key.localeCompare(b.key));
};

/** The links between parts, both ways added up, a part's own links left out; heaviest first. */
export function partLinks(map: MapaMap): { a: string; b: string; n: number }[] {
  const partOf = new Map(map.screens.map((s) => [s.route, s.part]));
  const count = new Map<string, number>();
  for (const l of map.links) {
    const a = partOf.get(l.from);
    const b = partOf.get(l.to);
    if (!a || !b || a === b) continue;
    const k = a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  return [...count.entries()].map(([k, n]) => ({ a: k.split("\u0000")[0]!, b: k.split("\u0000")[1]!, n })).sort((x, y) => y.n - x.n || x.a.localeCompare(y.a) || x.b.localeCompare(y.b));
}

/** The parts that link into a part, with how many links, most first (its screens' own links left out). */
export function linksInto(map: MapaMap, part: string): { part: MapaPart; n: number }[] {
  const partOf = new Map(map.screens.map((s) => [s.route, s.part]));
  const count = new Map<string, number>();
  for (const l of map.links) {
    const from = partOf.get(l.from);
    if (partOf.get(l.to) !== part || !from || from === part) continue;
    count.set(from, (count.get(from) ?? 0) + 1);
  }
  return [...count.entries()]
    .map(([k, n]) => ({ part: map.parts.find((p) => p.key === k)!, n }))
    .filter((x) => x.part)
    .sort((a, b) => b.n - a.n || a.part.name.localeCompare(b.part.name));
}

/** PLA-I110-3: the screens nothing leads to. No link from another screen points to them, and they are not the home page
 *  or the screen a tab of the menu bar opens (the bar is a link too). Listed by «Ver las sin camino». */
export function sinCamino(map: MapaMap): MapaScreen[] {
  const reached = new Set(map.links.filter((l) => l.from !== l.to).map((l) => l.to));
  const home = homePart(map);
  const doors = new Set<string>();
  if (map.home) doors.add(map.home);
  for (const p of [...(home ? [home] : []), ...barParts(map)]) {
    const m = mainScreen(map, p.key);
    if (m) doors.add(m.route);
  }
  return map.screens.filter((s) => !reached.has(s.route) && !doors.has(s.route));
}

export type MapaFacts = {
  bar: string[];
  biggest: { part: MapaPart; from: string[] } | null;
  pieces: { name: string; n: number }[];
  sin: MapaScreen[];
};

/** The side card's facts: the bar (home first), the biggest part and where it opens from, the two most repeated
 *  pieces, the screens with no way in. */
export function mapaFacts(map: MapaMap): MapaFacts {
  const home = homePart(map);
  const bar = [...(home ? [home.name] : []), ...barParts(map).map((p) => p.name)];
  const big = [...map.parts].sort((a, b) => b.screens - a.screens || a.name.localeCompare(b.name))[0];
  const pieces = [...map.pieces]
    .filter((p) => p.routes.length > 1)
    .sort((a, b) => b.routes.length - a.routes.length || a.name.localeCompare(b.name))
    .slice(0, 2)
    .map((p) => ({ name: p.name, n: p.routes.length }));
  return { bar, biggest: big && big.screens > 0 ? { part: big, from: linksInto(map, big.key).map((x) => x.part.name) } : null, pieces, sin: sinCamino(map) };
}
