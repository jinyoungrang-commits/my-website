-- Resolve old name-only recipients once. Ambiguous notes stay visible to professors.
with backfilled as (
  select t.id, t.revision, jsonb_agg(
    case
      when f.item ? 'recipientId' then f.item
      when f.item ? 'targetName' then f.item || jsonb_build_object('recipientId', (
        select case when count(*) = 1 then min(m.item->>'id') end
        from jsonb_array_elements(coalesce(t.data->'members', '[]'::jsonb) ||
          coalesce(t.data->'formerMembers', '[]'::jsonb)) as m(item)
        where m.item->>'name' = f.item->>'targetName'
      ))
      when f.item ? 'activityTitle' then f.item || jsonb_build_object('recipientId', (
        select case when count(*) = 1 then min(a.item->>'authorId') end
        from jsonb_array_elements(coalesce(t.data->'activities', '[]'::jsonb)) as a(item)
        where a.item->>'title' = f.item->>'activityTitle'
      ))
      else f.item
    end order by f.position
  ) as feedback
  from public.dagachi_teams t
  cross join lateral jsonb_array_elements(coalesce(t.data->'feedback', '[]'::jsonb)) with ordinality as f(item, position)
  group by t.id
  having bool_or(not (f.item ? 'recipientId') and (f.item ? 'targetName' or f.item ? 'activityTitle'))
)
update public.dagachi_teams t
set data = jsonb_set(t.data, '{feedback}', backfilled.feedback), revision = t.revision + 1
from backfilled
where t.id = backfilled.id and t.revision = backfilled.revision;
