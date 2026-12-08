select
  coalesce(
    jsonb_agg(to_jsonb(r) - 'id' - 'created_at' - 'updated_at' order by r.rule_id),
    '[]'::jsonb
  ) as normalization_rules,
  count(*) as rule_count
from public.normalization_rules r;
