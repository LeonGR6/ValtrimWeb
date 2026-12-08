// Phase 1 normalization tests for the n8n reconciliation code nodes.
// Run with: node docs/n8n-phase1-normalization.test.cjs
// Each test cites the section of docs/requirements/ it covers.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const reconcileSource = fs.readFileSync(path.join(__dirname, 'n8n-reconcile-v2-code-node.js'), 'utf8');
const applySource = fs.readFileSync(path.join(__dirname, 'n8n-apply-ai-corrections-v2.js'), 'utf8');
const cleanSource = fs.readFileSync(path.join(__dirname, 'n8n-build-final-clean-json.js'), 'utf8');

function runCodeNode(source, json) {
  const execute = new Function('$input', source);
  return execute({ first: () => ({ json, binary: {} }) })[0].json;
}

function reconcile({ supplier = 'Top Notch Distributors', pdf, qb }) {
  return runCodeNode(reconcileSource, {
    pdfData: { supplier, po_number: 'TEST', line_items: pdf },
    qbData: { qb_po_number: 'TEST', qb_vendor_name: supplier, qb_line_items: qb },
  });
}

function pdfLine(line, description, qty, unitPrice, itemId = null) {
  return {
    line,
    item_id: itemId,
    description,
    ordered: qty,
    unit_price: unitPrice,
    extd_price: Math.round(qty * unitPrice * 100) / 100,
  };
}

function qbLine(line, description, qty, rate) {
  return {
    qb_line_num: line,
    qb_description: description,
    qb_qty: qty,
    qb_rate: rate,
    qb_amount: Math.round(qty * rate * 100) / 100,
  };
}

function rows(result) {
  return [...result.matched_lines, ...result.discrepancias];
}

function rowForPdf(result, pdfRef) {
  return rows(result).find((row) => String(row.pdf_line).split(',').map((ref) => ref.trim()).includes(String(pdfRef)));
}

function conflictFields(row) {
  return (row.description_differences || []).map((difference) => difference.field).sort();
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('Part 1 §3-4 / Part 2 §14: Schlage Solstice passage, 10 (@ Garage) + 29 regular = 39', () => {
  const result = reconcile({
    supplier: 'American Building Supply',
    pdf: [pdfLine('3', 'PASSAGE SOLSTICE LEVER 619', 39, 18.5, '9DEXJ10SOL619')],
    qb: [
      qbLine('4', 'Schlage - Passage Soltice Lever (J10 SOL 619) SN            (@ Garage) | Qty: 10', 10, 18.5),
      qbLine('7', 'Schlage - Passage Soltice Lever (J10 SOL 619) SN | Qty: 29', 29, 18.5),
    ],
  });

  assert.equal(result.discrepancias.length, 0);
  assert.equal(result.matched_lines.length, 1);

  const row = result.matched_lines[0];
  assert.equal(row.match_type, 'AGGREGATED_PRODUCT');
  assert.equal(row.product_key, 'HARDWARE|SCHLAGE|PASSAGE');
  assert.equal(row.qb_qty, 39);
  assert.deepEqual(row.qb_allocations.map((allocation) => allocation.line), ['4', '7']);
});

test('Part 2 §2: combined quantity is compared, so 10 + 28 against 39 is a quantity mismatch', () => {
  const result = reconcile({
    supplier: 'American Building Supply',
    pdf: [pdfLine('3', 'PASSAGE SOLSTICE LEVER 619', 39, 18.5, '9DEXJ10SOL619')],
    qb: [
      qbLine('4', 'Schlage - Passage Soltice Lever (J10 SOL 619) SN (@ Garage) | Qty: 10', 10, 18.5),
      qbLine('7', 'Schlage - Passage Soltice Lever (J10 SOL 619) SN | Qty: 28', 28, 18.5),
    ],
  });

  assert.equal(result.discrepancias.length, 1);
  assert.equal(result.discrepancias[0].type, 'QTY_MISMATCH');
  assert.equal(result.discrepancias[0].match_type, 'AGGREGATED_PRODUCT');
  assert.equal(result.discrepancias[0].qty_difference, 1);
});

test('Part 1 safeguards: passage vs privacy are different products', () => {
  const result = reconcile({
    supplier: 'American Building Supply',
    pdf: [pdfLine('1', 'PASSAGE SOLSTICE LEVER 619', 5, 18.5, '9DEXJ10SOL619')],
    qb: [qbLine('1', 'Schlage - Privacy Soltice Lever (J40 SOL 619) SN | Qty: 5', 5, 18.5)],
  });

  assert.equal(result.matched_lines.length, 0);
  assert.deepEqual(result.discrepancias.map((row) => row.type).sort(), ['LINE_NOT_FOUND_IN_PDF', 'LINE_NOT_FOUND_IN_QB']);
});

test('Part 2 §16: Schlage 622 vs 619 is a finish mismatch, not a match', () => {
  const result = reconcile({
    supplier: 'American Building Supply',
    pdf: [pdfLine('1', 'SCH DUMMY LATITUDE LEVER 622', 4, 22, '9SCHF170LAT622')],
    qb: [qbLine('1', 'Schlage - Dummy Latitude Lever (F170 LAT 619) SN | Qty: 4', 4, 22)],
  });

  const row = rowForPdf(result, '1');
  assert.equal(row.type, 'DESCRIPTION_MISMATCH');
  assert.deepEqual(conflictFields(row), ['hardware_finish']);
  assert.deepEqual(row.discrepancy_classes, ['FINISH MISMATCH']);
});

test('Part 2 §15: approved Kwikset SKU formats match without AI', () => {
  const result = reconcile({
    pdf: [
      pdfLine('1', 'KWIKSET 918CNTZW700-514S CONTEMPORARY HOME CONNECT TOUCHSCREEN CONNECTED SMART LOCK', 3, 189, '918CNTZW700-514S'),
      pdfLine('2', 'KWIKSET 966LRLRDTRH-514.UNIV RIGHT HAND LADERA LEVER WITH ROUND ROSE INTERIOR TRIM', 1, 31.2, '966LRLRDTRH-514.UNIV'),
    ],
    qb: [
      qbLine('1', 'Kwikset - Contemporary Electronic Deadbolt, with Z-Wave Tech. Smart Lock (918CNT ZW700LR SMT 514), Matte Black | Qty: 3', 3, 189),
      qbLine('2', 'Kwikset - Ladera Interior Trim (966LRL-RDT-RH-514), Matte Black | Hand: RH | Qty: 1', 1, 31.2),
    ],
  });

  assert.equal(result.discrepancias.length, 0);
  assert.equal(result.matched_lines.length, 2);
  assert.equal(rowForPdf(result, '1').product_key, 'HARDWARE|KWIKSET|918');
  assert.equal(rowForPdf(result, '2').product_key, 'HARDWARE|KWIKSET|966');
});

test('Part 2 §15: Kwikset handing is preserved (RH vs LH never matches)', () => {
  const result = reconcile({
    pdf: [pdfLine('1', 'KWIKSET 966LRLRDTLH-514.UNIV LEFT HAND LADERA LEVER INTERIOR TRIM', 1, 31.2, '966LRLRDTLH-514.UNIV')],
    qb: [qbLine('1', 'Kwikset - Ladera Interior Trim (966LRL-RDT-RH-514), Matte Black | Hand: RH | Qty: 1', 1, 31.2)],
  });

  assert.equal(result.matched_lines.length, 0);
});

test('Part 2 §2: one vendor line of 4 deadbolts against QuickBooks 2 + 1 + 1', () => {
  const qbDescription = (qty) => `Kwikset - Sgl Cylinder Deadbolt (660 RDT 514 SMT), Matte Black | Qty: ${qty}`;
  const result = reconcile({
    pdf: [pdfLine('1', 'KWIKSET 660-514S.STRKP SINGLE CYLINDER DEADBOLT SMARTKEY WITH 6AL LATCH', 4, 20.15, '660-514S.STRKP')],
    qb: [qbLine('1', qbDescription(2), 2, 20.15), qbLine('2', qbDescription(1), 1, 20.15), qbLine('3', qbDescription(1), 1, 20.15)],
  });

  assert.equal(result.discrepancias.length, 0);
  assert.equal(result.matched_lines.length, 1);
  assert.equal(result.matched_lines[0].match_type, 'AGGREGATED_PRODUCT');
  assert.equal(result.matched_lines[0].qb_qty, 4);
});

test('Execution 1641 (Banner): Kwikset lines pair deterministically as price mismatches', () => {
  const result = reconcile({
    supplier: 'Banner Solutions',
    pdf: [
      pdfLine('1', '258-SQT-514-SMT-6AL-STRKP KWK 258 DOWNTOWN SGL CYL DEADBOLT', 1, 48.03, '258-SQT-514-SMT-6AL-STRKP'),
      pdfLine('2', '740HFL-SQT-514-SMT-6AL-RCS KWIK HALIFAX LEVER SQUARE K3 ENTRY', 1, 67.11, '740HFL-SQT-514-SMT-6AL-RCS'),
      pdfLine('3', '720HFL-SQT-514-6AL-RCS KWIK HALIFAX LEVER SQUARE PASSAGE', 4, 39.36, '720HFL-SQT-514-6AL-RCS'),
    ],
    qb: [
      qbLine('1', 'Kwikset - 258 SQT-SMT 514 Downtown Square Contemporary Low Profile Single Cylinder SmartKey Deadbolt with RCAL Latch and RCS Strike KA3 Matte Black Finish | Qty: 1', 1, 34.97),
      qbLine('2', 'Kwikset - 740 HFL SQT SMT-514 Halifax Lever with Square Rosette Keylock Matte Black Finish | Qty: 1', 1, 48.85),
      qbLine('3', 'Kwikset - 720HFL SQT-514 Halifax Lever with Square Rose Passage Door Lock with RCAL Latch and RCS Strike Matte Black Finish | Qty: 4', 4, 28.63),
    ],
  });

  assert.equal(result.discrepancias.length, 3);
  assert.equal(result.ai_review_items.length, 0);

  for (const ref of ['1', '2', '3']) {
    const row = rowForPdf(result, ref);
    assert.equal(row.type, 'PRICE_MISMATCH');
    assert.equal(String(row.qb_line), ref);
  }
});

test('Part 2 §18-19: QB 5-8 track & hardware = vendor 6 ft track + two-door hardware', () => {
  const result = reconcile({
    supplier: 'TM Cobb',
    pdf: [
      pdfLine('1', "6' ALUMINUM BIPASS TRACK", 2, 22.03),
      pdfLine('2', '2-DOOR BIPASS HARDWARE NO FINGER PULL', 2, 4.85),
    ],
    qb: [qbLine('1', '5-8 TRACK & HARDWARE | Qty: 2', 2, 26.88)],
  });

  assert.equal(result.discrepancias.length, 0);
  assert.equal(result.matched_lines.length, 1);
  assert.equal(result.matched_lines[0].match_rule, 'BYPASS_TRACK_HARDWARE_BUNDLE');
  assert.equal(result.matched_lines[0].pdf_extd_price, 53.76);
});

test('Part 2 §18: whole-foot tracks are not rounded up an extra foot', () => {
  const result = reconcile({
    supplier: 'TM Cobb',
    pdf: [
      pdfLine('1', "6' ALUMINUM BIPASS TRACK", 1, 22.03),
      pdfLine('2', '2-DOOR BIPASS HARDWARE NO FINGER PULL', 1, 4.85),
    ],
    qb: [qbLine('1', '6-0 ALUMINUM BIPASS TRACK & HARDWARE | Qty: 1', 1, 26.88)],
  });

  assert.equal(result.matched_lines.length, 1);
});

test('Part 2 §19: missing hardware kit is a missing assembly component; wrong combined price is a price mismatch', () => {
  const missingKit = reconcile({
    supplier: 'TM Cobb',
    pdf: [pdfLine('1', "6' ALUMINUM BIPASS TRACK", 2, 22.03)],
    qb: [qbLine('1', '5-8 TRACK & HARDWARE | Qty: 2', 2, 26.88)],
  });

  assert.equal(missingKit.discrepancias.length, 1);
  assert.equal(missingKit.discrepancias[0].type, 'MISSING_ASSEMBLY_COMPONENT');
  assert.deepEqual(missingKit.discrepancias[0].discrepancy_classes, ['MISSING ASSEMBLY COMPONENT']);

  const wrongPrice = reconcile({
    supplier: 'TM Cobb',
    pdf: [
      pdfLine('1', "6' ALUMINUM BIPASS TRACK", 2, 22.03),
      pdfLine('2', '2-DOOR BIPASS HARDWARE NO FINGER PULL', 2, 5.5),
    ],
    qb: [qbLine('1', '5-8 TRACK & HARDWARE | Qty: 2', 2, 26.88)],
  });

  assert.equal(wrongPrice.discrepancias.length, 1);
  assert.equal(wrongPrice.discrepancias[0].type, 'PRICE_MISMATCH');
  assert.equal(wrongPrice.discrepancias[0].pdf_line, '1, 2');
});

test('PO 34179: each track uses the hardware kit listed after it; kits are never reused', () => {
  const result = reconcile({
    supplier: 'Woodgrain',
    pdf: [
      pdfLine('14', "63050-05 63050-05 5' Aluminum Bypass Track Vendor Prod: 4530 5'", 2, 18.58, '63050-05'),
      pdfLine('15', '39074G 39074G 2-Door Bypass Hardware No Finger Pull Vendor Prod: 12-079-000', 2, 4.85, '39074G'),
      pdfLine('29', "63050-06 63050-06 6' Aluminum Bipass Track Vendor Prod: 4530 6'", 1, 22.03, '63050-06'),
      pdfLine('30', '39074G 39074G 2-Door Bipass Hardware No Finger Pull Vendor Prod: 12-079-000', 1, 4.85, '39074G'),
    ],
    qb: [
      qbLine('14', '6/0 TRACK, BAG OF WHEELS & BLOCK (NO PLASTIC GUIDE) | Qty: 1', 1, 26.88),
      qbLine('16', '5/0 TRACK, BAG OF WHEELS & BLOCK (NO PLASTIC GUIDE) | Qty: 2', 2, 23.43),
    ],
  });

  assert.equal(result.discrepancias.length, 0);
  assert.deepEqual(result.matched_lines.map((row) => row.pdf_line).sort(), ['14, 15', '29, 30']);
});

test('Part 2 §22: a shorter description is not a discrepancy; missing hand is reported as unverified', () => {
  const result = reconcile({
    supplier: 'El & El Wood Products',
    pdf: [pdfLine('1', 'INTPREFIT 2/8 X 6/8 (1-3/8" PRIMED MDF 2 PANEL SQUARE) S/B, CARPET CUT6\' 7-1/4"', 2, 120)],
    qb: [qbLine('1', '2-8 X 6\' 7-1/4" X 1-3/8" MDF 2 PANEL SQUARE S/B | Hand: L | Qty: 2', 2, 120)],
  });

  assert.equal(result.discrepancias.length, 0);
  const row = result.matched_lines[0];
  assert.equal(row.match_type, 'COMPATIBLE_ATTRIBUTES');
  assert.deepEqual(row.unverified_attributes, [{ field: 'hand', stated_by: 'QUICKBOOKS', value: 'L' }]);
});

test('Height decision (option 1): Woodgrain door-size 6/7-1/4 vs QB 6\' 7-1/8" matches and is reported as unverified', () => {
  const result = reconcile({
    supplier: 'Woodgrain',
    pdf: [pdfLine('1', 'HI Interior Door Entry 2/10 6/7-1/4 1-3/8 LH HC 6PNL SM SINGLE BORE & HINGE PREP 3 US3-4 HINGES ***LH WOOD***', 2, 61.4)],
    qb: [qbLine('1', '2-10 X 6\' 7-1/8" X 1-3/8" HC SMOOTH 6-PANEL, SB | Hand: L | Qty: 2', 2, 61.4)],
  });

  assert.equal(result.discrepancias.length, 0);
  assert.deepEqual(result.matched_lines[0].unverified_attributes, [
    { field: 'actual_height', stated_by: 'BOTH', value: 'Vendor 6\' 7-1/4" / QuickBooks 6\' 7-1/8"' },
  ]);
});

test('Height decision (option 1): a door-size height more than 1/8" away is still a dimension mismatch', () => {
  const result = reconcile({
    supplier: 'Woodgrain',
    pdf: [pdfLine('1', 'HI Interior Door Entry 2/10 6/7-1/4 1-3/8 LH HC 6PNL SM SINGLE BORE ***LH WOOD***', 2, 61.4)],
    qb: [qbLine('1', '2-10 X 6\' 7" X 1-3/8" HC SMOOTH 6-PANEL, SB | Hand: L | Qty: 2', 2, 61.4)],
  });

  const row = rowForPdf(result, '1');
  assert.equal(row.type, 'DESCRIPTION_MISMATCH');
  assert.deepEqual(conflictFields(row), ['actual_height']);
});

test('Part 2 §2: aggregation never mixes different handing', () => {
  const qbLouver = (hand) => `2-8 X 6' 7-1/4" X 1-3/8" MDF FULL LOUVER S/B (LOUVERS DOWN) | Hand: ${hand} | Qty: 1`;
  const result = reconcile({
    supplier: 'El & El Wood Products',
    pdf: [pdfLine('1', 'INTPREFIT 2/8 X 6/8 (1-3/8" PRIMED MDF LOUVER/LOUVER DOOR) SLATS DOWN, LH WOOD, SINGLE BORE', 2, 139.75)],
    qb: [qbLine('1', qbLouver('L'), 1, 139.75), qbLine('2', qbLouver('R'), 1, 139.75)],
  });

  assert.equal(rows(result).some((row) => row.match_type === 'AGGREGATED_PRODUCT'), false);
  assert.equal(result.matched_lines.length, 0);
});

test('Final Clean JSON: every discrepancy carries a section 22 classification', () => {
  const reconciled = reconcile({
    supplier: 'American Building Supply',
    pdf: [
      pdfLine('1', 'PASSAGE SOLSTICE LEVER 619', 39, 18.5, '9DEXJ10SOL619'),
      pdfLine('2', 'SCH DUMMY LATITUDE LEVER 622', 4, 22, '9SCHF170LAT622'),
      pdfLine('3', 'KWIKSET 405LRLRDT-514S LADERA LEVER ENTRY', 2, 40, '405LRLRDT-514S'),
    ],
    qb: [
      qbLine('4', 'Schlage - Passage Soltice Lever (J10 SOL 619) SN (@ Garage) | Qty: 10', 10, 18.5),
      qbLine('7', 'Schlage - Passage Soltice Lever (J10 SOL 619) SN | Qty: 28', 28, 18.5),
      qbLine('8', 'Schlage - Dummy Latitude Lever (F170 LAT 619) SN | Qty: 4', 4, 22),
    ],
  });
  const applied = runCodeNode(applySource, { ...reconciled, ai_review: { corrections: [] } });
  const clean = runCodeNode(cleanSource, applied);
  const classes = clean.discrepancias.map((row) => row.discrepancy_classes).sort();

  assert.deepEqual(classes, [['FINISH MISMATCH'], ['MISSING PRODUCT'], ['QUANTITY MISMATCH']]);
  assert.equal(clean.summary.discrepancy_class_counts['QUANTITY MISMATCH'], 1);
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
  console.log(`\n${failed} of ${tests.length} Phase 1 tests failed.`);
  process.exit(1);
}

console.log(`\nAll ${tests.length} Phase 1 tests passed.`);
