# Backup before Phase 3c (2026-12-08)

State of the n8n workflow "valtrim.inc App v2" (id 6x9CMCsqkfxde7KZ) with Phase 3a deployed (version `6c877b15-5ee9-4ee7-8de4-92ecdfcd5b79`), saved right before Phase 3c. The live code of the 7 changed nodes is saved next to `workflow-full-backup.json`.

## What changed

- **Employee decisions in the engine** (`Reconcile PDF vs QB V2`): `review_decisions` from `public.reconciliation_reviews` are applied. DIFFERENT_PRODUCT blocks pairing of the same vendor/QuickBooks descriptions for the vendor; SAME_PRODUCT on this PO pairs the lines (attribute differences listed in `overridden_differences`, quantity and price still validated); a permanent decision applies to other POs only when its `rule_proposal_status` is APPROVED. Rows carry `employee_review`.
- **AI guard** (`Apply AI Corrections V2`): an AI match on a pair in `rejected_pairs` is not applied.
- **Loader** (`Load Normalization Rules` + `Attach Normalization Rules`): also loads the latest decision per row of this PO, DIFFERENT_PRODUCT decisions and approved permanent decisions. Query parameter `$1` = PO number.
- **Reprocess shortcut**: `Upload Supplier PDF with webhook` → `Reuse Stored Extraction?` (app sends `reuse_extraction=true` and `po_number`) → `Load Stored Extraction` → `Use Stored Extraction` → `Stored Extraction Found?` → `Wrap PDF Data1`. Without the flag, or without a saved extraction, the item goes to `Extract text` (OCR) as before. QuickBooks is always queried live.
- `Wrap PDF Data1` and `Build Existing PO Lookup` read the upload with `.first()` instead of `.item` (one PDF per execution), so both paths work.
- Deployed 2026-12-08 20:19 UTC. Published version: `9d0ebf7b-50ae-4003-8cc8-dfdec03cf1bb`. Draft, published fields and wiring verified equal to the repo files.

## Roll back

```bash
python3 docs/n8n-backups/2026-12-08-pre-phase3c/n8n_deploy.py rollback
```
