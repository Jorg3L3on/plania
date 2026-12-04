--
-- PostgreSQL database dump
--

-- Dumped from database version 14.17 (Homebrew)
-- Dumped by pg_dump version 14.17 (Homebrew)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Data for Name: projects; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.projects VALUES ('a11412de-91da-4fe2-84e6-e6a161294a9c', 'micasa', 'MiCasa', '', '', '2026-12-04 05:52:47.621125-06', '2026-12-04 05:52:47.621125-06', 1, 1, 'MIC', '', 0, NULL, false, '{}', true, NULL);
INSERT INTO public.projects VALUES ('1eaf86c4-3206-479a-b2fc-4b2fa4811eba', 'filmia', 'Filmia', '', '', '2026-12-04 05:52:47.621125-06', '2026-12-04 05:52:47.621125-06', 1, 1, 'FIL', '', 0, NULL, false, '{}', true, NULL);
INSERT INTO public.projects VALUES ('5ce2010a-18b9-4bc0-94a3-3156bd752904', 'zigzag', 'Zigzag', '', '', '2026-12-04 05:52:47.621125-06', '2026-12-04 05:52:47.621125-06', 1, 1, 'ZIG', '', 0, NULL, false, '{}', true, NULL);
INSERT INTO public.projects VALUES ('65f5d96a-6006-4835-a098-fa20968ae911', 'workia', 'Workia', 'Workia: the fixture''s product.', 'Spanish on screen.', '2026-12-04 05:52:47.621125-06', '2026-12-04 05:52:47.792097-06', 2, 2, 'WRK', '', 0, NULL, false, '{"github": {"repo": "example/workia"}, "branch_pattern": "^plania/[a-z0-9-]+$"}', true, NULL);


--
-- Data for Name: agents; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.agents VALUES ('7ac593fc-ab96-4712-a7e9-6639a9b8b0bb', 'taller-workia', 'Taller Workia', 'taller', '', NULL, '{}', 'bot', NULL, NULL, NULL, 'idle', '', '2026-12-04 05:52:48.126129-06', '2026-12-04 05:52:48.126129-06', 'claude_code', '{}', NULL, NULL, '65f5d96a-6006-4835-a098-fa20968ae911', 'taller', '{}', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);


--
-- Data for Name: agent_connections; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: agent_references; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: agent_runs; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.agent_runs VALUES ('8a2dad41-ed35-4f82-baeb-c0a18e444d8c', '7ac593fc-ab96-4712-a7e9-6639a9b8b0bb', '65f5d96a-6006-4835-a098-fa20968ae911', 'WRK-I1-4', 'taller', 'ok', 'Delivered the list.', 4242, NULL, false, NULL, NULL, NULL, NULL, '2026-12-04 05:52:48.127143-06', '2026-12-04 05:52:48.129306-06', '2026-12-04 05:52:48.130503-06', 0, 1200, 340, 0, 0, 0, 0, true, NULL, NULL, NULL, NULL, NULL, 'task:WRK-I1-4', 'owner', 'work', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, '{}', '{}', NULL, NULL, NULL);


--
-- Data for Name: agent_reference_uses; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: agent_sessions; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: agent_tokens; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: audit_runs; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: goals; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: tasks; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.tasks VALUES ('9459d76b-2f51-49ed-8f19-bd5321500259', '65f5d96a-6006-4835-a098-fa20968ae911', NULL, 'idea', 'WRK-IDEA1', 'Una idea del dueño', '', 'Open', NULL, NULL, NULL, NULL, NULL, NULL, '2026-12-04 05:52:47.797806-06', '2026-12-04 05:52:47.797806-06', NULL, 1, NULL, NULL, NULL, NULL, NULL, '', '', NULL, 'Que el cliente vea su pedido.', NULL, NULL, NULL, '{}', NULL, NULL, NULL, NULL, NULL, '', NULL, NULL, NULL, 'idea', NULL, NULL, NULL, 0, '[]', NULL, NULL, '[]', NULL, NULL, 0);
INSERT INTO public.tasks VALUES ('1f5777fe-bec4-487f-a399-eb78ed941616', '65f5d96a-6006-4835-a098-fa20968ae911', NULL, 'initiative', 'WRK-I1', 'Pedidos visibles', '', 'Planning', NULL, NULL, 'main', 'plania/pedidos', NULL, NULL, '2026-12-04 05:52:47.806808-06', '2026-12-04 05:52:47.806808-06', NULL, 1, NULL, NULL, NULL, NULL, NULL, '', '', NULL, 'The order page.', NULL, NULL, NULL, '{}', NULL, NULL, NULL, NULL, NULL, '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, '[]', NULL, NULL, '[]', NULL, NULL, 0);
INSERT INTO public.tasks VALUES ('8f99a660-a1e6-4abc-81c5-57a38aa5e951', '65f5d96a-6006-4835-a098-fa20968ae911', '1f5777fe-bec4-487f-a399-eb78ed941616', 'ticket', 'WRK-I1-1', 'Backlog ticket', '', 'Backlog', 'P2', 'chartered', NULL, NULL, NULL, NULL, '2026-12-04 05:52:47.814357-06', '2026-12-04 05:52:47.814357-06', NULL, 1, NULL, NULL, NULL, NULL, NULL, '', '', 'code', 'Do Backlog ticket.', NULL, NULL, NULL, '{}', NULL, NULL, NULL, NULL, NULL, '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, '[]', NULL, NULL, '[]', NULL, NULL, 0);
INSERT INTO public.tasks VALUES ('67651eb3-6e71-45eb-8a44-19b3e8ba2f75', '65f5d96a-6006-4835-a098-fa20968ae911', '1f5777fe-bec4-487f-a399-eb78ed941616', 'ticket', 'WRK-I1-2', 'Ready ticket', '', 'Ready', 'P2', 'chartered', NULL, NULL, NULL, NULL, '2026-12-04 05:52:47.823002-06', '2026-12-04 05:52:47.840513-06', NULL, 2, NULL, NULL, NULL, NULL, NULL, '', '', 'code', 'Do Ready ticket.', 1, '2026-12-04 05:52:47.840513-06', NULL, '{}', NULL, NULL, NULL, NULL, NULL, '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, '[]', NULL, NULL, '[]', NULL, NULL, 0);
INSERT INTO public.tasks VALUES ('9a69dad3-1be6-4c05-8283-62cf4bfd93c9', '65f5d96a-6006-4835-a098-fa20968ae911', '1f5777fe-bec4-487f-a399-eb78ed941616', 'ticket', 'WRK-I1-7', 'Blocked ticket', '', 'Backlog', 'P2', 'chartered', NULL, NULL, NULL, NULL, '2026-12-04 05:52:47.878928-06', '2026-12-04 05:52:47.878928-06', NULL, 1, NULL, NULL, NULL, NULL, NULL, '', '', 'code', 'Do Blocked ticket.', 6, NULL, NULL, '{}', NULL, NULL, NULL, NULL, NULL, '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, '[]', NULL, NULL, '[]', NULL, NULL, 0);
INSERT INTO public.tasks VALUES ('e6c0915e-c62e-4d61-8cbc-7fcbadb326bb', '65f5d96a-6006-4835-a098-fa20968ae911', NULL, 'ticket', 'WRK-01', 'Standalone research', '', 'Backlog', 'P2', 'chartered', NULL, NULL, NULL, NULL, '2026-12-04 05:52:47.88601-06', '2026-12-04 05:52:47.88601-06', NULL, 1, NULL, NULL, NULL, NULL, NULL, '', '', 'research', 'Look around.', NULL, NULL, NULL, '{}', NULL, NULL, NULL, NULL, NULL, '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, '[]', NULL, NULL, '[]', NULL, NULL, 0);
INSERT INTO public.tasks VALUES ('09120e43-237a-4f83-96ff-7a78a0260ac2', '65f5d96a-6006-4835-a098-fa20968ae911', '1f5777fe-bec4-487f-a399-eb78ed941616', 'ticket', 'WRK-I1-6', 'Ticket waiting on the owner', '', 'Needs owner', 'P2', 'chartered', NULL, NULL, NULL, NULL, '2026-12-04 05:52:47.871234-06', '2026-12-04 05:52:48.112301-06', NULL, 3, NULL, NULL, NULL, NULL, NULL, '', '', 'code', 'Do Ticket waiting on the owner.', 5, '2026-12-04 05:52:48.112301-06', NULL, '{}', NULL, NULL, NULL, NULL, NULL, '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, '[]', NULL, NULL, '[]', NULL, NULL, 0);
INSERT INTO public.tasks VALUES ('66c9c951-5b14-445a-a01f-54168c029a7b', '65f5d96a-6006-4835-a098-fa20968ae911', '1f5777fe-bec4-487f-a399-eb78ed941616', 'ticket', 'WRK-I1-3', 'Ticket in progress', '', 'In progress', 'P2', 'chartered', NULL, NULL, NULL, NULL, '2026-12-04 05:52:47.850922-06', '2026-12-04 05:52:47.972946-06', NULL, 3, '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-session"}', '2026-12-04 05:52:47.941643-06', '2026-12-04 09:52:47.941643-06', '2026-12-04 05:52:47.941643-06', '{"branch": "plania/pedidos", "machine": "mac", "worktree_path": "/Users/owner/wt/pedidos"}', '', '', 'code', 'Do Ticket in progress.', 2, '2026-12-04 05:52:47.941643-06', NULL, '{}', NULL, NULL, NULL, NULL, NULL, '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, '[]', NULL, NULL, '[]', NULL, NULL, 1);
INSERT INTO public.tasks VALUES ('e312e888-4395-4c11-a734-2ec0bd3d0088', '65f5d96a-6006-4835-a098-fa20968ae911', '1f5777fe-bec4-487f-a399-eb78ed941616', 'ticket', 'WRK-I1-4', 'Ticket in review', '', 'In review', 'P2', 'chartered', NULL, 'plania/pedidos', NULL, NULL, '2026-12-04 05:52:47.857665-06', '2026-12-04 05:52:48.023631-06', NULL, 4, NULL, NULL, NULL, '2026-12-04 05:52:47.986315-06', '{"branch": "plania/pedidos", "machine": "mac", "worktree_path": "/Users/owner/wt/pedidos-2"}', '', '', 'code', 'Do Ticket in review.', 3, '2026-12-04 05:52:48.023631-06', NULL, '{}', NULL, NULL, NULL, NULL, NULL, '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, '[]', NULL, NULL, '[]', NULL, NULL, 1);
INSERT INTO public.tasks VALUES ('e708f525-6977-4036-8d3c-9fe118eb48fd', '65f5d96a-6006-4835-a098-fa20968ae911', '1f5777fe-bec4-487f-a399-eb78ed941616', 'ticket', 'WRK-I1-5', 'Merged ticket', '', 'Merged', 'P2', 'chartered', NULL, 'plania/pedidos', NULL, NULL, '2026-12-04 05:52:47.865104-06', '2026-12-04 05:52:48.108113-06', NULL, 5, NULL, NULL, NULL, '2026-12-04 05:52:48.045622-06', '{"branch": "plania/pedidos", "machine": "mac", "worktree_path": "/Users/owner/wt/pedidos-3"}', '', '', 'code', 'Do Merged ticket.', 4, '2026-12-04 05:52:48.108113-06', NULL, '{}', NULL, NULL, NULL, NULL, NULL, '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, '[]', NULL, NULL, '[]', NULL, NULL, 1);


--
-- Data for Name: blockers; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: branches; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.branches VALUES ('65f5d96a-6006-4835-a098-fa20968ae911', 'plania/pedidos', '1f5777fe-bec4-487f-a399-eb78ed941616', false, NULL, NULL, NULL, NULL, NULL, NULL, '2026-12-04 05:52:47.806808-06', '2026-12-04 05:52:47.806808-06');


--
-- Data for Name: morning_briefs; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: brief_actions; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: brief_checks; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: brief_plan_requests; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: brief_runs; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: brief_settings; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: camino; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: camino_history; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: capture_stills; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: results; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.results VALUES ('e3e73732-87f2-463a-9cc5-8838cb6ec5a7', 'e312e888-4395-4c11-a734-2ec0bd3d0088', 'test', 'pass', 'pnpm test: 12 pass', NULL, '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}', '2026-12-04 05:52:48.023631-06', 'abcdef1', 'plania/pedidos', NULL, NULL, NULL, '{"fail": 0, "pass": 12}', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.results VALUES ('993e5674-671a-4a1e-9449-17ac010a7048', 'e708f525-6977-4036-8d3c-9fe118eb48fd', 'test', 'pass', 'pnpm test: 9 pass', NULL, '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}', '2026-12-04 05:52:48.08688-06', 'abcdef0', 'plania/pedidos', NULL, NULL, NULL, NULL, NULL, '{}', NULL, NULL, NULL);


--
-- Data for Name: checks; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.checks VALUES ('d767a9cf-686f-4f6e-a369-7f263c1e5033', '8f99a660-a1e6-4abc-81c5-57a38aa5e951', 1, 0, 'It works', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('e1c66eeb-e50c-416b-a360-5cf0d3870b93', '8f99a660-a1e6-4abc-81c5-57a38aa5e951', 2, 1, 'It is tested', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('8f7a36e3-d347-4f3d-9b3b-793105574dd8', '67651eb3-6e71-45eb-8a44-19b3e8ba2f75', 1, 0, 'It works', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('ace15cb2-cc3d-4fce-b91f-fe4214e78bfc', '67651eb3-6e71-45eb-8a44-19b3e8ba2f75', 2, 1, 'It is tested', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('a93d3620-854b-4642-b7fa-c3b813e1763c', '66c9c951-5b14-445a-a01f-54168c029a7b', 1, 0, 'It works', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('c6ea0898-392d-4271-8fbb-353e80573d0b', '66c9c951-5b14-445a-a01f-54168c029a7b', 2, 1, 'It is tested', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('21f04d45-99ae-4751-bb60-7880695ba9de', '09120e43-237a-4f83-96ff-7a78a0260ac2', 1, 0, 'It works', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('4eca5379-06d0-47b7-a33a-c25a81c7ce00', '09120e43-237a-4f83-96ff-7a78a0260ac2', 2, 1, 'It is tested', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('f2e36121-0979-40d2-8e39-f2432ac5141c', '9a69dad3-1be6-4c05-8283-62cf4bfd93c9', 1, 0, 'It works', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('f7899b17-34b1-40f6-90e4-7ff4acbfc1f2', '9a69dad3-1be6-4c05-8283-62cf4bfd93c9', 2, 1, 'It is tested', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('8c31d086-4e91-4368-b038-99e472313410', 'e6c0915e-c62e-4d61-8cbc-7fcbadb326bb', 1, 0, 'A doc', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('f8215e15-376e-44e7-a540-62bd495a94ca', 'e312e888-4395-4c11-a734-2ec0bd3d0088', 1, 0, 'It works', true, '2026-12-04 05:52:48.023631-06', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}', 'e3e73732-87f2-463a-9cc5-8838cb6ec5a7', NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('a210ab16-7ef2-4371-9969-0bc2ca3d664d', 'e312e888-4395-4c11-a734-2ec0bd3d0088', 2, 1, 'It is tested', true, '2026-12-04 05:52:48.023631-06', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}', 'e3e73732-87f2-463a-9cc5-8838cb6ec5a7', NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('53fd2283-ecb1-4e52-8010-0acb09c06602', 'e708f525-6977-4036-8d3c-9fe118eb48fd', 1, 0, 'It works', true, '2026-12-04 05:52:48.08688-06', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}', '993e5674-671a-4a1e-9449-17ac010a7048', NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('38fe96a6-ed31-47d7-a95c-d7695694915d', 'e708f525-6977-4036-8d3c-9fe118eb48fd', 2, 1, 'It is tested', true, '2026-12-04 05:52:48.08688-06', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}', '993e5674-671a-4a1e-9449-17ac010a7048', NULL, NULL, NULL, NULL, NULL);


--
-- Data for Name: company_transfers; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: connection_requests; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: consultas; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: docs; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.docs VALUES ('16523123-6a42-4169-9d44-949451c2d8ae', '65f5d96a-6006-4835-a098-fa20968ae911', '1f5777fe-bec4-487f-a399-eb78ed941616', 'Plan de pedidos', '# Plan

- Lista
- Detalle
', 1, '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '2026-12-04 05:52:48.122438-06', '2026-12-04 05:52:48.122438-06');


--
-- Data for Name: decisions; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.decisions VALUES ('9f0c17ef-e7b4-4e61-bf59-bceb733e1751', '65f5d96a-6006-4835-a098-fa20968ae911', 'Orders are read from the shop''s API, never scraped.', NULL, '2026-12-04 05:52:48.118602-06', '1f5777fe-bec4-487f-a399-eb78ed941616', true, '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{}', NULL, NULL, NULL, NULL, NULL);


--
-- Data for Name: decision_supersessions; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: questions; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.questions VALUES ('75b6b918-4c0b-4438-8ab7-ab4e8515abb2', '65f5d96a-6006-4835-a098-fa20968ae911', '09120e43-237a-4f83-96ff-7a78a0260ac2', '¿Mostramos el total con impuestos?', '{Sí,No}', 'Ready', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '2026-12-04 05:52:48.112301-06', NULL, NULL, NULL, NULL, '{}', NULL, false);


--
-- Data for Name: delegated_answers; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: digest_reads; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: domain_events; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.domain_events OVERRIDING SYSTEM VALUE VALUES (1, '65f5d96a-6006-4835-a098-fa20968ae911', 'change.delivered', 'WRK-I1-4', NULL, '{"from": "In progress", "branch": "plania/pedidos", "pr_url": null}', '2026-12-04 05:52:48.023631-06', '11292536');
INSERT INTO public.domain_events OVERRIDING SYSTEM VALUE VALUES (2, '65f5d96a-6006-4835-a098-fa20968ae911', 'change.delivered', 'WRK-I1-5', NULL, '{"from": "In progress", "branch": "plania/pedidos", "pr_url": null}', '2026-12-04 05:52:48.08688-06', '11292540');
INSERT INTO public.domain_events OVERRIDING SYSTEM VALUE VALUES (3, '65f5d96a-6006-4835-a098-fa20968ae911', 'change.landed', 'WRK-I1-5', NULL, '{"from": "In review", "pr_url": null}', '2026-12-04 05:52:48.108113-06', '11292542');
INSERT INTO public.domain_events OVERRIDING SYSTEM VALUE VALUES (4, '65f5d96a-6006-4835-a098-fa20968ae911', 'run.started', 'WRK-I1-4', '8a2dad41-ed35-4f82-baeb-c0a18e444d8c', '{"role": "taller", "trigger": "owner", "agent_id": "7ac593fc-ab96-4712-a7e9-6639a9b8b0bb"}', '2026-12-04 05:52:48.129306-06', '11292549');
INSERT INTO public.domain_events OVERRIDING SYSTEM VALUE VALUES (5, '65f5d96a-6006-4835-a098-fa20968ae911', 'run.ended', 'WRK-I1-4', '8a2dad41-ed35-4f82-baeb-c0a18e444d8c', '{"status": "ok", "started": true, "stop_reason": null}', '2026-12-04 05:52:48.130503-06', '11292550');


--
-- Data for Name: env_commits; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: env_states; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: events; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (1, '65f5d96a-6006-4835-a098-fa20968ae911', NULL, NULL, 'project.updated', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-session"}', '{"changes": {"body": ["", "Workia: the fixture''s product."], "rules": ["", "Spanish on screen."], "settings": [{}, {"github": {"repo": "example/workia"}, "branch_pattern": "^plania/[a-z0-9-]+$"}]}}', '2026-12-04 05:52:47.792097-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (2, '65f5d96a-6006-4835-a098-fa20968ae911', '9459d76b-2f51-49ed-8f19-bd5321500259', 'WRK-IDEA1', 'task.created', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"kind": "idea", "status": "Open", "parent_key": null, "key_assigned": true}', '2026-12-04 05:52:47.797806-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (3, '65f5d96a-6006-4835-a098-fa20968ae911', '1f5777fe-bec4-487f-a399-eb78ed941616', 'WRK-I1', 'branch.registered', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"branch": "plania/pedidos"}', '2026-12-04 05:52:47.806808-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (4, '65f5d96a-6006-4835-a098-fa20968ae911', '1f5777fe-bec4-487f-a399-eb78ed941616', 'WRK-I1', 'task.created', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"kind": "initiative", "status": "Planning", "parent_key": null, "key_assigned": true}', '2026-12-04 05:52:47.806808-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (5, '65f5d96a-6006-4835-a098-fa20968ae911', '8f99a660-a1e6-4abc-81c5-57a38aa5e951', 'WRK-I1-1', 'task.created', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"kind": "ticket", "status": "Backlog", "parent_key": "WRK-I1", "key_assigned": true}', '2026-12-04 05:52:47.814357-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (6, '65f5d96a-6006-4835-a098-fa20968ae911', '67651eb3-6e71-45eb-8a44-19b3e8ba2f75', 'WRK-I1-2', 'task.created', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"kind": "ticket", "status": "Backlog", "parent_key": "WRK-I1", "key_assigned": true}', '2026-12-04 05:52:47.823002-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (7, '65f5d96a-6006-4835-a098-fa20968ae911', '67651eb3-6e71-45eb-8a44-19b3e8ba2f75', 'WRK-I1-2', 'task.status', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"to": "Ready", "from": "Backlog"}', '2026-12-04 05:52:47.840513-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (8, '65f5d96a-6006-4835-a098-fa20968ae911', '66c9c951-5b14-445a-a01f-54168c029a7b', 'WRK-I1-3', 'task.created', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"kind": "ticket", "status": "Backlog", "parent_key": "WRK-I1", "key_assigned": true}', '2026-12-04 05:52:47.850922-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (9, '65f5d96a-6006-4835-a098-fa20968ae911', 'e312e888-4395-4c11-a734-2ec0bd3d0088', 'WRK-I1-4', 'task.created', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"kind": "ticket", "status": "Backlog", "parent_key": "WRK-I1", "key_assigned": true}', '2026-12-04 05:52:47.857665-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (10, '65f5d96a-6006-4835-a098-fa20968ae911', 'e708f525-6977-4036-8d3c-9fe118eb48fd', 'WRK-I1-5', 'task.created', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"kind": "ticket", "status": "Backlog", "parent_key": "WRK-I1", "key_assigned": true}', '2026-12-04 05:52:47.865104-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (11, '65f5d96a-6006-4835-a098-fa20968ae911', '09120e43-237a-4f83-96ff-7a78a0260ac2', 'WRK-I1-6', 'task.created', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"kind": "ticket", "status": "Backlog", "parent_key": "WRK-I1", "key_assigned": true}', '2026-12-04 05:52:47.871234-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (12, '65f5d96a-6006-4835-a098-fa20968ae911', '9a69dad3-1be6-4c05-8283-62cf4bfd93c9', 'WRK-I1-7', 'task.created', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"kind": "ticket", "status": "Backlog", "parent_key": "WRK-I1", "key_assigned": true}', '2026-12-04 05:52:47.878928-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (13, '65f5d96a-6006-4835-a098-fa20968ae911', 'e6c0915e-c62e-4d61-8cbc-7fcbadb326bb', 'WRK-01', 'task.created', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"kind": "ticket", "status": "Backlog", "parent_key": null, "key_assigned": true}', '2026-12-04 05:52:47.88601-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (14, '65f5d96a-6006-4835-a098-fa20968ae911', '66c9c951-5b14-445a-a01f-54168c029a7b', 'WRK-I1-3', 'task.status', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"to": "Ready", "from": "Backlog"}', '2026-12-04 05:52:47.896062-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (15, '65f5d96a-6006-4835-a098-fa20968ae911', 'e312e888-4395-4c11-a734-2ec0bd3d0088', 'WRK-I1-4', 'task.status', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"to": "Ready", "from": "Backlog"}', '2026-12-04 05:52:47.907885-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (16, '65f5d96a-6006-4835-a098-fa20968ae911', 'e708f525-6977-4036-8d3c-9fe118eb48fd', 'WRK-I1-5', 'task.status', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"to": "Ready", "from": "Backlog"}', '2026-12-04 05:52:47.920195-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (17, '65f5d96a-6006-4835-a098-fa20968ae911', '09120e43-237a-4f83-96ff-7a78a0260ac2', 'WRK-I1-6', 'task.status', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"to": "Ready", "from": "Backlog"}', '2026-12-04 05:52:47.935259-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (18, '65f5d96a-6006-4835-a098-fa20968ae911', '66c9c951-5b14-445a-a01f-54168c029a7b', 'WRK-I1-3', 'claim.acquired', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-session"}', '{"from": "Ready", "fence": 1, "workspace": {"branch": "plania/pedidos", "machine": "mac", "worktree_path": "/Users/owner/wt/pedidos"}, "lease_until": "2026-12-04T15:52:47.941Z", "ttl_minutes": 240}', '2026-12-04 05:52:47.941643-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (19, '65f5d96a-6006-4835-a098-fa20968ae911', '66c9c951-5b14-445a-a01f-54168c029a7b', 'WRK-I1-3', 'note', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-session"}', '{"text": "Half done: the list renders, the detail does not yet (ñ, «comillas»)."}', '2026-12-04 05:52:47.972946-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (20, '65f5d96a-6006-4835-a098-fa20968ae911', '66c9c951-5b14-445a-a01f-54168c029a7b', 'WRK-I1-3', 'task.commented', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-session"}', '{"comment_id": "1492f8f6-d78a-4e4f-8421-9d6d55cf3801", "author_agent": "Claude Code"}', '2026-12-04 05:52:47.98303-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (21, '65f5d96a-6006-4835-a098-fa20968ae911', 'e312e888-4395-4c11-a734-2ec0bd3d0088', 'WRK-I1-4', 'claim.acquired', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}', '{"from": "Ready", "fence": 1, "workspace": {"branch": "plania/pedidos", "machine": "mac", "worktree_path": "/Users/owner/wt/pedidos-2"}, "lease_until": "2026-12-04T12:22:47.986Z", "ttl_minutes": 30}', '2026-12-04 05:52:47.986315-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (22, '65f5d96a-6006-4835-a098-fa20968ae911', 'e312e888-4395-4c11-a734-2ec0bd3d0088', 'WRK-I1-4', 'result.added', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}', '{"url": null, "cite": "pnpm test: 12 pass", "kind": "test", "branch": "plania/pedidos", "checks": [1, 2], "commit": "abcdef1", "verdict": "pass", "result_id": "e3e73732-87f2-463a-9cc5-8838cb6ec5a7"}', '2026-12-04 05:52:48.023631-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (23, '65f5d96a-6006-4835-a098-fa20968ae911', 'e312e888-4395-4c11-a734-2ec0bd3d0088', 'WRK-I1-4', 'task.status', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}', '{"to": "In review", "from": "In progress"}', '2026-12-04 05:52:48.023631-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (24, '65f5d96a-6006-4835-a098-fa20968ae911', 'e312e888-4395-4c11-a734-2ec0bd3d0088', 'WRK-I1-4', 'claim.released', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}', '{"owner": {"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}, "reason": "status"}', '2026-12-04 05:52:48.023631-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (25, '65f5d96a-6006-4835-a098-fa20968ae911', 'e312e888-4395-4c11-a734-2ec0bd3d0088', 'WRK-I1-4', 'task.updated', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}', '{"changes": {"branch": [null, "plania/pedidos"]}}', '2026-12-04 05:52:48.023631-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (26, '65f5d96a-6006-4835-a098-fa20968ae911', 'e312e888-4395-4c11-a734-2ec0bd3d0088', 'WRK-I1-4', 'task.no_pr', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}', '{"to": "In review", "reason": "fixture"}', '2026-12-04 05:52:48.023631-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (27, '65f5d96a-6006-4835-a098-fa20968ae911', NULL, NULL, 'thread.message', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}', '{"author": "claude-code", "project": "workia", "thread_id": "e704faa4-43ed-4dcf-a4f8-ca73264da6b3", "message_id": "463a243e-7ba1-46cd-aada-1732694d420b", "author_role": "sesion", "thread_kind": "project"}', '2026-12-04 05:52:48.041782-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (28, '65f5d96a-6006-4835-a098-fa20968ae911', 'e708f525-6977-4036-8d3c-9fe118eb48fd', 'WRK-I1-5', 'claim.acquired', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}', '{"from": "Ready", "fence": 1, "workspace": {"branch": "plania/pedidos", "machine": "mac", "worktree_path": "/Users/owner/wt/pedidos-3"}, "lease_until": "2026-12-04T12:22:48.045Z", "ttl_minutes": 30}', '2026-12-04 05:52:48.045622-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (29, '65f5d96a-6006-4835-a098-fa20968ae911', 'e708f525-6977-4036-8d3c-9fe118eb48fd', 'WRK-I1-5', 'result.added', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}', '{"url": null, "cite": "pnpm test: 9 pass", "kind": "test", "branch": "plania/pedidos", "checks": [1, 2], "commit": "abcdef0", "verdict": "pass", "result_id": "993e5674-671a-4a1e-9449-17ac010a7048"}', '2026-12-04 05:52:48.08688-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (30, '65f5d96a-6006-4835-a098-fa20968ae911', 'e708f525-6977-4036-8d3c-9fe118eb48fd', 'WRK-I1-5', 'task.status', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}', '{"to": "In review", "from": "In progress"}', '2026-12-04 05:52:48.08688-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (31, '65f5d96a-6006-4835-a098-fa20968ae911', 'e708f525-6977-4036-8d3c-9fe118eb48fd', 'WRK-I1-5', 'claim.released', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}', '{"owner": {"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}, "reason": "status"}', '2026-12-04 05:52:48.08688-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (32, '65f5d96a-6006-4835-a098-fa20968ae911', 'e708f525-6977-4036-8d3c-9fe118eb48fd', 'WRK-I1-5', 'task.updated', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}', '{"changes": {"branch": [null, "plania/pedidos"]}}', '2026-12-04 05:52:48.08688-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (33, '65f5d96a-6006-4835-a098-fa20968ae911', 'e708f525-6977-4036-8d3c-9fe118eb48fd', 'WRK-I1-5', 'task.no_pr', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}', '{"to": "In review", "reason": "fixture"}', '2026-12-04 05:52:48.08688-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (34, '65f5d96a-6006-4835-a098-fa20968ae911', NULL, NULL, 'thread.message', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}', '{"author": "claude-code", "project": "workia", "thread_id": "e704faa4-43ed-4dcf-a4f8-ca73264da6b3", "message_id": "d6d87ced-0027-4130-a183-8f8a75e51a25", "author_role": "sesion", "thread_kind": "project"}', '2026-12-04 05:52:48.105674-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (35, '65f5d96a-6006-4835-a098-fa20968ae911', 'e708f525-6977-4036-8d3c-9fe118eb48fd', 'WRK-I1-5', 'task.status', '{"agent": "plania", "session_id": "system"}', '{"to": "Merged", "from": "In review", "reason": "pr merged"}', '2026-12-04 05:52:48.110254-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (36, '65f5d96a-6006-4835-a098-fa20968ae911', '09120e43-237a-4f83-96ff-7a78a0260ac2', 'WRK-I1-6', 'task.status', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"to": "Needs owner", "from": "Ready"}', '2026-12-04 05:52:48.112301-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (37, '65f5d96a-6006-4835-a098-fa20968ae911', '09120e43-237a-4f83-96ff-7a78a0260ac2', 'WRK-I1-6', 'question.asked', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"blocks": [], "options": ["Sí", "No"], "urgency": null, "question": "¿Mostramos el total con impuestos?", "human_only": false, "question_id": "75b6b918-4c0b-4438-8ab7-ab4e8515abb2"}', '2026-12-04 05:52:48.112301-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (38, '65f5d96a-6006-4835-a098-fa20968ae911', '1f5777fe-bec4-487f-a399-eb78ed941616', 'WRK-I1', 'decision.added', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"tags": [], "text": "Orders are read from the shop''s API, never scraped.", "pinned": true, "decision_id": "9f0c17ef-e7b4-4e61-bf59-bceb733e1751"}', '2026-12-04 05:52:48.118602-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (39, '65f5d96a-6006-4835-a098-fa20968ae911', '1f5777fe-bec4-487f-a399-eb78ed941616', 'WRK-I1', 'doc.put', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"title": "Plan de pedidos", "doc_id": "16523123-6a42-4169-9d44-949451c2d8ae", "version": 1}', '2026-12-04 05:52:48.122438-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (40, '65f5d96a-6006-4835-a098-fa20968ae911', 'e312e888-4395-4c11-a734-2ec0bd3d0088', 'WRK-I1-4', 'usage.reported', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-session"}', '{"agent": "taller-workia", "input": 1200, "model": "claude-opus", "output": 340, "run_id": "8a2dad41-ed35-4f82-baeb-c0a18e444d8c"}', '2026-12-04 05:52:48.132393-06', NULL);


--
-- Data for Name: feedback_events; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: footprints; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: heartbeat_runs; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: idea_frames; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: install_state; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: key_counters; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.key_counters VALUES ('65f5d96a-6006-4835-a098-fa20968ae911', 'idea', 2);
INSERT INTO public.key_counters VALUES ('65f5d96a-6006-4835-a098-fa20968ae911', 'initiative', 2);
INSERT INTO public.key_counters VALUES ('65f5d96a-6006-4835-a098-fa20968ae911', '1f5777fe-bec4-487f-a399-eb78ed941616', 8);
INSERT INTO public.key_counters VALUES ('65f5d96a-6006-4835-a098-fa20968ae911', 'standalone', 2);


--
-- Data for Name: lessons; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: lesson_repeats; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: lesson_versions; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: machine_state; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.machine_state VALUES ('fixture.plania1', '{"written_by": "main"}', '2026-12-04 05:52:48.136851-06');


--
-- Data for Name: maquina_copias; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: owner_profile; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.owner_profile VALUES (1, 'Dueño', '2026-12-04 05:52:48.136168-06');


--
-- Data for Name: plan_readings; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: poll_state; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: project_logos; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: project_metrics; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: puestos; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.puestos VALUES ('product-owner', 'Product owner', '', 'factory', '{}', NULL, 'product-owner', '2026-12-04 05:52:47.600385-06', '2026-12-04 05:52:47.600385-06');
INSERT INTO public.puestos VALUES ('research', 'Research', '', 'factory', '{}', NULL, 'research', '2026-12-04 05:52:47.600385-06', '2026-12-04 05:52:47.600385-06');
INSERT INTO public.puestos VALUES ('artist', 'Artist', '', 'factory', '{}', NULL, 'artist', '2026-12-04 05:52:47.600385-06', '2026-12-04 05:52:47.600385-06');
INSERT INTO public.puestos VALUES ('taller', 'Builder', '', 'factory', '{}', NULL, 'taller', '2026-12-04 05:52:47.600385-06', '2026-12-04 05:52:47.600385-06');
INSERT INTO public.puestos VALUES ('qa', 'QA', '', 'factory', '{}', NULL, 'qa', '2026-12-04 05:52:47.600385-06', '2026-12-04 05:52:47.600385-06');
INSERT INTO public.puestos VALUES ('copy', 'Copy', '', 'factory', '{}', NULL, 'copy', '2026-12-04 05:52:47.600385-06', '2026-12-04 05:52:47.600385-06');
INSERT INTO public.puestos VALUES ('seguridad', 'Seguridad', '', 'factory', '{}', NULL, 'seguridad', '2026-12-04 05:52:47.600385-06', '2026-12-04 05:52:47.600385-06');
INSERT INTO public.puestos VALUES ('marketing', 'Marketing', '', 'factory', '{}', NULL, 'marketing', '2026-12-04 05:52:47.600385-06', '2026-12-04 05:52:47.600385-06');
INSERT INTO public.puestos VALUES ('data', 'Data', '', 'factory', '{}', NULL, 'data', '2026-12-04 05:52:47.600385-06', '2026-12-04 05:52:47.600385-06');


--
-- Data for Name: pull_requests; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: push_subscriptions; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: qa_lanes; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: quota_usage; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: releases; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: resources; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: routine_runs; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: run_knowledge; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: run_locks; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: runner_reservations; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: runner_settings; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.runner_settings VALUES (1, false, NULL, 1, 30, 70, 60000, 40, 45, '2026-12-04 05:52:47.46648-06', false, NULL, NULL, 6, 3, 1500, 10);


--
-- Data for Name: runner_workers; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: seat_proposals; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: sequence_reservations; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: sequences; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: skills; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: skill_trials; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: skill_versions; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: task_aliases; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: task_blockers; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.task_blockers VALUES ('9a69dad3-1be6-4c05-8283-62cf4bfd93c9', '67651eb3-6e71-45eb-8a44-19b3e8ba2f75');


--
-- Data for Name: task_comments; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.task_comments VALUES ('1492f8f6-d78a-4e4f-8421-9d6d55cf3801', '66c9c951-5b14-445a-a01f-54168c029a7b', 'Claude Code', 'Una nota para el equipo.', '2026-12-04 05:52:47.98303-06');


--
-- Data for Name: task_images; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: team_adoptions; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: team_templates; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: threads; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.threads VALUES ('38d5e91e-bcd1-4792-91bc-040059ec13f1', 'company', NULL, NULL, '2026-12-04 05:52:47.483283-06');
INSERT INTO public.threads VALUES ('e704faa4-43ed-4dcf-a4f8-ca73264da6b3', 'project', '65f5d96a-6006-4835-a098-fa20968ae911', NULL, '2026-12-04 05:52:48.040677-06');


--
-- Data for Name: thread_messages; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.thread_messages VALUES ('463a243e-7ba1-46cd-aada-1732694d420b', 'e704faa4-43ed-4dcf-a4f8-ca73264da6b3', '2026-12-04 05:52:48.041782-06', 'claude-code', 'sesion', 'WRK-I1-4 queda En revisión: Ticket in review.
Hice: pnpm test: 12 pass
Necesito: que lo revises (Aprobar y cerrar o Pedir cambios).', '[{"ref": "WRK-I1-4", "kind": "ticket", "title": "Ticket in review"}]', NULL, NULL, NULL);
INSERT INTO public.thread_messages VALUES ('d6d87ced-0027-4130-a183-8f8a75e51a25', 'e704faa4-43ed-4dcf-a4f8-ca73264da6b3', '2026-12-04 05:52:48.105674-06', 'claude-code', 'sesion', 'WRK-I1-5 queda En revisión: Merged ticket.
Hice: pnpm test: 9 pass
Necesito: que lo revises (Aprobar y cerrar o Pedir cambios).', '[{"ref": "WRK-I1-5", "kind": "ticket", "title": "Merged ticket"}]', NULL, NULL, NULL);


--
-- Data for Name: token_usage; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.token_usage VALUES ('eb94b209-5647-44d6-a26c-366a00ac92c2', '65f5d96a-6006-4835-a098-fa20968ae911', 'taller-workia', 'WRK-I1-4', '8a2dad41-ed35-4f82-baeb-c0a18e444d8c', 'claude-opus', 1200, 340, '2026-12-04 05:52:48.132-06', 50000, 800);


--
-- Data for Name: write_requests; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Name: domain_events_seq_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.domain_events_seq_seq', 5, true);


--
-- Name: events_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.events_id_seq', 40, true);


--
-- PostgreSQL database dump complete
--

