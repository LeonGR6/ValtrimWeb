# Backup before Phase 2 database rules (2026-12-08)

State of the n8n workflow "valtrim.inc App v2" (id 6x9CMCsqkfxde7KZ) with Phase 2 deployed (version `bf1c55ed-611f-4871-8e5c-196bce57af3e`), saved right before the rules were moved to Supabase.

## What changed

- Supabase project `valtrimapp`: new tables `public.normalization_rules` and `public.normalization_rule_history` (SQL in `docs/supabase/2026-12-08-normalization-rules.sql`, seed in `docs/supabase/2026-12-08-normalization-rules-seed.sql`). RLS on; signed-in users can read; no one but the database owner / service role can write.
- n8n: `QuickBooks PO Found?1` → **Load Normalization Rules** (Postgres, `docs/n8n-load-normalization-rules.sql`, execute once, continue on error) → **Attach Normalization Rules** (Code, `docs/n8n-attach-normalization-rules.js`) → `Reconcile PDF vs QB V2`.
- If the rules cannot be loaded, the reconciliation uses the rules built into its code; the output shows `normalization_rule_source: "DEFAULT"` and `normalization_rules_load_error`.
- Deployed 2026-12-08 18:26 UTC. Published version: `eaa7a4f9-db3d-46dc-841c-a3aabde825e3`. Draft, published fields and wiring verified equal to the repo files.

## Approving or rejecting a rule

Until the rules screen exists (Phase 3), change a rule in the Supabase SQL editor. Each change raises `version` and keeps the previous row in `normalization_rule_history`. Example:

```sql
update public.normalization_rules
set approval_status = 'APPROVED', approved_by = 'Name at Valtrim', approval_date = current_date
where rule_id = 'ELEL-WDLL-730-001';
```

An APPROVED rule needs `approved_by` and `approval_date`. `REJECTED` turns a rule off. New vendor model aliases can be added with `kind = 'DOOR_MODEL_ALIAS'`, `vendor_keys`, `original_terms` and `normalized`. The behavior of the built-in rules is fixed by code; the database controls their approval, vendors and terms.

## Roll back

```bash
python3 docs/n8n-backups/2026-12-08-pre-phase2-db/n8n_deploy.py rollback
```

This restores the Phase 2 workflow without the rule nodes. The Supabase tables can stay; nothing reads them after the rollback.
