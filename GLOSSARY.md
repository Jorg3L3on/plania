# Glossary

Plania's own words, as the README and the screen use them. One line each, with no implementation
detail. Spanish words are the ones the owner reads on screen; English words are the ones in the tools.
Which screen names keep their Spanish form in English is in [docs/screen-words.md](docs/screen-words.md).

## People and roles

| Word | Meaning |
|---|---|
| Owner (Jorge) | The person the plan belongs to. He decides, approves and ships; agents never do that for him. |
| Roster | Plania's list of agents and people. |
| Product owner (PO) | The agent that shapes ideas, writes plans and proposes options for one project. |
| Research | The agent that investigates an idea before it is designed. |
| Artist | The agent that designs an idea and shows it in frames. |
| Taller | The builder: the agent that writes the code for a ticket and hands it over as a delivery. |
| QA | The agent that reviews a delivery in a session that did not see it being built. |
| Seguridad, Copy, Marketing, Data | Specialist agents a project can add to its team. |
| Asistente | Plania's chief of staff: it routes the owner's requests across projects. It has no page: a request without a project goes to it from Pedir, its questions wait in Te toca, and its notices are in the Brief. |
| Function (planner, worker, verifier, tender) | The four seats a project can work with instead of the ten roles («Cuatro funciones»): the planner shapes and splits the work, the worker builds it, the verifier reviews without having seen the build, the tender does the scheduled upkeep. |
| Borrador (sketch) | One of up to three throwaway versions of an idea the owner asks for at once («Tres borradores»), built on a cheaper model in a sealed copy that reaches no key, no real data and nothing that lands; he keeps one with pins and the others are thrown away. Risky work and work with no screen get «Qué va a pasar» instead: what changes, the worst case and how to undo it. See docs/sketches.md. |

## The plan

| Word | Meaning |
|---|---|
| Project | One product, with its own plan, team, rules and thread. |
| Goal | What a project is trying to achieve, and why. A company goal has project goals under it; a project goal may serve several. |
| Goal level | Urgente, Importante or Normal, set by the owner. A project goal takes the higher of its own and its company goals' (ADR 0025). |
| Main goal | A project's first active goal in the order of ADR 0025: the one agents are told about and the screen shows. |
| Idea | A request still being shaped, not yet built. |
| Stage | Where an idea is: idea, research, design, planning, ready. It moves one step at a time. |
| Stage doc | The document a stage must produce before the idea can move on: Idea, Research, Design, Plan. |
| Frame | One picture of a design, with what it does and why. |
| Initiative | A larger piece of work made of several tickets, with one branch and one pull request. |
| Route | A project's open initiatives, in the order planned. |
| Leg | One initiative on the route. |
| Ticket | One piece of work a single session can finish. |
| Phase | A ticket that is a numbered step of an initiative. |
| Scope | What a ticket or initiative is, in words. |
| Done when (checks) | The list of things that must be true for a ticket to count as finished. |
| Check list | Three things the product owner asks QA to verify on every step of a leg. |
| Blocker | What a ticket waits on: another ticket, a deploy, a date, a number, or something the owner must do. |
| Decision | One line in the project's decision log. A pinned decision is one every session must keep. |
| Assumption | A decision an agent took on the owner's behalf, recorded so he can reverse it. |

## Asking and answering

| Word | Meaning |
|---|---|
| Pedido | Something the owner asks for on screen. |
| Pedir | The place where he asks. He chooses to shape it into an idea, to have it done now, or to ask a question. |
| Preguntar | Asking the product owner a question and getting an answer; it creates no idea and no ticket. |
| Order | A pedido as the agents see it: the ticket a plan answers. |
| Proposal | Options, or a plan, that a product owner puts to the owner as something he can answer with a tap. |
| Question | Something an agent asks the owner about a ticket; the ticket waits until he answers. |
| Human-only question | A question only the owner's own screen may answer. |
| Needs owner | The state of a ticket that waits on the owner's answer. |
| Te toca | Everything that cannot go on until the owner acts, across all projects, one card at a time. |
| Pantalla nueva | Was the owner's switch for the new screen. Since PLA-373 it is the only screen (Proyectos · Te toca in the header) and the switch is gone. |
| Antes de empezar | Te toca's first pile: what he decides before work starts («Qué va a pasar», sketches). |
| Listo para ver | Te toca's second pile: finished work to look at and accept or send back. |
| Siempre me pregunta | Te toca's third pile: what never goes in on its own (payments, deleting data, sign-in, releases), publishing, undo and other questions. |
| Parar todo | The header's stop button: pauses Plania, stops every run and «Pensarlo mejor», and says who was doing what. «Reanudar» restarts none of them. |
| Bandeja | The inbox: the list of what waits on the owner. |
| Thread | The conversation where a project's agents report and the owner answers. The thread of no project is the Asistente's. |

## Building and delivering

| Word | Meaning |
|---|---|
| Run | One wake of one agent: a single headless session with a start, an end and a result. |
| Runner | The part of Plania that wakes agents and starts their runs. |
| Claim (lease) | A session's timed hold on a ticket, so that nobody else works on it. |
| Heartbeat | Two things: how often an agent may be woken, and a session renewing its claim. |
| Handoff | Passing a claim to another session, with a note. |
| Workspace | The folder and branch where a run works on a ticket. |
| Trabajo encerrado (sealed run) | A run the Mac itself walls in (Claude Code's sandbox plus deny rules): it cannot read Plania's keys. A per-project setting. See docs/sealed-runs.md. |
| Cuándo me pregunta (asking levels) | Per kind of work, when a delivery reaches the owner: «Siempre» or «Al final». Payments, deleting data, sign-in and publishing always ask; only he switches a level. See docs/asking.md. |
| Mantenimiento (upkeep) | The tender's scheduled pass, off until its seat has a cadence and only on the four functions: refresh twins, find documents that went untrue, find areas that break often. It proposes each fix as an ordinary ticket and never builds, judges or lands it. See docs/maintenance.md. |
| Arreglo de orden (tidy-up) | A change that leaves behaviour as it is, proposed by the tender as an ordinary debt ticket. It goes through the same review and landing rules as any change. |
| Prueba de prompts (prompt trial) | `pnpm kit-trial`: one change to one kit file, run on the replay set's real misses ten times with it and ten without. Proven only at 10 of 10 with and at most 4 of 10 without; a person merges. |
| Replay case (prompt) | A real miss of an agent kept in `replay/cases`: what it was asked, what it did wrong, what right looks like, a check a script runs and the ticket it came from. Cases name a neutral stand-in project, never a real product. |
| Pensarlo mejor (think it through) | For a step that cannot be undone: two or three drafts written apart, each from a different side, one critic and one judge with a written rubric. The owner gets at most two options, each with its worst case, as a question only he answers; never the drafts. Only for work at «Siempre»; five runs a use, three uses a week. He starts it from the step's «Pensarlo mejor» button. |
| Bucle (loop) | Plania 2's way of waking agents: from the plan as it is, work out the runs that should exist and queue the missing ones. It replaced the wake table (El bucle manda); `PLANIA_LOOP=shadow` only records what it would do. See docs/loop.md. |
| Evento de dominio (domain event) | One fact the loop reads (a run started or ended, a change delivered or landed), written in the same transaction as the rows it explains. |
| Valla (fence) | The claim number a ticket carries: a session that lost its claim to a newer one can no longer write to the ticket. |
| Sandbox | The branch where approved deliveries land before a release. On screen: «la copia de prueba». |
| Delivery (entrega) | A ticket's finished work, handed over for review with its evidence. |
| Evidence (result) | A record of what was run, on which commit, and what it showed. |
| Verify list | The project's own checks, which Plania runs on every delivery. |
| Muestra | What comes with a delivery that changes the screen: one sentence for the owner, the views it touched, and three ways to try it. |
| Sala (room) | A clean copy of one exact version of an initiative, with a database of its own, where Plania tests it, photographs it and opens it live. |
| Resultado | What Plania found when it tested a finished initiative: each thing that was asked for is there, half done, missing, or could not be checked. |
| Foto de la versión final | A photo of exactly the version being approved. |
| Foto de trabajo | A photo taken while a step was being built. It always says when, and never stands for the final version. |
| Probarla en vivo | Using the real app, in its room, beside the decision. Optional: photos are enough to decide. |
| Vuelta | A review asked again after fixes. It shows only what changed since the last answer. |
| La cámara | What takes the photos. Its page in a project's Ajustes says which screens have none, why and whose turn it is. |
| Ensayo | The camera's own nightly test, on a pretend app with one page per past failure. |
| El Probador | Before-and-after pictures of a delivery, at desktop and phone width, with the changes marked. |
| Copia de prueba (test copy) | The app, started on the Mac from the sandbox branch or from a delivery, so it can be tried. |
| QA lane | What happens to a delivery before the owner sees it: the checks, the pictures, the review. |
| Devuelta (returned) | A delivery sent back to Taller, by QA or by the owner's «Pedir cambios». |
| Retro | A look at a returned delivery that proposes at most one fix so it does not happen again. |
| Release | The step that takes what is in sandbox to production. Only the owner ships it. |
| Lanzar | Shipping a release from the screen. |
| Footprint | Something an agent left running or stored on the Mac, registered with how to remove it. |

## What agents know

| Word | Meaning |
|---|---|
| Role prompt | The text that tells an agent who it is and what it may never do. |
| Skill | A procedure an agent follows for one kind of work, loaded only when that work comes up. |
| Kit | The role prompt and the skills a run was given. Also the folder in this repo that holds them. |
| Pack | The older name and form of a skill: one document handed to the roles that carry it. |
| Project context | Three short notes per project: its words, its commands, and where things live. |
| Protocol | The order of work every agent follows, served by Plania itself. |
| Rules | A project's own additions to the protocol. |

## The screen

| Word | Meaning |
|---|---|
| Proyectos | The home screen: every project's work by stage, what waits on the owner, what the Mac is running. |
| La corriente | The main screen: every project's work as a stream, by stage. |
| Compañía | An old name for the main screen. The screen no longer says it: what starts and stops is «Plania», and what every project inherits is «general». The code and stored notes still say `company`. |
| Piso (floor) | One project's level in the main screen. |
| Lane | One row of the board per open initiative, always with the same five columns. |
| Sueltos | The lane for tickets that belong to no initiative. |
| Hoy | What changed since the owner last looked. |
| Orden | The project's audit on screen: what is out of place, and who can fix it. |
| Motores | Where the owner sets which model and effort each agent's runs use, and how many run at once. |
| Morning brief | A daily summary of every project, prepared before the owner starts his day. |
| Headline | One line on where a project stands. |
| Readiness | Whether a project can be picked up right now: ready, caution, blocked, or nothing to resume. |
| Digest | What changed since a given moment, per project. |
| Buzón | The first stop of La corriente: where a pedido lands before anyone shapes it. |
| Plomería | What is under the work, on one page: whether Plania can work, what each project is doing, the plan's brake, what the Mac holds, and the few settings of the runs. «Limpiar» (`/machine/limpiar`) deletes the working copies nobody uses. |
| Docs del proyecto | A project's own docs, in Ajustes: the three context notes every run reads, and the library the team looks up. Archivo, which listed every doc, is gone (PLA-135). |
| Tablero | The board of one project's work, by stage; also the building's switchboard of apps on Máquinas. |
| Ficha | The card of one thing (pedido, idea, initiative, ticket) with everything about it, opened from any list. |
| Máquinas | A project's services on the Mac: how its app starts, what is running, the test copies. |
| Novedades | The page with the notes of the last Plania update. |
| Calidad | The quality scoreboard: how runs ended, what QA returned, how long things took. |
| Progreso | What was closed, by day, project and year. |
| Result (resultado) | What Plania found when it tested a finished initiative: each thing the owner asked for, there, half done or missing, with its photo and one sentence. |
| Proposal of the reviewer | Something wrong on a screen that the QA run suggests at the close. The page confirms it, or it is dropped and counted. |
| Aceptar | The owner's click that merges a delivery into the test copy. |
| Pedir cambios | The owner's click that sends a delivery back to Taller with what to change. |
| Delegada | The badge on an answer the Plania bot recorded for the owner, quoting the owner's message. |
