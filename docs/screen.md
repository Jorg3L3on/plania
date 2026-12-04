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

The header shows two pills, the plan's usage and the watch line, plus «Parar todo». The watch line is the last turn
sweep (`lastTurnPass` in `src/jobs/turns.ts`): when it last looked, and what nobody is working on.

## Parar todo

`POST /api/screen/stop` (`src/screen/stop-all.ts`) does four things:

- pauses the company, keeping the first pause time;
- stops live runs;
- ends queued runs;
- answers one plain sentence per thing it stopped.

It does not shut app copies. `StopAllDeps.missions` is the hook for night missions (PLA-I86-4) and «Pensarlo mejor»
(PLA-I86-5), which do not exist yet. While paused, a red bar replaces the header with «Reanudar».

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
