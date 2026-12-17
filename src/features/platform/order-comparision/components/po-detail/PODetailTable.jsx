import { useEffect, useRef, useState } from 'react';
import MatchStatusBadge from './MatchStatusBadge.jsx';
import {
  buildReviewKey,
  canLinkLines,
  isLinkableLine,
  linkCandidateScore,
  formatReviewSummary,
  isReviewableLine,
} from '../../utils/reconciliationReviews.js';
import '../../../../../styles/poDetail.css';

const parseMoneyValue = (value) => {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }

  const sanitizedValue = String(value).replace(/[^0-9.-]/g, '');
  const amount = Number(sanitizedValue);

  return Number.isFinite(amount) ? amount : null;
};

const formatMoney = (value) => {
  const amount = parseMoneyValue(value);

  if (amount === null) {
    return null;
  }

  return `$${amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

const getBulkProgressLabel = (bulkUpdateState) => {
  if (!bulkUpdateState?.isSaving && bulkUpdateState?.phase !== 'success') {
    return '';
  }

  if (bulkUpdateState.phase === 'saving-qb') {
    const completed = Number(bulkUpdateState.completed || 0);
    const total = Number(bulkUpdateState.total || 0);
    const nextIndex = Math.min(completed + 1, total);
    const lineLabel = bulkUpdateState.currentLine ? ` - QB line ${bulkUpdateState.currentLine}` : '';

    return `Updating ${nextIndex} of ${total}${lineLabel}`;
  }

  if (bulkUpdateState.phase === 'reconciling') {
    return 'Reconciling once';
  }

  if (bulkUpdateState.phase === 'refreshing') {
    return 'Refreshing PO';
  }

  if (bulkUpdateState.phase === 'success') {
    return 'PO updated';
  }

  return '';
};

function ActionButton({ disabled = false, line, onEditQuickBooksLine }) {
  // Rows that combine several QuickBooks lines cannot be edited as one QB line.
  const canEditQbLine = Boolean(line.poLineNumber) && !String(line.poLineNumber).includes(',');
  const canAddQbLine = line.status === 'missing-qb' && Boolean(line.pdfLineNumber);

  if ((!canEditQbLine && !canAddQbLine) || !onEditQuickBooksLine) {
    return <span className="pdt-muted">-</span>;
  }

  return (
    <button
      className="pdt-action-btn pdt-action-btn--manual"
      disabled={disabled}
      type="button"
      onClick={() => onEditQuickBooksLine(line)}
    >
      {canAddQbLine ? 'Add QB' : 'Edit QB'}
    </button>
  );
}

function MoneyCell({ value }) {
  if (Array.isArray(value)) {
    const values = value.filter((item) => item !== null && item !== undefined && item !== '');

    if (values.length > 0) {
      return (
        <span>
          {values.map(formatMoney).filter(Boolean).join(', ')}
        </span>
      );
    }
  }

  if (typeof value === 'string' && value.includes(',')) {
    const values = value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .map(parseMoneyValue)
      .filter((item) => item !== null);

    if (values.length > 0) {
      return (
        <span>
          {values.map(formatMoney).filter(Boolean).join(', ')}
        </span>
      );
    }
  }

  const amount = parseMoneyValue(value);

  if (amount === null) {
    return <span className="pdt-muted">-</span>;
  }

  return (
    <span>
      {formatMoney(amount)}
    </span>
  );
}

function IssueSelectionCell({
  disabled,
  hasIssueSelection,
  line,
  onToggleIssueLine,
  reportableIssueLineIdSet,
  selectedIssueLineIdSet,
}) {
  if (!hasIssueSelection) {
    return null;
  }

  const isEligible = reportableIssueLineIdSet.has(line.id);

  if (!isEligible) {
    return (
      <td className="pdt-select-cell">
        <span className="pdt-muted">-</span>
      </td>
    );
  }

  return (
    <td className="pdt-select-cell">
      <input
        aria-label={`Select issue ${line.issueType || line.status}`}
        checked={selectedIssueLineIdSet.has(line.id)}
        className="pdt-select-checkbox"
        disabled={disabled}
        type="checkbox"
        onChange={() => onToggleIssueLine(line.id)}
      />
    </td>
  );
}

function EmptyCell({ value }) {
  return value ?? <span className="pdt-muted">-</span>;
}

const splitGroupedDescription = (value, expectedCount) => {
  if (expectedCount < 2) {
    return [];
  }

  const descriptions = String(value || '')
    .split(' / ')
    .map((item) => item.trim())
    .filter(Boolean);

  return descriptions.length === expectedCount ? descriptions : [];
};

const splitGroupedMeta = (value) => {
  if (value === null || value === undefined || value === '') {
    return [];
  }

  return String(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
};

function GroupedPdfDescription({ line, description }) {
  const lineNumbers = splitGroupedMeta(line.pdfLineNumber);
  const quantities = splitGroupedMeta(line.confQty);
  const itemIds = splitGroupedMeta(line.vendorDescription?.itemId);
  const expectedGroupCount = Math.max(lineNumbers.length, quantities.length, itemIds.length);
  const descriptions = splitGroupedDescription(description, expectedGroupCount);

  if (descriptions.length < 2) {
    return <div>{description}</div>;
  }

  return (
    <div className="pdt-grouped-description">
      {descriptions.map((itemDescription, index) => {
        const lineNumber = lineNumbers[index];
        const quantity = quantities[index];
        const itemId = itemIds[index];

        return (
          <div className="pdt-grouped-item" key={`${line.id ?? 'group'}-${index}`}>
            <div className="pdt-grouped-item-header">
              <span>Vendor Item {index + 1}</span>
              {lineNumber && <span>Line {lineNumber}</span>}
              {quantity && <span>Qty {quantity}</span>}
              {itemId && <span>{itemId}</span>}
            </div>
            <div>{itemDescription}</div>
          </div>
        );
      })}
    </div>
  );
}

const UNVERIFIED_FIELD_LABELS = {
  hand: 'hand',
  actual_height: 'actual height',
  material: 'material',
  bore_prep: 'bore',
  slat_direction: 'slat direction',
  swing: 'swing',
  edge_prep: 'door prep',
  core: 'core',
  door_model: 'model',
  jamb_depth: 'jamb depth',
  casing_profile: 'casing profile',
  hardware_finish: 'finish',
};

const UNVERIFIED_TOLERANCE_LABELS = {
  actual_height: '1/8"',
  jamb_depth: '1/16"',
};

const formatUnverifiedAttribute = (attribute) => {
  const label = UNVERIFIED_FIELD_LABELS[attribute.field] || String(attribute.field || '').replaceAll('_', ' ');

  if (attribute.stated_by === 'BOTH') {
    return `${label} differs by up to ${UNVERIFIED_TOLERANCE_LABELS[attribute.field] || 'the allowed tolerance'} (${attribute.value})`;
  }

  const source = attribute.stated_by === 'QUICKBOOKS' ? 'QuickBooks' : 'vendor';

  return `${label} (only ${source} states ${attribute.value})`;
};

// QuickBooks side of a row that groups several QuickBooks lines: one block per line.
function GroupedQbDescription({ line, description }) {
  const lineNumbers = splitGroupedMeta(line.poLineNumber);
  const parts = line.qbParts?.length > 1
    ? line.qbParts
    : splitGroupedDescription(description, lineNumbers.length).map((itemDescription, index) => ({
      lineNumber: lineNumbers[index],
      description: itemDescription,
      qty: null,
    }));

  if (parts.length < 2) {
    return <div>{description}</div>;
  }

  return (
    <div className="pdt-grouped-description">
      {parts.map((part, index) => (
        <div className="pdt-grouped-item" key={`${line.id ?? 'group'}-qb-${index}`}>
          <div className="pdt-grouped-item-header">
            <span>QB Item {index + 1}</span>
            {part.lineNumber && <span>Line {part.lineNumber}</span>}
            {part.qty !== null && part.qty !== undefined && part.qty !== '' && <span>Qty {part.qty}</span>}
          </div>
          <div>{part.description || '-'}</div>
        </div>
      ))}
    </div>
  );
}

function DescriptionCell({ line, type }) {
  const description = type === 'pdf'
    ? line.vendorDescription?.description
    : line.poDescription;
  const itemId = type === 'pdf' ? line.vendorDescription?.itemId : null;
  const emptyText = type === 'pdf' ? 'No Vendor line found' : 'No QB line found';

  return (
    <td className={`pdt-description ${type === 'pdf' ? 'pdt-description--vendor' : ''}`}>
      {itemId && (
        <div className="pdt-description-meta">
          Item ID: {itemId}
        </div>
      )}
      {description ? (
        type === 'pdf' ? (
          <GroupedPdfDescription line={line} description={description} />
        ) : (
          <GroupedQbDescription line={line} description={description} />
        )
      ) : (
        <span className="pdt-no-match">{emptyText}</span>
      )}
      {type === 'pdf' && line.sourceMessage && (
        <div className="pdt-ai-reason">
          <strong>{line.status === 'suggested' || line.aiApplied ? 'AI reason' : 'Note'}:</strong> {line.sourceMessage}
        </div>
      )}
      {type === 'qb' && line.overriddenDifferences?.length > 0 && (
        <div className="pdt-ai-reason pdt-unverified">
          <strong>Overridden by employee:</strong>{' '}
          {line.overriddenDifferences.map((difference) => (
            `${UNVERIFIED_FIELD_LABELS[difference.field] || String(difference.field || '').replaceAll('_', ' ')} (vendor ${difference.pdf_value}, QB ${difference.qb_value})`
          )).join(', ')}
        </div>
      )}
      {type === 'qb' && line.unverifiedAttributes?.length > 0 && (
        <div className="pdt-ai-reason pdt-unverified">
          <strong>Not verified:</strong> {line.unverifiedAttributes.map(formatUnverifiedAttribute).join(', ')}
        </div>
      )}
      {type === 'qb' && line.matchType && (
        <div className="pdt-description-meta">
          {line.matchType.replaceAll('_', ' ').toLowerCase()}
          {line.financialsMatch ? ' - financials match' : ''}
        </div>
      )}
    </td>
  );
}

function VarianceCell({ variance }) {
  if (variance === null || variance === undefined) return <span className="pdt-muted">-</span>;

  const num = parseFloat(variance);
  if (num === 0) return <span className="pdt-variance pdt-variance--zero">$0.00</span>;
  if (num > 0) return <span className="pdt-variance pdt-variance--positive">+${num.toFixed(2)}</span>;
  return <span className="pdt-variance pdt-variance--negative">-${Math.abs(num).toFixed(2)}</span>;
}

export default function PODetailTable({
  bulkApplicableLineIds = [],
  bulkSelectionDisabled = false,
  bulkUpdateState = null,
  issueSelectionDisabled = false,
  lines = [],
  onApplyBulkRateFixes,
  onClearIssueSelection,
  onEditQuickBooksLine,
  onOpenIssueEmailComposer,
  onToggleAllIssueLines,
  onToggleIssueLine,
  onLinkLines,
  onReviewLine,
  readOnly = false,
  reportableIssueLineIds = [],
  reviewsByKey = null,
  selectedIssueLineIds = [],
  totalResults = 0,
}) {
  const visibleLineCount = lines.filter((line) => !line.isSection).length;
  const bulkApplicableLineIdSet = new Set(bulkApplicableLineIds);
  const reportableIssueLineIdSet = new Set(reportableIssueLineIds);
  const selectedIssueLineIdSet = new Set(selectedIssueLineIds);
  const selectedRateFixCount = selectedIssueLineIds.filter((lineId) => bulkApplicableLineIdSet.has(lineId)).length;
  const selectedIssueCount = selectedIssueLineIds.filter((lineId) => reportableIssueLineIdSet.has(lineId)).length;
  const hasIssueSelection = !readOnly && reportableIssueLineIds.length > 0 && Boolean(onToggleIssueLine);
  const hasBulkAction = !readOnly && bulkApplicableLineIds.length > 0 && Boolean(onApplyBulkRateFixes);
  const hasActionColumn = !readOnly;
  const isAllIssuesSelected = hasIssueSelection && selectedIssueCount === reportableIssueLineIds.length;
  const columnCount = 15 + (hasActionColumn ? 1 : 0) + (hasIssueSelection ? 1 : 0);
  const bulkProgressLabel = getBulkProgressLabel(bulkUpdateState);
  const selectionDisabled = issueSelectionDisabled || bulkSelectionDisabled;
  // Linking a vendor-only row with a QuickBooks-only row: either drag it, or press "Link" and
  // click the target row (no need to hold the mouse while scrolling a long table).
  const [linkSource, setLinkSource] = useState(null);
  const [linkMode, setLinkMode] = useState(null); // 'drag' | 'click'
  const [hoverTargetId, setHoverTargetId] = useState(null);
  const linkSourceRef = useRef(null);
  const canDragLinks = !readOnly && Boolean(onLinkLines) && !bulkSelectionDisabled;
  const hasVendorOnlyRows = lines.some((line) => line.status === 'missing-qb' && isLinkableLine(line));
  const hasQbOnlyRows = lines.some((line) => line.status === 'missing-pdf' && isLinkableLine(line));
  const showLinkTip = canDragLinks && (hasVendorOnlyRows || hasQbOnlyRows);
  const linesById = new Map(lines.map((line) => [String(line.id), line]));

  const startLink = (line, mode) => {
    linkSourceRef.current = line;
    setLinkSource(line);
    setLinkMode(mode);
    setHoverTargetId(null);
  };

  const cancelLink = () => {
    linkSourceRef.current = null;
    setLinkSource(null);
    setLinkMode(null);
    setHoverTargetId(null);
  };

  const finishLink = (target) => {
    const source = linkSourceRef.current;

    cancelLink();

    if (source && target && canLinkLines(source, target)) onLinkLines(source, target);
  };

  const targetFromEvent = (event) => {
    const row = event.target?.closest?.('tr[data-line-id]');
    const line = row ? linesById.get(row.getAttribute('data-line-id')) : null;
    const source = linkSourceRef.current;

    return line && source && line.id !== source.id && canLinkLines(source, line) ? line : null;
  };

  useEffect(() => {
    if (!linkSource) return undefined;

    const onKeyDown = (event) => {
      if (event.key === 'Escape') cancelLink();
    };

    // While dragging, scroll the page when the pointer is near the top or bottom edge.
    const onDocumentDragOver = (event) => {
      const edge = 90;

      if (event.clientY < edge) window.scrollBy(0, -Math.ceil((edge - event.clientY) / 3));
      else if (event.clientY > window.innerHeight - edge) window.scrollBy(0, Math.ceil((event.clientY - (window.innerHeight - edge)) / 3));
    };

    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('dragover', onDocumentDragOver);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('dragover', onDocumentDragOver);
    };
  }, [linkSource]);

  const tbodyLinkProps = canDragLinks
    ? {
      onDragEnter: (event) => {
        if (targetFromEvent(event)) event.preventDefault();
      },
      onDragOver: (event) => {
        const target = targetFromEvent(event);

        if (!target) return;

        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        if (hoverTargetId !== target.id) setHoverTargetId(target.id);
      },
      onDrop: (event) => {
        const target = targetFromEvent(event);

        event.preventDefault();
        finishLink(target);
      },
      onClick: (event) => {
        if (linkMode !== 'click') return;
        if (event.target?.closest?.('button, a, input, select, textarea')) return;

        const target = targetFromEvent(event);

        if (target) finishLink(target);
      },
    }
    : {};

  return (
    <div className="pdt-wrapper">
      {hasIssueSelection && (
        <div className="pdt-bulk-toolbar">
          <div className="pdt-bulk-summary">
            <strong>{selectedIssueCount} selected</strong>
            <span>{reportableIssueLineIds.length} issues</span>
            {hasBulkAction && (
              <span>{selectedRateFixCount} selected rate fixes</span>
            )}
          </div>

          {bulkProgressLabel && (
            <div className={`pdt-bulk-progress pdt-bulk-progress--${bulkUpdateState.phase}`}>
              <span className="pdt-bulk-progress-icon" />
              <span>{bulkProgressLabel}</span>
            </div>
          )}

          {bulkUpdateState?.error && (
            <div className="pdt-bulk-error">{bulkUpdateState.error}</div>
          )}

          <div className="pdt-bulk-actions">
            <button
              className="pdt-bulk-btn pdt-bulk-btn--secondary"
              disabled={selectionDisabled}
              type="button"
              onClick={onToggleAllIssueLines}
            >
              {isAllIssuesSelected ? 'Clear all' : 'Select all'}
            </button>
            <button
              className="pdt-bulk-btn pdt-bulk-btn--secondary"
              disabled={selectionDisabled || selectedIssueCount === 0}
              type="button"
              onClick={onClearIssueSelection}
            >
              Clear
            </button>
            <button
              className="pdt-bulk-btn pdt-bulk-btn--primary"
              disabled={selectionDisabled || selectedIssueCount === 0}
              type="button"
              onClick={onOpenIssueEmailComposer}
            >
              Email selected issues
            </button>
            {hasBulkAction && (
              <button
                className="pdt-bulk-btn pdt-bulk-btn--primary"
                disabled={selectionDisabled || selectedRateFixCount === 0}
                type="button"
                onClick={onApplyBulkRateFixes}
              >
                Apply selected rates
              </button>
            )}
          </div>
        </div>
      )}

      {showLinkTip && (
        <div className="pdt-link-tip">
          Tip: drag a <strong>Missing QB</strong> row onto a <strong>Missing PDF</strong> row (or the other way), or press <strong>Link</strong> on a row and then click the row it matches.
          {' '}One line can be linked with several lines of the other document: drop each extra line on the <strong>Linked</strong> row (or on a row with a quantity difference) and their quantities and totals are added up.
        </div>
      )}

      {linkSource && (
        <div className="pdt-link-banner" role="status">
          <span>
            Linking{' '}
            <strong>
              {linkSource.status === 'missing-qb' && `vendor line ${linkSource.pdfLineNumber}`}
              {linkSource.status === 'missing-pdf' && `QB line ${linkSource.poLineNumber}`}
              {linkSource.status !== 'missing-qb' && linkSource.status !== 'missing-pdf' &&
                `linked row (vendor ${linkSource.pdfLineNumber ?? '-'} / QB ${linkSource.poLineNumber ?? '-'})`}
            </strong>
            {' '}- {linkMode === 'drag' ? 'drop it on' : 'click'} a highlighted{' '}
            {linkSource.status === 'missing-qb' && 'Missing PDF (QuickBooks) or linked'}
            {linkSource.status === 'missing-pdf' && 'Missing QB (vendor) or linked'}
            {linkSource.status !== 'missing-qb' && linkSource.status !== 'missing-pdf' && 'Missing QB or Missing PDF'}
            {' '}row. Scroll freely; press Esc to cancel.
          </span>
          <button className="pdt-bulk-btn pdt-bulk-btn--secondary" type="button" onClick={cancelLink}>
            Cancel
          </button>
        </div>
      )}

      <div className="pdt-scroll">
        <table className="pdt-table">
          <thead>
            <tr>
              {hasIssueSelection && <th className="pdt-select-header">Select</th>}
              <th>Status</th>
              {/* <th>AI Match</th> */}
              <th>Issue Type</th>
              {/* <th>Item</th> */}
              <th>Vendor Line</th>
              <th>QB Line</th>
              <th>Vendor Qty</th>
              <th>QB Qty</th>
              <th>Vendor Description</th>
              <th>QB Description</th>
              <th>Vendor Unit</th>
              <th>QB Rate</th>
              <th>Vendor Total</th>
              <th>QB Total</th>
              <th>Variance</th>
              <th>Req. Date</th>
              <th>Vendor Ship Date</th>
              {hasActionColumn && <th>Action</th>}
            </tr>
          </thead>
          <tbody {...tbodyLinkProps}>
            {lines.length === 0 ? (
              <tr>
                <td colSpan={columnCount} className="pdt-empty">
                  No detail lines available yet.
                </td>
              </tr>
            ) : (
              lines.map((line, i) => {
                if (line.isSection) {
                  return (
                    <tr key={line.id ?? i} className="pdt-section-row">
                      <td colSpan={columnCount}>
                        <div className="pdt-section-title">{line.label}</div>
                        {line.description && (
                          <div className="pdt-section-description">{line.description}</div>
                        )}
                      </td>
                    </tr>
                  );
                }

                const isIssueSelected = selectedIssueLineIdSet.has(line.id);
                const isDraggable = canDragLinks && isLinkableLine(line);
                const isDropTarget = Boolean(linkSource) && linkSource.id !== line.id && canLinkLines(linkSource, line);
                const candidateScore = isDropTarget ? linkCandidateScore(linkSource, line) : 0;
                const dragProps = isDraggable
                  ? {
                    draggable: true,
                    title: 'Drag onto a row from the other document to link them',
                    onDragStart: (event) => {
                      event.dataTransfer.effectAllowed = 'move';
                      event.dataTransfer.setData('text/plain', String(line.id));
                      linkSourceRef.current = line;
                      // Update the table after the browser has started the drag.
                      window.requestAnimationFrame(() => startLink(line, 'drag'));
                    },
                    onDragEnd: () => {
                      if (linkSourceRef.current?.id === line.id) cancelLink();
                    },
                  }
                  : {};

                return (
                  <tr
                    key={line.id ?? i}
                    className={[
                      'pdt-row',
                      `pdt-row--${line.status}`,
                      isIssueSelected ? 'pdt-row--issue-selected' : '',
                      isDraggable ? 'pdt-row--draggable' : '',
                      linkSource?.id === line.id ? 'pdt-row--dragging' : '',
                      isDropTarget ? 'pdt-row--drop-target' : '',
                      isDropTarget && candidateScore === 2 ? 'pdt-row--drop-best' : '',
                      isDropTarget && hoverTargetId === line.id ? 'pdt-row--drop-hover' : '',
                    ].filter(Boolean).join(' ')}
                    data-line-id={String(line.id)}
                    {...dragProps}
                  >
                    <IssueSelectionCell
                      disabled={selectionDisabled}
                      hasIssueSelection={hasIssueSelection}
                      line={line}
                      onToggleIssueLine={onToggleIssueLine}
                      reportableIssueLineIdSet={reportableIssueLineIdSet}
                      selectedIssueLineIdSet={selectedIssueLineIdSet}
                    />
                    <td>
                      <MatchStatusBadge status={line.status} />
                    </td>
                    {/* <td>
                    {line.aiMatch != null ? (
                      <span className="pdt-ai-match">{line.aiMatch}%</span>
                    ) : (
                      <span className="pdt-muted">-</span>
                    )}
                  </td> */}
                    <td className="pdt-issue-cell">
                      <span className="pdt-issue-type">{line.issueType ?? '-'}</span>
                      {isDropTarget && candidateScore > 0 && (
                        <div className="pdt-link-candidate">
                          {candidateScore === 2 ? 'Same qty & price' : 'Same qty or price'}
                        </div>
                      )}
                      {reviewsByKey?.get(buildReviewKey(line)) && (
                        <div className="pdt-review-badge" title={reviewsByKey.get(buildReviewKey(line)).note || ''}>
                          Reviewed: {formatReviewSummary(reviewsByKey.get(buildReviewKey(line)))}
                          {line.employeeReview?.outdated && (
                            <span className="pdt-review-outdated"> - document changed since this decision</span>
                          )}
                        </div>
                      )}
                    </td>
                    {/* <td><EmptyCell value={line.itemId} /></td> */}
                    <td><EmptyCell value={line.pdfLineNumber} /></td>
                    <td><EmptyCell value={line.poLineNumber} /></td>
                    <td><EmptyCell value={line.confQty} /></td>
                    <td><EmptyCell value={line.poQty} /></td>
                    <DescriptionCell line={line} type="pdf" />
                    <DescriptionCell line={line} type="qb" />
                    <td><MoneyCell value={line.confUnitCost} /></td>
                    <td><MoneyCell value={line.poUnitCost} /></td>
                    <td><MoneyCell value={line.confTotal} /></td>
                    <td><MoneyCell value={line.poTotal} /></td>
                    <td>
                      <VarianceCell variance={line.variance} />
                    </td>
                    <td>{line.reqDate ?? '-'}</td>
                    <td>{line.vendorShipDate ?? '-'}</td>
                    {hasActionColumn && (
                      <td>
                        <div className="pdt-action-stack">
                          <ActionButton
                            disabled={bulkSelectionDisabled}
                            line={line}
                            onEditQuickBooksLine={onEditQuickBooksLine}
                          />
                          {isDraggable && (
                            // Always rendered (disabled while linking) so rows never change height mid-drag.
                            <button
                              className="pdt-action-btn pdt-action-btn--review"
                              disabled={bulkSelectionDisabled || (Boolean(linkSource) && linkSource.id !== line.id)}
                              type="button"
                              onClick={() => (linkSource?.id === line.id ? cancelLink() : startLink(line, 'click'))}
                            >
                              {linkSource?.id === line.id ? 'Cancel' : 'Link'}
                            </button>
                          )}
                          {onReviewLine && isReviewableLine(line) && (
                            <button
                              className="pdt-action-btn pdt-action-btn--review"
                              disabled={bulkSelectionDisabled}
                              type="button"
                              onClick={() => onReviewLine(line)}
                            >
                              {reviewsByKey?.get(buildReviewKey(line)) ? 'Change review' : 'Review'}
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="pdt-footer">
        <span className="pdt-results-count">
          Showing {visibleLineCount} of {totalResults} results
        </span>
        
      </div>
    </div>
  );
}
