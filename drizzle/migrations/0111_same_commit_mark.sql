-- PLA-377: a step delivered twice at one commit, named short and then whole, recorded the empty range short..whole. Its
-- second delivery read no changed file, so a step that shows on a screen was stored as one that shows nothing and its
-- photos left the owner's final card. This gives those steps their mark back.
-- Only a step whose newest delivery is such an empty range, after a real one that ended at the same commit, whose newest
-- reading had no files and whose reading before it did reach a screen.
-- Data only. Safe to run twice. Written here, applied by the owner; never applied by an agent to a real database.

update tasks t
set se_ve = true, cambio = 'se_ve'
from (
  select distinct on (task_id) task_id, id, payload->>'from' as a, payload->>'to' as b
  from events where type = 'step.commits' order by task_id, id desc
) c
where c.task_id = t.id
  and t.cambio = 'no_se_ve'
  and (starts_with(c.a, c.b) or starts_with(c.b, c.a))
  and exists (
    select 1 from events e
    where e.task_id = t.id and e.type = 'step.commits' and e.id < c.id and e.payload->>'to' = c.a
      and e.payload->>'from' is distinct from c.a
  )
  and (
    select r.payload->>'real' = 'no_se_ve' and r.payload->'files' = '[]'::jsonb
    from events r where r.task_id = t.id and r.type = 'step.reach' order by r.id desc limit 1
  )
  and (
    select r.payload->>'real' = 'se_ve'
    from events r where r.task_id = t.id and r.type = 'step.reach' order by r.id desc offset 1 limit 1
  );
