// n8n node "Use Stored Extraction" (Phase 3c reprocess, after "Load Stored Extraction").
// When the app asks to reprocess a PO with the current rules, reuse the vendor PDF extraction saved
// by the last reconciliation instead of running OCR and the AI extraction again. QuickBooks is still
// queried live and the current rules and employee decisions are applied downstream.
// Output: the extraction in the shape "Wrap PDF Data1" expects (extraction_source = STORED), or the
// original upload item (extraction_source = OCR_FALLBACK) so "Extract text" runs as usual.
const upload = $('Upload Supplier PDF with webhook').first();
const row = $input.first()?.json || {};
const stored = row.pdf_data && typeof row.pdf_data === 'object' && !Array.isArray(row.pdf_data)
  ? row.pdf_data
  : null;

if (!stored || !Array.isArray(stored.line_items) || !stored.po_number) {
  return [{
    json: { ...upload.json, extraction_source: 'OCR_FALLBACK' },
    binary: upload.binary,
    pairedItem: { item: 0 },
  }];
}

// "Wrap PDF Data1" removes zero-price lines and lists them again; restore them so the result is identical.
const ignored = Array.isArray(stored.ignored_line_items) ? stored.ignored_line_items : [];
const ignoredMessages = new Set(ignored.map((item) => (
  `Ignored PDF line ${item.line ?? 'unknown'} because unit_price and extd_price are both zero.`
)));
const { ignored_line_items: _ignored, ...rest } = stored;

return [{
  json: {
    ...rest,
    line_items: [
      ...stored.line_items,
      ...ignored.map(({ reason: _reason, ...item }) => item),
    ],
    warnings: (Array.isArray(stored.warnings) ? stored.warnings : []).filter((warning) => !ignoredMessages.has(warning)),
    extraction_source: 'STORED',
    extraction_reused_from: row.reconciled_at || null,
  },
  binary: upload.binary,
  pairedItem: { item: 0 },
}];
