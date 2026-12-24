// PLA-I123: Te toca's page under its three piles: the ideas from Plania Light with no project and the answers to the
// owner's questions, with secrets covered (PLA-158 F-11); and ?decision=<id>, which opens one card. Server-rendered,
// no database and no browser.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as { React?: unknown }).React = React;
const load = async (p: string) => (await import(new URL(`../ui/src/${p}`, import.meta.url).href)) as Record<string, any>;
const src = (p: string) => readFileSync(new URL(`../ui/src/${p}`, import.meta.url), "utf8");
const redact = await load("lib/redact.ts");
const lib = await load("lib/te-toca-abajo.ts");
const { TeTocaAbajo } = await load("components/pantalla/te-toca-abajo.tsx");
const { TeTocaPlace } = await load("components/pantalla/te-toca.tsx");
const h = React.createElement;

const consulta = (id: string, text: string, answered_at: string | null, short = "Sí.") => ({ id, text, asked_at: "2026-01-01T00:00:00Z", state: answered_at ? "lista" : "cola", trail: [], started_at: null, answered_at, answer: answered_at ? { short, why: [], sources: [], branch: null, commit: null, sure: "seen", tried: false, fix: null, by: "po" } : null });
const idea = (id: string, project: string | null) => ({ id, project, kind: "action", title: `Idea ${id}`, detail: "Llegó de Plania Light.", ref: null, links: [], actions: ["forma", "descartar"], state: null, asker: null });
const projects = [
  { slug: "zeep", title: "Zeep", paused: false },
  { slug: "casa", title: "Casa", paused: false },
  { slug: "quieto", title: "Quieto", paused: true },
];

function abajo(decisions: unknown[], consultas: Record<string, unknown[]>, list: unknown[] = projects): string {
  const client = new QueryClient();
  client.setQueryData(["company"], { projects: list, decisions });
  for (const [slug, c] of Object.entries(consultas)) client.setQueryData(["consultas", slug], { consultas: c });
  return renderToStaticMarkup(h(QueryClientProvider, { client }, h(MemoryRouter, { initialEntries: ["/te-toca"] }, h(TeTocaAbajo))));
}

test("the three newest answers across the live projects, each linking to its question, with secrets covered", () => {
  const out = abajo([], {
    zeep: [consulta("a", "¿Entra con password Hunter2?", "2026-01-05T00:00:00Z", "Sí, clave=abc"), consulta("b", "¿Sin respuesta?", null), consulta("c", "¿La más vieja?", "2026-01-01T00:00:00Z")],
    casa: [consulta("d", "¿La nueva?", "2026-01-06T00:00:00Z"), consulta("e", "¿La tercera?", "2026-01-03T00:00:00Z")],
    quieto: [consulta("f", "¿De un proyecto en pausa?", "2026-01-09T00:00:00Z")],
  });
  assert.deepEqual([...out.matchAll(/data-respuesta="(\w)"/g)].map((m) => m[1]), ["d", "a", "e"]);
  assert.match(out, /href="\/ceo\?v=pedir&amp;p=casa&amp;pregunta=d"/);
  assert.match(out, /Respuestas a tus preguntas/);
  assert.doesNotMatch(out, /Hunter2|clave=abc/);
  assert.match(out, /data-control="hacer-pregunta"[^>]*>Hacer una pregunta</);
  assert.doesNotMatch(out, /data-ideas-light/);
});

test("no answers: the line that says so; no project: no way to ask", () => {
  assert.match(abajo([], { zeep: [], casa: [] }), /Ninguna nueva\./);
  assert.doesNotMatch(abajo([], {}, []), /hacer-pregunta/);
});

test("the ideas from Plania Light with no project here show with their two buttons; the others stay in their project", () => {
  const list = [idea("x-1", null), idea("x-2", "zeep"), idea("x-3", "borrado"), idea("q-4", null)];
  assert.deepEqual(lib.looseLightIdeas(list, ["zeep"]).map((d: { id: string }) => d.id), ["x-1", "x-3"]);
  const out = abajo(list, { zeep: [], casa: [] });
  assert.match(out, /Ideas de Plania Light/);
  assert.deepEqual([...out.matchAll(/data-idea="([^"]+)"/g)].map((m) => m[1]), ["x-1", "x-3"]);
  assert.match(out, /data-action="forma"[^]*data-action="descartar"/);
  // The page's own read has only decisions of a project, so nothing here is shown twice.
  const read = readFileSync(new URL("../src/screen/read.ts", import.meta.url), "utf8");
  assert.match(read, /const p = d\.project \? bySlug\.get\(d\.project\) : undefined;\s*if \(!p\) \{/);
});

test("an idea already answered on another visit is gone from the block", () => {
  const done = { ...idea("x-9", null), actions: [], state: { action: "descartar", at: "2026-01-01T00:00:00Z", result: {} } };
  assert.doesNotMatch(abajo([done], { zeep: [], casa: [] }), /data-idea=/);
});

test("with no cards «Nada te espera» shows only when nothing waits; every count is the read's own", () => {
  const at = (waiting: number) => renderToStaticMarkup(h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, null, h(TeTocaPlace, { read: { now: "2026-01-01T00:00:00Z", elsewhere: 0, waiting, cards: [] } }))));
  assert.match(at(0), /Nada te espera/);
  assert.equal(at(1), "", "the idea shows in the block under it");
  assert.match(src("pages/pantalla.tsx"), /teTocaHead\(q\.data\.waiting\)/);
  assert.match(src("components/app-shell.tsx"), /const waiting = screenRead\.data\?\.waiting \?\? 0;/, "the top bar and the phone's tab");
});

test("?decision=<id> opens that card in its pile; an id that is not there changes nothing", () => {
  const card = (id: string, question: string) => ({ kind: "pregunta", id, project: "zeep", project_title: "Zeep", key: "", question, options: [] });
  const read = { now: "2026-01-01T00:00:00Z", elsewhere: 0, waiting: 2, cards: [card("q-1", "¿Primera?"), card("q-2", "¿Segunda?")] };
  const at = (focus: string | null) => renderToStaticMarkup(h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, null, h(TeTocaPlace, { read, focus }))));
  assert.match(at(null), /data-peek="q-2"/);
  assert.match(at("q-2"), /data-peek="q-1"/);
  assert.doesNotMatch(at("q-2"), /data-peek="q-2"/);
  assert.equal(at("gone"), at(null));
  assert.match(src("pages/pantalla.tsx"), /get\("decision"\)/);
  assert.match(src("components/pantalla/te-toca.tsx"), /useLlegar\(box, asked \? "\[data-card\]" : null, "nearest", \(card\) => \{\s*card\.tabIndex = -1;\s*card\.focus\(\{ preventScroll: true \}\)/);
});

test("PLA-158 (F-11): secret-looking parts of an old question are covered", () => {
  const r = redact.redactSecrets;
  const M = redact.MASK;
  assert.equal(r("Entra con password Hunter2 y revisa el panel"), `Entra con password ${M} y revisa el panel`);
  assert.equal(r("mi contraseña es gato123."), `mi contraseña es ${M}`);
  assert.equal(r("contraseña: perro"), `contraseña: ${M}`);
  assert.equal(r("the password is 'swordfish'"), `the password is '${M}'`);
  assert.equal(r("clave=abc"), `clave=${M}`);
  assert.equal(r("Secret=s3cr3t; y sigue"), `Secret=${M}; y sigue`);
  assert.equal(r("api key: XYZ"), `api key: ${M}`);
  assert.equal(r("token ghp_abcdefghijklmnop1234"), `token ${M}`);
  assert.equal(r("usa sk-ant-api03-abcdefgh123 para probar"), `usa ${M} para probar`); // gitleaks:allow (fake fixture, moved from pla157-148-158-screen.test.ts)
  assert.equal(r("hash 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08 ok"), `hash ${M} ok`);
  assert.equal(r("eyJhbGciOiJIUzI1NiJ9eyJzdWIiOiIxMjM0NTY3ODkwIn0"), M);
  // Ordinary words stay.
  for (const s of ["¿cuántos tokens gastamos esta semana?", "la clave del éxito", "Cambia la clave del wifi", "¿Qué falta para publicar?", "unacadenamuylargadeletrassinnumerosparanadaquever"]) assert.equal(r(s), s, s);
  assert.equal(r(null), "");
  const t = src("components/pantalla/te-toca-abajo.tsx");
  assert.match(t, /redactSecrets\(consulta\.text\)/);
  assert.match(t, /redactSecrets\(consulta\.answer\.short\)/);
});
