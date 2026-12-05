# The new screen («Pantalla nueva»)

PLA-I86-11, from PLA-I86-6's plan and mockup pass 1. Decision record: [ADR 0019](adr/0019-the-new-screen-is-a-switch-over-the-same-data.md).

## The switch

`owner_profile.screen` (migration 0091): `null` or `'compania'` keeps today's screen, `'nueva'` turns the new one on.
The owner flips it in the header's «…» menu (`ScreenSwitch`, `data-control="pantalla-nueva"`). Only his cookie may:
`GET|PUT /api/screen/setting` answers 401 with no session and 403 to a Bearer.

With it on:

- the header nav is Te toca (with its count) · Pedir (⌘K) · Producto · Compañía (`ScreenHeaderNav`, `ScreenTabBar` on
  the phone); the palette button hides, since Pedir carries ⌘K and the shortcut still opens the palette;
- Bandeja, Progreso and Máquina move into «…» (`data-menu`);
- `/te-toca`, `/pedir`, `/producto` exist. With it off they redirect to `/`, and the shell is unchanged.

## Te toca

`GET /api/screen` (`src/screen/read.ts`, `screenRead`) builds everything the owner must act on, across projects, every
time it is read. It keeps no copy:

| Pile | Cards | Acts through |
|---|---|---|
| Antes de empezar | El mundo's proposed behaviours (three a card, the planner's batch rule), «Qué va a pasar», an open sketch round | the world and sketches routes |
| Listo para ver | deliveries of ordinary kinds, with «Video de prueba» when the project uses it | `POST /api/company/decisions/:id` |
| Siempre me pregunta | deliveries of a fixed kind (payments, deleting data, sign-in, releases), Publicar, Deshacer (a release in the last 24 h that can be undone), any other question | the decisions route; Borrar via `POST /api/screen/delete/:id` |

Each pile opens its top card. The rest are one-line peeks (`data-control="abrir"`).

- Deleting data asks for the change's name and a four-character code (`deleteCode`, the same on both sides) before
  Borrar; the server checks both.
- With the new screen on, auto-accept never takes a fixed kind (`src/api/auto-accept.ts`, `alwaysAsks`).
- A delivery card shows the delivery's proof from the same read Compañía's card uses (`ui/src/lib/pantalla-prueba.ts`):
  the before and after photos with «Ver antes y después», «Pruébala en vivo» when the test copy is up, and the test
  counts. A delivery counts as «releases» there only when it touches a deploy, workflow or release file
  (`deliveryFixed`), and says it changes how the app is published: its Aceptar only takes it into the test copy (PLA-271).
- An owner's request split into steps never has a card of its own: the step's card is the delivery, and accepting the
  last step closes the request (`src/mcp/order-steps.ts`, PLA-270).

The header shows two pills, the plan's usage and the watch line, plus «Parar todo». The watch line is the last turn
sweep (`lastTurnPass` in `src/jobs/turns.ts`): when it last looked, and what nobody is working on.

## Parar todo

`POST /api/screen/stop` (`src/screen/stop-all.ts`) does five things, then answers one plain sentence per thing it
stopped:

- pauses the company, keeping the first pause time;
- stops live runs and ends queued ones;
- stops every night mission at work (`stopNight`, `src/runner/night/index.ts`). The mission ends as the owner's stop
  («Lo detuviste tú»), which is final, and the caffeinate hold is released. While the company is paused, the night
  tick starts, steps and holds nothing;
- ends every «Pensarlo mejor» use still queued or running (`stopUses`, `src/runner/deliberate/use.ts`) and stops its
  live thinking runs (`stopThinking`). The use fails with reason `stopped`, asks the owner nothing and shows nothing.
  A run that finishes after the stop cannot turn it into a result.

It does not shut app copies. While paused, a red bar replaces the header with «Reanudar», which only lifts the pause:
it restarts no stopped mission and no stopped use.

## Pedir

La corriente's own `PedirBar`, plus one screenshot with up to six numbered pins, each with a note. The pins travel in
the request's own words (`requestWithPins`), shown as «Lo que le llega al equipo». The picture is attached through the
request pictures route.

## Producto

`ProductoPlace` (`data-producto-slot`) is the scroller that holds PLA-I86-7's map, `ProductoMapa`
([docs/product-map.md](product-map.md)).

## Files

`src/screen/`, `src/api/screen.ts`, `ui/src/pages/pantalla.tsx`, `ui/src/components/pantalla/`,
`ui/src/lib/pantalla.ts`, `ui/src/lib/pantalla-words.ts`, `ui/src/pantalla.css`. Tests: `test/screen.test.ts`,
`test/screen-words.test.ts`.
