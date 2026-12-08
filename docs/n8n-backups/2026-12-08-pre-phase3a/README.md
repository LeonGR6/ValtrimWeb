# Backup before Phase 3a (2026-12-08)

State of the n8n workflow "valtrim.inc App v2" (id 6x9CMCsqkfxde7KZ) with Phase 2 and the database rules deployed (version `eaa7a4f9-db3d-46dc-841c-a3aabde825e3`), saved right before Phase 3a.

| File | n8n node | Field |
|---|---|---|
| n8n-prepare-supabase-persistence-payload.js | Prepare Supabase Persistence Payload | parameters.jsCode |
| n8n-persist-reconciliation.sql | Execute a SQL query | parameters.query |

## What changed

- Supabase `valtrimapp`: new tables `public.reconciliation_inputs` (vendor PDF data and QuickBooks data used by each reconciliation, written by n8n) and `public.reconciliation_reviews` (employee decisions, append-only). SQL: `docs/supabase/2026-12-08-reconciliation-inputs-and-reviews.sql`.
- n8n: the persistence payload carries `reconciliation_input` (pdfData, qbData, rule source) only inside the database payload; the SQL stores it in `reconciliation_inputs` linked to the uploaded PDF and keeps it out of `comparison_json` / `latest_json`.
- Deployed 2026-12-08 19:14 UTC. Published version: `6c877b15-5ee9-4ee7-8de4-92ecdfcd5b79`. Draft and published fields verified equal to the repo files.

## Roll back

```bash
python3 docs/n8n-backups/2026-12-08-pre-phase3a/n8n_deploy.py rollback
```

The Supabase tables can stay; after a rollback nothing writes to `reconciliation_inputs`.
