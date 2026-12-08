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
  'linked',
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

// ---------------------------------------------------------------------------------------------
// Linking a vendor-only row ("Missing QB") with a QuickBooks-only row ("Missing PDF").
// The link is saved as a SAME_PRODUCT decision on the combined row key; the reconciliation engine
// applies it on the next reprocess. Until then the table shows the two rows as one "Linked" row.

const SAME_PRODUCT_DECISIONS = new Set(['SAME_PRODUCT_THIS_PO', 'SAME_PRODUCT_PERMANENT']);

const hasRef = (value) => normalizeRefList(value) !== '-';

export const isVendorOnlyLine = (line) => (
  Boolean(line) && !line.isSection && line.status === 'missing-qb' &&
  singleRef(line.pdfLineNumber) && !hasRef(line.poLineNumber)
);

export const isQuickBooksOnlyLine = (line) => (
  Boolean(line) && !line.isSection && line.status === 'missing-pdf' &&
  singleRef(line.poLineNumber) && !hasRef(line.pdfLineNumber)
);

export const isLinkableLine = (line) => isVendorOnlyLine(line) || isQuickBooksOnlyLine(line);

export const canLinkLines = (first, second) => (
  (isVendorOnlyLine(first) && isQuickBooksOnlyLine(second)) ||
  (isQuickBooksOnlyLine(first) && isVendorOnlyLine(second))
);

const toAmount = (value) => {
  if (value === null || value === undefined || value === '') return null;

  const amount = Number(String(value).replace(/[^0-9.-]/g, ''));

  return Number.isFinite(amount) ? amount : null;
};

const sameAmount = (left, right, tolerance) => {
  const a = toAmount(left);
  const b = toAmount(right);

  return a !== null && b !== null && Math.abs(a - b) <= tolerance;
};

// One row that shows the vendor side of one line and the QuickBooks side of the other.
export const buildLinkedLine = (first, second, review = null) => {
  const vendorLine = isVendorOnlyLine(first) ? first : second;
  const qbLine = isVendorOnlyLine(first) ? second : first;
  const qtyOk = sameAmount(vendorLine.confQty, qbLine.poQty, 0.0001);
  const priceOk = sameAmount(vendorLine.confUnitCost, qbLine.poUnitCost, 0.05);
  const vendorTotal = toAmount(vendorLine.confTotal);
  const qbTotal = toAmount(qbLine.poTotal);
  const differences = [
    qtyOk ? null : 'quantity',
    priceOk ? null : 'unit price',
  ].filter(Boolean);

  return {
    ...vendorLine,
    id: `linked-${buildReviewKey({ pdfLineNumber: vendorLine.pdfLineNumber, poLineNumber: qbLine.poLineNumber })}`,
    status: 'linked',
    issueType: differences.length
      ? `Linked by employee - ${differences.join(' and ')} differ`
      : 'Linked by employee',
    issueCode: 'EMPLOYEE_LINK',
    pdfLineNumber: vendorLine.pdfLineNumber,
    poLineNumber: qbLine.poLineNumber,
    confQty: vendorLine.confQty,
    poQty: qbLine.poQty,
    vendorDescription: vendorLine.vendorDescription,
    poDescription: qbLine.poDescription,
    confUnitCost: vendorLine.confUnitCost,
    poUnitCost: qbLine.poUnitCost,
    confTotal: vendorLine.confTotal,
    poTotal: qbLine.poTotal,
    variance: vendorTotal !== null && qbTotal !== null ? Math.round((vendorTotal - qbTotal) * 100) / 100 : null,
    reqDate: qbLine.reqDate ?? vendorLine.reqDate,
    vendorShipDate: vendorLine.vendorShipDate ?? qbLine.vendorShipDate,
    sourceMessage: review
      ? 'Linked by an employee. Reprocess the PO to apply it to the comparison and totals.'
      : null,
    discrepancyClasses: [],
    unverifiedAttributes: [],
    matchType: null,
    linkedFrom: { vendorLineId: vendorLine.id, qbLineId: qbLine.id },
    linkPending: true,
  };
};

const normalizedText = (value) => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

// Replace each saved link (latest decision SAME_PRODUCT_* on "vendor line|QB line") by one row.
export const mergeEmployeeLinks = (lines = [], reviewsByKey = new Map()) => {
  if (!reviewsByKey?.size) return lines;

  const vendorOnly = new Map();
  const qbOnly = new Map();

  for (const line of lines) {
    if (isVendorOnlyLine(line)) vendorOnly.set(normalizeRefList(line.pdfLineNumber), line);
    if (isQuickBooksOnlyLine(line)) qbOnly.set(normalizeRefList(line.poLineNumber), line);
  }

  const replacements = new Map();
  const removed = new Set();

  for (const [key, review] of reviewsByKey) {
    if (!SAME_PRODUCT_DECISIONS.has(review?.decision)) continue;

    const [pdfRef, qbRef] = String(key).split('|');
    const vendorLine = vendorOnly.get(pdfRef);
    const qbLine = qbOnly.get(qbRef);

    if (!vendorLine || !qbLine || replacements.has(vendorLine.id) || removed.has(qbLine.id)) continue;

    // The documents changed since the link was made: keep the rows apart.
    if (
      (review.pdf_description && normalizedText(review.pdf_description) !== normalizedText(vendorLine.vendorDescription?.description)) ||
      (review.qb_description && normalizedText(review.qb_description) !== normalizedText(qbLine.poDescription))
    ) {
      continue;
    }

    replacements.set(vendorLine.id, buildLinkedLine(vendorLine, qbLine, review));
    removed.add(qbLine.id);
  }

  if (!replacements.size) return lines;

  const merged = lines
    .filter((line) => !removed.has(line.id))
    .map((line) => replacements.get(line.id) || line);

  // Drop section headers that no longer have rows under them.
  return merged.filter((line, index) => {
    if (!line.isSection) return true;

    const next = merged[index + 1];

    return Boolean(next) && !next.isSection;
  });
};

// How well a candidate row matches the row being linked: 2 = same quantity and unit price,
// 1 = one of them, 0 = neither. Used only to highlight likely candidates.
export const linkCandidateScore = (source, candidate) => {
  if (!canLinkLines(source, candidate)) return 0;

  const vendorLine = isVendorOnlyLine(source) ? source : candidate;
  const qbLine = isVendorOnlyLine(source) ? candidate : source;

  return Number(sameAmount(vendorLine.confQty, qbLine.poQty, 0.0001)) +
    Number(sameAmount(vendorLine.confUnitCost, qbLine.poUnitCost, 0.05));
};
