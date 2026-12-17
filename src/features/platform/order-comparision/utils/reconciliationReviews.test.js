import test from 'node:test';
import assert from 'node:assert/strict';

import {
  REVIEW_DECISIONS,
  buildReviewKey,
  buildReviewPayload,
  formatReviewSummary,
  buildLinkedLine,
  canDecideProductIdentity,
  buildLinkMemberLine,
  buildLinkReviewPayloads,
  canLinkLines,
  isLinkableLine,
  isReviewableLine,
  linkPairsFor,
  latestReviewsByKey,
  linkCandidateScore,
  mergeEmployeeLinks,
} from './reconciliationReviews.js';

const line = {
  id: '4-0001.00-3',
  status: 'description-issue',
  pdfLineNumber: '0001.00',
  poLineNumber: '4',
  issueType: 'Requires Confirmation',
  discrepancyClasses: ['REQUIRES CONFIRMATION'],
  vendorDescription: { description: 'INTPREFIT 2/8 X 6/8 WDLL ...' },
  poDescription: '2-8 X 6\' 7-1/4" X 1-3/8" MDF PRIMED #730 LVR/LVR',
};

const order = {
  poNumber: '33893',
  vendor: 'El & El Wood Products',
  reconciliation: { vendor_key: 'EL_AND_EL' },
  dbRow: { last_reconciled_at: '2026-12-08T18:30:00Z' },
};

test('offers the five review options from requirements part 2, section 24', () => {
  assert.deepEqual(REVIEW_DECISIONS.map((decision) => decision.value), [
    'SAME_PRODUCT_PERMANENT',
    'SAME_PRODUCT_THIS_PO',
    'DIFFERENT_PRODUCT',
    'MISSING_INFORMATION',
    'PURCHASING_ERROR',
  ]);
});

test('review keys are stable across line number formats and grouped rows', () => {
  assert.equal(buildReviewKey(line), '1|4');
  assert.equal(buildReviewKey({ pdfLineNumber: '16, 17', poLineNumber: 20 }), '16,17|20');
  assert.equal(buildReviewKey({ pdfLineNumber: null, poLineNumber: '5' }), '-|5');
  assert.equal(buildReviewKey({ pdf_line: '2', qb_line: null }), '2|-');
});

test('only discrepancy rows can be reviewed', () => {
  assert.equal(isReviewableLine(line), true);
  assert.equal(isReviewableLine({ ...line, status: 'matched' }), false);
  assert.equal(isReviewableLine({ isSection: true, status: 'review' }), false);
});

test('a permanent decision is saved as a proposed rule; other decisions create no rule', () => {
  const permanent = buildReviewPayload({ decision: 'SAME_PRODUCT_PERMANENT', line, note: '  WDLL is #730  ', order });

  assert.equal(permanent.po_number, '33893');
  assert.equal(permanent.review_key, '1|4');
  assert.equal(permanent.rule_proposal_status, 'PROPOSED');
  assert.equal(permanent.note, 'WDLL is #730');
  assert.equal(permanent.vendor_key, 'EL_AND_EL');
  assert.equal(permanent.supplier, 'El & El Wood Products');
  assert.deepEqual(permanent.discrepancy_classes, ['REQUIRES CONFIRMATION']);
  assert.equal(permanent.comparison_reconciled_at, '2026-12-08T18:30:00Z');

  const thisPo = buildReviewPayload({ decision: 'SAME_PRODUCT_THIS_PO', line, note: '', order });
  assert.equal(thisPo.rule_proposal_status, null);
  assert.equal(thisPo.note, null);
});

test('rejects unknown decisions and missing PO numbers', () => {
  assert.throws(() => buildReviewPayload({ decision: 'APPROVE_ALL', line, order }), /review options/);
  assert.throws(() => buildReviewPayload({ decision: 'PURCHASING_ERROR', line, order: {} }), /purchase order number/);
});

test('the latest decision for a row is the current one', () => {
  const latest = latestReviewsByKey([
    { id: 1, review_key: '1|4', decision: 'MISSING_INFORMATION', created_at: '2026-12-08T10:00:00Z' },
    { id: 3, review_key: '1|4', decision: 'SAME_PRODUCT_PERMANENT', rule_proposal_status: 'PROPOSED', created_by_email: 'buyer@valtrim.test', created_at: '2026-12-08T11:00:00Z' },
    { id: 2, review_key: '2|5', decision: 'PURCHASING_ERROR', created_at: '2026-12-08T10:30:00Z' },
  ]);

  assert.equal(latest.get('1|4').id, 3);
  assert.equal(latest.get('2|5').decision, 'PURCHASING_ERROR');
  assert.equal(formatReviewSummary(latest.get('1|4')), 'Same product (remember) (rule proposed) by buyer@valtrim.test');
});

test('same / different product decisions need one vendor line and one QuickBooks line', () => {
  assert.equal(canDecideProductIdentity(line), true);
  assert.equal(canDecideProductIdentity({ pdfLineNumber: '2', poLineNumber: null }), false);
  assert.equal(canDecideProductIdentity({ pdfLineNumber: '16, 17', poLineNumber: '20' }), false);
  assert.deepEqual(
    REVIEW_DECISIONS.filter((decision) => decision.requiresPair).map((decision) => decision.value),
    ['SAME_PRODUCT_PERMANENT', 'SAME_PRODUCT_THIS_PO', 'DIFFERENT_PRODUCT'],
  );
});

const vendorOnly = {
  id: 'pdf-1', status: 'missing-qb', pdfLineNumber: '1', poLineNumber: null, confQty: 3, poQty: null,
  confUnitCost: 131.5, poUnitCost: null, confTotal: 394.5, poTotal: null,
  vendorDescription: { description: '2/8 x 6/8 x 1-3/4" TS100 TRAD ST Flush' }, poDescription: null,
};
const qbOnly = {
  id: 'qb-4', status: 'missing-pdf', pdfLineNumber: null, poLineNumber: '4', confQty: null, poQty: 3,
  confUnitCost: null, poUnitCost: 131.5, confTotal: null, poTotal: 394.5,
  vendorDescription: { description: null }, poDescription: '2-8 X 6-8 X 1-3/4" THERMATRU TS100 MTL FLUSH',
};
const section = (id) => ({ id, isSection: true, label: id });

test('a missing line links with a missing line of the other document or a compared row', () => {
  assert.equal(canLinkLines(vendorOnly, qbOnly), true);
  assert.equal(canLinkLines(qbOnly, vendorOnly), true);
  assert.equal(canLinkLines(vendorOnly, vendorOnly), false);
  assert.equal(canLinkLines(vendorOnly, { ...qbOnly, poLineNumber: '4, 5' }), false);
  // A row the engine compared (here a description issue) can take another line; its own pair is saved too.
  assert.deepEqual(linkPairsFor(line, qbOnly).map((pair) => pair.key), ['1|4', '1|4']);
  assert.equal(canLinkLines(line, line), false);
  assert.equal(canLinkLines({ ...line, status: 'matched' }, qbOnly), false);
});

test('a linked row combines both sides and compares quantity and price', () => {
  const linked = buildLinkedLine(qbOnly, vendorOnly);
  assert.equal(linked.status, 'linked');
  assert.equal(linked.pdfLineNumber, '1');
  assert.equal(linked.poLineNumber, '4');
  assert.equal(linked.issueType, 'Linked by employee');
  assert.equal(linked.variance, 0);
  assert.equal(buildReviewKey(linked), '1|4');

  const differs = buildLinkedLine(vendorOnly, { ...qbOnly, poQty: 2, poTotal: 263 });
  assert.equal(differs.issueType, 'Linked by employee - quantity differ');
  assert.equal(differs.variance, 131.5);
});

test('saved links replace the two missing rows by one linked row; empty sections are dropped', () => {
  const lines = [section('missing-qb'), vendorOnly, section('missing-pdf'), qbOnly];
  const linkReview = {
    id: 9, review_key: '1|4', decision: 'SAME_PRODUCT_THIS_PO', created_at: '2026-12-08T21:00:00Z',
    pdf_description: vendorOnly.vendorDescription.description, qb_description: qbOnly.poDescription,
  };

  const merged = mergeEmployeeLinks(lines, latestReviewsByKey([linkReview]));
  assert.deepEqual(merged.map((row) => row.id), ['missing-qb', 'linked-1|4']);
  assert.equal(merged[1].status, 'linked');

  // Undo: a later decision that is not "same product" separates the rows again.
  const undone = mergeEmployeeLinks(lines, latestReviewsByKey([
    linkReview,
    { ...linkReview, id: 10, decision: 'MISSING_INFORMATION', created_at: '2026-12-08T21:05:00Z' },
  ]));
  assert.deepEqual(undone.map((row) => row.id), lines.map((row) => row.id));

  // The documents changed since the link: rows stay apart.
  const changed = mergeEmployeeLinks(lines, latestReviewsByKey([{ ...linkReview, qb_description: 'OTHER' }]));
  assert.equal(changed.length, 4);
});

test('link candidates with the same quantity and unit price score highest', () => {
  assert.equal(linkCandidateScore(vendorOnly, qbOnly), 2);
  assert.equal(linkCandidateScore(vendorOnly, { ...qbOnly, poQty: 2 }), 1);
  assert.equal(linkCandidateScore(vendorOnly, { ...qbOnly, poQty: 2, poUnitCost: 99 }), 0);
  assert.equal(linkCandidateScore(vendorOnly, vendorOnly), 0);
});

// The case from PO review: vendor line 2 (qty 4) is one product that QuickBooks splits by hand
// into lines 3 and 2 (qty 2 each, same rate).
const vendorDoor = {
  id: 'pdf-2', status: 'missing-qb', pdfLineNumber: '2', poLineNumber: null, confQty: 4, poQty: null,
  confUnitCost: 484.75, poUnitCost: null, confTotal: 1939, poTotal: null,
  vendorDescription: { itemId: 'TFSKC2308DCE', description: '3/0 x 8/0 x 1-3/4" S84800 SS Craftsman Shaker DB HP' },
  poDescription: null,
};
const qbDoorLeft = {
  id: 'qb-3', status: 'missing-pdf', pdfLineNumber: null, poLineNumber: '3', confQty: null, poQty: 2,
  confUnitCost: null, poUnitCost: 484.75, confTotal: null, poTotal: 969.5,
  vendorDescription: { description: null }, poDescription: '3-0 X 8-0 S84800 D/B, SI | Hand: L | Qty: 2',
};
const qbDoorRight = { ...qbDoorLeft, id: 'qb-2', poLineNumber: '2', poDescription: '3-0 X 8-0 S84800 D/B, SI | Hand: R | Qty: 2' };
const linkReviewFor = (id, pdfLine, qbLine, minute = 0) => ({
  id,
  review_key: `${pdfLine.pdfLineNumber}|${qbLine.poLineNumber}`,
  decision: 'SAME_PRODUCT_THIS_PO',
  created_at: `2026-12-17T10:0${minute}:00Z`,
  pdf_description: pdfLine.vendorDescription.description,
  qb_description: qbLine.poDescription,
});
const doorLines = [section('missing-qb'), vendorDoor, section('missing-pdf'), qbDoorLeft, qbDoorRight];

test('one vendor line links with two QuickBooks lines and compares the summed quantity', () => {
  const first = mergeEmployeeLinks(doorLines, latestReviewsByKey([linkReviewFor(1, vendorDoor, qbDoorLeft)]));
  const linked = first.find((row) => row.status === 'linked');

  assert.equal(linked.issueType, 'Linked by employee - quantity differ');
  assert.equal(isLinkableLine(linked), true);
  // The second QB line can be dropped on the linked row; it pairs with the same vendor line.
  assert.deepEqual(linkPairsFor(qbDoorRight, linked).map((pair) => pair.key), ['2|2']);
  assert.equal(linkCandidateScore(qbDoorRight, linked), 2);
  assert.equal(linkCandidateScore(qbDoorRight, vendorDoor), 1);

  const both = mergeEmployeeLinks(doorLines, latestReviewsByKey([
    linkReviewFor(1, vendorDoor, qbDoorLeft),
    linkReviewFor(2, vendorDoor, qbDoorRight, 1),
  ]));
  const group = both.find((row) => row.status === 'linked');

  assert.deepEqual(both.map((row) => row.id), ['missing-qb', 'linked-2|3,2']);
  assert.equal(group.poLineNumber, '3, 2');
  assert.equal(group.confQty, 4);
  assert.equal(group.poQty, 4);
  assert.equal(group.poUnitCost, 484.75);
  assert.equal(group.poTotal, 1939);
  assert.equal(group.variance, 0);
  assert.equal(group.issueType, 'Linked by employee (1 vendor line with 2 QB lines)');
  assert.equal(group.poDescription, `${qbDoorLeft.poDescription} / ${qbDoorRight.poDescription}`);
  assert.deepEqual(group.qbParts, [
    { lineNumber: '3', description: qbDoorLeft.poDescription, qty: 2 },
    { lineNumber: '2', description: qbDoorRight.poDescription, qty: 2 },
  ]);
  assert.deepEqual(group.linkMembers.map((member) => member.key).sort(), ['2|2', '2|3']);

  // Undoing one link leaves the other pair linked.
  const undone = mergeEmployeeLinks(doorLines, latestReviewsByKey([
    linkReviewFor(1, vendorDoor, qbDoorLeft),
    linkReviewFor(2, vendorDoor, qbDoorRight, 1),
    { ...linkReviewFor(3, vendorDoor, qbDoorRight, 2), decision: 'MISSING_INFORMATION' },
  ]));
  assert.deepEqual(undone.map((row) => row.id), ['missing-qb', 'linked-2|3', 'missing-pdf', 'qb-2']);
});

test('two vendor lines link with one QuickBooks line (the other way)', () => {
  const vendorLeft = { ...vendorDoor, id: 'pdf-5', pdfLineNumber: '5', confQty: 2, confTotal: 969.5, vendorDescription: { description: 'S84800 LH' } };
  const vendorRight = { ...vendorDoor, id: 'pdf-6', pdfLineNumber: '6', confQty: 2, confTotal: 969.5, vendorDescription: { description: 'S84800 RH' } };
  const qbPair = { ...qbDoorLeft, id: 'qb-7', poLineNumber: '7', poQty: 4, poTotal: 1939, poDescription: 'S84800 | Qty: 4' };
  const lines = [vendorLeft, vendorRight, qbPair];
  const merged = mergeEmployeeLinks(lines, latestReviewsByKey([
    linkReviewFor(1, vendorLeft, qbPair),
    linkReviewFor(2, vendorRight, qbPair, 1),
  ]));

  assert.equal(merged.length, 1);
  assert.equal(merged[0].pdfLineNumber, '5, 6');
  assert.equal(merged[0].confQty, 4);
  assert.equal(merged[0].confUnitCost, 484.75);
  assert.equal(merged[0].issueType, 'Linked by employee (2 vendor lines with 1 QB line)');
});

test('a row the engine already joined keeps its links, so another line can be added later', () => {
  const applied = {
    id: 'emp-1', status: 'qty-issue', matchType: 'EMPLOYEE_CONFIRMED', pdfLineNumber: '2', poLineNumber: '3',
    confQty: 4, poQty: 2, confUnitCost: 484.75, poUnitCost: 484.75, confTotal: 1939, poTotal: 969.5,
    vendorDescription: vendorDoor.vendorDescription, poDescription: qbDoorLeft.poDescription,
  };
  const reviews = latestReviewsByKey([linkReviewFor(1, vendorDoor, qbDoorLeft)]);
  const [row] = mergeEmployeeLinks([applied], reviews);

  assert.deepEqual(row.linkMembers.map((member) => member.key), ['2|3']);
  assert.deepEqual(linkPairsFor(qbDoorRight, row).map((pair) => pair.key), ['2|2']);

  const member = buildLinkMemberLine(row.linkMembers[0], row);
  assert.equal(buildReviewKey(member), '2|3');
  assert.equal(canDecideProductIdentity(member), true);
});

test('a link is saved as one review per vendor|QuickBooks pair', () => {
  const payloads = buildLinkReviewPayloads({
    decision: 'SAME_PRODUCT_THIS_PO',
    note: 'split by hand',
    order,
    pairs: linkPairsFor(line, qbOnly),
    line: { issueType: 'Linked by employee' },
  });

  assert.deepEqual(payloads.map((payload) => payload.review_key), ['1|4', '1|4']);
  assert.equal(payloads[0].qb_description, line.poDescription);
  assert.equal(payloads[1].qb_description, qbOnly.poDescription);
  assert.equal(payloads[1].issue_type, 'Linked by employee');
});
