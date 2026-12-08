WITH raw_payload AS (
  SELECT convert_from(decode($1, 'base64'), 'UTF8')::jsonb AS raw
),

-- reconciliation_input (vendor PDF data + QuickBooks data) goes only to reconciliation_inputs.
payload AS (
  SELECT raw - 'reconciliation_input' AS data, raw -> 'reconciliation_input' AS input
  FROM raw_payload
),

upsert_po AS (
  INSERT INTO purchase_orders (
    po_number, supplier, job, phase_lots,
    order_date, required_date, ship_date,
    total_pdf, total_qb, total_diff,
    discrepancies_count, warnings_count, matched_lines_count,
    pdf_lines_count, qb_lines_count,
    match_status, ai_final_status, ai_confidence,
    reconciled_at, last_reconciled_at,
    comparison_json, latest_json
  )
  SELECT
    data->>'po_number',
    data->>'supplier',
    data->>'job',
    COALESCE(data->>'phaseLots', data->>'phase_lots'),
    NULLIF(data->>'order_date', ''),
    NULLIF(data->>'required_date', ''),
    NULLIF(data->>'ship_date', ''),
    NULLIF(COALESCE(data->>'totalPdf', data->>'total_pdf'), '')::numeric,
    NULLIF(COALESCE(data->>'totalQb', data->>'total_qb'), '')::numeric,
    CASE
      WHEN COALESCE(data->>'totalPdf', data->>'total_pdf') IS NOT NULL
       AND COALESCE(data->>'totalQb', data->>'total_qb') IS NOT NULL
      THEN (
        NULLIF(COALESCE(data->>'totalPdf', data->>'total_pdf'), '')::numeric
        - NULLIF(COALESCE(data->>'totalQb', data->>'total_qb'), '')::numeric
      )
      ELSE NULL
    END,
    COALESCE(NULLIF(data #>> '{summary,discrepancies_count}', '')::int, 0),
    COALESCE(NULLIF(data #>> '{summary,warnings_count}', '')::int, 0),
    COALESCE(NULLIF(data #>> '{summary,matched_lines_count}', '')::int, 0),
    COALESCE(NULLIF(data #>> '{summary,pdf_lines_count}', '')::int, 0),
    COALESCE(
      NULLIF(data #>> '{summary,qb_lines_count_after_filter}', '')::int,
      NULLIF(data #>> '{summary,qb_lines_count}', '')::int,
      0
    ),
    COALESCE(data->>'final_status', data->>'status'),
    data->>'ai_final_status',
    NULLIF(data->>'ai_confidence', '')::numeric,
    COALESCE(NULLIF(data->>'reconciledAt', '')::timestamptz, NOW()),
    COALESCE(NULLIF(data->>'reconciledAt', '')::timestamptz, NOW()),
    data,
    data
  FROM payload
  ON CONFLICT (po_number) DO UPDATE SET
    supplier = EXCLUDED.supplier,
    job = EXCLUDED.job,
    phase_lots = EXCLUDED.phase_lots,
    order_date = EXCLUDED.order_date,
    required_date = EXCLUDED.required_date,
    ship_date = EXCLUDED.ship_date,
    total_pdf = EXCLUDED.total_pdf,
    total_qb = EXCLUDED.total_qb,
    total_diff = EXCLUDED.total_diff,
    discrepancies_count = EXCLUDED.discrepancies_count,
    warnings_count = EXCLUDED.warnings_count,
    matched_lines_count = EXCLUDED.matched_lines_count,
    pdf_lines_count = EXCLUDED.pdf_lines_count,
    qb_lines_count = EXCLUDED.qb_lines_count,
    match_status = EXCLUDED.match_status,
    ai_final_status = EXCLUDED.ai_final_status,
    ai_confidence = EXCLUDED.ai_confidence,
    latest_json = EXCLUDED.latest_json,
    reconcile_count = purchase_orders.reconcile_count + 1,
    last_reconciled_at = EXCLUDED.last_reconciled_at,
    updated_at = NOW()
  RETURNING po_number
),

deactivate_old_files AS (
  UPDATE purchase_order_files
  SET is_current = false
  WHERE po_number = (SELECT po_number FROM upsert_po)
),

insert_pdf AS (
  INSERT INTO purchase_order_files (
    po_number, bucket, storage_path, original_filename,
    file_size, mime_type, is_current
  )
  SELECT
    data->>'po_number',
    data #>> '{storage,bucket}',
    data #>> '{storage,path}',
    data #>> '{storage,original_filename}',
    NULLIF(data #>> '{storage,file_size}', '')::bigint,
    COALESCE(data #>> '{storage,mime_type}', 'application/pdf'),
    true
  FROM payload
  RETURNING id
),

insert_reconciliation_input AS (
  INSERT INTO reconciliation_inputs (
    po_number, pdf_file_id, pdf_data, qb_data, normalization_rule_source, reconciled_at
  )
  SELECT
    data->>'po_number',
    (SELECT id FROM insert_pdf),
    input->'pdfData',
    input->'qbData',
    input->>'normalization_rule_source',
    COALESCE(NULLIF(data->>'reconciledAt', '')::timestamptz, NOW())
  FROM payload
  WHERE jsonb_typeof(input->'pdfData') = 'object'
    AND jsonb_typeof(input->'qbData') = 'object'
  RETURNING id
)

UPDATE purchase_orders
SET current_pdf_file_id = insert_pdf.id,
    updated_at = NOW()
FROM insert_pdf
WHERE purchase_orders.po_number = (SELECT po_number FROM upsert_po)
RETURNING purchase_orders.*;