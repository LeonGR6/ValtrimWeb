-- n8n node "Load Stored Extraction" (Phase 3c reprocess). $1 = PO number sent by the app.
-- Latest vendor PDF extraction saved for that PO by a previous reconciliation.
select pdf_data, reconciled_at, pdf_file_id
from public.reconciliation_inputs
where po_number = $1
order by reconciled_at desc, id desc
limit 1;
