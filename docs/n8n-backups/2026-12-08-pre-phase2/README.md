# Backup before Phase 2 deployment (2026-12-08)

State of the n8n workflow "valtrim.inc App v2" (id 6x9CMCsqkfxde7KZ) with Phase 1 deployed, saved right before Phase 2 (vendor rules).

| File | n8n node | Field |
|---|---|---|
| n8n-reconcile-v2-code-node.js | Reconcile PDF vs QB V2 | parameters.jsCode |
| n8n-apply-ai-corrections-v2.js | Apply AI Corrections V2 | parameters.jsCode |
| n8n-build-final-clean-json.js | Build Final Clean JSON | parameters.jsCode |
| ai-review-reconciliation-prompt.txt | AI Review Reconciliation | parameters.text (starts with "=") |

## Deployment record

- Phase 2 deployed 2026-12-08 18:15 UTC through the n8n REST API. Published version: `bf1c55ed-611f-4871-8e5c-196bce57af3e` (previous, Phase 1: `2c1be1c0-1d9f-4fd9-80ba-e98536bce3ee`).
- Before deploying, the live fields were verified byte-for-byte equal to the files in this folder (the Phase 1 commit e80a6b0).
- After deploying, both the draft and the published version were verified byte-for-byte equal to the repo files.
- `workflow-full-backup.json` is the complete workflow (67 nodes) with Phase 1.

Roll back to Phase 1 with one command:

```bash
python3 docs/n8n-backups/2026-12-08-pre-phase2/n8n_deploy.py rollback
```

Earlier return points: `docs/n8n-backups/2026-12-08-pre-phase1/` (Phase 0) and `docs/n8n-backups/2026-12-08-pre-phase0/` (original).
