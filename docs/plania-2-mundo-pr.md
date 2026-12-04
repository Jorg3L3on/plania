Plania: PLA-I84-5

Plania 2 · El mundo: hidden checks per change. The owner says in his own words what a change must do (behaviours). A verifier writes a hidden scenario for each one before any worker starts. Plania runs every scenario itself, walled, first on the version before the change and then on the change, one copy at a time, on the copies it already runs. A ticket reaches In review only when each behaviour failed before and passes now. The owner can also record his own walk through the change's preview, which Plania replays. The delivery card shows a short «Video de prueba» for each behaviour.

**Everything is off until a project turns it on** (`settings.world.on`, owner only, which needs `settings.sealed.runs: all`). With it off, Plania behaves as before.

## What it adds

| Ticket | What |
|---|---|
| PLA-I84-1 El mundo con las copias de siempre | `behaviours`, `scenarios`, `scenario_results` (0082). Old version = the start copy pinned to the merge base; new version = the delivery or initiative copy. One world copy on the machine, with a memory check and a reservation. Blank database with invented people. The loop's `scenarios-first` rule. Hiding from workers. |
| PLA-I84-2 Plania corre las pruebas ocultas | Plania runs each check walled by `srt` (`@anthropic-ai/sandbox-runtime` 0.0.83, pinned, Apache-2.0), with the check text on stdin. Only Plania's own non-error results at the current merge base and head count. A verifier's report is a note (0084). |
| PLA-I84-3 Tu uso es la ley | The owner's walks through a loopback proxy. Intent steps only; secret fields are never read. «Así está bien» turns a walk into a scenario; Plania replays it with the Mac's Chrome over CDP. `walks`, `walk_replays`, `walk_repairs` (0086). «Grabar mi recorrido» on the delivery card. |
| PLA-I84-4 Video de prueba | Plania takes the frames during its own pass, with El Probador's login and shot, then pairs old with new: under 30 s, at most 60 frames, no encoder. `scenario_clips` (0087). A verifier's clip is kept and never shown. |
| PLA-I84-5 Cerrar El mundo | The way back both ways, docs, this PR. |

- Nine MCP tools: `open_world`, `close_world`, `propose_behaviour`, `list_behaviours`, `write_scenario`, `record_scenario_result`, `record_walk_replay`, `repair_walk_step` and `record_clip`.
- Fourteen error codes: `WORLD_OFF`, `WORLD_UNAVAILABLE`, `VERIFIER_ONLY`, `BEHAVIOUR_NOT_FOUND`, `BEHAVIOUR_NOT_APPROVED`, `SCENARIO_NOT_FOUND`, `SCENARIO_WRONG_VERSION`, `SCENARIO_NOT_PROOF`, `WALK_NOT_FOUND`, `WALK_CLOSED`, `WALK_EMPTY`, `WALK_STEP_INVALID`, `CLIP_INVALID` and `CLIP_NOT_PROOF`.
- No old tool gains an input field (`test/mcp-contract.json`). `PROTOCOL_VERSION` is unchanged (2.29).

## Migrations

`0082_world`, `0084_world_checks`, `0086_walks`, `0087_scenario_clips`. All are additive and safe to run twice, and every table starts empty. They are applied by the owner and were never applied to a real database by an agent.

## Proof

- **Forward:** `test/plania1-db.test.ts` with its fixture regenerated from `main` at 117aa434 (after Cimientos), 6/6.
  - Only El mundo's four files are pending. They apply, and a second run applies nothing.
  - Nothing main wrote changes, and the new tables start empty.
  - El mundo then writes through its own paths: the switches, a behaviour approved by the owner, a verifier's scenario, Plania's old-fails/new-passes results with their domain events, Plania's clip, and a walk with Plania's replays, a verifier's note replay and a repair.
- **Back:** `test/fixtures/plania1-back.check.ts` runs on main's code over the database this branch migrated and wrote to, 5/5.
  - Main's start-up check passes and its migrate has nothing to apply.
  - The screen and the MCP tools read the plan, and `settings.world` is kept.
  - start and finish work.
  - Deleting the project removes El mundo's rows.
- **Main's suite with El mundo's migrations added:** 3037 tests: 3029 pass, 3 skipped, 5 fail. The only failing file is `test/plania1-db.test.ts`, which pins main's exact pending set (Cimientos' three). On main alone it passes 5/5, and this branch replaces it with the regenerated version above.
- **Full suite on this branch:** 3104 tests: 3101 pass, 0 fail, 3 skipped (12 min, at e149d62e). After that, `main` moved to ca0d415c (PLA-256, `open_pr` for stacked branches) and was merged in cleanly. Its touched files (pla212-open-pr 9/9, i82-24-migration-numbers 4/4, mcp-contract, readme, mcp), the type-check and `pnpm test:critical` 237/237 pass at c8a05a19.
- **Per ticket:** each ticket's own and touched test files, both type-checks and `pnpm test:critical` 237/237.
- **Browser checks** with the Mac's Chrome at 1440×800 and 1280×720:
  - A walk through the proxy stores intent steps; a `pg_dump` of the whole database holds neither the password nor the card number.
  - The «Video de prueba» block plays, pauses, steps and honours reduced motion; axe finds 0 serious or critical problems.

Not tested yet: no real verifier run has written a scenario, the owner has not recorded a real walk, and no clip has come from a real product. The guided test (PLA-I84-6) is the first.

## Owner steps (the order is in docs/upgrading.md "Upgrading to Plania 2: El mundo")

1. `pg_dump -Fc plania > ~/plania-backups/plania-pre-mundo-$(date +%Y%m%d-%H%M).dump`
2. Pull `main`, then `pnpm install --frozen-lockfile` (brings `@anthropic-ai/sandbox-runtime`) and `pnpm build`.
3. `pnpm db:migrate` (0082, 0084, 0086, 0087), then `pnpm server:restart`.
4. Before turning it on for a product: the password rule for the `plania` database (docs/sealed-runs.md). The wall around a check cannot tell the copy's database from Plania's on the same Postgres. Agents may not touch the `plania` database, so this step is yours.
5. Per product, in Ajustes › Avanzado: first «Trabajo encerrado» for every run, then «Pruebas ocultas de cada cambio». The product needs a database of its own for its copies.

**Going back:** restore the old build and restart, and leave the database as it is. The old build does not hold In review on hidden scenarios (docs/upgrading.md).

## Open questions for the owner

1. The words on the card: «Lo comprobó Plania, no el que lo construyó» in place of «Lo revisó otro agente». The new line is built in; it is one line in `ui/src/lib/video-prueba.ts`.
2. «Grabar mi recorrido» lives on the delivery card; the world has no page of its own yet.
3. A verifier's clip is kept and never shown.
4. El Probador still runs old and new side by side; only the world's pass is one copy at a time.
5. Turning the world on does not require the `plania` password rule. Should it be refused until the rule exists?
6. Frame files of a clip removed by a cascade stay in the capture folder until a later sweep.
7. Merge order with other open initiative PRs that touch `src/runner/`.

## Undo

Revert the merge, then restore the old build. The database can stay as it is (the way back is proven above). Turning `settings.world.on` off per project switches everything off without a deploy.
