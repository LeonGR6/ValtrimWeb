-- n8n node "Load Normalization Rules". $1 = PO number of the item being reconciled.
-- Returns the normalization rules and the employee review decisions the engine needs:
-- the latest decision per row of this PO, DIFFERENT_PRODUCT decisions from any PO, and
-- approved permanent "same product" decisions.
with latest_reviews as (
  select distinct on (po_number, review_key)
    po_number, review_key, decision, rule_proposal_status, note,
    pdf_line, qb_line, pdf_description, qb_description, vendor_key,
    created_by_email, created_at
  from public.reconciliation_reviews
  order by po_number, review_key, created_at desc, id desc
)
select
  (
    select coalesce(
      jsonb_agg(to_jsonb(r) - 'id' - 'created_at' - 'updated_at' order by r.rule_id),
      '[]'::jsonb
    )
    from public.normalization_rules r
  ) as normalization_rules,
  (select count(*) from public.normalization_rules) as rule_count,
  (
    select coalesce(jsonb_agg(to_jsonb(d) order by d.created_at), '[]'::jsonb)
    from latest_reviews d
    where d.po_number = $1
       or d.decision = 'DIFFERENT_PRODUCT'
       or (d.decision = 'SAME_PRODUCT_PERMANENT' and d.rule_proposal_status = 'APPROVED')
  ) as review_decisions;
