# The screen (once «Pantalla nueva»)

PLA-I86-11, from PLA-I86-6's plan and mockup pass 1. Decision record: [ADR 0019](adr/0019-the-new-screen-is-a-switch-over-the-same-data.md).

## One screen (PLA-373)

PLA-373 made the new screen the only one and removed the switch from the header's «…» menu, along with the old nav
(Compañía · Bandeja · Progreso · Máquina) and the old phone tab bar. The screen no longer reads the setting:

- the header nav is Proyectos (`/`, the home page), Te toca and Brief (PLA-I123-1): icons in one capsule, counts beside them. A
  name opens beside its icon on hover or keyboard focus, and the page he is on keeps its own open (`ScreenHeaderNav`); on
  the phone a tab bar with the names always shown
  (`ScreenTabBar`). Pedir is not in the bar: the round button at the bottom right (`PedirFlotante`), ⌘K and `/` open it;
- Bandeja, Progreso and Máquina live in the «Más» menu (`data-menu`);
- `/te-toca` is always there. The Pedir page is gone: `/pedir` redirects to Proyectos' own Pedir (`/?v=pedir`).
- `/ceo`, the page's address before it became the home, and `/corriente` redirect to `/` with their search and hash, so
  saved links and the notices already sent still open the same thing. The old home page (Inicio) is gone.

The server still keeps `owner_profile.screen` (migration 0091) and `GET|PUT /api/screen/setting`: auto-accept reads
it (`src/api/auto-accept.ts`, a delivery at «al final» gets the product bot's verdict when it is `'nueva'`). The screen
has no control that writes it any more, so it stays at whatever the owner last chose.

Before PLA-373: `null` or `'compania'` kept the old screen and `'nueva'` turned this one on, from the «…» menu.

## Todos (PLA-I120)

`/` with no project is Todos, the home page: every project on one page. The header holds only its three places, Todos,
Metas (`/?v=metas`, the one place for goals, ADR 0025) and Plomería (PLA-I123-3: Te toca and Brief are pages of their own, and the clock and the date are gone). It has no page name, no «N te esperan» and no Pedir (the floating button is the one).

- **Rows** (`ui/src/lib/todos.ts`, pure): one per project, and in it a line per thing (`cosasOf`, the project list's own
  rule), «Las vías» (`components/corriente/via.tsx`). A line is the thing's name, a track of seven stops with the one
  where it stands lit, and its one action. The kinds are `you` (amber, its one action), `agent` (violet), `late` (red),
  `ready` (a button that starts exactly that step, or puts it first) and `wait`; each lit stop also has its own sign, so
  no kind depends on the colour alone. A busy row says «Ver N más», and never hides what waits on the owner or is being
  worked on.
- **The track**: a filled stop per stage it went through, a ring per one it skipped: left out by its route, or passed
  with no stage doc (`stagesSkipped`, `src/api/stream-read.ts`, which also names the ones its route leaves out ahead).
  Work that came from no idea starts at Lista. Under the mouse, a stop says its name.
- **An open line**: a press anywhere on a line but its action opens it in place, one at a time: the track large, with a
  link to what was done at each stop behind it and «Sigue» on the next, then what it waits for. Esc closes it and gives
  the focus back. What was typed and not sent stays while the page is open.
- **One kind at a time** (`kindsOf`, `onlyKind`): buttons beside «Activos», only when there is more than one kind. They
  count as the headline does.
- **One count**: `todosOf().waiting` is every pending decision, plus every thing and missing goal with none. The headline
  reads it. The app bar's Te toca (`/te-toca`, below; the old `/?v=tetoca` lands there) has its own.
- **Hecho hoy** (`ancla.tsx`): the server sends what landed in the last 26 h and the screen keeps the owner's own day. Its
  list opens in a panel beside the count; on a phone the project's line only says how many.
- **Answers in place** (`responder.tsx`, `fijar-meta.tsx`): inside the open line, with the calls Te toca makes: a question
  is one field, a choice or a plan brings its card, and a missing goal is one sentence, with «Añadir fecha y porqué» to
  the whole sheet. Deliveries still open where they are reviewed.
- **Stopped**: the headline and one «Reanudar la compañía»; nothing can be started, questions can be answered.
- **La máquina** (`components/home/la-maquina.tsx`, `ui/src/lib/ciudad.ts`): a small city on the right of the headline,
  above «Agregar proyecto»: a tower for the live ports, one for the databases and one for the working copies, a window per
  thing. Amber has no owner or is stale, green is a live port, blue-grey is in use. A fourth tower appears only when
  something else (a container, a browser) needs a look. More than fit end in «+N», which opens the machine's page
  (`/machine`), as «Ver la máquina» does; that link also counts the findings no window stands for (a failed backup).
  Pressing a window, or «N sin dueño», opens its card (`la-maquina-ficha.tsx`): what it is, whose, and the command that
  removes it, to copy. Plania never runs it. On a phone the databases' tower goes in front and the card is a sheet.
  It sits centred on the headline, under «Reanudar la compañía» while the company is stopped, and after the projects on a
  phone.
- **The first delivery** (`components/home/guia-primera-entrega.tsx`, `ui/src/lib/inicio-secciones.ts`): with no project
  the guide is the page, under its own welcome; with one it is a line above the headline until the first task goes out.
  Its wizard is `components/home/guia-wizard.tsx`.
- **Agregar un proyecto** (`/?hoja=nuevo`, `components/agregar/agregar-wizard.tsx`): three steps, where the code is, its
  name and goal, and the project with its team and what stops it. A press outside closes it only while nothing is typed.
- **The wizard** (`components/wizard.tsx`): the one step-by-step dialog, shared by those two: header with its steps, one
  step at a time, Atrás and the step's own action at the foot. It carries the dark tokens itself, so it stays night in
  the light theme too. Both also share the fields that add a project (`components/agregar/campos.tsx`), their state
  (`use-agregar-proyecto.ts`) and the added project (`proyecto-agregado.tsx`).

Under 1240 px the track goes below its thing, and on a phone the project's name goes over its lines.

Styles: `ui/src/todos.css` (`tds-*`; `td-*` is the project's own list). Tests: `test/i120-todos.test.ts`,
`test/inicio-secciones.test.ts` (the guide and La máquina), `test/guia-wizard.test.ts` (the wizard) and
`test/agregar-proyecto.test.ts` (Agregar un proyecto).

## Te toca

`GET /api/screen` (`src/screen/read.ts`, `screenRead`) builds everything the owner must act on, across projects, every
time it is read. It keeps no copy:

| Pile | Cards | Acts through |
|---|---|---|
| Antes de empezar | «Qué va a pasar» and an open sketch round | the sketches routes |
| Listo para ver | deliveries of ordinary kinds | `POST /api/company/decisions/:id` |
| Siempre me pregunta | deliveries of a fixed kind (payments, deleting data, sign-in, releases), Publicar, Deshacer (a release in the last 24 h that can be undone), any other question | the decisions route; Borrar via `POST /api/screen/delete/:id` |

Over the piles (`te-toca-revisiones.tsx`, PLA-I125-4): each finished initiative Plania tested, as the large card its own
page shows (`components/corriente/resultado.tsx`): how many things are not right, each with its photo and «Arreglarlo» or
«Así está bien», and three answers through `POST /api/company/decisions/:id` (`arreglar`, `elegir`, `responder`) that name
the version they are about (`src/api/review-answer.ts`). The same result is at `GET /api/projects/:slug/resultado/:key`.
What the card opens with is the owner's: `GET|PUT /api/screen/review` («Cómo revisas» in Ajustes).
Which proof it shows, and what it says when a better one is missing, is worded in `ui/src/lib/escalera.ts` (PLA-I125-6). Every
photo opened large has «Detalles», closed until asked for: version, account, data, size, times and the command that takes it
again (`GET /api/projects/:slug/captures/:id/detalles`). «La cámara» in a project's Ajustes lists the screens with no photo,
why and whose turn it is, and the last rehearsal (`GET /api/projects/:slug/camara`).

Under the piles, quiet (`te-toca-abajo.tsx`, PLA-I123): the ideas from Plania Light that belong to no project (from
`GET /api/company`; this read leaves them out) and «Respuestas a tus preguntas», the three newest answers across live
projects, with secrets covered (`ui/src/lib/redact.ts`). Those ideas count: `waiting` in this read (the cards plus them) is the
number of the headline, the top bar, and the phone's tab. `?decision=<id>` opens that card and moves the focus to it. It stays in view
while the cards around it take their final size, until the owner moves the page (`ui/src/lib/use-llegar.ts`).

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

The header shows the place's title, two quiet lines (the plan's usage and the watch line) and «Parar todo», the only red on these pages. A phone shows the plan's window alone in the header and the watch line at the foot of Te toca. The watch line is the last turn
sweep (`lastTurnPass` in `src/jobs/turns.ts`): when it last looked, and what nobody is working on.

## Parar todo

`POST /api/screen/stop` (`src/screen/stop-all.ts`) does four things, then answers one plain sentence per thing it
stopped:

- pauses the company, keeping the first pause time;
- stops live runs and ends queued ones;
- ends every «Pensarlo mejor» use still queued or running (`stopUses`, `src/runner/deliberate/use.ts`) and stops its
  live thinking runs (`stopThinking`). The use fails with reason `stopped`, asks the owner nothing and shows nothing.
  A run that finishes after the stop cannot turn it into a result.

It does not shut app copies. While paused, «Reanudar» (the white button) takes the place of «Parar todo» and an amber line says since when; what it stopped shows as a card under the header. Reanudar only lifts the pause:
it restarts no stopped mission and no stopped use.

## Pedir

The Pedir page's own form (`components/corriente/pedir.tsx`), plus one screenshot with up to six numbered pins, each with a note. The pins travel in
the request's own words (`requestWithPins`), shown as «Lo que le llega al equipo». The picture is attached through the
request pictures route.

## Files

`src/screen/`, `src/api/screen.ts`, `ui/src/pages/pantalla.tsx`, `ui/src/components/pantalla/`,
`ui/src/lib/pantalla.ts`, `ui/src/lib/pantalla-words.ts`, `ui/src/pantalla.css`. Tests: `test/screen.test.ts`,
`test/screen-words.test.ts`.
