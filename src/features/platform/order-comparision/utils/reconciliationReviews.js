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
  Boolean(line) && !line.isSection && (REVIEWABLE_LINE_STATUSES.has(line.status) || line.linkMembers?.length > 0)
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
// Linking rows the engine left apart (requirements part 2, section 24).
// Each link is one SAME_PRODUCT decision on a pair "vendor line|QuickBooks line". Pairs that share a
// line form one group, so one vendor line can be linked with several QuickBooks lines (or the other
// way) and the group is compared on its summed quantity and total. The reconciliation engine applies
// the pairs on the next reprocess; until then the table shows each group as one "Linked" row.

const SAME_PRODUCT_DECISIONS = new Set(['SAME_PRODUCT_THIS_PO', 'SAME_PRODUCT_PERMANENT']);

export const isSameProductDecision = (decision) => SAME_PRODUCT_DECISIONS.has(decision);

const hasRef = (value) => normalizeRefList(value) !== '-';

const splitRefs = (value) => {
  const refs = normalizeRefList(value);

  return refs === '-' ? [] : refs.split(',');
};

const hasText = (value) => Boolean(toText(value));

export const isVendorOnlyLine = (line) => (
  Boolean(line) && !line.isSection && line.status === 'missing-qb' &&
  singleRef(line.pdfLineNumber) && !hasRef(line.poLineNumber)
);

export const isQuickBooksOnlyLine = (line) => (
  Boolean(line) && !line.isSection && line.status === 'missing-pdf' &&
  singleRef(line.poLineNumber) && !hasRef(line.pdfLineNumber)
);

const isOrphanLine = (line) => isVendorOnlyLine(line) || isQuickBooksOnlyLine(line);

// A row that already holds employee links (pending, or applied by the engine).
export const isLinkGroupLine = (line) => (
  Boolean(line) && !line.isSection && (line.status === 'linked' || line.linkMembers?.length > 0)
);

// Rows where the engine compared one vendor line with one QuickBooks line and found a difference:
// more lines can be linked into them (e.g. vendor qty 4 vs QB qty 2, plus another QB line of 2).
const LINK_ANCHOR_STATUSES = new Set(['qty-issue', 'price-issue', 'qty-price-issue', 'description-issue']);

const isLinkAnchorLine = (line) => isLinkGroupLine(line) || (
  Boolean(line) && !line.isSection && LINK_ANCHOR_STATUSES.has(line.status) &&
  singleRef(line.pdfLineNumber) && singleRef(line.poLineNumber) &&
  hasText(line.vendorDescription?.description) && hasText(line.poDescription)
);

// Rows that can be dragged (or started with the Link button).
export const isLinkableLine = (line) => isOrphanLine(line) || isLinkGroupLine(line);

const pairFor = (pdfRef, qbRef, pdfDescription, qbDescription) => ({
  key: `${normalizeRefList(pdfRef)}|${normalizeRefList(qbRef)}`,
  pdfRef: normalizeRefList(pdfRef),
  qbRef: normalizeRefList(qbRef),
  pdfDescription: toText(pdfDescription),
  qbDescription: toText(qbDescription),
});

// One line of `row` on a side ('pdf' or 'qb') to pair a new line with, with its own description.
const anchorRef = (row, side) => {
  const member = (row.linkMembers || []).find((candidate) => (
    side === 'pdf' ? hasText(candidate.pdfDescription) : hasText(candidate.qbDescription)
  ));

  if (member) {
    return side === 'pdf'
      ? { ref: member.pdfRef, description: member.pdfDescription }
      : { ref: member.qbRef, description: member.qbDescription };
  }

  const refValue = side === 'pdf' ? row.pdfLineNumber : row.poLineNumber;
  const description = side === 'pdf' ? row.vendorDescription?.description : row.poDescription;

  return singleRef(refValue) && hasText(description) ? { ref: normalizeRefList(refValue), description } : null;
};

// The vendor|QuickBooks pairs to save when `first` and `second` are linked; null if they cannot be.
// One of the two must be a single missing line; the other is a missing line from the other document
// or a row that already compares both documents (its own pair is saved too, so the group keeps it).
export const linkPairsFor = (first, second) => {
  if (!first || !second || first.id === second.id) return null;

  if (isVendorOnlyLine(first) && isQuickBooksOnlyLine(second)) {
    return [pairFor(first.pdfLineNumber, second.poLineNumber, first.vendorDescription?.description, second.poDescription)];
  }

  if (isQuickBooksOnlyLine(first) && isVendorOnlyLine(second)) {
    return [pairFor(second.pdfLineNumber, first.poLineNumber, second.vendorDescription?.description, first.poDescription)];
  }

  const orphan = isOrphanLine(first) ? first : isOrphanLine(second) ? second : null;
  const row = orphan === first ? second : first;

  if (!orphan || !isLinkAnchorLine(row)) return null;

  const orphanIsVendor = isVendorOnlyLine(orphan);
  const anchor = anchorRef(row, orphanIsVendor ? 'qb' : 'pdf');

  if (!anchor) return null;

  const added = orphanIsVendor
    ? pairFor(orphan.pdfLineNumber, anchor.ref, orphan.vendorDescription?.description, anchor.description)
    : pairFor(anchor.ref, orphan.poLineNumber, anchor.description, orphan.poDescription);

  if (isLinkGroupLine(row)) return [added];

  return [
    pairFor(row.pdfLineNumber, row.poLineNumber, row.vendorDescription?.description, row.poDescription),
    added,
  ];
};

export const canLinkLines = (first, second) => Boolean(linkPairsFor(first, second));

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

const roundMoney = (value) => Math.round(value * 100) / 100;

const sumAmounts = (values) => {
  const amounts = values.map(toAmount).filter((amount) => amount !== null);

  return amounts.length ? roundMoney(amounts.reduce((sum, amount) => sum + amount, 0)) : null;
};

// The unit price shared by every line, or null when lines have different (or missing) prices.
const sharedAmount = (values) => {
  const amounts = values.map(toAmount);

  if (!amounts.length || amounts.some((amount) => amount === null)) return null;

  return new Set(amounts.map((amount) => amount.toFixed(2))).size === 1 ? amounts[0] : null;
};

const joinText = (values, separator) => {
  const visible = values.map(toText).filter(Boolean);

  return visible.length ? visible.join(separator) : null;
};

const uniqueRefs = (rows, field) => [...new Set(rows.flatMap((row) => splitRefs(row[field])))];

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// One row with the vendor side and the QuickBooks side of every row in a link group.
const combineRows = (rows, members, { withMessage = false } = {}) => {
  const vendorRows = rows.filter((row) => hasRef(row.pdfLineNumber));
  const qbRows = rows.filter((row) => hasRef(row.poLineNumber));
  const pdfRefs = uniqueRefs(vendorRows, 'pdfLineNumber');
  const qbRefs = uniqueRefs(qbRows, 'poLineNumber');
  const single = (sideRows) => (sideRows.length === 1 ? sideRows[0] : null);
  const vendorRow = single(vendorRows);
  const qbRow = single(qbRows);

  const confQty = vendorRow ? vendorRow.confQty : sumAmounts(vendorRows.map((row) => row.confQty));
  const poQty = qbRow ? qbRow.poQty : sumAmounts(qbRows.map((row) => row.poQty));
  const confUnitCost = vendorRow ? vendorRow.confUnitCost : sharedAmount(vendorRows.map((row) => row.confUnitCost));
  const poUnitCost = qbRow ? qbRow.poUnitCost : sharedAmount(qbRows.map((row) => row.poUnitCost));
  const confTotal = vendorRow ? vendorRow.confTotal : sumAmounts(vendorRows.map((row) => row.confTotal));
  const poTotal = qbRow ? qbRow.poTotal : sumAmounts(qbRows.map((row) => row.poTotal));
  const vendorTotal = toAmount(confTotal);
  const qbTotal = toAmount(poTotal);

  const bothPrices = toAmount(confUnitCost) !== null && toAmount(poUnitCost) !== null;
  const differences = [
    sameAmount(confQty, poQty, 0.0001) ? null : 'quantity',
    bothPrices && !sameAmount(confUnitCost, poUnitCost, 0.05) ? 'unit price' : null,
    !bothPrices && !sameAmount(confTotal, poTotal, 0.05) ? 'total' : null,
  ].filter(Boolean);
  const isGroup = pdfRefs.length > 1 || qbRefs.length > 1;
  const groupText = isGroup ? ` (${plural(pdfRefs.length, 'vendor line')} with ${plural(qbRefs.length, 'QB line')})` : '';
  const base = vendorRows[0] || rows[0];
  const key = `${pdfRefs.join(',') || '-'}|${qbRefs.join(',') || '-'}`;

  return {
    ...base,
    id: `linked-${key}`,
    status: 'linked',
    issueType: `Linked by employee${groupText}${differences.length ? ` - ${differences.join(' and ')} differ` : ''}`,
    issueCode: 'EMPLOYEE_LINK',
    itemId: vendorRow ? vendorRow.itemId : joinText(vendorRows.map((row) => row.itemId), ', '),
    pdfLineNumber: vendorRow ? vendorRow.pdfLineNumber : pdfRefs.join(', '),
    poLineNumber: qbRow ? qbRow.poLineNumber : qbRefs.join(', '),
    confQty,
    poQty,
    vendorDescription: vendorRow ? vendorRow.vendorDescription : {
      itemId: joinText(vendorRows.map((row) => row.vendorDescription?.itemId), ', '),
      description: joinText(vendorRows.map((row) => row.vendorDescription?.description), ' / '),
    },
    poDescription: qbRow ? qbRow.poDescription : joinText(qbRows.map((row) => row.poDescription), ' / '),
    // Each QuickBooks line of the group, shown as its own block in the table.
    qbParts: qbRows.map((row) => ({ lineNumber: row.poLineNumber, description: row.poDescription, qty: row.poQty })),
    confUnitCost,
    poUnitCost,
    confTotal,
    poTotal,
    variance: vendorTotal !== null && qbTotal !== null ? roundMoney(vendorTotal - qbTotal) : null,
    reqDate: base.reqDate ?? qbRows[0]?.reqDate,
    vendorShipDate: base.vendorShipDate ?? qbRows[0]?.vendorShipDate,
    sourceMessage: withMessage
      ? 'Linked by an employee. Reprocess the PO to apply it to the comparison and totals.'
      : null,
    discrepancyClasses: [],
    unverifiedAttributes: [],
    overriddenDifferences: [],
    employeeReview: null,
    matchType: null,
    linkedFrom: { rowIds: rows.map((row) => row.id) },
    linkMembers: members,
    linkPending: true,
  };
};

// Preview of the row that linking `first` with `second` produces (used by the review dialog).
export const buildLinkedLine = (first, second, review = null) => {
  const pairs = linkPairsFor(first, second) || [];
  const members = [...(isLinkGroupLine(first) ? first.linkMembers || [] : []), ...(isLinkGroupLine(second) ? second.linkMembers || [] : [])];
  const known = new Set(members.map((member) => member.key));

  for (const pair of pairs) {
    if (!known.has(pair.key)) members.push({ ...pair, review: null });
  }

  return combineRows([first, second], members, { withMessage: Boolean(review) });
};

const normalizedText = (value) => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

// A saved description that no longer matches the line it names (the documents changed since).
const describesOtherLine = (description, row, side) => {
  if (!description) return false;

  const refs = side === 'pdf' ? row.pdfLineNumber : row.poLineNumber;

  if (!singleRef(refs)) return false;

  const current = side === 'pdf' ? row.vendorDescription?.description : row.poDescription;

  return normalizedText(description) !== normalizedText(current);
};

const isMergeableRow = (line) => (
  isOrphanLine(line) || isLinkAnchorLine(line) || line.matchType === 'EMPLOYEE_CONFIRMED'
);

// Apply the saved links (latest decision SAME_PRODUCT_* on "vendor line|QB line") to the table:
// rows joined by links become one row; rows the engine already joined keep their links listed.
export const mergeEmployeeLinks = (lines = [], reviewsByKey = new Map()) => {
  if (!reviewsByKey?.size) return lines;

  const rowByPdfRef = new Map();
  const rowByQbRef = new Map();

  for (const line of lines) {
    if (line.isSection || line.status === 'suggested') continue;

    for (const ref of splitRefs(line.pdfLineNumber)) if (!rowByPdfRef.has(ref)) rowByPdfRef.set(ref, line);
    for (const ref of splitRefs(line.poLineNumber)) if (!rowByQbRef.has(ref)) rowByQbRef.set(ref, line);
  }

  const parent = new Map();
  const find = (id) => {
    let root = id;

    while (parent.get(root) !== root) root = parent.get(root);

    return root;
  };
  const members = [];

  for (const [key, review] of reviewsByKey) {
    if (!SAME_PRODUCT_DECISIONS.has(review?.decision)) continue;

    const [pdfRef, qbRef] = String(key).split('|');

    if (!singleRef(pdfRef) || !singleRef(qbRef)) continue;

    const vendorRow = rowByPdfRef.get(pdfRef);
    const qbRow = rowByQbRef.get(qbRef);

    if (!vendorRow || !qbRow || !isMergeableRow(vendorRow) || !isMergeableRow(qbRow)) continue;

    // The documents changed since the link was made: keep the rows apart.
    if (describesOtherLine(review.pdf_description, vendorRow, 'pdf') || describesOtherLine(review.qb_description, qbRow, 'qb')) {
      continue;
    }

    for (const id of [vendorRow.id, qbRow.id]) if (!parent.has(id)) parent.set(id, id);

    parent.set(find(qbRow.id), find(vendorRow.id));
    members.push({
      ...pairFor(pdfRef, qbRef, review.pdf_description, review.qb_description),
      pdfQty: singleRef(vendorRow.pdfLineNumber) ? vendorRow.confQty : null,
      pdfUnitCost: singleRef(vendorRow.pdfLineNumber) ? vendorRow.confUnitCost : null,
      qbQty: singleRef(qbRow.poLineNumber) ? qbRow.poQty : null,
      qbUnitCost: singleRef(qbRow.poLineNumber) ? qbRow.poUnitCost : null,
      review,
      rowId: vendorRow.id,
    });
  }

  if (!members.length) return lines;

  const rowsByRoot = new Map();
  const membersByRoot = new Map();

  for (const line of lines) {
    if (!parent.has(line.id)) continue;

    const root = find(line.id);

    rowsByRoot.set(root, [...(rowsByRoot.get(root) || []), line]);
  }

  for (const { rowId, ...member } of members) {
    const root = find(rowId);

    membersByRoot.set(root, [...(membersByRoot.get(root) || []), member]);
  }

  const replacements = new Map();
  const removed = new Set();

  for (const [root, rows] of rowsByRoot) {
    const groupMembers = membersByRoot.get(root) || [];

    if (rows.length === 1) {
      replacements.set(rows[0].id, { ...rows[0], linkMembers: groupMembers });
      continue;
    }

    const keep = rows.find((row) => hasRef(row.pdfLineNumber)) || rows[0];

    replacements.set(keep.id, combineRows(rows, groupMembers, { withMessage: true }));
    rows.forEach((row) => {
      if (row !== keep) removed.add(row.id);
    });
  }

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

// A single pair of a link group as a row, to review or undo that one link.
export const buildLinkMemberLine = (member, groupLine = null) => ({
  id: `link-member-${member.key}`,
  status: 'linked',
  issueType: groupLine?.issueType ?? 'Linked by employee',
  pdfLineNumber: member.pdfRef,
  poLineNumber: member.qbRef,
  confQty: member.pdfQty ?? null,
  poQty: member.qbQty ?? null,
  confUnitCost: member.pdfUnitCost ?? null,
  poUnitCost: member.qbUnitCost ?? null,
  vendorDescription: { description: member.pdfDescription },
  poDescription: member.qbDescription,
  discrepancyClasses: [],
});

// The review rows to insert for a link: one SAME_PRODUCT decision per vendor|QuickBooks pair.
export const buildLinkReviewPayloads = ({ decision, note, order, pairs = [], line = null }) => (
  pairs.map((pair) => buildReviewPayload({
    decision,
    note,
    order,
    line: {
      pdfLineNumber: pair.pdfRef,
      poLineNumber: pair.qbRef,
      vendorDescription: { description: pair.pdfDescription },
      poDescription: pair.qbDescription,
      issueType: line?.issueType ?? null,
      discrepancyClasses: [],
    },
  }))
);

// How well linking `candidate` would balance the row: 2 = same quantity and unit price (or total),
// 1 = one of them, 0 = neither. Used only to highlight likely candidates.
export const linkCandidateScore = (source, candidate) => {
  if (!canLinkLines(source, candidate)) return 0;

  const preview = buildLinkedLine(source, candidate);
  const bothPrices = toAmount(preview.confUnitCost) !== null && toAmount(preview.poUnitCost) !== null;

  return Number(sameAmount(preview.confQty, preview.poQty, 0.0001)) + Number(
    bothPrices
      ? sameAmount(preview.confUnitCost, preview.poUnitCost, 0.05)
      : sameAmount(preview.confTotal, preview.poTotal, 0.05)
  );
};
