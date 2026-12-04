-- PLA-I83-5 (Plania 2): the loop in shadow reads a few event types across every project once per pass
-- (project.runs_resumed, pedido.construir, the owner's company thread.message since a moment). Without an index each
-- of those reads scans the whole events table: at twice the live row counts a pass took p50 194 ms, p95 259 ms
-- (scripts/loop-measure.ts). This index serves them by type and time.
-- A plain create index locks writes to events while it builds: a few seconds at most for one owner's plan.
-- Safe to run twice. Never applied by an agent to a real database.
create index if not exists events_type_created_at_idx on events (type, created_at);
