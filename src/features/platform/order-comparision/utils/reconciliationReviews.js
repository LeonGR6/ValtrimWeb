// Employee decisions on reconciliation discrepancies (requirements part 2, section 24).
// Decisions are append-only in Supabase table public.reconciliation_reviews; the latest
// decision for a row (same PO, same vendor and QuickBooks line references) is the current one.

export const REVIEW_DECISIONS = [
  {
    value: 'SAME_PRODUCT_PERMANENT',
    label: 'Same product - remember permanently',
    shortLabel: 'Same product (remember)',
    description: 'Pairs these lines on this PO now. For other POs it is a proposed rule, used only after an authorized employee approves it.',
    requiresPair: true,
  },
  {
    value: 'SAME_PRODUCT_THIS_PO',
    label: 'Same product - match this PO only',
    shortLabel: 'Same product (this PO)',
    description: 'Pairs these lines on this purchase order only; quantity and price are still checked. No rule is created.',
    requiresPair: true,
  },
  {
    value: 'DIFFERENT_PRODUCT',
    label: 'Different product - never automatically match',
    shortLabel: 'Different product',
    description: 'These vendor and QuickBooks descriptions are never matched automatically again for this vendor, including by AI review.',
    requiresPair: true,
  },
  {
    value: 'MISSING_INFORMATION',
    label: 'Missing information - requires confirmation',
    shortLabel: 'Requires confirmation',
    description: 'One of the documents does not state enough to decide. Confirm with the vendor or purchasing.',
  },
  {
    value: 'PURCHASING_ERROR',
    label: 'Actual purchasing error',
    shortLabel: 'Purchasing error',
    description: 'The difference is a real error that must be corrected with the vendor or in QuickBooks.',
  },
];

const DECISION_BY_VALUE = new Map(REVIEW_DECISIONS.map((decision) => [decision.value, decision]));

export const REVIEWABLE_LINE_STATUSES = new Set([
  'suggested',
  'price-issue',
  'qty-issue',
  'qty-price-issue',
  'description-issue',
  'missing-qb',
  'missing-pdf',
  'review',
]);

const normalizeRefList = (value) => {
  if (value === null || value === undefined || value === '') return '-';

  const refs = String(value)
    .split(',')
    .map((ref) => ref.trim())
    .filter(Boolean)
    .map((ref) => (/^\d+(?:\.0+)?$/.test(ref) ? String(Number(ref)) : ref));

  return refs.length ? refs.join(',') : '-';
};

// Stable key for a comparison row: vendor line references | QuickBooks line references.
export const buildReviewKey = (line) => (
  `${normalizeRefList(line?.pdfLineNumber ?? line?.pdf_line)}|${normalizeRefList(line?.poLineNumber ?? line?.qb_line)}`
);

const singleRef = (value) => {
  const refs = normalizeRefList(value);

  return refs !== '-' && !refs.includes(',');
};

// Decisions about product identity need exactly one vendor line and one QuickBooks line.
export const canDecideProductIdentity = (line) => (
  singleRef(line?.pdfLineNumber ?? line?.pdf_line) && singleRef(line?.poLineNumber ?? line?.qb_line)
);

export const isReviewableLine = (line) => (
  Boolean(line) && !line.isSection && REVIEWABLE_LINE_STATUSES.has(line.status)
);

export const getReviewDecision = (value) => DECISION_BY_VALUE.get(value) || null;

export const latestReviewsByKey = (reviews = []) => {
  const latest = new Map();

  for (const review of Array.isArray(reviews) ? reviews : []) {
    if (!review?.review_key) continue;

    const current = latest.get(review.review_key);
    const reviewTime = Date.parse(review.created_at) || 0;
    const currentTime = current ? Date.parse(current.created_at) || 0 : -1;

    if (!current || reviewTime > currentTime || (reviewTime === currentTime && Number(review.id) > Number(current.id))) {
      latest.set(review.review_key, review);
    }
  }

  return latest;
};

const toText = (value) => {
  if (value === null || value === undefined) return null;

  const text = String(value).trim();
  return text || null;
};

export const buildReviewPayload = ({ decision, line, note, order }) => {
  if (!getReviewDecision(decision)) {
    throw new Error('Choose one of the review options.');
  }

  const reconciliation = order?.reconciliation || {};
  const poNumber = toText(order?.poNumber ?? reconciliation.po_number);

  if (!poNumber) {
    throw new Error('The purchase order number is missing.');
  }

  return {
    po_number: poNumber,
    review_key: buildReviewKey(line),
    decision,
    rule_proposal_status: decision === 'SAME_PRODUCT_PERMANENT' ? 'PROPOSED' : null,
    note: toText(note),
    pdf_line: toText(line?.pdfLineNumber),
    qb_line: toText(line?.poLineNumber),
    pdf_description: toText(line?.vendorDescription?.description),
    qb_description: toText(line?.poDescription),
    supplier: toText(order?.vendor ?? reconciliation.supplier),
    vendor_key: toText(reconciliation.vendor_key),
    issue_type: toText(line?.issueType),
    discrepancy_classes: Array.isArray(line?.discrepancyClasses) ? line.discrepancyClasses.filter(Boolean) : [],
    comparison_reconciled_at: toText(order?.dbRow?.last_reconciled_at ?? order?.dbRow?.reconciled_at),
  };
};

export const formatReviewSummary = (review) => {
  if (!review) return '';

  const decision = getReviewDecision(review.decision);
  const who = review.created_by_email ? ` by ${review.created_by_email}` : '';
  const proposal = review.decision === 'SAME_PRODUCT_PERMANENT' && review.rule_proposal_status
    ? ` (rule ${String(review.rule_proposal_status).toLowerCase()})`
    : '';

  return `${decision?.shortLabel || review.decision}${proposal}${who}`;
};
