const item = $input.first();
const uploadItem = $('Upload Supplier PDF with webhook').first();
const body = uploadItem.json.body || {};
const query = uploadItem.json.query || {};

function isTruthy(value) {
  return ['true', '1', 'yes', 'y'].includes(String(value ?? '').toLowerCase());
}

const poNumber = String(item.json.pdfData?.po_number || '').trim();

if (!poNumber) {
  throw new Error('Cannot check existing PO because pdfData.po_number is missing.');
}

const forceReconcile = isTruthy(
  body.force_reconcile ??
  body.forceReconcile ??
  query.force_reconcile ??
  query.forceReconcile
);

const escapedPoNumber = poNumber.replace(/'/g, "''");

return [{
  json: {
    ...item.json,
    uploadOptions: {
      forceReconcile,
    },
    existingPoQuery: `
      select po_number, supplier, job, workflow_status, match_status, updated_at
      from purchase_orders
      where po_number = '${escapedPoNumber}'
      limit 1;
    `,
  },
  binary: item.binary,
}];