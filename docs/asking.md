# Cuándo me pregunta (PLA-I86-10)

The owner chooses, per kind of work, how much reaches him. Each kind can earn a lighter level, but only he switches
it. An agent never lands a change: Plania's own server does, on his «Aceptar» or through the automatic accept he turned
on. [ADR 0014](adr/0014-asking-levels-per-kind-of-work.md) records the decision. Built as PLA-I86-10 from
the plan and mockup of PLA-I86-2 (Plania 2, fork PLA-I3-15).

## Kinds of work

One short fixed list, defined once in `src/asking/levels.ts`; `src/asking/kinds.ts` says which kind a change is.

| Kind | What it is | Level |
|---|---|---|
| `screen` | Code that changes what the owner sees (`cambio` se_ve, or unknown) | any |
| `behaviour` | Code that changes what the app does without a screen of its own (`cambio` se_comporta) | any |
| `internal` | Code that changes nothing seen (`cambio` no_se_ve) | any |
| `research` | Work types `research` and `decision-needed` | any |
| `payments` | Payments, charges, billing, refunds | «Siempre», fixed |
| `deleting_data` | Dropping, deleting or rewriting stored rows | «Siempre», fixed |
| `sign_in` | Login, sessions, passwords, tokens, OAuth | «Siempre», fixed |
| `releases` | Work type `ops`, deploy and release files, publishing | «Siempre», fixed |

The four fixed kinds are found conservatively: when in doubt, a change counts as one of them.

- A changed file whose name has a payments, sign-in, deleting or deploy word as a whole path segment (camelCase names
  are split first, so `PaymentForm.tsx` counts).
- A SQL file that drops, deletes or rewrites rows (Camino's own reading, `sqlChanges`, plus row rewrites), and any SQL
  file that could not be read. A migration that is not plain SQL counts as deleting data.
- The ticket's title or scope naming one of them, in Spanish or English.
- Work type `ops` counts as releases.

A code change whose touched files were never recorded is *unsure*: it keeps «Siempre» whatever its kind. A change that
counts as several fixed kinds is named after the first (payments, deleting data, sign-in, releases) and keeps all of
them.

## Levels

`settings.asking = {levels: {<kind>: always | at_end}}`, owner-only like `sealed`.

| Level | Screen | What happens |
|---|---|---|
| `always` | «Siempre» | The default, and what an unset kind means. The delivery flows exactly as before this step. |
| `at_end` | «Al final» | The finished delivery reaches the owner and lands on his Aceptar. Nothing asked before the build changes. |

A third level, `on_failure` («Solo si falla»), let Plania land a change by itself on El mundo's proof. PLA-I93-3
removed it with El mundo: a stored `on_failure` reads as `at_end`, the owner's next switch writes it back as `at_end`,
and `set_project` and the route refuse it as an unknown level.

### How the levels relate to the existing automatic accept

Plania 1 already has three ways a delivery enters the start branch without a per-delivery Aceptar, all in
`src/api/auto-accept.ts` and all unchanged by this step:

- `velocidad.revision: por_modulo` (the default for a project that never set it): a green delivery is accepted on the
  tick and the owner reviews the whole module once, at Publicar. A delivery that touches payments, sign-in or
  destructive SQL (`src/api/riesgo.ts`) still waits for him.
- `auto_accept`: every green delivery from a teammate is accepted.
- `auto_accept_invisible`: only a delivery that does not change the screen is.

The levels add no way in and remove none. `always` and `at_end` do not hold back those switches: a store that has one of them set keeps exactly the behaviour it had, and a project with nothing set keeps
the default `por_modulo` review. The four fixed kinds' «Siempre» is enforced on the levels' own path: the parser,
`set_project` and the routes. It does not narrow those older switches (the `por_modulo` one already
holds risky changes back). Folding the switches into the levels is the screen step's decision, once the owner sees both
side by side.

## Who may change a level

Only the owner, on the screen.

- From an agent, `set_project` refuses `settings.asking` with `INVALID_FILTER`, as an unknown key, like every
  owner-only setting. That holds for an agent token and for a run's token.
- From the screen (`set_project` with `human: true`), a fixed kind below `always` is refused with `INVALID_FILTER`
  (`settings.asking.levels.<kind>`), and so is an unknown kind or level.
- `PUT /api/projects/:slug/asking/:kind {level}` (cookie only) answers `FIXED_KIND` (409) for a fixed kind,
  `UNKNOWN_KIND` and `INVALID_LEVEL` (400). It saves through `set_project`, which checks it again.
- «Avanzado» has no field for it.

### The offer

After `OFFER_AFTER` = 10 deliveries of a kind in a row that the owner accepted on the screen without asking for
changes (`change.accepted` with `by: "screen"`, on tickets that never had an owner send-back), the screen's data carries
an offer of the next lighter level (`always` → `at_end`). The count starts at the later of the kind's last send-back
and its last level switch, so a send-back of that kind withdraws the offer and counts from zero. Accepts by the
automatic switch do not count: he did not watch them.

Why ten: the lighter level skips his look. A kind he sends back one time in three would reach ten clean ones by luck
under 3% of the time (0.7^10), and at a few deliveries a day ten is still reachable in two or three weeks.

Accepting the offer is the same `PUT` route. Nothing else changes a level: not time, not an agent, not a tool.
`src/asking/offers.ts` writes nothing.

## Routes

| Route (cookie only) | What |
|---|---|
| `GET /api/projects/:slug/asking` | Every kind: level, what is stored, why it is ignored, the choices, the streak and the offer, plan used per accepted change |
| `PUT /api/projects/:slug/asking/:kind` | `{level}`: the owner's switch |

The routes refuse a Bearer token: alone it gets 401 (they sit after the session check), and the write answers 403
`HUMAN_ONLY` to any request that carries one, even with a cookie.

## The page

Ajustes › «Cuándo me pregunta» (`ui/src/components/corriente/cuando-pregunta.tsx`, anchor `#ajustes-pregunta`),
across both columns between «Planes» and «Cómo arranca la app». Its words and pure shaping are in
`ui/src/lib/cuando-pregunta.ts`.

- One lane per free kind: its streak (ten beads), a channel from the team to the app whose amber diamonds are where a
  delivery stops for the owner, the two levels as a radio group, «ver costo» (the price per layer behind a click),
  and the chosen level's line or the offer with its button.
- The four fixed kinds as padlocked chips; touching one only says why.
- «Forma rápida»: «Todo me pregunta» and «Al final» set the four free kinds at once.
- «Modo experto»: the same setting as editable `settings.asking` text, checked as the server checks it, in a side
  column that opens with the switch.
- Every write is the owner's click and saves at once («Guardado.»).

## The price of each check layer

`src/asking/price.ts` puts every run on an accepted change's ticket, started before its first accept, in one layer:

| Layer | Runs |
|---|---|
| `build` | Not the verifier's, before the ticket's first delivery (`change.delivered`, or an owner send-back on an older store) |
| `verify` | Every verifier run: QA's review |
| `redo` | Not the verifier's, after the first delivery: the work a send-back asked for |

A run's plan used is its recorded `tokens_total` when its usage is known and it has ended; otherwise it is counted as
unknown, never as a number. Tokens an agent reported by hand (`token_usage` rows that no runner run wrote) count in
`build` or `redo` by their time. Per kind the read gives the sums, the known tokens per accepted change per layer
(`null` when none was known) and how many runs were unknown. It is computed from the store's records each time it is
read, so it cannot drift from them. Accepts recorded before Cimientos' domain events (PLA-I83) have no `change.accepted` and are
not priced.

## Tests

- `test/asking-kinds.test.ts`: the classifier, the parser, the level that holds, the offer from facts, the layers, the
  screen's words. Pure.
- `test/asking.test.ts`: on the test database, checks 1, 2, 3 and 5, a stored value no parser allows (a fixed kind
  below «Siempre», an old `on_failure`), the routes' auth and refusals. gh and git are faked.
- `test/cuando-pregunta-ui.test.ts`: the page's words and pure helpers, and where the section is mounted.
