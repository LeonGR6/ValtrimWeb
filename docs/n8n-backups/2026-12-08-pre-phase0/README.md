# Backup before Phase 0 deployment (2026-12-08)

Original code of the n8n workflow "valtrim.inc App v2" (id 6x9CMCsqkfxde7KZ) before the Phase 0 normalization changes.

| File | n8n node | Field |
|---|---|---|
| n8n-reconcile-v2-code-node.js | Reconcile PDF vs QB V2 | parameters.jsCode |
| n8n-apply-ai-corrections-v2.js | Apply AI Corrections V2 | parameters.jsCode |
| n8n-build-final-clean-json.js | Build Final Clean JSON | parameters.jsCode |
| ai-review-reconciliation-prompt.txt | AI Review Reconciliation | parameters.text (starts with "=") |

To roll back by hand: in n8n, open each node and paste the file content into the field above, then save and publish.
The n8n-mcp connector also keeps an automatic snapshot of the whole workflow taken right before the deployment.

## Deployment record

- Deployed 2026-12-08 15:52 UTC through the n8n REST API. Published version: `13a78005-11b0-46da-b8d5-92411a67dbbc` (previous: `4f62770d-d4ef-4804-9109-b022191810be`).
- `workflow-full-backup.json` is the complete workflow (67 nodes) downloaded right before deployment.
- One-command rollback of the whole workflow:

```bash
python3 docs/n8n-backups/2026-12-08-pre-phase0/n8n_deploy.py rollback
```

`n8n_deploy.py verify` compares the live nodes with the Phase 0 files. The script reads the n8n API key from the n8n-mcp entry in `~/.claude.json` and never prints it.
