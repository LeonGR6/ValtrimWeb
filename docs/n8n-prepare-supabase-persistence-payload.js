const item = $input.first();
const result = item.json || {};
const binary = item.binary || {};

if (!binary.supplier_pdf) {
  throw new Error('Missing supplier_pdf binary before Supabase upload.');
}

const poNumber = String(result.po_number || '').trim();

if (!poNumber) {
  throw new Error('Missing po_number before Supabase persistence.');
}

function normalizeYear(yearValue) {
  const year = Number(yearValue);

  if (!Number.isFinite(year)) return null;

  if (year < 100) {
    return year >= 70 ? 1900 + year : 2000 + year;
  }

  return year;
}

function normalizeUsDateOrNull(value) {
  if (value === null || value === undefined || value === '') return null;

  const raw = String(value).trim();
  let match;

  // M/D/YYYY, MM/DD/YYYY, M/D/YY, MM/DD/YY
  match = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (match) {
    const month = Number(match[1]);
    const day = Number(match[2]);
    const year = normalizeYear(match[3]);

    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year) {
      return `${month}/${day}/${year}`;
    }
  }

  // M-D-YYYY, MM-DD-YYYY, M-D-YY, MM-DD-YY
  match = raw.match(/^(\d{1,2})-(\d{1,2})-(\d{2}|\d{4})$/);
  if (match) {
    const month = Number(match[1]);
    const day = Number(match[2]);
    const year = normalizeYear(match[3]);

    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year) {
      return `${month}/${day}/${year}`;
    }
  }

  // YYYY-MM-DD
  match = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) {
    const year = normalizeYear(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);

    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year) {
      return `${month}/${day}/${year}`;
    }
  }

  return raw;
}

const file = binary.supplier_pdf;
const originalFileName = file.fileName || `po-${poNumber}.pdf`;
const safeFileName = originalFileName
  .replace(/[^\w.\-]+/g, '_')
  .replace(/^_+|_+$/g, '');

const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
const bucket = 'purchase-order-pdfs';
const storagePath = `${poNumber}/${timestamp}-${safeFileName}`;

const normalizedResult = {
  ...result,
  order_date: normalizeUsDateOrNull(result.order_date),
  required_date: normalizeUsDateOrNull(result.required_date),
  ship_date: normalizeUsDateOrNull(result.ship_date),
};

const payload = {
  ...normalizedResult,
  storage: {
    bucket,
    path: storagePath,
    original_filename: originalFileName,
    file_size: (() => {
      const raw = file.fileSize;

      if (typeof raw === 'number') return Math.round(raw);
      if (!raw) return null;

      const text = String(raw).trim().toLowerCase();
      const match = text.match(/^([\d.]+)\s*(b|kb|mb|gb)?$/);

      if (!match) return null;

      const value = Number(match[1]);
      const unit = match[2] || 'b';

      const multiplier = {
        b: 1,
        kb: 1024,
        mb: 1024 * 1024,
        gb: 1024 * 1024 * 1024,
      }[unit] || 1;

      return Math.round(value * multiplier);
    })(),
    mime_type: file.mimeType || 'application/pdf',
  },
};

// Phase 3a: keep the extracted vendor PDF data and QuickBooks data used by this reconciliation so
// the PO can be reprocessed with the latest rules without running OCR again. They are written only
// to public.reconciliation_inputs (see the SQL node), never to comparison_json or the sheet.
const reconcileResult = (() => {
  try {
    return $('Reconcile PDF vs QB V2').first().json;
  } catch (error) {
    return null;
  }
})();
const reconciliationInput = reconcileResult?.pdfData && reconcileResult?.qbData
  ? {
    pdfData: reconcileResult.pdfData,
    qbData: reconcileResult.qbData,
    normalization_rule_source: reconcileResult.normalization_rule_source || null,
  }
  : null;
const dbPayload = reconciliationInput ? { ...payload, reconciliation_input: reconciliationInput } : payload;

return [{
  json: {
    ...payload,
    db_payload_b64: Buffer.from(JSON.stringify(dbPayload), 'utf8').toString('base64'),
  },
  binary,
}];