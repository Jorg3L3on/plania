// PLA-I3-6 «Un solo Pedir»: the project view has no Pedir of its own. PLA-I123-1: the one Pedir is the shell's palette
// (test/paleta.test.ts); here, the words and keys it takes from lib/corriente.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as { React?: unknown }).React = React;
const load = async (p: string) => (await import(new URL(`../ui/src/${p}`, import.meta.url).href)) as Record<string, any>;
const lib = await load("lib/corriente.ts");
const strip = await load("components/corriente/strip.tsx");
const h = React.createElement;
const html = (el: React.ReactElement) => renderToStaticMarkup(h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, { initialEntries: ["/ceo"] }, el)));
const pageSrc = readFileSync(new URL("../ui/src/pages/corriente.tsx", import.meta.url), "utf8");
const stripSrc = readFileSync(new URL("../ui/src/components/corriente/strip.tsx", import.meta.url), "utf8");


test("I3-6 #1: the project view has no second Pedir control", () => {
  const out = html(h(strip.ProjectBar, { slug: "filmia", title: "Filmia", lanes: [], tab: "todo", href: () => "/t", projectHref: () => "/p", back: "/c", paused: false, pauseHref: "/pausar" }));
  assert.ok(!out.includes("data-pedir"), "no Pedir link in the top bar");
  assert.ok(!/>Pedir</.test(out));
  assert.ok(!/pedirTo/.test(stripSrc), "the bar takes no Pedir address");
  const use = pageSrc.slice(pageSrc.indexOf("<ProjectBar"), pageSrc.indexOf("/>", pageSrc.indexOf("<ProjectBar")));
  assert.ok(use.length > 20 && !use.includes("pedirTo"), "the page passes none");
});

test("I3-6 #2: the placeholder follows the mode, and Shift+Tab goes round them", () => {
  assert.deepEqual(lib.MODES.map((m: any) => m.id), ["forma", "ya", "pregunta"]);
  for (const m of lib.MODES) {
    const p = lib.pedirPlaceholder(m.id);
    assert.ok(p.length > 10 && p.length <= 70, `${m.id}: a short line`);
  }
  assert.notEqual(lib.pedirPlaceholder("forma"), lib.pedirPlaceholder("ya"));
  // Shift+Tab cycles round.
  assert.equal(lib.nextMode("forma"), "ya");
  assert.equal(lib.nextMode("ya"), "pregunta");
  assert.equal(lib.nextMode("pregunta"), "forma");
});

test("I3-6 #3: / opens Pedir, and does nothing while another field has focus or a sheet is open", () => {
  const slash = { key: "/" };
  assert.equal(lib.slashFocuses(slash, null, false), true);
  assert.equal(lib.slashFocuses(slash, { tag: "BUTTON" }, false), true);
  assert.equal(lib.slashFocuses(slash, { tag: "A" }, false), true);
  for (const tag of ["INPUT", "TEXTAREA", "SELECT", "input"]) assert.equal(lib.slashFocuses(slash, { tag }, false), false, tag);
  assert.equal(lib.slashFocuses(slash, { tag: "DIV", editable: true }, false), false, "contenteditable");
  assert.equal(lib.slashFocuses(slash, null, true), false, "a sheet is open");
  assert.equal(lib.slashFocuses({ key: "/", meta: true }, null, false), false);
  assert.equal(lib.slashFocuses({ key: "/", ctrl: true }, null, false), false);
  assert.equal(lib.slashFocuses({ key: "a" }, null, false), false);
});
