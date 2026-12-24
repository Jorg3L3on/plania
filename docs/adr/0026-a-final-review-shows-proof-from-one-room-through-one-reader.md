# 0026. A final review shows proof of the exact version, taken in one room and read by one reader

Status: Accepted
Recorded: 2026-12-23 (PLA-I125; amends 0022 and 0023)

## Context

The owner decides whether a finished initiative goes in by looking at it, and what he looked at was not always the thing
he was approving. Photos came from the builders' warm copy, from whatever commit it held. Each card read the stills table
with a query of its own, so two screens could show different photos of the same change. A page photographed before it had
loaded passed as a result. When a photo failed nobody said why, and the builder was sent back for a browser that had not
started. What was asked for was compared with the page by the owner, by eye.

## Decision

Eight guarantees. Each one lives in one place:

| Guarantee | Where |
|---|---|
| What he sees is what he approves: an answer names its commit, and one about another version is refused | `src/api/review-answer.ts` |
| One reader decides which photo stands for a change | `src/captures/proof.ts`; `test/i125-1-un-lector.test.ts` fails when another file names the stills table |
| One room per exact commit: a fresh detached checkout and a database of its own | `src/captures/rooms.ts`, table `capture_rooms` |
| Ready, or no photo | `src/captures/camara/lista.ts` |
| Plania says only what it can prove: an agent proposes, the photographed page confirms or the proposal is dropped and counted | `src/captures/veredicto/` |
| Every failure has a reason from a closed list, and an owner | `src/captures/reasons.ts` |
| Private: Plania's cookies never reach the app under test, and the live app never leaves the machine or its tailnet | `src/captures/vivo.ts`, `src/captures/sala-viva.ts` |
| Always the best proof there is, and it says which one it is | `src/captures/escalera.ts`, worded in `ui/src/lib/escalera.ts` |

**The ladder.** The live app, where it can be started; photos of the final version; photos taken while it was being built,
each with its moment; one line with the reason and whose turn it is. Never an empty frame, and never an older photo without
its label. He can decide on any rung: a failure of Plania's never holds his answer.

**The second round.** After fixes the room is made again at the new commit and everything asked for is tested again. The
card shows only what changed since his answer, and the rest is one line. What he said was fine is not asked again while it
stays the same (`src/captures/veredicto/vuelta.ts`).

**Could not check** (PLA-I125-7). «There» means Plania located the thing on a page it opened. When the plan gives neither a
name the page shows nor one part to look at, or names no page of its step, the thing is «no se pudo comprobar», with the
reason and that it is the owner's to look at. It counts neither as right nor as wrong and closes no Done when item.

**Which version** (PLA-I125-7). Only `src/captures/of-version.ts` makes the kind of photo that can prove something or stand
for the final version, and it asks for a commit: unknown matches none. The head of a branch is its newest sighting; what a
close reports is as old as its fetch of the branch (an older close: as its start), and a room that failed says nothing. An answer always carries the commit the
card showed; one with none, or of another head, lands nothing and is asked again.

**A room handed back** (PLA-I125-7). Only while its folder is still at its commit with that commit's files and
what its setup made; what the app added since is taken away. Once the live app
has run there its data is what the owner left: their next visit finds it so, and Plania's own test gets a new room.

**What proves nothing.** A picture a builder hands in (`look` with `from_file`) must be the size of the screen it names, is
kept as handed in, and is only ever shown as a work photo. A photo is refused when signing in would write to a project's own
database instead of a copy's.

## Consequences

- A close costs a room: 4 to 8 seconds on this Mac with a small or medium app, then the app's own start.
- A room holds a folder and a database until the branch moves on or the initiative closes. Both are footprints.
- One live app at a time, and Plania's own work comes first.
- The rehearsal is the camera's proof: a wrong photo becomes a case before it becomes a fix.
- The verdict finds what is missing, repeated, covered, cut or in disagreement on the page. It does not judge taste, and with
  poor test data it may say «falta» of something that only lacked data.

## What was not built

Named data sets, stand-ins for outside services, and «Avísame cuando se pueda» when the live app cannot be started: nothing
exists yet that would send that notice.
