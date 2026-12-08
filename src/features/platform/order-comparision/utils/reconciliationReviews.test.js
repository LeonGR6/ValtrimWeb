import test from 'node:test';
import assert from 'node:assert/strict';

import {
  REVIEW_DECISIONS,
  buildReviewKey,
  buildReviewPayload,
  formatReviewSummary,
  canDecideProductIdentity,
  isReviewableLine,
  latestReviewsByKey,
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
