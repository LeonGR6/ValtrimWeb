// Phase 0 normalization tests for the n8n reconciliation code nodes.
// Run with: node docs/n8n-phase0-normalization.test.cjs
// Fixtures use real vendor and QuickBooks descriptions from POs 33711, 33714, 33843, 34077 and 33761.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const reconcileSource = fs.readFileSync(path.join(__dirname, 'n8n-reconcile-v2-code-node.js'), 'utf8');
const applySource = fs.readFileSync(path.join(__dirname, 'n8n-apply-ai-corrections-v2.js'), 'utf8');

function runCodeNode(source, json) {
  const execute = new Function('$input', source);
  return execute({ first: () => ({ json, binary: {} }) })[0].json;
}

function reconcile({ supplier = 'El & El Wood Products', pdf, qb }) {
  return runCodeNode(reconcileSource, {
    pdfData: { supplier, po_number: 'TEST', line_items: pdf },
    qbData: { qb_po_number: 'TEST', qb_vendor_name: supplier, qb_line_items: qb },
  });
}

function pdfLine(line, description, qty, unitPrice) {
  return {
    line,
    description,
    ordered: qty,
    unit_price: unitPrice,
    extd_price: unitPrice === null ? null : Math.round(qty * unitPrice * 100) / 100,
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

function rowFor(result, pdfRef) {
  return [...result.matched_lines, ...result.discrepancias].find((row) => String(row.pdf_line) === String(pdfRef));
}

function conflictFields(row) {
  return (row.description_differences || []).map((difference) => difference.field).sort();
}

const elElLouver = (size, hand, slats, bore, extra = '') => (
  `INTPREFIT ${size} WDLL (1-3/8" PRIMED MDF LOUVER/LOUVER DOOR) SLATS ${slats}, ${hand} HAND METAL ACTIVE, ` +
  `OUTSWING (C), BEVEL 2 SIDES 3/16", KWIKFIT 435 HINGE PREP 8", 32-1/2", 57", 81-1/2", .087 KWIKFIT, ` +
  `HINGE SIZE 3-1/2X 5/8 RAD, ${bore}${extra}`
);

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('PO 33711: MDF vs PINE is a material mismatch once metal handing is converted', () => {
  const result = reconcile({
    pdf: [
      pdfLine('1', elElLouver('2/10 X 8/0', 'RIGHT', 'DOWN', 'SINGLE BORE 2-1/8",2-3/8"', ', CARPET CUT 7\' 11-1/8"'), 3, 192.75),
      pdfLine('2', elElLouver('2/0 X 8/0', 'RIGHT', 'DOWN', 'NO BORE', ', CARPET CUT7\' 11-1/8"'), 3, 162.75),
      pdfLine('3', elElLouver('2/0 X 8/0', 'LEFT', 'DOWN', 'NO BORE', ', CARPET CUT7\' 11-1/8"'), 3, 162.75),
    ],
    qb: [
      qbLine('2', '2-10 X 7\' 11-1/8" X 1-3/8" PINE FULL LOUVER SB (LOUVERS DOWN ON HINGE SIDE) | Hand: L | Qty: 3', 3, 192.75),
      qbLine('3', '2-0 X 7\' 11-1/8" X 1-3/8" PINE FULL LOUVER NB (LOUVERS DOWN ON HINGE SIDE) | Hand: L | Qty: 3', 3, 162.75),
      qbLine('4', '2-0 X 7\' 11-1/8" X 1-3/8" PINE FULL LOUVER NB (LOUVERS DOWN ON HINGE SIDE) | Hand: R | Qty: 3', 3, 162.75),
    ],
  });

  assert.equal(result.matched_lines.length, 0);
  assert.equal(result.discrepancias.length, 3);

  for (const [pdfRef, qbRef] of [['1', '2'], ['2', '3'], ['3', '4']]) {
    const row = rowFor(result, pdfRef);
    assert.equal(row.type, 'DESCRIPTION_MISMATCH');
    assert.equal(String(row.qb_line), qbRef);
    assert.deepEqual(conflictFields(row), ['material']);
    assert.deepEqual(row.discrepancy_classes, ['MATERIAL MISMATCH']);
  }
});

test('PO 33714: material missing in QuickBooks is not a conflict', () => {
  const result = reconcile({
    pdf: [pdfLine('0001.00', elElLouver('2/10 X 8/0', 'RIGHT', 'DOWN', 'SINGLE BORE 2-1/8"'), 3, 192.75)],
    qb: [qbLine('2', '2-10 X 7\' 11-1/8" X 1-3/8"  FULL LOUVER SB (LOUVERS DOWN ON HINGE SIDE) | Hand: L | Qty: 3', 3, 192.75)],
  });

  assert.equal(result.discrepancias.length, 0);
  assert.equal(result.matched_lines.length, 1);
});

test('PO 33843: metal handing conversion pairs 1-lite doors and exposes single bore vs no bore', () => {
  const oneLite = (hand) => (
    `INTPREFIT 3/0 X 8/0 8001 (1-3/8" PRIMED 1 LITE CLEAR) ${hand} HAND METAL ACTIVE, INSWING (A), BEVEL 2 SIDES 3/16", ` +
    'KWIKFIT 435 HINGE PREP 8", 32-1/2", 57", 81-1/2", .087 KWIKFIT, HINGE SIZE 3-1/2X 5/8 RAD, SINGLE BORE 2-1/8",2-3/8"'
  );
  const result = reconcile({
    pdf: [pdfLine('0001.00', oneLite('LEFT'), 1, 218.75), pdfLine('0002.00', oneLite('RIGHT'), 1, 218.75)],
    qb: [
      qbLine('1', '3-0 X 7\' 11-1/4" X 1-3/8" FULL 1-LITE CLEAR OVOLO STICKING N/B | Hand: L | Qty: 1', 1, 218.75),
      qbLine('2', '3-0 X 7\' 11-1/4" X 1-3/8" FULL 1-LITE CLEAR OVOLO STICKING S/B | Hand: R | Qty: 1', 1, 218.75),
    ],
  });

  const leftMetal = rowFor(result, '0001.00');
  assert.equal(leftMetal.status, 'MATCHED');
  assert.equal(String(leftMetal.qb_line), '2');

  const rightMetal = rowFor(result, '0002.00');
  assert.equal(rightMetal.type, 'DESCRIPTION_MISMATCH');
  assert.equal(String(rightMetal.qb_line), '1');
  assert.deepEqual(conflictFields(rightMetal), ['bore_prep']);
});

test('Carpet cut is the actual height: 6\' 7-1/8" vs 6\' 7-1/4" is a dimension mismatch', () => {
  const result = reconcile({
    pdf: [pdfLine('1', 'INTPREFIT 2/8 X 6/8 (1-3/8" PRIMED MDF 2 PANEL SQUARE) LH WOOD, S/B, CARPET CUT6\' 7-1/8"', 2, 120)],
    qb: [qbLine('1', '2-8 X 6\' 7-1/4" X 1-3/8" MDF 2 PANEL SQUARE S/B | Hand: L | Qty: 2', 2, 120)],
  });

  const row = rowFor(result, '1');
  assert.equal(row.type, 'DESCRIPTION_MISMATCH');
  assert.deepEqual(conflictFields(row), ['actual_height']);
  assert.match(row.message, /6' 7-1\/8"/);
  assert.match(row.message, /6' 7-1\/4"/);
});

test('Matching carpet cut and nominal height without carpet cut still match', () => {
  const result = reconcile({
    pdf: [
      pdfLine('1', 'INTPREFIT 2/8 X 6/8 (1-3/8" PRIMED MDF 2 PANEL SQUARE) S/B, CUSTOM CARPET CUT DIMENSION 6/7-1/4"', 2, 120),
      pdfLine('2', 'INTPREFIT 3/0 X 6/8 (1-3/8" PRIMED MDF 2 PANEL SQUARE) S/B', 1, 130),
    ],
    qb: [
      qbLine('1', '2-8 X 6\' 7-1/4" X 1-3/8" MDF 2 PANEL SQUARE S/B | Qty: 2', 2, 120),
      qbLine('2', '3-0 X 6\' 7-1/4" X 1-3/8" MDF 2 PANEL SQUARE S/B | Qty: 1', 1, 130),
    ],
  });

  assert.equal(result.discrepancias.length, 0);
  assert.equal(result.matched_lines.length, 2);
});

test('Blank vendor price is never treated as $0', () => {
  const result = reconcile({
    pdf: [
      pdfLine('1', 'INTPREFIT 2/8 X 6/8 (1-3/8" PRIMED MDF 2 PANEL SQUARE) S/B', 2, null),
      pdfLine('2', 'INTPREFIT 3/0 X 6/8 (1-3/8" PRIMED MDF 2 PANEL SQUARE) S/B', 1, null),
    ],
    qb: [
      qbLine('1', '2-8 X 6-8 X 1-3/8" MDF 2 PANEL SQUARE S/B', 2, 120),
      qbLine('2', '3-0 X 6-8 X 1-3/8" MDF 2 PANEL SQUARE S/B', 3, 130),
    ],
  });

  const sameQty = rowFor(result, '1');
  assert.equal(sameQty.type, 'REQUIRES_CONFIRMATION');
  assert.equal(sameQty.price_missing, true);
  assert.equal(sameQty.variance, null);

  const differentQty = rowFor(result, '2');
  assert.equal(differentQty.type, 'REQUIRES_CONFIRMATION');
  assert.match(differentQty.message, /quantity differs/);
  assert.equal(result.matched_lines.length, 0);
});

test('Price derived from extended amount when only the unit price is blank', () => {
  const result = reconcile({
    pdf: [{ line: '1', description: 'INTPREFIT 2/8 X 6/8 (1-3/8" PRIMED MDF 2 PANEL SQUARE) S/B', ordered: 2, unit_price: null, extd_price: 240 }],
    qb: [qbLine('1', '2-8 X 6-8 X 1-3/8" MDF 2 PANEL SQUARE S/B', 2, 120)],
  });

  assert.equal(result.matched_lines.length, 1);
});

test('Woodgrain Timely entry unit with metal handing is reversed exactly once', () => {
  const result = reconcile({
    supplier: 'Woodgrain',
    pdf: [
      pdfLine('1', '2/8 6/8 1-3/4 SC FLUSH ENTRY UNIT S/B 4-9/16 JAMB 5-1/2"OC TIMELY HINGE PREP ** RH METAL HANDING ** ** APPLY 20/MIN LABEL **', 1, 410),
      pdfLine('2', '2/8 6/8 1-3/4 SC FLUSH ENTRY UNIT S/B 4-9/16 JAMB 5-1/2"OC TIMELY PREP ***LH METAL*** ***APPLY 20MIN LABEL***', 1, 410),
    ],
    qb: [
      qbLine('1', '2-8 X 6-8 1-3/4 SC FLUSH ENTRY UNIT S/B 4-9/16 20MIN | Hand: L', 1, 410),
      qbLine('2', '2-8 X 6-8 1-3/4 SC FLUSH ENTRY UNIT S/B 4-9/16 20MIN | Hand: R', 1, 410),
    ],
  });

  assert.equal(result.discrepancias.length, 0);
  assert.equal(String(rowFor(result, '1').qb_line), '1');
  assert.equal(String(rowFor(result, '2').qb_line), '2');
  assert.equal(result.vendor_key, 'WOODGRAIN');
});

test('Vendor names are canonicalized', () => {
  const cases = [
    ['T.M. Cobb', 'TM_COBB'],
    ['TM Cobb', 'TM_COBB'],
    ['Metrie EL & EL, LLC', 'EL_AND_EL'],
    ['El & El Wood Products', 'EL_AND_EL'],
    ['OrePac Building Products', 'OREPAC'],
    ['Orepac', 'OREPAC'],
    ['Haley Bros.', 'HALEY'],
    ['Top Notch', 'TOP_NOTCH'],
    ['American Building Supply', 'ABS'],
  ];

  for (const [supplier, key] of cases) {
    assert.equal(reconcile({ supplier, pdf: [], qb: [] }).vendor_key, key, supplier);
  }
});

test('PO 34077: converted hand and slat swing agree; WDLL vs #730 waits for alias approval; guard blocks AI matches with conflicting hand', () => {
  const qb730 = (slats, swing, hand) => (
    `2-8 X 6' 7-1/4" X 1-3/8" MDF PRIMED #730 LVR/LVR , S/B @LAUNDRY ${swing} (SLATS ${slats}) | Hand: ${hand} | Qty: 1`
  );
  const pdf = [
    pdfLine('1', elElLouver('2/8 X 6/8', 'RIGHT', 'DOWN', 'SINGLE BORE 2-1/8"'), 1, 139.75),
    pdfLine('4', elElLouver('2/8 X 6/8', 'LEFT', 'UP', 'SINGLE BORE 2-1/8"'), 1, 139.75),
  ];

  // Phase 2: the alias WDLL = #730 is pending verification (requirements part 2, section 13), so the
  // engine pairs the lines itself and asks for confirmation instead of sending them to AI review.
  const pending = reconcile({
    pdf,
    qb: [qbLine('2', qb730('DOWN', 'S/O', 'L'), 1, 139.75), qbLine('5', qb730('UP', 'S/I', 'R'), 1, 139.75)],
  });
  assert.equal(pending.ai_review_items.length, 0);
  for (const [pdfRef, qbRef] of [['1', '2'], ['4', '5']]) {
    const row = rowFor(pending, pdfRef);
    assert.equal(row.type, 'REQUIRES_CONFIRMATION');
    assert.equal(String(row.qb_line), qbRef);
    assert.deepEqual(conflictFields(row), ['door_model']);
    assert.ok(row.applied_rules.includes('ELEL-WDLL-730-001'));
  }
  assert.equal(pending.line_attributes.pdf['4'].hand, 'R');
  assert.equal(pending.line_attributes.pdf['4'].hand_converted, true);
  assert.equal(pending.line_attributes.pdf['4'].swing, 'S/I');

  // QuickBooks hands swapped: lines pair by converted hand and the slat/swing conflict is named.
  const swapped = reconcile({
    pdf,
    qb: [qbLine('2', qb730('DOWN', 'S/O', 'R'), 1, 139.75), qbLine('5', qb730('UP', 'S/I', 'L'), 1, 139.75)],
  });
  for (const [pdfRef, qbRef] of [['1', '5'], ['4', '2']]) {
    const row = rowFor(swapped, pdfRef);
    assert.equal(row.type, 'DESCRIPTION_MISMATCH');
    assert.equal(String(row.qb_line), qbRef);
    assert.deepEqual(conflictFields(row), ['door_model', 'slat_direction', 'swing']);
    assert.ok(row.discrepancy_classes.includes('SWING DIRECTION MISMATCH'));
  }

  const correction = (pdfRef, qbRef) => ({
    status: 'MATCH_CONFIRMED', pdf_line: pdfRef, qb_line: qbRef, safe_to_auto_apply: true, reason: 'Same louver door.',
  });
  const applied = runCodeNode(applySource, { ...swapped, ai_review: { corrections: [correction('1', '2'), correction('4', '5')] } });
  assert.equal(applied.matched_lines.length, 0);
  for (const row of applied.discrepancias) {
    assert.ok(conflictFields(row).includes('hand'));
  }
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
  console.log(`\n${failed} of ${tests.length} Phase 0 tests failed.`);
  process.exit(1);
}

console.log(`\nAll ${tests.length} Phase 0 tests passed.`);
