-- Requirements part 2, section 23: centralized, editable normalization rules.
-- Read by the n8n workflow "valtrim.inc App v2" (node "Load Normalization Rules") before
-- "Reconcile PDF vs QB V2". Only APPROVED rules change a comparison.

create table if not exists public.normalization_rules (
  id bigint generated always as identity primary key,
  rule_id text not null unique,
  kind text not null check (kind in (
    'DOOR_MODEL_ALIAS', 'HANDING_CONVERSION', 'SWING_CONVERSION', 'BYPASS_HANDING_SPLIT',
    'HANDING_NOT_REQUIRED', 'PREP_ALIAS'
  )),
  vendor_keys text[] not null default '{}',
  manufacturer text,
  category text,
  original_terms text[] not null default '{}',
  normalized text not null,
  raw_model text,
  inferred boolean not null default false,
  conditions text,
  exceptions text,
  approval_status text not null default 'PENDING_VERIFICATION'
    check (approval_status in ('APPROVED', 'PENDING_VERIFICATION', 'REJECTED')),
  approved_by text,
  approval_date date,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint normalization_rules_approval_check check (
    approval_status <> 'APPROVED' or (approved_by is not null and approval_date is not null)
  )
);

comment on table public.normalization_rules is
  'Vendor and manufacturer normalization rules for PO reconciliation (requirements part 2, section 23). vendor_keys empty = all vendors.';

-- Every change keeps the previous version for auditing.
create table if not exists public.normalization_rule_history (
  id bigint generated always as identity primary key,
  rule_id text not null,
  version integer not null,
  snapshot jsonb not null,
  changed_at timestamptz not null default now(),
  changed_by text default current_user
);

create index if not exists normalization_rule_history_rule_idx
  on public.normalization_rule_history (rule_id, version);

create or replace function public.normalization_rules_versioning()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if (to_jsonb(new) - 'updated_at' - 'version') is distinct from (to_jsonb(old) - 'updated_at' - 'version') then
    insert into public.normalization_rule_history (rule_id, version, snapshot)
    values (old.rule_id, old.version, to_jsonb(old));
    new.version := old.version + 1;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists normalization_rules_versioning on public.normalization_rules;
create trigger normalization_rules_versioning
  before update on public.normalization_rules
  for each row execute function public.normalization_rules_versioning();

-- Read for signed-in users. No write policy: until an approver role and a rules screen exist
-- (Phase 3), rules are changed only by the database owner / service role.
alter table public.normalization_rules enable row level security;
alter table public.normalization_rule_history enable row level security;

drop policy if exists "Authenticated read access" on public.normalization_rules;
create policy "Authenticated read access" on public.normalization_rules
  for select to authenticated using (true);

drop policy if exists "Authenticated read access" on public.normalization_rule_history;
create policy "Authenticated read access" on public.normalization_rule_history
  for select to authenticated using (true);

-- Applied as a separate migration (restrict_normalization_rules_grants): match the hardening of
-- purchase_orders: no anon access; signed-in users read only.
revoke all on public.normalization_rules from anon;
revoke all on public.normalization_rule_history from anon;
revoke insert, update, delete, truncate, references, trigger on public.normalization_rules from authenticated;
revoke insert, update, delete, truncate, references, trigger on public.normalization_rule_history from authenticated;
grant select on public.normalization_rules to authenticated;
grant select on public.normalization_rule_history to authenticated;
revoke all on function public.normalization_rules_versioning() from anon, authenticated;
