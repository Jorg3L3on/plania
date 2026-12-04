// PLA-I84-3 check 7: «Grabar mi recorrido» on the delivery card. Rendered with react-dom/server on seeded reads: with
// El mundo off (the world read fails) nothing shows; with an approved behaviour the owner gets the button; while a walk
// records he gets «Así está bien» and «Descartar» and the step count.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as { React?: unknown }).React = React;
type Json = Record<string, any>;
const { Recorrido } = (await import(new URL("../ui/src/components/corriente/recorrido.tsx", import.meta.url).href)) as Json;
const h = React.createElement;

function render(world: Json | null, walks: Json[] = []): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (world) {
    qc.setQueryData(["world", "tienda", "TND-1"], world);
    qc.setQueryData(["walks", "tienda", "TND-1"], { walks });
  }
  return renderToStaticMarkup(h(QueryClientProvider, { client: qc }, h(Recorrido, { slug: "tienda", taskKey: "TND-1" })));
}
const behaviour = (id: string, text: string, state = "approved") => ({ id, text, state, status: "waiting_scenarios", hidden: [] });

test("PLA-I84-3 check 7: with El mundo off the card shows nothing of walks", () => {
  assert.equal(render(null), "");
});

test("PLA-I84-3 check 7: an approved behaviour gives the owner «Grabar mi recorrido»; a proposed one does not count", () => {
  const html = render({ key: "TND-1", behaviours: [behaviour("b1", "Cuando guardo veo «Guardado»"), behaviour("b2", "Propuesto", "proposed")] });
  assert.match(html, /data-walk/);
  assert.match(html, /data-control="walk-start"[^>]*>Grabar mi recorrido</);
  assert.doesNotMatch(html, /<select/, "one approved behaviour: no picker");
  const two = render({ key: "TND-1", behaviours: [behaviour("b1", "Uno"), behaviour("b2", "Dos")] });
  assert.match(two, /<select[^>]*>.*Uno.*Dos/s);
  const none = render({ key: "TND-1", behaviours: [behaviour("b2", "Propuesto", "proposed")] });
  assert.doesNotMatch(none, /walk-start/);
});

test("PLA-I84-3 check 7: while a walk records, «Así está bien» and «Descartar» show with the steps so far", () => {
  const html = render({ key: "TND-1", behaviours: [behaviour("b1", "Uno")] }, [{ id: "w1", state: "recording", behaviour_id: "b1", lines: ["abre la página /", "pulsa el botón \"Guardar\""], stripped: 0, replays: [], repairs: [] }]);
  assert.match(html, /data-walk-state="recording"/);
  assert.match(html, /data-control="walk-ok"[^>]*>Así está bien</);
  assert.match(html, /data-control="walk-discard"/);
  assert.match(html, /2/);
  assert.doesNotMatch(html, /walk-start/);
});
