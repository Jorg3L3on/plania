# Producto: el mapa

PLA-I86-7 (the fork's PLA-I3-18). The map of each product, one tile per part. Decision:
[ADR 0018](adr/0018-the-product-map-is-a-read-over-scenario-results.md).

## What the owner sees

- One tile per «Parte»: its plain name, one colour as a chip with its word (verde «Funciona», ámbar «Sin revisar»,
  rojo «Se rompió»; never a coloured stripe, and the colour is never the only signal), a count such as «38 de 40», and
  the date of the last proof clip Plania took.
- Opening a tile lists only what is red or amber, each with why, and what changed this week. Green behaviours are
  only the count.
- A search box finds parts by the owner's own words, accents and case aside.
- «Copia de prueba» opens the product's test copy (Máquinas' «inicio» copy) or the Máquinas door where it is turned on.
- Only projects with the world on (`settings.world.on`) appear.

## Where it comes from

`GET /api/screen/producto` (`src/api/producto.ts`, cookie only) answers `productMap(db, now)` from
`src/screen/producto.ts`, derived on every call:

| Part | What |
|---|---|
| part | An initiative, or a ticket with no initiative, holding approved behaviours; named by its own title |
| goal | One of the project's goals that is not dropped, over the behaviours of its linked initiatives |
| marca | The project's active logo; nothing tests it, so it is always amber |

A behaviour's colour comes from Plania's own results only (`isPlaniaResult`, PLA-I84-2):

| Colour | Reason | When |
|---|---|---|
| verde | `works` | A live scenario is proven, and its passing new result is on the commit the ticket's branch is at now |
| rojo | `broken` | A live scenario's latest new result failed |
| ámbar | `no_scenario` | No live scenario |
| ámbar | `no_result` | No result Plania ran (a verifier's report or an error does not count) |
| ámbar | `unproven` | Results, but no proof (e.g. it passes on the old version too) |
| ámbar | `stale` | Proven on a commit the branch has moved past |
| ámbar | `no_head` | Proven, but the poller never saw the branch's head (the fork showed this green) |
| ámbar | `needs_review` | The owner's walk could not be replayed |

A part's colour is its worst behaviour's; amber when it has none. Steps, checks, result notes, commits and walk steps
never leave the server: `test/producto.test.ts` plants a marker in each and checks the JSON.

## The screen

`ProductoMapa` (`ui/src/components/pantalla/producto-mapa.tsx`) is a self-contained view with its own styles
(`ui/src/producto-mapa.css`, inside `.cor`); the new screen (PLA-I86-11) places it where «Producto» goes. Words and
pure logic are `ui/src/lib/producto.ts` and `ui/src/lib/producto-words.ts`, tested without a browser in
`test/producto-words.test.ts`.

Below the green-of-total line, the simulated users' number (`people` on a part or goal, `TileView.people`): «7 de 10
personas lo logran», empty until one of the part's simulated users has walked. It is never proof and never changes the
colour ([maintenance.md](maintenance.md), PLA-I86-8). The brand tile has none.

Not here: twins (dropped), any table, column, write route, MCP tool, error code or setting of the map's own.

## Wiring it into Producto (PLA-I86-11)

`ProductoMapa` is a plain block: it does not scroll on its own. Mount it inside the screen's scroller, under a `.cor`
scope for the `--cor-*` colours. Compañía's `.cor` root clips its overflow at the viewport height, so a `.cor` wrapper
used as the page itself needs `height: auto; overflow: visible`, or the lower tiles cannot be reached.
