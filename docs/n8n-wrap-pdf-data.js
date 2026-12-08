const aiItem = $input.first();
let pdfData = aiItem.json;

const uploadItem = $('Upload Supplier PDF with webhook').first();
const uploadBinary = uploadItem.binary || {};
const sourceKey =
  uploadBinary.supplier_pdf ? 'supplier_pdf' :
  uploadBinary.file ? 'file' :
  Object.keys(uploadBinary)[0];

if (!sourceKey) {
  throw new Error('No PDF binary found from upload webhook.');
}

const binary = {
  supplier_pdf: uploadBinary[sourceKey],
};

const lineItems = Array.isArray(pdfData.line_items) ? pdfData.line_items : [];
const currency = pdfData.currency ? pdfData.currency : 'USD';

function cleanDescription(description) {
  return String(description || '')
    .replace(/\s*Weight:\s*[\d.,-]+\s*Cubes:\s*[\d.,-]+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function toNumber(value) {
  if (value === null || value === undefined || value === '') return null;

  const number = Number(String(value).replace(/[^0-9.-]/g, ''));

  return Number.isFinite(number) ? number : null;
}

function isExplicitZeroMoney(value) {
  const number = toNumber(value);

  return number !== null && Math.abs(number) < 0.005;
}

const ignoredLineItems = [];

const cleanedLineItems = lineItems
  .map(item => ({
    ...item,
    description: cleanDescription(item.description),
  }))
  .filter(item => {
    const unitPrice = item.unit_price;
    const extdPrice = item.extd_price ?? item.extended_price ?? item.extendedPrice;

    const shouldIgnore =
      isExplicitZeroMoney(unitPrice) &&
      isExplicitZeroMoney(extdPrice);

    if (shouldIgnore) {
      ignoredLineItems.push({
        line: item.line ?? null,
        item_id: item.item_id ?? null,
        description: item.description ?? null,
        ordered: item.ordered ?? null,
        allocated: item.allocated ?? null,
        backordered: item.backordered ?? null,
        unit_price: item.unit_price ?? null,
        extd_price: item.extd_price ?? null,
        reason: 'Ignored because unit_price and extd_price are both zero.',
      });

      return false;
    }

    return true;
  });

return [{
  json: {
    pdfData: {
      ...pdfData,
      line_items: cleanedLineItems,
      ignored_line_items: ignoredLineItems,
      warnings: [
        ...(Array.isArray(pdfData.warnings) ? pdfData.warnings : []),
        ...ignoredLineItems.map(item => (
          `Ignored PDF line ${item.line ?? 'unknown'} because unit_price and extd_price are both zero.`
        )),
      ],
      currency,
    },
  },
  binary,
}];