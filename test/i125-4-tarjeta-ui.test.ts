// PLA-I125-4: the card with the result, as drawn: its words by count, each thing that is not right with its photo and
// its two answers, what each button sends, the states with no result, what it opens with, and that nothing on it names a
// ticket, a branch or the test copy. No browser: the components are rendered to markup.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

(globalThis as { React?: unknown }).React = React;
type Json = Record<string, any>;
const load = async (p: string) => (await import(new URL(`../ui/src/${p}`, import.meta.url).href)) as Json;
const lib = await load("lib/resultado.ts");
const { Pendiente } = await load("components/corriente/pendiente.tsx");
const { ComoRevisas } = await load("components/corriente/revision-modo.tsx");
const { QueryClient, QueryClientProvider } = (await import(import.meta.resolve("@tanstack/react-query"))) as Json;
const { MemoryRouter } = (await import(import.meta.resolve("react-router"))) as Json;
const h = React.createElement;
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();
const times = (html: string, what: string) => html.split(what).length - 1;

const C = "a".repeat(40);
const foto = (viewport: string, part: Json | null) => ({ id: `${viewport}-1`, key: "ficha", label: "Ficha", path: "/ficha", viewport, image_url: `/f/${viewport}`, width: viewport === "phone" ? 390 : 1440, height: 1200, part, commit: C, taken_at: "2026-12-23T10:00:00Z", proof: "current" });
const PART = { x: 80, y: 400, w: 600, h: 200 };
const cosa = (n: number, name: string, state = "there", sentence: string | null = null): Json => ({
  key: `CIN-I1-${n}#1`, step: `CIN-I1-${n}`, name, words: "w", state, sentence,
  photo: foto("desktop", state === "missing" ? null : PART),
  photos: [foto("desktop", state === "missing" ? null : PART), foto("phone", state === "missing" ? null : { x: 16, y: 300, w: 358, h: 160 })],
  findings: sentence ? [{ kind: "disagree", sentence, viewports: ["desktop"], photo: null }] : [],
});
const HALF = "La crítica sale con dos notas distintas: 88 % y 8/10.";
const SEIS = [cosa(1, "Tu función"), cosa(2, "Tú contra la crítica", "half", HALF), cosa(3, "Lo que sigue"), cosa(4, "Si te gustó", "missing", "«Si te gustó» no aparece en la ficha."), cosa(5, "Dónde verla"), cosa(6, "Sinopsis")];
const result = (items: Json[], over: Json = {}): Json => {
  const n = (s: string) => items.filter((i) => i.state === s).length;
  return { key: "CIN-I1", state: "ready", commit: C, at: new Date().toISOString(), room: null, count: { total: items.length, there: n("there"), half: n("half"), missing: n("missing") }, items, reviewer: "ran", dropped: 0, error: null, ...over };
};
const decision = (r: Json | null, over: Json = {}): Json => ({
  id: "q-1", project: "cine", title: "«La ficha» está completo", kind: "question", ref: "CIN-I1", detail: null, body: "«La ficha» está completo: sus 6 pasos están aprobados.", state: null, at: "2026-12-23T10:00:00Z",
  options: [{ n: 1, label: "Se ve bien", recommended: false }, { n: 2, label: "Quiero cambios", recommended: false }], actions: ["elegir", "arreglar", "responder", "descartar"], asker: null,
  fotos: { key: "CIN-I1", commit: C, pasos: [{ key: "CIN-I1-1", title: "Tu función", frase: "Lo tuyo", se_ve: true, fotos: [foto("desktop", PART)], trabajo: [] }] },
  ...(r ? { resultado: r } : {}), ...over,
});
const acts = { decisions: { decide: () => undefined, busy: null, errors: {}, withActed: (x: unknown) => x } };
const links = { entrega: () => "/e", publicar: () => "/p", project: () => "/x" };
const draw = (d: Json, mode: string | null = "wrong") => {
  const client = new QueryClient();
  if (mode) client.setQueryData(["review-mode"], { review: mode });
  return renderToStaticMarkup(h(QueryClientProvider, { client }, h(MemoryRouter, null, h(Pendiente, { d, p: null, acts, links, big: true })))) as string;
};

describe("the words", () => {
  test("check 1: the count, in every number", () => {
    const e = (items: Json[], mode?: string) => lib.encabezado(result(items), mode, "es");
    assert.deepEqual(e(SEIS), { title: "Está construida y ya la probé. De 6 cosas, 2 no quedaron.", text: "No tienes que probar nada. Solo mira estas dos y dime qué hacemos." });
    assert.deepEqual(e(SEIS.slice(0, 3)), { title: "Está construida y ya la probé. De 3 cosas, 1 no quedó.", text: "No tienes que probar nada. Solo mira esta y dime qué hacemos." });
    assert.equal(e([SEIS[1]!, SEIS[3]!]).title, "Está construida y ya la probé. Ninguna de las 2 cosas quedó bien.");
    assert.equal(e([SEIS[1]!]).title, "Está construida y ya la probé. No quedó bien.");
    assert.deepEqual(e([SEIS[0]!]), { title: "Está construida y ya la probé. Quedó bien.", text: null });
    assert.deepEqual(e([SEIS[0]!, SEIS[2]!]), { title: "Está construida y ya la probé. Las 2 cosas quedaron bien.", text: null });
    assert.equal(lib.encabezado(result(SEIS), "wrong", "en").title, "It is built and I tested it. Of 6 things, 2 are not right.");
  });
  test("PLA-I125-7: what could not be checked counts neither as right nor as wrong", () => {
    const e = (items: Json[]) => lib.encabezado(result(items), "wrong", "es");
    const no = (n: number, reason = "not_named") => ({ ...cosa(n, "Historial de pagos", "unsure"), unsure: { reason, owner: "you" } });
    assert.deepEqual(e([SEIS[0]!, SEIS[2]!, no(7)]), { title: "Está construida y ya la probé. De 3 cosas, 2 quedaron bien y 1 no la pude comprobar.", text: "La que no pude comprobar te toca mirarla a ti: si apruebas, la das por buena." });
    assert.deepEqual(e([SEIS[0]!, SEIS[1]!, no(7), no(8)]), { title: "Está construida y ya la probé. De 4 cosas, 1 no quedó y 2 no las pude comprobar.", text: "Mira lo que no quedó y dime qué hacemos. Las que no pude comprobar te toca mirarlas a ti: si apruebas, las das por buenas." });
    assert.equal(e([no(7)]).title, "Está construida, pero no pude comprobar lo que pediste.");
    // Nothing is chosen for them: it is sent to be fixed only once they say so.
    const r = result([SEIS[0]!, no(7)]);
    assert.equal(lib.botones(r, {}, [], "es").main.label, "Aprobar");
    assert.deepEqual(lib.botones(r, { "CIN-I1-7#1": "fix" }, [], "es").main.input, { action: "arreglar", commit: C, fix: ["CIN-I1-7#1"], bien: [] });
    const html = draw(decision(r));
    const said = text(html);
    for (const line of ["Historial de pagos · sin comprobar", "Te toca a ti buscarlo en la foto", "La otra está bien y comprobada"]) assert.ok(said.includes(line), line);
    assert.equal(times(html, 'aria-pressed="true"'), 0);
    assert.match(html, /data-no-quedo="0" data-sin-comprobar="1"/);
  });
  test("PLA-398: a page that did not open is said as that, with no word on whose fault it is", () => {
    for (const [lang, not] of [["es", /por el cambio/], ["en", /because of the change/]] as const) {
      const said = lib.comprobado({ ...cosa(7, "Historial de pagos", "unsure"), unsure: { reason: "not_opened", owner: "you" } } as never, lang);
      assert.doesNotMatch(said, not);
      assert.match(said, /no sé por qué|don't know why/);
    }
  });
  test("PLA-398: wherever approving takes what was not checked as good, the card says so", () => {
    const no: Json = { ...cosa(7, "Historial de pagos", "unsure"), unsure: { reason: "not_named", owner: "you" } };
    const says = /si apruebas, la das por buena/;
    const r = result([SEIS[0]!, no]);
    const round = { n: 2, at: "2026-12-23T16:05:00Z", commit: C, asked: [], changed: [], waived: [] };
    const live = { rung: "final", photos: "final", live: { reason: "busy", owner: "plania" }, why: null };
    for (const [x, mode] of [[r, "live"], [{ ...r, proof: live }, "live"], [{ ...r, round }, "wrong"], [{ ...r, round: { ...round, changed: [no.key] } }, "live"]] as const) assert.match(lib.encabezado(x, mode, "es").text!, says);
    assert.doesNotMatch(lib.encabezado({ ...r, round: { ...round, waived: [no.key] } }, "wrong", "es").text!, says, "already taken as good");
    assert.doesNotMatch(lib.encabezado(result(SEIS), "live", "es").text!, says);
  });
  test("when it was tested: the time today, with its day before", () => {
    const now = new Date("2026-12-23T18:00:00Z");
    assert.equal(lib.cuandoProbo("2026-12-23T16:05:00Z", now, "UTC"), "16:05");
    assert.match(lib.cuandoProbo("2026-12-22T16:05:00Z", now, "UTC"), /22.*dic.*16:05/);
  });
});

describe("the card", () => {
  test("check 1: the count, exactly the two that are not right with their answers, and the other four in one folded line", () => {
    const html = draw(decision(result(SEIS)));
    const said = text(html);
    assert.match(html, /class="cor-pend big/);
    for (const line of ["Te toca · solo tú", "Plania ya la probó ·", "Está construida y ya la probé. De 6 cosas, 2 no quedaron.", "Solo mira estas dos", "Tú contra la crítica · a medias", HALF, "Si te gustó · falta", "No está en la página", "Las otras 4 están bien y comprobadas", "ver sus fotos", "Arreglar las 2 y avisarme", "Aprobar así", "Quiero otros cambios", "¿Prefieres verla tú? No hace falta para aprobar.", "Ver las fotos", "Probarla en vivo"]) assert.ok(said.includes(line), line);
    assert.equal(times(html, 'class="res-fila"'), 2);
    assert.equal(times(html, 'data-elige="fix"'), 2);
    assert.equal(times(html, 'data-elige="bien"'), 2);
    assert.match(html, /<details class="res-pliegue res-resto" data-quedo="4">/, "closed");
    assert.match(html, /href="\/ceo\/sala\/cine\/CIN-I1"/);
    assert.equal(times(html, "cor-btn primary"), 1, "one white button");
    assert.doesNotMatch(said, /Se ve bien|Quiero cambios|Antes|Después/);
  });
  test("check 2: all right: one line and one tap to approve", () => {
    const html = draw(decision(result(SEIS.map((i, k) => cosa(k + 1, i.name)))));
    const said = text(html);
    assert.ok(said.includes("Está construida y ya la probé. Las 6 cosas quedaron bien."));
    assert.equal(times(html, "res-fila"), 0);
    assert.match(html, /cor-btn primary"[^>]*data-action="aprobar"[^>]*>Aprobar</);
    assert.doesNotMatch(said, /Arreglar|dime qué hacemos/);
  });
  test("check 3: all the photos: one per asked thing, framed on it, with the size switch and the same buttons", () => {
    const html = draw(decision(result(SEIS)), "all");
    assert.match(html, /class="fc-todas"/);
    assert.equal(times(html, 'class="res-foto"'), 6);
    assert.equal(times(html, 'class="fc-parte"'), 5, "the missing one has no part to frame");
    assert.match(html, /data-width="desktop"[^>]*>Escritorio</);
    assert.match(html, /data-width="phone"[^>]*>Teléfono</);
    const said = text(html);
    for (const line of ["Tu función Está en la computadora y en el teléfono.", HALF, "Arreglar las 2 y avisarme", "Aprobar así", "Quiero otros cambios", "Ver solo lo que no quedó"]) assert.ok(said.includes(line), line);
  });
  test("check 6: what it opens with is their choice, and every opening leads to the other two", () => {
    const views = Object.fromEntries(["wrong", "all", "live"].map((m) => [m, draw(decision(result(SEIS)), m)]));
    for (const [m, html] of Object.entries(views)) {
      assert.match(html, new RegExp(`data-vista="${m}"`));
      assert.equal(times(html, 'data-control="probar-en-vivo"'), 1, m);
      assert.equal(times(html, 'data-control="ver-fotos"'), m === "all" ? 0 : 1);
      assert.equal(times(html, 'data-control="ver-resultado"'), m === "wrong" ? 0 : 1);
    }
    assert.match(draw(decision(result(SEIS)), null), /Leyendo el resultado/);
  });
  test("not tested yet, could not be tested, no second look: each is said, with the photos there are", () => {
    const waiting = text(draw(decision(result([], { state: "waiting", at: null, reviewer: null }))));
    assert.ok(waiting.includes("todavía no la he probado"));
    assert.ok(waiting.includes("Aprobar") && !waiting.includes("Arreglar"));
    const failed = draw(decision(result([], { state: "failed", error: "ECONNREFUSED 127.0.0.1" })));
    assert.ok(text(failed).includes("no pude probarla"));
    assert.doesNotMatch(failed, /ECONNREFUSED/);
    const bare = decision(result([], { state: "waiting", at: null, reviewer: null }));
    bare.fotos.pasos[0].fotos = [];
    // PLA-I125-6: with nothing to show, one line says why and whose turn it is.
    bare.resultado.proof = { rung: "none", photos: "none", live: null, why: { reason: "not_yet", owner: "plania" } };
    assert.ok(text(draw(bare)).includes("No hay ninguna foto que enseñarte."));
    for (const [how, line] of [["no_report", "no llegó a terminar"], ["none", "no tiene segunda revisión"], ["pending", "sigue en marcha"]] as const) assert.ok(text(draw(decision(result(SEIS, { reviewer: how })))).includes(line), how);
    assert.equal(lib.notaRevisor(result(SEIS)), null);
  });
  test("nothing of it can be seen: the card is the one from before, with no photos", () => {
    const d = decision(result([], { state: "waiting", at: null, reviewer: null }));
    d.fotos.pasos = [{ ...d.fotos.pasos[0], se_ve: false, fotos: [] }];
    const html = draw(d);
    assert.doesNotMatch(html, /data-resultado/);
    assert.ok(text(html).includes("Se ve bien"));
    assert.equal(lib.resultadoDe({ ...decision(result(SEIS)), state: { action: "elegir" } }), null, "answered: what was done, not the result");
  });
  test("check 8: no ticket key, branch name or sandbox in what it says, in either language", () => {
    for (const mode of ["wrong", "all", "live"])
      for (const r of [result(SEIS), result([], { state: "waiting", at: null }), result([], { state: "failed", error: "sandbox plania/cin-i1" })]) {
        const html = draw(decision(r), mode);
        const labels = [...html.matchAll(/(?:aria-label|title|alt|placeholder)="([^"]*)"/g)].map((m) => m[1]).join(" ");
        assert.doesNotMatch(`${text(html)} ${labels}`, /\b[A-Z]{2,5}-(?:I?\d+)|sandbox|plania\/|\ba{7,40}\b/);
      }
    const flat = (v: unknown): string => (typeof v === "string" ? v : typeof v === "function" ? String(v) : v && typeof v === "object" ? Object.values(v).map(flat).join(" ") : "");
    for (const l of ["es", "en"]) assert.doesNotMatch(flat(lib.RESULTADO_WORDS[l]), /sandbox|\bbranch\b|\brama\b|\bcommit\b|\bPR\b|ticket/i, l);
  });
});

describe("what each button sends", () => {
  const r = result(SEIS);
  const [two, four] = ["CIN-I1-2#1", "CIN-I1-4#1"];
  const b = (e: Json, m: Json[] = [], x = r) => lib.botones(x, e, m, "es");
  test("check 5: everything not right is to be fixed until he says otherwise; the version goes with it", () => {
    assert.deepEqual(b({}).main, { label: "Arreglar las 2 y avisarme", does: "fix", input: { action: "arreglar", commit: C, fix: [two, four], bien: [] } });
    assert.deepEqual(b({ [four]: "bien" }).main, { label: "Arreglarlo y avisarme", does: "fix", input: { action: "arreglar", commit: C, fix: [two], bien: [four] } });
    assert.deepEqual(b({}).anyway, { label: "Aprobar así", input: { action: "elegir", option: 1, commit: C } });
  });
  test("every one «Así está bien»: what is left is to approve", () => {
    assert.deepEqual(b({ [two]: "bien", [four]: "bien" }), { main: { label: "Aprobar", does: "approve", input: { action: "elegir", option: 1, commit: C } }, anyway: null, held: false });
  });
  test("something pointed at goes with the fixes and holds the approval", () => {
    const pin = { vista: "ficha", width: "desktop", x: 0.5, y: 0.5, note: "más grande" };
    assert.deepEqual([b({}, [pin]).main.label, b({}, [pin]).main.input.marcas, b({}, [pin]).held], ["Arreglar las 2 y lo que señalé, y avisarme", [pin], true]);
    const fine = result([cosa(1, "Tu función")]);
    assert.deepEqual([b({}, [pin], fine).main.label, b({}, [pin], fine).main.does, b({}, [pin], fine).anyway.label], ["Arreglar lo que señalé y avisarme", "fix", "Aprobar"]);
    assert.deepEqual(lib.conPalabras(r, { [four]: "bien" }, [pin], "otra cosa"), { action: "responder", text: "otra cosa", commit: C, bien: [four], marcas: [pin] });
  });
});

test("check 6: «Cómo revisas» offers the three, the stored one chosen", () => {
  const client = new QueryClient();
  client.setQueryData(["review-mode"], { review: "all" });
  const html = renderToStaticMarkup(h(QueryClientProvider, { client }, h(ComoRevisas))) as string;
  const said = text(html);
  for (const line of ["Cómo revisas", "Solo lo que no quedó", "Todas las fotos", "Probarla en vivo"]) assert.ok(said.includes(line), line);
  assert.equal(times(html, "checked"), 1);
  assert.match(html, /value="all"|checked=""[^>]*value="all"/);
});

test("the photo of a thing is close up on it: the part whole inside a window of one shape, never off the page", async () => {
  const { cercaDe } = await import("../ui/src/lib/fotos-cambio.js");
  for (const f of [
    { width: 1440, height: 1200, part: { x: 760, y: 420, w: 580, h: 180 } },
    { width: 1440, height: 1200, part: { x: 0, y: 0, w: 1440, h: 60 } },
    { width: 390, height: 2400, part: { x: 16, y: 2300, w: 358, h: 100 } },
    { width: 390, height: 2400, part: { x: 380, y: 10, w: 10, h: 10 } },
  ]) {
    const v = cercaDe(f, 2)!;
    assert.ok(v.x >= 0 && v.y >= 0 && v.x + v.w <= f.width + 0.01 && v.y + v.h <= f.height + 0.01, JSON.stringify(v));
    assert.ok(Math.abs(v.w / v.h - 2) < 0.001);
    const o = v.outline;
    assert.ok(Math.abs(o.w * v.w - f.part.w) < 0.01 && Math.abs(o.h * v.h - f.part.h) < 0.01, `the part is whole: ${JSON.stringify(v)}`);
  }
  const tall = cercaDe({ width: 390, height: 2400, part: { x: 0, y: 600, w: 390, h: 900 } }, 2)!;
  assert.ok(tall.y <= 600 && tall.y > 540, "a tall one shows from its top");
  assert.equal(cercaDe({ width: 1440, height: 900, part: null }, 2), null);
});

test("once answered, the card says what happens now, with the initiative's name", () => {
  const options = [{ n: 1, label: "Se ve bien" }, { n: 2, label: "Quiero cambios" }];
  const said = (action: string, answer?: string) => lib.respondida({ state: { action, result: { answer } }, resultado: result(SEIS), options }, "es")?.title;
  assert.equal(said("elegir"), "Aprobada.");
  assert.equal(said("responder", "Se ve bien"), "Aprobada.");
  assert.equal(said("responder", "Arreglar: «Tú contra la crítica»."), "Mandada a arreglar.");
  assert.equal(said("responder", "Arreglar lo que señalé."), "Mandada a arreglar.");
  assert.equal(said("responder", "El título más grande"), "Le pasé al equipo lo que escribiste.");
  assert.equal(said("descartar"), "Pregunta cerrada.");
  assert.equal(lib.respondida({ state: null, resultado: result(SEIS) }), null);
  assert.equal(lib.respondida({ state: { action: "responder" }, resultado: null }), null);
});
