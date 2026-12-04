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

INSERT INTO public.projects VALUES ('74b41c4b-4424-47ca-b229-3ed5ebd4ba81', 'micasa', 'MiCasa', '', '', '2026-12-04 00:48:33.89207-06', '2026-12-04 00:48:33.89207-06', 1, 1, 'MIC', '', 0, NULL, false, '{}', true, NULL);
INSERT INTO public.projects VALUES ('361d3fc8-a5f9-493d-9935-10e31f229d62', 'filmia', 'Filmia', '', '', '2026-12-04 00:48:33.89207-06', '2026-12-04 00:48:33.89207-06', 1, 1, 'FIL', '', 0, NULL, false, '{}', true, NULL);
INSERT INTO public.projects VALUES ('b11c1330-abfb-41c8-86d8-a015c63aa884', 'zigzag', 'Zigzag', '', '', '2026-12-04 00:48:33.89207-06', '2026-12-04 00:48:33.89207-06', 1, 1, 'ZIG', '', 0, NULL, false, '{}', true, NULL);
INSERT INTO public.projects VALUES ('fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'workia', 'Workia', 'Workia: the fixture''s product.', 'Spanish on screen.', '2026-12-04 00:48:33.89207-06', '2026-12-04 00:48:33.939636-06', 2, 2, 'WRK', '', 0, NULL, false, '{"github": {"repo": "example/workia"}, "branch_pattern": "^plania/[a-z0-9-]+$"}', true, NULL);


--
-- Data for Name: agents; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.agents VALUES ('87a1ba13-c618-4829-82d4-6641a3fa42e2', 'taller-workia', 'Taller Workia', 'taller', '', NULL, '{}', 'bot', NULL, NULL, NULL, 'idle', '', '2026-12-04 00:48:34.321195-06', '2026-12-04 00:48:34.321195-06', 'claude_code', '{}', NULL, NULL, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'taller', '{}', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);


--
-- Data for Name: agent_connections; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: agent_references; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: agent_runs; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.agent_runs VALUES ('a1c09df3-1e75-4004-9081-8dd29d12d202', '87a1ba13-c618-4829-82d4-6641a3fa42e2', 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'WRK-I1-4', 'taller', 'ok', 'Delivered the list.', 4242, NULL, false, NULL, NULL, NULL, NULL, '2026-12-04 00:48:34.321999-06', '2026-12-04 00:48:34.323265-06', '2026-12-04 00:48:34.323709-06', 0, 1200, 340, 0, 0, 0, 0, true, NULL, NULL, NULL, NULL, NULL, 'task:WRK-I1-4', 'owner', 'work', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, '{}', '{}', NULL, NULL, NULL);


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

INSERT INTO public.tasks VALUES ('f096b93b-b150-4a40-afcd-e191e1443567', 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', NULL, 'idea', 'WRK-IDEA1', 'Una idea del dueño', '', 'Open', NULL, NULL, NULL, NULL, NULL, NULL, '2026-12-04 00:48:33.945778-06', '2026-12-04 00:48:33.945778-06', NULL, 1, NULL, NULL, NULL, NULL, NULL, '', '', NULL, 'Que el cliente vea su pedido.', NULL, NULL, NULL, '{}', NULL, NULL, NULL, NULL, NULL, '', NULL, NULL, NULL, 'idea', NULL, NULL, NULL, 0, '[]', NULL, NULL, '[]', NULL, NULL);
INSERT INTO public.tasks VALUES ('fb87cf5b-f460-48c3-a72c-414252b630c0', 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', NULL, 'initiative', 'WRK-I1', 'Pedidos visibles', '', 'Planning', NULL, NULL, 'main', 'plania/pedidos', NULL, NULL, '2026-12-04 00:48:33.957738-06', '2026-12-04 00:48:33.957738-06', NULL, 1, NULL, NULL, NULL, NULL, NULL, '', '', NULL, 'The order page.', NULL, NULL, NULL, '{}', NULL, NULL, NULL, NULL, NULL, '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, '[]', NULL, NULL, '[]', NULL, NULL);
INSERT INTO public.tasks VALUES ('f98a524e-c39c-4c4a-9aac-06c3ab6b2340', 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'fb87cf5b-f460-48c3-a72c-414252b630c0', 'ticket', 'WRK-I1-1', 'Backlog ticket', '', 'Backlog', 'P2', 'chartered', NULL, NULL, NULL, NULL, '2026-12-04 00:48:33.965722-06', '2026-12-04 00:48:33.965722-06', NULL, 1, NULL, NULL, NULL, NULL, NULL, '', '', 'code', 'Do Backlog ticket.', NULL, NULL, NULL, '{}', NULL, NULL, NULL, NULL, NULL, '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, '[]', NULL, NULL, '[]', NULL, NULL);
INSERT INTO public.tasks VALUES ('3c538a11-1966-4af7-a867-00248a99a774', 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'fb87cf5b-f460-48c3-a72c-414252b630c0', 'ticket', 'WRK-I1-2', 'Ready ticket', '', 'Ready', 'P2', 'chartered', NULL, NULL, NULL, NULL, '2026-12-04 00:48:33.975308-06', '2026-12-04 00:48:33.990767-06', NULL, 2, NULL, NULL, NULL, NULL, NULL, '', '', 'code', 'Do Ready ticket.', 1, '2026-12-04 00:48:33.990767-06', NULL, '{}', NULL, NULL, NULL, NULL, NULL, '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, '[]', NULL, NULL, '[]', NULL, NULL);
INSERT INTO public.tasks VALUES ('7ee4edc2-fb09-4e6f-97b3-ef2c7667aa85', 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'fb87cf5b-f460-48c3-a72c-414252b630c0', 'ticket', 'WRK-I1-7', 'Blocked ticket', '', 'Backlog', 'P2', 'chartered', NULL, NULL, NULL, NULL, '2026-12-04 00:48:34.035022-06', '2026-12-04 00:48:34.035022-06', NULL, 1, NULL, NULL, NULL, NULL, NULL, '', '', 'code', 'Do Blocked ticket.', 6, NULL, NULL, '{}', NULL, NULL, NULL, NULL, NULL, '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, '[]', NULL, NULL, '[]', NULL, NULL);
INSERT INTO public.tasks VALUES ('09bda107-48e5-457d-bf27-04cc912577e8', 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', NULL, 'ticket', 'WRK-01', 'Standalone research', '', 'Backlog', 'P2', 'chartered', NULL, NULL, NULL, NULL, '2026-12-04 00:48:34.045635-06', '2026-12-04 00:48:34.045635-06', NULL, 1, NULL, NULL, NULL, NULL, NULL, '', '', 'research', 'Look around.', NULL, NULL, NULL, '{}', NULL, NULL, NULL, NULL, NULL, '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, '[]', NULL, NULL, '[]', NULL, NULL);
INSERT INTO public.tasks VALUES ('20361c24-9ba7-4522-85c3-abd578a6f2cc', 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'fb87cf5b-f460-48c3-a72c-414252b630c0', 'ticket', 'WRK-I1-3', 'Ticket in progress', '', 'In progress', 'P2', 'chartered', NULL, NULL, NULL, NULL, '2026-12-04 00:48:34.000608-06', '2026-12-04 00:48:34.147969-06', NULL, 3, '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-session"}', '2026-12-04 00:48:34.113189-06', '2026-12-04 04:48:34.113189-06', '2026-12-04 00:48:34.113189-06', '{"branch": "plania/pedidos", "machine": "mac", "worktree_path": "/Users/owner/wt/pedidos"}', '', '', 'code', 'Do Ticket in progress.', 2, '2026-12-04 00:48:34.113189-06', NULL, '{}', NULL, NULL, NULL, NULL, NULL, '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, '[]', NULL, NULL, '[]', NULL, NULL);
INSERT INTO public.tasks VALUES ('c65981c8-31c4-48db-9a12-966d6385f13a', 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'fb87cf5b-f460-48c3-a72c-414252b630c0', 'ticket', 'WRK-I1-4', 'Ticket in review', '', 'In review', 'P2', 'chartered', NULL, 'plania/pedidos', NULL, NULL, '2026-12-04 00:48:34.008595-06', '2026-12-04 00:48:34.214654-06', NULL, 4, NULL, NULL, NULL, '2026-12-04 00:48:34.163291-06', '{"branch": "plania/pedidos", "machine": "mac", "worktree_path": "/Users/owner/wt/pedidos-2"}', '', '', 'code', 'Do Ticket in review.', 3, '2026-12-04 00:48:34.214654-06', NULL, '{}', NULL, NULL, NULL, NULL, NULL, '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, '[]', NULL, NULL, '[]', NULL, NULL);
INSERT INTO public.tasks VALUES ('3ff6dab7-4a99-483c-9d3f-78bf113b1691', 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'fb87cf5b-f460-48c3-a72c-414252b630c0', 'ticket', 'WRK-I1-5', 'Merged ticket', '', 'Merged', 'P2', 'chartered', NULL, 'plania/pedidos', NULL, NULL, '2026-12-04 00:48:34.014164-06', '2026-12-04 00:48:34.305099-06', NULL, 5, NULL, NULL, NULL, '2026-12-04 00:48:34.242761-06', '{"branch": "plania/pedidos", "machine": "mac", "worktree_path": "/Users/owner/wt/pedidos-3"}', '', '', 'code', 'Do Merged ticket.', 4, '2026-12-04 00:48:34.305099-06', NULL, '{}', NULL, NULL, NULL, NULL, NULL, '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, '[]', NULL, NULL, '[]', NULL, NULL);
INSERT INTO public.tasks VALUES ('b30c1990-54ea-4b6c-b440-6b7f848c460c', 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'fb87cf5b-f460-48c3-a72c-414252b630c0', 'ticket', 'WRK-I1-6', 'Ticket waiting on the owner', '', 'Needs owner', 'P2', 'chartered', NULL, NULL, NULL, NULL, '2026-12-04 00:48:34.024043-06', '2026-12-04 00:48:34.309447-06', NULL, 3, NULL, NULL, NULL, NULL, NULL, '', '', 'code', 'Do Ticket waiting on the owner.', 5, '2026-12-04 00:48:34.309447-06', NULL, '{}', NULL, NULL, NULL, NULL, NULL, '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, '[]', NULL, NULL, '[]', NULL, NULL);


--
-- Data for Name: blockers; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: branches; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.branches VALUES ('fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'plania/pedidos', 'fb87cf5b-f460-48c3-a72c-414252b630c0', false, NULL, NULL, NULL, NULL, NULL, NULL, '2026-12-04 00:48:33.957738-06', '2026-12-04 00:48:33.957738-06');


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

INSERT INTO public.results VALUES ('fc18e458-6ece-446e-bf0d-8b3b5b3223e1', 'c65981c8-31c4-48db-9a12-966d6385f13a', 'test', 'pass', 'pnpm test: 12 pass', NULL, '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}', '2026-12-04 00:48:34.214654-06', 'abcdef1', 'plania/pedidos', NULL, NULL, NULL, '{"fail": 0, "pass": 12}', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.results VALUES ('0d9821b7-c5e0-43dd-b176-f749aea9bc25', '3ff6dab7-4a99-483c-9d3f-78bf113b1691', 'test', 'pass', 'pnpm test: 9 pass', NULL, '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}', '2026-12-04 00:48:34.284373-06', 'abcdef0', 'plania/pedidos', NULL, NULL, NULL, NULL, NULL, '{}', NULL, NULL, NULL);


--
-- Data for Name: checks; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.checks VALUES ('7424941b-71f9-48b7-98f6-cffb9a8fac27', 'f98a524e-c39c-4c4a-9aac-06c3ab6b2340', 1, 0, 'It works', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('dfbd5ee6-3b60-494b-ad32-466b3d5d2f10', 'f98a524e-c39c-4c4a-9aac-06c3ab6b2340', 2, 1, 'It is tested', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('6345ff4c-e251-4cb7-8342-b5f02870ee46', '3c538a11-1966-4af7-a867-00248a99a774', 1, 0, 'It works', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('9f683d0c-c8b3-4b8e-9364-bc0ee76f0852', '3c538a11-1966-4af7-a867-00248a99a774', 2, 1, 'It is tested', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('9d870629-1878-415c-a5d3-d3e247e6b476', '20361c24-9ba7-4522-85c3-abd578a6f2cc', 1, 0, 'It works', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('099d85be-878c-4bc5-aea5-4b85f8d999fb', '20361c24-9ba7-4522-85c3-abd578a6f2cc', 2, 1, 'It is tested', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('17e2ad24-b124-441f-9dfb-677fe65dde80', 'b30c1990-54ea-4b6c-b440-6b7f848c460c', 1, 0, 'It works', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('b7cbd890-35f3-4684-a30c-edb48f6151e3', 'b30c1990-54ea-4b6c-b440-6b7f848c460c', 2, 1, 'It is tested', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('9df9f555-f653-4d50-bc15-739ec8d43157', '7ee4edc2-fb09-4e6f-97b3-ef2c7667aa85', 1, 0, 'It works', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('27ed4f26-1763-4fea-9cce-1a53934e735b', '7ee4edc2-fb09-4e6f-97b3-ef2c7667aa85', 2, 1, 'It is tested', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('db1553ef-ff8d-4ee2-a34f-61d3de88f38d', '09bda107-48e5-457d-bf27-04cc912577e8', 1, 0, 'A doc', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('f36a945a-59a7-44c9-8138-7f1e1e04254f', 'c65981c8-31c4-48db-9a12-966d6385f13a', 1, 0, 'It works', true, '2026-12-04 00:48:34.214654-06', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}', 'fc18e458-6ece-446e-bf0d-8b3b5b3223e1', NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('e14a9041-d00f-484c-b7e9-43834b8ff441', 'c65981c8-31c4-48db-9a12-966d6385f13a', 2, 1, 'It is tested', true, '2026-12-04 00:48:34.214654-06', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}', 'fc18e458-6ece-446e-bf0d-8b3b5b3223e1', NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('8c438ee5-37af-46fc-ae34-d31e0e8bfeea', '3ff6dab7-4a99-483c-9d3f-78bf113b1691', 1, 0, 'It works', true, '2026-12-04 00:48:34.284373-06', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}', '0d9821b7-c5e0-43dd-b176-f749aea9bc25', NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.checks VALUES ('6faf6bf6-06b4-4b82-8e60-aceb38c8ec24', '3ff6dab7-4a99-483c-9d3f-78bf113b1691', 2, 1, 'It is tested', true, '2026-12-04 00:48:34.284373-06', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}', '0d9821b7-c5e0-43dd-b176-f749aea9bc25', NULL, NULL, NULL, NULL, NULL);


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

INSERT INTO public.docs VALUES ('96276dbc-f1a8-40fa-ae68-1170d0e32c22', 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'fb87cf5b-f460-48c3-a72c-414252b630c0', 'Plan de pedidos', '# Plan

- Lista
- Detalle
', 1, '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '2026-12-04 00:48:34.318333-06', '2026-12-04 00:48:34.318333-06');


--
-- Data for Name: decisions; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.decisions VALUES ('1bff1b28-94ae-48c3-b2f6-a065adbeb606', 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'Orders are read from the shop''s API, never scraped.', NULL, '2026-12-04 00:48:34.315055-06', 'fb87cf5b-f460-48c3-a72c-414252b630c0', true, '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{}', NULL, NULL, NULL, NULL, NULL);


--
-- Data for Name: decision_supersessions; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: questions; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.questions VALUES ('5d4fe14a-5bb6-4456-baa1-2548fdd29e32', 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'b30c1990-54ea-4b6c-b440-6b7f848c460c', '¿Mostramos el total con impuestos?', '{Sí,No}', 'Ready', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '2026-12-04 00:48:34.309447-06', NULL, NULL, NULL, NULL, '{}', NULL, false);


--
-- Data for Name: delegated_answers; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: digest_reads; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: env_commits; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: env_states; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: events; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (1, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', NULL, NULL, 'project.updated', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-session"}', '{"changes": {"body": ["", "Workia: the fixture''s product."], "rules": ["", "Spanish on screen."], "settings": [{}, {"github": {"repo": "example/workia"}, "branch_pattern": "^plania/[a-z0-9-]+$"}]}}', '2026-12-04 00:48:33.939636-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (2, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'f096b93b-b150-4a40-afcd-e191e1443567', 'WRK-IDEA1', 'task.created', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"kind": "idea", "status": "Open", "parent_key": null, "key_assigned": true}', '2026-12-04 00:48:33.945778-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (3, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'fb87cf5b-f460-48c3-a72c-414252b630c0', 'WRK-I1', 'branch.registered', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"branch": "plania/pedidos"}', '2026-12-04 00:48:33.957738-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (4, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'fb87cf5b-f460-48c3-a72c-414252b630c0', 'WRK-I1', 'task.created', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"kind": "initiative", "status": "Planning", "parent_key": null, "key_assigned": true}', '2026-12-04 00:48:33.957738-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (5, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'f98a524e-c39c-4c4a-9aac-06c3ab6b2340', 'WRK-I1-1', 'task.created', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"kind": "ticket", "status": "Backlog", "parent_key": "WRK-I1", "key_assigned": true}', '2026-12-04 00:48:33.965722-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (6, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', '3c538a11-1966-4af7-a867-00248a99a774', 'WRK-I1-2', 'task.created', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"kind": "ticket", "status": "Backlog", "parent_key": "WRK-I1", "key_assigned": true}', '2026-12-04 00:48:33.975308-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (7, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', '3c538a11-1966-4af7-a867-00248a99a774', 'WRK-I1-2', 'task.status', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"to": "Ready", "from": "Backlog"}', '2026-12-04 00:48:33.990767-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (8, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', '20361c24-9ba7-4522-85c3-abd578a6f2cc', 'WRK-I1-3', 'task.created', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"kind": "ticket", "status": "Backlog", "parent_key": "WRK-I1", "key_assigned": true}', '2026-12-04 00:48:34.000608-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (9, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'c65981c8-31c4-48db-9a12-966d6385f13a', 'WRK-I1-4', 'task.created', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"kind": "ticket", "status": "Backlog", "parent_key": "WRK-I1", "key_assigned": true}', '2026-12-04 00:48:34.008595-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (10, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', '3ff6dab7-4a99-483c-9d3f-78bf113b1691', 'WRK-I1-5', 'task.created', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"kind": "ticket", "status": "Backlog", "parent_key": "WRK-I1", "key_assigned": true}', '2026-12-04 00:48:34.014164-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (11, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'b30c1990-54ea-4b6c-b440-6b7f848c460c', 'WRK-I1-6', 'task.created', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"kind": "ticket", "status": "Backlog", "parent_key": "WRK-I1", "key_assigned": true}', '2026-12-04 00:48:34.024043-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (12, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', '7ee4edc2-fb09-4e6f-97b3-ef2c7667aa85', 'WRK-I1-7', 'task.created', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"kind": "ticket", "status": "Backlog", "parent_key": "WRK-I1", "key_assigned": true}', '2026-12-04 00:48:34.035022-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (13, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', '09bda107-48e5-457d-bf27-04cc912577e8', 'WRK-01', 'task.created', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"kind": "ticket", "status": "Backlog", "parent_key": null, "key_assigned": true}', '2026-12-04 00:48:34.045635-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (14, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', '20361c24-9ba7-4522-85c3-abd578a6f2cc', 'WRK-I1-3', 'task.status', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"to": "Ready", "from": "Backlog"}', '2026-12-04 00:48:34.058806-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (15, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'c65981c8-31c4-48db-9a12-966d6385f13a', 'WRK-I1-4', 'task.status', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"to": "Ready", "from": "Backlog"}', '2026-12-04 00:48:34.071431-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (16, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', '3ff6dab7-4a99-483c-9d3f-78bf113b1691', 'WRK-I1-5', 'task.status', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"to": "Ready", "from": "Backlog"}', '2026-12-04 00:48:34.08471-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (17, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'b30c1990-54ea-4b6c-b440-6b7f848c460c', 'WRK-I1-6', 'task.status', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"to": "Ready", "from": "Backlog"}', '2026-12-04 00:48:34.100833-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (18, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', '20361c24-9ba7-4522-85c3-abd578a6f2cc', 'WRK-I1-3', 'claim.acquired', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-session"}', '{"from": "Ready", "workspace": {"branch": "plania/pedidos", "machine": "mac", "worktree_path": "/Users/owner/wt/pedidos"}, "lease_until": "2026-12-04T10:48:34.113Z", "ttl_minutes": 240}', '2026-12-04 00:48:34.113189-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (19, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', '20361c24-9ba7-4522-85c3-abd578a6f2cc', 'WRK-I1-3', 'note', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-session"}', '{"text": "Half done: the list renders, the detail does not yet (ñ, «comillas»)."}', '2026-12-04 00:48:34.147969-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (20, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', '20361c24-9ba7-4522-85c3-abd578a6f2cc', 'WRK-I1-3', 'task.commented', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-session"}', '{"comment_id": "a1cadc14-ab7d-4752-90bf-14530faac794", "author_agent": "Claude Code"}', '2026-12-04 00:48:34.155085-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (21, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'c65981c8-31c4-48db-9a12-966d6385f13a', 'WRK-I1-4', 'claim.acquired', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}', '{"from": "Ready", "workspace": {"branch": "plania/pedidos", "machine": "mac", "worktree_path": "/Users/owner/wt/pedidos-2"}, "lease_until": "2026-12-04T07:18:34.163Z", "ttl_minutes": 30}', '2026-12-04 00:48:34.163291-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (22, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'c65981c8-31c4-48db-9a12-966d6385f13a', 'WRK-I1-4', 'result.added', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}', '{"url": null, "cite": "pnpm test: 12 pass", "kind": "test", "branch": "plania/pedidos", "checks": [1, 2], "commit": "abcdef1", "verdict": "pass", "result_id": "fc18e458-6ece-446e-bf0d-8b3b5b3223e1"}', '2026-12-04 00:48:34.214654-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (23, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'c65981c8-31c4-48db-9a12-966d6385f13a', 'WRK-I1-4', 'task.status', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}', '{"to": "In review", "from": "In progress"}', '2026-12-04 00:48:34.214654-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (24, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'c65981c8-31c4-48db-9a12-966d6385f13a', 'WRK-I1-4', 'claim.released', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}', '{"owner": {"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}, "reason": "status"}', '2026-12-04 00:48:34.214654-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (25, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'c65981c8-31c4-48db-9a12-966d6385f13a', 'WRK-I1-4', 'task.updated', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}', '{"changes": {"branch": [null, "plania/pedidos"]}}', '2026-12-04 00:48:34.214654-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (26, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'c65981c8-31c4-48db-9a12-966d6385f13a', 'WRK-I1-4', 'task.no_pr', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}', '{"to": "In review", "reason": "fixture"}', '2026-12-04 00:48:34.214654-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (27, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', NULL, NULL, 'thread.message', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-review"}', '{"author": "claude-code", "project": "workia", "thread_id": "c54bcff9-ffd6-4d2f-863a-fedc8c18563f", "message_id": "3aea7665-9dec-4a36-b22b-4f1c7a1e74d9", "author_role": "sesion", "thread_kind": "project"}', '2026-12-04 00:48:34.23813-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (28, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', '3ff6dab7-4a99-483c-9d3f-78bf113b1691', 'WRK-I1-5', 'claim.acquired', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}', '{"from": "Ready", "workspace": {"branch": "plania/pedidos", "machine": "mac", "worktree_path": "/Users/owner/wt/pedidos-3"}, "lease_until": "2026-12-04T07:18:34.242Z", "ttl_minutes": 30}', '2026-12-04 00:48:34.242761-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (29, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', '3ff6dab7-4a99-483c-9d3f-78bf113b1691', 'WRK-I1-5', 'result.added', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}', '{"url": null, "cite": "pnpm test: 9 pass", "kind": "test", "branch": "plania/pedidos", "checks": [1, 2], "commit": "abcdef0", "verdict": "pass", "result_id": "0d9821b7-c5e0-43dd-b176-f749aea9bc25"}', '2026-12-04 00:48:34.284373-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (30, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', '3ff6dab7-4a99-483c-9d3f-78bf113b1691', 'WRK-I1-5', 'task.status', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}', '{"to": "In review", "from": "In progress"}', '2026-12-04 00:48:34.284373-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (31, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', '3ff6dab7-4a99-483c-9d3f-78bf113b1691', 'WRK-I1-5', 'claim.released', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}', '{"owner": {"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}, "reason": "status"}', '2026-12-04 00:48:34.284373-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (32, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', '3ff6dab7-4a99-483c-9d3f-78bf113b1691', 'WRK-I1-5', 'task.updated', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}', '{"changes": {"branch": [null, "plania/pedidos"]}}', '2026-12-04 00:48:34.284373-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (33, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', '3ff6dab7-4a99-483c-9d3f-78bf113b1691', 'WRK-I1-5', 'task.no_pr', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}', '{"to": "In review", "reason": "fixture"}', '2026-12-04 00:48:34.284373-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (34, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', NULL, NULL, 'thread.message', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-merged"}', '{"author": "claude-code", "project": "workia", "thread_id": "c54bcff9-ffd6-4d2f-863a-fedc8c18563f", "message_id": "e81a5b10-0179-466b-8eef-a3a18632065e", "author_role": "sesion", "thread_kind": "project"}', '2026-12-04 00:48:34.302055-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (35, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', '3ff6dab7-4a99-483c-9d3f-78bf113b1691', 'WRK-I1-5', 'task.status', '{"agent": "plania", "session_id": "system"}', '{"to": "Merged", "from": "In review", "reason": "pr merged"}', '2026-12-04 00:48:34.305995-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (36, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'b30c1990-54ea-4b6c-b440-6b7f848c460c', 'WRK-I1-6', 'task.status', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"to": "Needs owner", "from": "Ready"}', '2026-12-04 00:48:34.309447-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (37, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'b30c1990-54ea-4b6c-b440-6b7f848c460c', 'WRK-I1-6', 'question.asked', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"blocks": [], "options": ["Sí", "No"], "urgency": null, "question": "¿Mostramos el total con impuestos?", "human_only": false, "question_id": "5d4fe14a-5bb6-4456-baa1-2548fdd29e32"}', '2026-12-04 00:48:34.309447-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (38, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'fb87cf5b-f460-48c3-a72c-414252b630c0', 'WRK-I1', 'decision.added', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"tags": [], "text": "Orders are read from the shop''s API, never scraped.", "pinned": true, "decision_id": "1bff1b28-94ae-48c3-b2f6-a065adbeb606"}', '2026-12-04 00:48:34.315055-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (39, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'fb87cf5b-f460-48c3-a72c-414252b630c0', 'WRK-I1', 'doc.put', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-po"}', '{"title": "Plan de pedidos", "doc_id": "96276dbc-f1a8-40fa-ae68-1170d0e32c22", "version": 1}', '2026-12-04 00:48:34.318333-06', NULL);
INSERT INTO public.events OVERRIDING SYSTEM VALUE VALUES (40, 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'c65981c8-31c4-48db-9a12-966d6385f13a', 'WRK-I1-4', 'usage.reported', '{"agent": "Claude Code", "model": "fixture", "machine": "mac", "session_id": "p1-session"}', '{"agent": "taller-workia", "input": 1200, "model": "claude-opus", "output": 340, "run_id": "a1c09df3-1e75-4004-9081-8dd29d12d202"}', '2026-12-04 00:48:34.325611-06', NULL);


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

INSERT INTO public.key_counters VALUES ('fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'idea', 2);
INSERT INTO public.key_counters VALUES ('fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'initiative', 2);
INSERT INTO public.key_counters VALUES ('fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'fb87cf5b-f460-48c3-a72c-414252b630c0', 8);
INSERT INTO public.key_counters VALUES ('fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'standalone', 2);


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

INSERT INTO public.machine_state VALUES ('fixture.plania1', '{"written_by": "main"}', '2026-12-04 00:48:34.32836-06');


--
-- Data for Name: maquina_copias; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: owner_profile; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.owner_profile VALUES (1, 'Dueño', '2026-12-04 00:48:34.327986-06');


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

INSERT INTO public.puestos VALUES ('product-owner', 'Product owner', '', 'factory', '{}', NULL, 'product-owner', '2026-12-04 00:48:33.867998-06', '2026-12-04 00:48:33.867998-06');
INSERT INTO public.puestos VALUES ('research', 'Research', '', 'factory', '{}', NULL, 'research', '2026-12-04 00:48:33.867998-06', '2026-12-04 00:48:33.867998-06');
INSERT INTO public.puestos VALUES ('artist', 'Artist', '', 'factory', '{}', NULL, 'artist', '2026-12-04 00:48:33.867998-06', '2026-12-04 00:48:33.867998-06');
INSERT INTO public.puestos VALUES ('taller', 'Builder', '', 'factory', '{}', NULL, 'taller', '2026-12-04 00:48:33.867998-06', '2026-12-04 00:48:33.867998-06');
INSERT INTO public.puestos VALUES ('qa', 'QA', '', 'factory', '{}', NULL, 'qa', '2026-12-04 00:48:33.867998-06', '2026-12-04 00:48:33.867998-06');
INSERT INTO public.puestos VALUES ('copy', 'Copy', '', 'factory', '{}', NULL, 'copy', '2026-12-04 00:48:33.867998-06', '2026-12-04 00:48:33.867998-06');
INSERT INTO public.puestos VALUES ('seguridad', 'Seguridad', '', 'factory', '{}', NULL, 'seguridad', '2026-12-04 00:48:33.867998-06', '2026-12-04 00:48:33.867998-06');
INSERT INTO public.puestos VALUES ('marketing', 'Marketing', '', 'factory', '{}', NULL, 'marketing', '2026-12-04 00:48:33.867998-06', '2026-12-04 00:48:33.867998-06');
INSERT INTO public.puestos VALUES ('data', 'Data', '', 'factory', '{}', NULL, 'data', '2026-12-04 00:48:33.867998-06', '2026-12-04 00:48:33.867998-06');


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

INSERT INTO public.runner_settings VALUES (1, false, NULL, 1, 30, 70, 60000, 40, 45, '2026-12-04 00:48:33.705518-06', false, NULL, NULL, 6, 3, 1500, 10);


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

INSERT INTO public.task_blockers VALUES ('7ee4edc2-fb09-4e6f-97b3-ef2c7667aa85', '3c538a11-1966-4af7-a867-00248a99a774');


--
-- Data for Name: task_comments; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.task_comments VALUES ('a1cadc14-ab7d-4752-90bf-14530faac794', '20361c24-9ba7-4522-85c3-abd578a6f2cc', 'Claude Code', 'Una nota para el equipo.', '2026-12-04 00:48:34.155085-06');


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

INSERT INTO public.threads VALUES ('26110c1d-227e-4283-aeaa-6023725da573', 'company', NULL, NULL, '2026-12-04 00:48:33.72861-06');
INSERT INTO public.threads VALUES ('c54bcff9-ffd6-4d2f-863a-fedc8c18563f', 'project', 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', NULL, '2026-12-04 00:48:34.236707-06');


--
-- Data for Name: thread_messages; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.thread_messages VALUES ('3aea7665-9dec-4a36-b22b-4f1c7a1e74d9', 'c54bcff9-ffd6-4d2f-863a-fedc8c18563f', '2026-12-04 00:48:34.23813-06', 'claude-code', 'sesion', 'WRK-I1-4 queda En revisión: Ticket in review.
Hice: pnpm test: 12 pass
Necesito: que lo revises (Aprobar y cerrar o Pedir cambios).', '[{"ref": "WRK-I1-4", "kind": "ticket", "title": "Ticket in review"}]', NULL, NULL, NULL);
INSERT INTO public.thread_messages VALUES ('e81a5b10-0179-466b-8eef-a3a18632065e', 'c54bcff9-ffd6-4d2f-863a-fedc8c18563f', '2026-12-04 00:48:34.302055-06', 'claude-code', 'sesion', 'WRK-I1-5 queda En revisión: Merged ticket.
Hice: pnpm test: 9 pass
Necesito: que lo revises (Aprobar y cerrar o Pedir cambios).', '[{"ref": "WRK-I1-5", "kind": "ticket", "title": "Merged ticket"}]', NULL, NULL, NULL);


--
-- Data for Name: token_usage; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.token_usage VALUES ('2fb4af69-2d36-4603-a7b3-3b02659c475b', 'fa3ea49d-5da7-4535-b6b7-a261ec9d4c8e', 'taller-workia', 'WRK-I1-4', 'a1c09df3-1e75-4004-9081-8dd29d12d202', 'claude-opus', 1200, 340, '2026-12-04 00:48:34.325-06', 50000, 800);


--
-- Data for Name: write_requests; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Name: events_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.events_id_seq', 40, true);


--
-- PostgreSQL database dump complete
--

