// Phase 2 vendor-rule tests for the n8n reconciliation code nodes.
// Run with: node docs/n8n-phase2-vendor-rules.test.cjs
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

function reconcile({ supplier = 'Top Notch Distributors', pdf, qb, rules }) {
  return runCodeNode(reconcileSource, {
    pdfData: { supplier, po_number: 'TEST', line_items: pdf },
    qbData: { qb_po_number: 'TEST', qb_vendor_name: supplier, qb_line_items: qb },
    ...(rules ? { normalization_rules: rules } : {}),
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

const elElWdll = (size, slats, hand, swing) => (
  `INTPREFIT ${size} WDLL (1-3/8" PRIMED MDF LOUVER/LOUVER DOOR) SLATS ${slats}, ${hand} HAND METAL ACTIVE, ${swing} (C), ` +
  'BEVEL 2 SIDES 3/16", KWIKFIT 335 HINGE PREP 8", 38", 68", .087 KWIKFIT, SINGLE BORE 2-1/8", 2-3/8"'
);
const qb730 = (slats, swing, hand) => (
  `2-8 X 6' 7-1/4" X 1-3/8" MDF PRIMED #730 LVR/LVR, S/B ${swing} (SLATS ${slats} ON HINGE SIDE) | Hand: ${hand} | Qty: 1`
);
const tmBypass = (hand) => `PREFIT DOOR ONLY 2-6 X 6-8 1-3/8 HC 2 PANEL SQUARE TOP BYPASS PREP / ${hand} WOOD`;
const qbBypass = (qty) => `2-6 X 6-8 X 1-3/8" HC 2-PANEL SQ TOP BYPASS | Qty: ${qty}`;

test('Part 2 §5: TM Cobb TYCO7000 MIRROR = 2-Sided Mirror; STEEL handing converted to wood handing', () => {
  const result = reconcile({
    supplier: 'T.M. Cobb',
    pdf: [
      pdfLine('1', "PREFIT DOOR ONLY 2-6 X 7-11-1/8 1-3/8 TYCO7000 MIRROR / IS-2 / LH STEEL 'IN SWING' /BORE: SGL BORE 60 DOWN / 2-1/8 BORE", 2, 259.93),
      pdfLine('2', "PREFIT DOOR ONLY 2-4 X 7-11-1/8 1-3/8 TYCO7000 MIRROR / IS-1 / RH STEEL 'IN SWING' /BORE: SGL BORE 60 DOWN / 2-1/8 BORE", 2, 257.57),
    ],
    qb: [
      qbLine('2', '2-6 X 7\' 11-1/8" X 1-3/8" 2-SIDED MIRROR (OVOLO STIKING), SB | Hand: R | Qty: 2', 2, 259.93),
      qbLine('3', '2-4 X 7\' 11-1/8" X 1-3/8" 2-SIDED MIRROR (OVOLO STIKING), SB | Hand: L | Qty: 2', 2, 257.57),
    ],
  });

  assert.equal(result.discrepancias.length, 0);
  assert.equal(result.matched_lines.length, 2);
  assert.equal(result.line_attributes.pdf['1'].door_model, '2_SIDED_MIRROR');
  assert.equal(result.line_attributes.pdf['1'].bore_prep, 'SINGLE_BORE');
  assert.ok(rowForPdf(result, '1').applied_rules.includes('MIRROR-TYCO7000-001'));
});

test('Part 2 §5 / §3: Haley compact size 268013/8 TYCO 7000 MIRROR matches a QuickBooks book mirror door', () => {
  const result = reconcile({
    supplier: 'Haley Bros.',
    pdf: [pdfLine('1', '268013/8 TYCO 7000 MIRROR PRMD', 1, 259.93)],
    qb: [qbLine('1', '2-6 X 8-0 X 1-3/8" 2-SIDED MIRROR (OVOLO STIKING), SB | BOOK | Qty: 1', 1, 259.93)],
  });

  assert.equal(result.discrepancias.length, 0);
  const attributes = result.line_attributes.pdf['1'];
  assert.equal(attributes.width, 30);
  assert.equal(attributes.thickness, '1-3/8');
  assert.equal(attributes.door_model, '2_SIDED_MIRROR');
});

test('Part 2 §5: IS-1 on a door that is not a mirror is not a mirror', () => {
  const result = reconcile({
    supplier: 'TM Cobb',
    pdf: [pdfLine('1', 'PREFIT DOOR ONLY 2-6 X 6-8 1-3/8 HC FLUSH / IS-1 / RH STEEL', 1, 80)],
    qb: [],
  });

  assert.equal(result.line_attributes.pdf['1'].door_model, null);
});

test('Part 2 §6: TM Cobb bypass 4 LH + 4 RH = QuickBooks 8 is a MATCH', () => {
  const result = reconcile({
    supplier: 'TM Cobb',
    pdf: [pdfLine('1', tmBypass('LH'), 4, 60), pdfLine('2', tmBypass('RH'), 4, 60)],
    qb: [qbLine('5', qbBypass(8), 8, 60)],
  });

  assert.equal(result.discrepancias.length, 0);
  const row = result.matched_lines[0];
  assert.equal(row.match_type, 'BYPASS_HANDING_SPLIT');
  assert.equal(row.pdf_qty, 8);
  assert.deepEqual(row.pdf_allocations.map((allocation) => allocation.line), ['1', '2']);
});

test('Part 2 §6: 5 LH + 3 RH is a BYPASS HANDING IMBALANCE; 4 LH + 3 RH is a QUANTITY MISMATCH', () => {
  const imbalance = reconcile({
    supplier: 'Haley Bros.',
    pdf: [pdfLine('1', tmBypass('LH'), 5, 60), pdfLine('2', tmBypass('RH'), 3, 60)],
    qb: [qbLine('5', qbBypass(8), 8, 60)],
  });
  assert.equal(imbalance.discrepancias.length, 1);
  assert.equal(imbalance.discrepancias[0].type, 'BYPASS_HANDING_IMBALANCE');
  assert.deepEqual(imbalance.discrepancias[0].discrepancy_classes, ['BYPASS HANDING IMBALANCE']);

  const short = reconcile({
    supplier: 'Haley Bros.',
    pdf: [pdfLine('1', tmBypass('LH'), 4, 60), pdfLine('2', tmBypass('RH'), 3, 60)],
    qb: [qbLine('5', qbBypass(8), 8, 60)],
  });
  assert.equal(short.discrepancias[0].type, 'QTY_MISMATCH');
});

test('Part 2 §6: an odd QuickBooks bypass quantity requires confirmation', () => {
  const result = reconcile({
    supplier: 'TM Cobb',
    pdf: [pdfLine('1', tmBypass('LH'), 4, 60), pdfLine('2', tmBypass('RH'), 3, 60)],
    qb: [qbLine('5', qbBypass(7), 7, 60)],
  });

  assert.equal(result.discrepancias[0].type, 'REQUIRES_CONFIRMATION');
  assert.ok(result.discrepancias[0].discrepancy_classes.includes('REQUIRES CONFIRMATION'));
});

test('Part 2 §8: EL & EL non-louver INSWING = S/O; a QuickBooks S/I is a swing mismatch', () => {
  const oneLite = 'INTPREFIT 3/0 X 8/0 8001 (1-3/8" PRIMED 1 LITE CLEAR) LEFT HAND METAL ACTIVE, INSWING (A), NO BORE, CARPET CUT 7\' 11-1/4"';
  const qbLite = (swing) => `3-0 X 7' 11-1/4" X 1-3/8" FULL 1-LITE CLEAR OVOLO STICKING N/B, ${swing} | Hand: R | Qty: 1`;

  const match = reconcile({ supplier: 'El & El Wood Products', pdf: [pdfLine('1', oneLite, 1, 210)], qb: [qbLine('3', qbLite('S/O'), 1, 210)] });
  assert.equal(match.discrepancias.length, 0);
  assert.equal(match.line_attributes.pdf['1'].swing, 'S/O');
  assert.ok(match.matched_lines[0].applied_rules.includes('ELEL-SWING-001'));

  const mismatch = reconcile({ supplier: 'El & El Wood Products', pdf: [pdfLine('1', oneLite, 1, 210)], qb: [qbLine('3', qbLite('S/I'), 1, 210)] });
  assert.equal(mismatch.discrepancias.length, 1);
  assert.deepEqual(conflictFields(mismatch.discrepancias[0]), ['swing']);
  assert.deepEqual(mismatch.discrepancias[0].discrepancy_classes, ['SWING DIRECTION MISMATCH']);
});

test('Part 2 §9: louver slats control the swing; EL & EL OUTSWING is ignored on louver doors', () => {
  // Client PO 34077: SLATS UP, LEFT HAND METAL ACTIVE, OUTSWING vs QuickBooks S/I (SLATS UP), Hand R.
  const result = reconcile({
    supplier: 'El & El Wood Products',
    pdf: [pdfLine('4', elElWdll('2/8 X 6/8', 'UP', 'LEFT', 'OUTSWING'), 1, 139.75)],
    qb: [qbLine('5', qb730('UP', 'S/I', 'R'), 1, 139.75)],
    rules: [{ rule_id: 'ELEL-WDLL-730-001', approval_status: 'APPROVED', approved_by: 'Test', approval_date: '2026-12-08' }],
  });

  assert.equal(result.discrepancias.length, 0);
  assert.equal(result.matched_lines.length, 1);
  assert.equal(result.line_attributes.pdf['4'].swing, 'S/I');
  assert.equal(result.line_attributes.pdf['4'].hand, 'R');
});

test('Part 2 §13 / §23: WDLL = #730 requires confirmation while pending; a database approval makes it a match', () => {
  const lines = {
    supplier: 'El & El Wood Products',
    pdf: [pdfLine('1', elElWdll('2/8 X 6/8', 'DOWN', 'RIGHT', 'OUTSWING'), 1, 139.75)],
    qb: [qbLine('2', qb730('DOWN', 'S/O', 'L'), 1, 139.75)],
  };

  const pending = reconcile(lines);
  assert.equal(pending.discrepancias[0].type, 'REQUIRES_CONFIRMATION');
  assert.deepEqual(pending.discrepancias[0].discrepancy_classes, ['REQUIRES CONFIRMATION']);
  assert.equal(pending.ai_review_items.length, 0);

  const approved = reconcile({ ...lines, rules: [{ rule_id: 'ELEL-WDLL-730-001', approval_status: 'APPROVED' }] });
  assert.equal(approved.discrepancias.length, 0);
  assert.equal(approved.normalization_rule_source, 'DATABASE');
});

test('Part 2 §23: database rules can disable an approved rule and add a new alias', () => {
  const book = {
    supplier: 'Woodgrain',
    pdf: [pdfLine('13', 'IHPH28688 2868 1-3/8 HC Primed Hdbd Flush Vendor Prod: SQ, FIBER, DOUBLE BOTTOM', 2, 45.61)],
    qb: [qbLine('15', '2-8 X 6-8 X 1-3/8" HC HARDBOARD X BOOK', 2, 45.61)],
  };

  assert.equal(reconcile(book).line_attributes.pdf['13'].edge_prep, 'BOOK');
  const disabled = reconcile({ ...book, rules: [{ rule_id: 'BOOK-PREP-001', approval_status: 'REJECTED' }] });
  assert.equal(disabled.line_attributes.pdf['13'].edge_prep, null);

  const added = reconcile({
    supplier: 'Woodgrain',
    pdf: [pdfLine('1', 'HI Interior Door Entry 2/8 6/8 1-3/8 HC SANTA FE SMOOTH SB', 1, 70)],
    qb: [],
    rules: [{
      rule_id: 'DB-ALIAS-0001', kind: 'DOOR_MODEL_ALIAS', vendor_keys: ['WOODGRAIN'], original_terms: ['SANTA FE'],
      normalized: 'SANTA_FE', approval_status: 'APPROVED',
    }],
  });
  assert.equal(added.line_attributes.pdf['1'].door_model, 'SANTA_FE');
});

test('Part 2 §10: OREPac S84800 is reversible; QuickBooks LH + RH combine against the vendor quantity', () => {
  const result = reconcile({
    supplier: 'OrePac',
    pdf: [pdfLine('2', '3/0 x 8/0 x 1-3/4" S84800 SS Craftsman Shaker DB HP SSE830103JU1-009833', 4, 484.75)],
    qb: [
      qbLine('2', '3-0 X 8-0 X 1-3/4" THERMATRU SMOOTH STAR 2-PANEL CRAFTSMAN SHAKER S84800 D/B, SI | Hand: R | Qty: 2', 2, 484.75),
      qbLine('3', '3-0 X 8-0 X 1-3/4" THERMATRU SMOOTH STAR 2-PANEL CRAFTSMAN SHAKER S84800 D/B, SI | Hand: L | Qty: 2', 2, 484.75),
    ],
  });

  assert.equal(result.discrepancias.length, 0);
  assert.equal(result.matched_lines[0].qb_qty, 4);
  assert.ok(result.matched_lines[0].applied_rules.includes('OREPAC-REVERSIBLE-001'));
});

test('Part 2 §10: OREPac S8000 LE 1-Lite keeps handing validation', () => {
  const result = reconcile({
    supplier: 'OrePac',
    pdf: [pdfLine('2', '3/0 x 8/0 - Right Hand Inswing (1B) - S8000-LE - Exterior Therma-Tru Door Slab Only - Full Lite Low-E', 3, 676)],
    qb: [qbLine('2', '3-0 X 8-0 X 1-3/4 THERMATRU S8000LE 1-LITE LOW-E W/MULTI-POINT HARDWARE INSTALLED, SI | Hand: LH | Qty: 3', 3, 676)],
  });

  assert.equal(result.discrepancias.length, 0);
  assert.equal(result.line_attributes.pdf['2'].hand, 'L');
  assert.equal(result.line_attributes.qb['2'].hand, 'L');
});

test('Part 2 §12: SQUARE EDGE, DBL BOTTOM = BOOK, but hollow core vs solid core is still reported', () => {
  const result = reconcile({
    supplier: 'Woodgrain',
    pdf: [pdfLine('36', 'WGIHLA30688 3068 1-3/8 HC 2 Panel Shaker Smooth Vendor Prod: SQUARE EDGE, DBL BOTTOM', 1, 82.6)],
    qb: [qbLine('19', '3-0 X 80" X 1-3/8 SC  MASONITE LOGAN 2-PANEL SMOOTH NB (BOOK) | Qty: 1', 1, 159.93)],
  });

  const row = rowForPdf(result, '36');
  assert.equal(row.type, 'DESCRIPTION_MISMATCH');
  assert.deepEqual(conflictFields(row), ['core']);
  assert.deepEqual(row.discrepancy_classes, ['CORE TYPE MISMATCH', 'UNIT PRICE MISMATCH']);
  assert.equal(result.line_attributes.pdf['36'].edge_prep, 'BOOK');
});

test('Part 2 §13: Woodgrain 2PNL SQ BIPASS PREP / BORE THRU = QuickBooks Carrara S/B; other vendors are not mapped', () => {
  const pdf = [pdfLine('18', 'HI Interior Door Entry 2/4 6/6-1/2 1-3/8 HC 2PNL SQ BIPASS PREP ***BORE THRU***', 4, 53.62)];
  const qb = [qbLine('22', '2-4 X 6\' 6-1/2" X 1-3/8" HC CARRARA 2-PANEL SQ S/B | Qty: 4', 4, 53.62)];

  const woodgrain = reconcile({ supplier: 'Woodgrain', pdf, qb });
  assert.equal(woodgrain.discrepancias.length, 0);
  assert.equal(woodgrain.line_attributes.pdf['18'].bore_prep, 'SINGLE_BORE');
  assert.equal(woodgrain.line_attributes.pdf['18'].door_model, 'CARRARA');
  assert.deepEqual(woodgrain.matched_lines[0].applied_rules, ['WOODGRAIN-BYPASS-BORE-THRU-001', 'WOODGRAIN-CARRARA-001']);

  const other = reconcile({ supplier: 'Top Notch Distributors', pdf, qb });
  assert.equal(other.line_attributes.pdf['18'].bore_prep, null);
  assert.equal(other.line_attributes.pdf['18'].door_model, null);
});

test('Part 2 §20: prefit jamb casing profile read from the vendor code (F2480HCOL120CSG = 120)', () => {
  const result = reconcile({
    supplier: 'Woodgrain',
    pdf: [pdfLine('19', 'F2480HCOL120CSG 80 Prefit Jambs 2/4 8/0 LH PREFIT JAMB SET 4-9/16 MDF PRIMED JAMB 2-1/4 2RE MDF CSG MDF STOP 4 US3-4 HINGES ***LH WOOD*** ***PIN NAIL STOP TOP & BOTTOM ONLY***', 16, 50.83)],
    qb: [qbLine('23', '2-4 X 8-0 X 4-9/16" FB PREFIT JAMB W/120MUL 2-1/4" 2RE MDF CASING | Hand: L | Qty: 16', 16, 50.83)],
  });

  assert.equal(result.discrepancias.length, 0);
  assert.equal(result.line_attributes.pdf['19'].casing_profile, '120');
});

test('Part 2 §20: jamb depth 4-13/16 vs 4-3/4 is unverified; 4-9/16 vs 6-1/2 is a dimension mismatch', () => {
  const jamb = (depth) => `Prefit Jambs 2/4 6/8 LH PREFIT JAMB SET ${depth} MDF PRIMED JAMB 2-1/4 356 MDF CSG MDF STOP 3 US3-4 HINGES ***LH WOOD***`;
  const close = reconcile({
    supplier: 'Woodgrain',
    pdf: [pdfLine('22', jamb('4-13/16'), 11, 42.5)],
    qb: [qbLine('26', '2-4 X 6-8 X 4-3/4" FB PREFIT JAMB W/152MUL 2-1/4" #356 MDF CASING | Hand: L | Qty: 11', 11, 42.5)],
  });
  assert.equal(close.discrepancias.length, 0);
  assert.equal(close.matched_lines[0].unverified_attributes.find((item) => item.field === 'jamb_depth').stated_by, 'BOTH');

  const far = reconcile({
    supplier: 'Woodgrain',
    pdf: [pdfLine('22', jamb('4-9/16'), 11, 42.5)],
    qb: [qbLine('26', '2-4 X 6-8 X 6-1/2" FB PREFIT JAMB W/152MUL 2-1/4" #356 MDF CASING | Hand: L | Qty: 11', 11, 42.5)],
  });
  assert.deepEqual(conflictFields(far.discrepancias[0]), ['jamb_depth']);
});

test('Part 2 §25: AI guard blocks an AI match when swing conflicts', () => {
  const reconciled = reconcile({
    supplier: 'El & El Wood Products',
    pdf: [pdfLine('1', 'INTPREFIT 3/0 X 8/0 8001 (1-3/8" PRIMED 1 LITE CLEAR) LEFT HAND METAL ACTIVE, INSWING (A), NO BORE', 1, 210)],
    qb: [qbLine('3', '3-0 X 8-0 X 1-3/8" FULL 1-LITE CLEAR N/B, S/I | Hand: R | Qty: 1', 1, 210)],
  });
  const applied = runCodeNode(applySource, {
    ...reconciled,
    ai_review: { corrections: [{ status: 'MATCH_CONFIRMED', pdf_line: '1', qb_line: '3', safe_to_auto_apply: true, reason: 'Same door.' }] },
  });
  const clean = runCodeNode(cleanSource, applied);

  assert.equal((clean.matched_lines || []).length, 0);
  assert.ok(clean.discrepancias[0].discrepancy_classes.includes('SWING DIRECTION MISMATCH'));
});

test('Part 1 door review / Part 2 §7, §9: PO 33893 four WDLL lines pair by converted hand and slats', () => {
  const lines = {
    supplier: 'El & El Wood Products',
    pdf: [
      pdfLine('0001.00', elElWdll('2/8 X 6/8', 'DOWN', 'RIGHT', 'OUTSWING'), 1, 139.75),
      pdfLine('0002.00', elElWdll('2/8 X 6/8', 'DOWN', 'LEFT', 'OUTSWING'), 1, 139.75),
      pdfLine('0003.00', elElWdll('2/8 X 6/8', 'UP', 'RIGHT', 'INSWING'), 1, 139.75),
      pdfLine('0004.00', elElWdll('2/8 X 6/8', 'UP', 'LEFT', 'INSWING'), 2, 139.75),
    ],
    qb: [
      qbLine('2', qb730('DOWN', 'S/O', 'L'), 1, 134.75),
      qbLine('3', qb730('DOWN', 'S/O', 'R'), 1, 134.75),
      qbLine('4', qb730('UP', 'S/I', 'L'), 1, 134.75),
      qbLine('5', qb730('UP', 'S/I', 'R').replace('Qty: 1', 'Qty: 2'), 2, 134.75),
    ],
  };
  const expected = [['0001.00', '2'], ['0002.00', '3'], ['0003.00', '4'], ['0004.00', '5']];

  const pending = reconcile(lines);
  for (const [pdfRef, qbRef] of expected) {
    const row = rowForPdf(pending, pdfRef);
    assert.equal(String(row.qb_line), qbRef);
    assert.equal(row.type, 'REQUIRES_CONFIRMATION');
    assert.deepEqual(row.discrepancy_classes, ['REQUIRES CONFIRMATION', 'UNIT PRICE MISMATCH']);
  }

  const approved = reconcile({ ...lines, rules: [{ rule_id: 'ELEL-WDLL-730-001', approval_status: 'APPROVED' }] });
  for (const [pdfRef, qbRef] of expected) {
    const row = rowForPdf(approved, pdfRef);
    assert.equal(String(row.qb_line), qbRef);
    assert.equal(row.type, 'PRICE_MISMATCH');
  }
});

test('Part 2 §23: "Attach Normalization Rules" passes database rules, or falls back to code rules on error', () => {
  const attachSource = fs.readFileSync(path.join(__dirname, 'n8n-attach-normalization-rules.js'), 'utf8');
  const poItem = { json: { pdfData: { supplier: 'El & El Wood Products' }, qbData: {} }, binary: { data: { fileName: 'po.pdf' } } };
  const attach = (loaded) => new Function('$input', '$', attachSource)(
    { first: () => ({ json: loaded }) },
    (name) => {
      assert.equal(name, 'QuickBooks PO Found?1');
      return { first: () => poItem };
    },
  )[0];

  const ok = attach({ normalization_rules: [{ rule_id: 'ELEL-WDLL-730-001', approval_status: 'APPROVED' }], rule_count: 1 });
  assert.equal(ok.json.normalization_rules.length, 1);
  assert.equal(ok.json.normalization_rules_load_error, undefined);
  assert.equal(ok.binary.data.fileName, 'po.pdf');

  const failed = attach({ error: { message: 'relation "public.normalization_rules" does not exist' } });
  assert.equal(failed.json.normalization_rules, undefined);
  assert.match(failed.json.normalization_rules_load_error, /does not exist/);

  const reconciled = runCodeNode(reconcileSource, { ...failed.json, pdfData: { supplier: 'Woodgrain', line_items: [] }, qbData: { qb_line_items: [] } });
  assert.equal(reconciled.normalization_rule_source, 'DEFAULT');
  assert.match(reconciled.normalization_rules_load_error, /does not exist/);

  const empty = attach({ normalization_rules: [], rule_count: 0 });
  assert.match(empty.json.normalization_rules_load_error, /No rules/);
});

test('PO 33986: OREPac TS100 L 1 + R 2 = vendor 3 (MTL = steel), and ONE LITE = 1-LITE door', () => {
  const result = reconcile({
    supplier: 'OrePac Building Products',
    pdf: [
      pdfLine('1', '2/8 x 6/8 x 1-3/4" TS100 TRAD ST Flush Double Bore Hinge Prep TS28100U1-005264-4716', 3, 131.5, 'TSTF28DH'),
      pdfLine('2', '2/6 x 6/8 x 1-3/8 1501 Primed Ovolo Sticking One Lite Clear SG', 1, 127, '1501PROV2668'),
    ],
    qb: [
      qbLine('2', '2-8 X 6-8 X 1-3/4" THERMATRU TS100 MTL FLUSH D/B SI | Hand: L | Qty: 1', 1, 131.5),
      qbLine('3', '2-8 X 6-8 X 1-3/4" THERMATRU TS100 MTL FLUSH D/B SI | Hand: R | Qty: 2', 2, 131.5),
      qbLine('4', '2-6 X 6-8 X 1-3/8" 1-LITE WOOD CLEAR GLASS OVOLO STICKING X BOOK', 1, 127),
    ],
  });

  assert.equal(result.discrepancias.length, 0);
  assert.equal(result.matched_lines.length, 2);
  assert.equal(rowForPdf(result, '1').qb_qty, 3);
  assert.equal(result.line_attributes.qb['2'].material, 'STEEL');
  assert.equal(result.line_attributes.pdf['2'].category, 'INTERIOR_DOOR');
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
  console.log(`\n${failed} of ${tests.length} Phase 2 tests failed.`);
  process.exit(1);
}

console.log(`\nAll ${tests.length} Phase 2 tests passed.`);
