-- Phase 3a (requirements part 2, sections 24-25).
-- 1) reconciliation_inputs: the extracted vendor PDF data and QuickBooks data each reconciliation
--    used, so a PO can be reprocessed with the latest rules without running OCR again.
-- 2) reconciliation_reviews: the employee decision on each discrepancy row (append-only audit).

create table if not exists public.reconciliation_inputs (
  id bigint generated always as identity primary key,
  po_number text not null,
  pdf_file_id bigint references public.purchase_order_files (id) on delete set null,
  pdf_data jsonb not null,
  qb_data jsonb not null,
  normalization_rule_source text,
  reconciled_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists reconciliation_inputs_po_idx
  on public.reconciliation_inputs (po_number, reconciled_at desc);

comment on table public.reconciliation_inputs is
  'Vendor PDF extraction (pdfData) and QuickBooks PO (qbData) used by each reconciliation run; written by n8n.';

create table if not exists public.reconciliation_reviews (
  id bigint generated always as identity primary key,
  po_number text not null,
  review_key text not null,
  decision text not null check (decision in (
    'SAME_PRODUCT_PERMANENT',
    'SAME_PRODUCT_THIS_PO',
    'DIFFERENT_PRODUCT',
    'MISSING_INFORMATION',
    'PURCHASING_ERROR'
  )),
  -- A permanent decision is only a proposal until an authorized employee approves it (Phase 3b).
  rule_proposal_status text check (rule_proposal_status in ('PROPOSED', 'APPROVED', 'REJECTED')),
  note text,
  pdf_line text,
  qb_line text,
  pdf_description text,
  qb_description text,
  supplier text,
  vendor_key text,
  issue_type text,
  discrepancy_classes text[] not null default '{}',
  comparison_reconciled_at timestamptz,
  created_by uuid not null default auth.uid(),
  created_by_email text default (auth.jwt() ->> 'email'),
  created_at timestamptz not null default now(),
  constraint reconciliation_reviews_proposal_check check (
    (decision = 'SAME_PRODUCT_PERMANENT') = (rule_proposal_status is not null)
  )
);

create index if not exists reconciliation_reviews_po_idx
  on public.reconciliation_reviews (po_number, review_key, created_at desc);

comment on table public.reconciliation_reviews is
  'Employee decisions on reconciliation discrepancies (requirements part 2, section 24). Append-only: the latest row per (po_number, review_key) is the current decision.';

alter table public.reconciliation_inputs enable row level security;
alter table public.reconciliation_reviews enable row level security;

drop policy if exists "Authenticated read access" on public.reconciliation_inputs;
create policy "Authenticated read access" on public.reconciliation_inputs
  for select to authenticated using (true);

drop policy if exists "Authenticated read access" on public.reconciliation_reviews;
create policy "Authenticated read access" on public.reconciliation_reviews
  for select to authenticated using (true);

-- Editors (not viewers) record decisions as themselves; nobody can approve a rule from here.
drop policy if exists "Editors can record reviews" on public.reconciliation_reviews;
create policy "Editors can record reviews" on public.reconciliation_reviews
  for insert to authenticated
  with check (
    (select public.can_modify_purchase_orders())
    and created_by = (select auth.uid())
    and (rule_proposal_status is null or rule_proposal_status = 'PROPOSED')
  );

-- Same hardening as purchase_orders: no anon access; no updates or deletes from the app.
revoke all on public.reconciliation_inputs from anon, authenticated;
revoke all on public.reconciliation_reviews from anon, authenticated;
grant select on public.reconciliation_inputs to authenticated;
grant select, insert on public.reconciliation_reviews to authenticated;
