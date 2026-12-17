// Phase 3c tests: the reconciliation engine applies employee review decisions
// (requirements part 2, section 24). Run with: node docs/n8n-phase3c-employee-decisions.test.cjs

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const reconcileSource = fs.readFileSync(path.join(__dirname, 'n8n-reconcile-v2-code-node.js'), 'utf8');
const applySource = fs.readFileSync(path.join(__dirname, 'n8n-apply-ai-corrections-v2.js'), 'utf8');
const cleanSource = fs.readFileSync(path.join(__dirname, 'n8n-build-final-clean-json.js'), 'utf8');

function runCodeNode(source, json) {
  return new Function('$input', source)({ first: () => ({ json, binary: {} }) })[0].json;
}

function reconcile({ supplier = 'Top Notch Distributors', po = '40001', pdf, qb, reviews = [] }) {
  return runCodeNode(reconcileSource, {
    pdfData: { supplier, po_number: po, line_items: pdf },
    qbData: { qb_po_number: po, qb_vendor_name: supplier, qb_line_items: qb },
    review_decisions: reviews,
  });
}

const pdfLine = (line, description, qty, price) => ({ line, description, ordered: qty, unit_price: price, extd_price: Math.round(qty * price * 100) / 100 });
const qbLine = (line, description, qty, rate) => ({ qb_line_num: line, qb_description: description, qb_qty: qty, qb_rate: rate, qb_amount: Math.round(qty * rate * 100) / 100 });
const review = (fields) => ({
  po_number: '40001',
  vendor_key: 'TOP_NOTCH',
  created_by_email: 'buyer@valtrim.test',
  created_at: '2026-12-08T20:00:00Z',
  ...fields,
});

const vendorShelf = 'WIRE SHELF 16" X 8FT WHITE VENTILATED';
const qbShelf = '16" X 8\' WHITE WIRE SHELVING | Qty: 4';
const rowFor = (result, pdfRef) => [...result.matched_lines, ...result.discrepancias]
  .find((row) => String(row.pdf_line ?? '').split(',').map((ref) => ref.trim()).includes(String(pdfRef)));

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('without decisions, unrelated descriptions stay as two missing products', () => {
  const result = reconcile({ pdf: [pdfLine('1', vendorShelf, 4, 30)], qb: [qbLine('2', qbShelf, 4, 30)] });
  assert.deepEqual(result.discrepancias.map((row) => row.type).sort(), ['LINE_NOT_FOUND_IN_PDF', 'LINE_NOT_FOUND_IN_QB']);
});

test('SAME_PRODUCT_THIS_PO pairs the lines and still validates price', () => {
  const decision = review({ review_key: '1|-', decision: 'SAME_PRODUCT_THIS_PO', pdf_line: '1', qb_line: '2', pdf_description: vendorShelf, qb_description: qbShelf });

  const match = reconcile({ pdf: [pdfLine('1', vendorShelf, 4, 30)], qb: [qbLine('2', qbShelf, 4, 30)], reviews: [decision] });
  assert.equal(match.discrepancias.length, 0);
  assert.equal(match.matched_lines[0].match_type, 'EMPLOYEE_CONFIRMED');
  assert.equal(match.matched_lines[0].employee_review.reviewed_by, 'buyer@valtrim.test');

  const price = reconcile({ pdf: [pdfLine('1', vendorShelf, 4, 32)], qb: [qbLine('2', qbShelf, 4, 30)], reviews: [decision] });
  assert.equal(price.discrepancias.length, 1);
  assert.equal(price.discrepancias[0].type, 'PRICE_MISMATCH');
  assert.equal(price.discrepancias[0].match_type, 'EMPLOYEE_CONFIRMED');
});

test('SAME_PRODUCT_THIS_PO does not apply to another PO', () => {
  const decision = review({ po_number: '39999', decision: 'SAME_PRODUCT_THIS_PO', pdf_line: '1', qb_line: '2', pdf_description: vendorShelf, qb_description: qbShelf });
  const result = reconcile({ pdf: [pdfLine('1', vendorShelf, 4, 30)], qb: [qbLine('2', qbShelf, 4, 30)], reviews: [decision] });
  assert.equal(result.matched_lines.length, 0);
});

test('a confirmed pair overrides attribute conflicts and lists them', () => {
  const pdf = 'HI Interior Door Entry 2/8 6/8 1-3/8 LH HC 2PNL SQ SINGLE BORE ***LH WOOD***';
  const qb = '2-8 X 6-8 X 1-3/8" HC CARRARA 2-PANEL SQ, SB | Hand: R | Qty: 1';
  const decision = review({ supplier: 'Woodgrain', vendor_key: 'WOODGRAIN', decision: 'SAME_PRODUCT_THIS_PO', pdf_line: '3', qb_line: '5', pdf_description: pdf, qb_description: qb });
  const result = reconcile({ supplier: 'Woodgrain', pdf: [pdfLine('3', pdf, 1, 60)], qb: [qbLine('5', qb, 1, 60)], reviews: [decision] });

  assert.equal(result.matched_lines.length, 1);
  assert.deepEqual(result.matched_lines[0].overridden_differences.map((difference) => difference.field), ['hand']);
});

test('DIFFERENT_PRODUCT blocks automatic pairing on any PO of the same vendor', () => {
  const pdf = 'HI Interior Door Entry 2/8 6/8 1-3/8 HC 2PNL SQ SINGLE BORE';
  const qb = '2-8 X 6-8 X 1-3/8" HC CARRARA 2-PANEL SQ, SB | Qty: 1';
  const lines = { supplier: 'Woodgrain', po: '40002', pdf: [pdfLine('3', pdf, 1, 60)], qb: [qbLine('5', qb, 1, 60)] };

  assert.equal(reconcile(lines).matched_lines.length, 1);

  const rejected = reconcile({
    ...lines,
    reviews: [review({ po_number: '40001', vendor_key: 'WOODGRAIN', decision: 'DIFFERENT_PRODUCT', pdf_line: '3', qb_line: '5', pdf_description: pdf, qb_description: qb })],
  });
  assert.equal(rejected.matched_lines.length, 0);
  assert.deepEqual(rejected.rejected_pairs, [{ pdf_line: '3', qb_line: '5' }]);

  const otherVendor = reconcile({
    ...lines,
    reviews: [review({ po_number: '40001', vendor_key: 'TM_COBB', decision: 'DIFFERENT_PRODUCT', pdf_line: '3', qb_line: '5', pdf_description: pdf, qb_description: qb })],
  });
  assert.equal(otherVendor.matched_lines.length, 1);
});

test('a permanent decision applies to other POs only after approval', () => {
  const base = { po_number: '39999', decision: 'SAME_PRODUCT_PERMANENT', pdf_line: '1', qb_line: '2', pdf_description: vendorShelf, qb_description: qbShelf };
  const lines = { pdf: [pdfLine('1', vendorShelf, 4, 30)], qb: [qbLine('2', qbShelf, 4, 30)] };

  assert.equal(reconcile({ ...lines, reviews: [review({ ...base, rule_proposal_status: 'PROPOSED' })] }).matched_lines.length, 0);

  const approved = reconcile({ ...lines, reviews: [review({ ...base, rule_proposal_status: 'APPROVED' })] });
  assert.equal(approved.matched_lines.length, 1);
  assert.equal(approved.matched_lines[0].match_rule, 'APPROVED_EMPLOYEE_ALIAS');

  const proposedThisPo = reconcile({ ...lines, reviews: [review({ ...base, po_number: '40001', rule_proposal_status: 'PROPOSED' })] });
  assert.equal(proposedThisPo.matched_lines[0].match_rule, 'EMPLOYEE_SAME_PRODUCT_THIS_PO');
});

test('MISSING_INFORMATION and PURCHASING_ERROR are shown on their row and flagged when the document changed', () => {
  const result = reconcile({
    pdf: [pdfLine('1', vendorShelf, 4, 30)],
    qb: [qbLine('2', qbShelf, 4, 30)],
    reviews: [
      review({ review_key: '1|-', decision: 'PURCHASING_ERROR', pdf_line: '1', pdf_description: vendorShelf, note: 'Not ordered' }),
      review({ review_key: '-|2', decision: 'MISSING_INFORMATION', qb_line: '2', qb_description: 'OLD DESCRIPTION' }),
    ],
  });

  const vendorRow = result.discrepancias.find((row) => row.type === 'LINE_NOT_FOUND_IN_QB');
  const qbRow = result.discrepancias.find((row) => row.type === 'LINE_NOT_FOUND_IN_PDF');
  assert.equal(vendorRow.employee_review.decision, 'PURCHASING_ERROR');
  assert.equal(vendorRow.employee_review.note, 'Not ordered');
  assert.equal(qbRow.employee_review.outdated, true);
});

test('AI guard: an AI match on an employee-rejected pair is not applied; final JSON keeps the review', () => {
  const pdf = 'HI Interior Door Entry 2/8 6/8 1-3/8 HC 2PNL SQ SINGLE BORE';
  const qb = '2-8 X 6-8 X 1-3/8" HC CARRARA 2-PANEL SQ, SB | Qty: 1';
  const reconciled = reconcile({
    supplier: 'Woodgrain',
    pdf: [pdfLine('3', pdf, 1, 60)],
    qb: [qbLine('5', qb, 1, 60)],
    reviews: [review({ vendor_key: 'WOODGRAIN', review_key: '3|5', decision: 'DIFFERENT_PRODUCT', pdf_line: '3', qb_line: '5', pdf_description: pdf, qb_description: qb })],
  });
  const applied = runCodeNode(applySource, {
    ...reconciled,
    ai_review: { corrections: [{ status: 'MATCH_CONFIRMED', pdf_line: '3', qb_line: '5', safe_to_auto_apply: true, reason: 'Same door.' }] },
  });
  const clean = runCodeNode(cleanSource, applied);

  assert.equal((clean.matched_lines || []).length, 0);
  assert.ok(clean.discrepancias.some((row) => /marked them as different products/.test(row.message)));
});

test('rejected pairs are not combined by aggregation', () => {
  const pdf = 'HI Interior Door Entry 2/8 6/8 1-3/8 HC 2PNL SQ SINGLE BORE';
  const qb = '2-8 X 6-8 X 1-3/8" HC CARRARA 2-PANEL SQ, SB | Qty: 1';
  const result = reconcile({
    supplier: 'Woodgrain',
    pdf: [pdfLine('3', pdf, 2, 60)],
    qb: [qbLine('5', qb, 1, 60), qbLine('6', qb, 1, 60)],
    reviews: [review({ vendor_key: 'WOODGRAIN', decision: 'DIFFERENT_PRODUCT', pdf_line: '3', qb_line: '5', pdf_description: pdf, qb_description: qb })],
  });
  assert.equal(result.matched_lines.length, 0);
});

// One vendor line (qty 4) that QuickBooks splits by hand into two lines of 2 (PO review case).
const vendorEntry = '3/0 x 8/0 x 1-3/4" S84800 SS Craftsman Shaker DB HP SSE830103JU1-009833';
const qbEntryLeft = '3-0 X 8-0 X 1-3/4" THERMATRU SMOOTH STAR 2-PANEL CRAFTSMAN SHAKER S84800 D/B, SI | Hand: L | Qty: 2';
const qbEntryRight = '3-0 X 8-0 X 1-3/4" THERMATRU SMOOTH STAR 2-PANEL CRAFTSMAN SHAKER S84800 D/B, SI | Hand: R | Qty: 2';
const linkDecision = (pdfRef, qbRef, pdfDescription, qbDescription, minute = 0) => review({
  review_key: `${pdfRef}|${qbRef}`,
  decision: 'SAME_PRODUCT_THIS_PO',
  pdf_line: pdfRef,
  qb_line: qbRef,
  pdf_description: pdfDescription,
  qb_description: qbDescription,
  created_at: `2026-12-17T10:0${minute}:00Z`,
});
const splitDoor = {
  pdf: [pdfLine('2', vendorEntry, 4, 484.75)],
  qb: [qbLine('3', qbEntryLeft, 2, 484.75), qbLine('2', qbEntryRight, 2, 484.75)],
};

test('one vendor line linked with two QuickBooks lines is compared on the summed quantity', () => {
  const result = reconcile({
    ...splitDoor,
    reviews: [linkDecision('2', '3', vendorEntry, qbEntryLeft), linkDecision('2', '2', vendorEntry, qbEntryRight, 1)],
  });

  assert.equal(result.discrepancias.length, 0);
  assert.equal(result.matched_lines.length, 1);

  const row = result.matched_lines[0];
  assert.equal(row.match_type, 'EMPLOYEE_CONFIRMED');
  assert.equal(row.match_rule, 'EMPLOYEE_SAME_PRODUCT_THIS_PO_GROUP');
  assert.equal(row.pdf_line, '2');
  assert.equal(row.qb_line, '2, 3');
  assert.equal(row.pdf_qty, 4);
  assert.equal(row.qb_qty, 4);
  assert.equal(row.qb_amount, 1939);
  assert.equal(row.employee_links.length, 2);
  assert.match(row.message, /Linked 1 vendor line\(s\) \(2\) with 2 QuickBooks line\(s\) \(2, 3\)/);

  const clean = runCodeNode(cleanSource, runCodeNode(applySource, result));
  assert.equal(clean.matched_lines.length, 1);
  assert.equal((clean.discrepancias || []).length, 0);
});

test('with only one of the two links, the quantity difference and the other QB line remain', () => {
  const result = reconcile({ ...splitDoor, reviews: [linkDecision('2', '3', vendorEntry, qbEntryLeft)] });
  const types = result.discrepancias.map((row) => row.type).sort();

  assert.deepEqual(types, ['LINE_NOT_FOUND_IN_PDF', 'QTY_MISMATCH']);
  assert.equal(result.discrepancias.find((row) => row.type === 'QTY_MISMATCH').match_rule, 'EMPLOYEE_SAME_PRODUCT_THIS_PO');
});

test('two vendor lines linked with one QuickBooks line (the other way)', () => {
  const vendorLeft = 'S84800 SS Craftsman Shaker DB HP LH';
  const vendorRight = 'S84800 SS Craftsman Shaker DB HP RH';
  const qbBoth = '3-0 X 8-0 THERMATRU S84800 D/B, SI | Qty: 4';
  const result = reconcile({
    pdf: [pdfLine('5', vendorLeft, 2, 484.75), pdfLine('6', vendorRight, 2, 484.75)],
    qb: [qbLine('7', qbBoth, 4, 484.75)],
    reviews: [linkDecision('5', '7', vendorLeft, qbBoth), linkDecision('6', '7', vendorRight, qbBoth, 1)],
  });

  assert.equal(result.discrepancias.length, 0);
  assert.equal(result.matched_lines[0].pdf_line, '5, 6');
  assert.equal(result.matched_lines[0].qb_line, '7');
});

test('a linked group with different QuickBooks rates is a price discrepancy', () => {
  const result = reconcile({
    pdf: splitDoor.pdf,
    qb: [qbLine('3', qbEntryLeft, 2, 484.75), qbLine('2', qbEntryRight, 2, 490)],
    reviews: [linkDecision('2', '3', vendorEntry, qbEntryLeft), linkDecision('2', '2', vendorEntry, qbEntryRight, 1)],
  });

  assert.equal(result.matched_lines.length, 0);
  assert.equal(result.discrepancias.length, 1);
  assert.equal(result.discrepancias[0].match_type, 'EMPLOYEE_CONFIRMED');
  assert.equal(result.discrepancias[0].qb_qty, 4);
});

let failed = 0;

for (const { name, fn } of tests) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL - ${name}`);
    console.log(error.stack || error);
  }
}

if (failed) {
  console.log(`\n${failed} of ${tests.length} Phase 3c tests failed.`);
  process.exit(1);
}

console.log(`\nAll ${tests.length} Phase 3c tests passed.`);
