import { useState } from 'react';
import {
  REVIEW_DECISIONS,
  buildLinkedLine,
  buildReviewKey,
  canDecideProductIdentity,
  canLinkLines,
  formatReviewSummary,
  isLinkableLine,
} from '../../utils/reconciliationReviews.js';

const formatDateTime = (value) => {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return '';

  return new Intl.DateTimeFormat('en-US', { dateStyle: 'short', timeStyle: 'short' }).format(date);
};

const describeLine = (line) => {
  const side = line.status === 'missing-qb'
    ? `Vendor line ${line.pdfLineNumber}`
    : `QB line ${line.poLineNumber}`;
  const description = line.status === 'missing-qb'
    ? line.vendorDescription?.description
    : line.poDescription;
  const qty = line.status === 'missing-qb' ? line.confQty : line.poQty;

  return `${side} - qty ${qty ?? '-'} - ${String(description || '').slice(0, 90)}`;
};

export default function ReviewDecisionModal({
  error = '',
  initialDecision = '',
  initialLinkTarget = null,
  isSaving = false,
  line,
  linkCandidates = [],
  onClose,
  onSave,
  reviewsByKey = null,
}) {
  const [linkTargetId, setLinkTargetId] = useState(initialLinkTarget?.id ?? '');
  const linkTarget = linkCandidates.find((candidate) => candidate.id === linkTargetId)
    || (initialLinkTarget?.id === linkTargetId ? initialLinkTarget : null);
  const effectiveLine = line && linkTarget && canLinkLines(line, linkTarget)
    ? buildLinkedLine(line, linkTarget)
    : line;
  const canPair = canDecideProductIdentity(effectiveLine);
  const currentReview = effectiveLine ? reviewsByKey?.get(buildReviewKey(effectiveLine)) || null : null;
  const startingDecision = initialDecision || currentReview?.decision || '';
  const [decision, setDecision] = useState(
    REVIEW_DECISIONS.some((option) => option.value === startingDecision && (canPair || !option.requiresPair))
      ? startingDecision
      : ''
  );
  const [note, setNote] = useState('');

  if (!line || !effectiveLine) return null;

  const isLinking = Boolean(linkTarget) || effectiveLine.status === 'linked';
  const selectedOption = REVIEW_DECISIONS.find((option) => option.value === decision);
  const decisionAllowed = Boolean(selectedOption) && (canPair || !selectedOption.requiresPair);
  const showLinkSelector = isLinkableLine(line) && linkCandidates.length > 0;
  const lineLabel = [
    effectiveLine.pdfLineNumber ? `Vendor line ${effectiveLine.pdfLineNumber}` : null,
    effectiveLine.poLineNumber ? `QB line ${effectiveLine.poLineNumber}` : null,
  ].filter(Boolean).join(' / ');

  return (
    <div
      className="pdt-edit-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={isLinking ? 'Link vendor and QuickBooks lines' : 'Review discrepancy'}
    >
      <div className="pdt-edit-modal pdt-review-modal">
        <div className="pdt-edit-header">
          <div>
            <div className="pdt-edit-eyebrow">{isLinking ? 'Link lines' : 'Review discrepancy'}</div>
            <h3>{lineLabel || 'Comparison row'}</h3>
          </div>
          <button className="pdt-edit-close" type="button" onClick={onClose} disabled={isSaving}>
            Close
          </button>
        </div>

        <div className="pdt-edit-body">
          {showLinkSelector && (
            <label className="pdt-edit-description-field">
              <span>Link with</span>
              <select
                disabled={isSaving}
                value={linkTargetId}
                onChange={(event) => setLinkTargetId(event.target.value)}
              >
                <option value="">Do not link - review this row only</option>
                {linkCandidates.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {describeLine(candidate)}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="pdt-edit-comparison">
            <section>
              <div className="pdt-edit-section-title">Vendor</div>
              <div className="pdt-edit-description">
                {effectiveLine.vendorDescription?.description || 'No vendor line.'}
              </div>
              <dl className="pdt-edit-facts">
                <div><dt>Qty</dt><dd>{effectiveLine.confQty ?? '-'}</dd></div>
                <div><dt>Unit price</dt><dd>{effectiveLine.confUnitCost ?? '-'}</dd></div>
              </dl>
            </section>
            <section>
              <div className="pdt-edit-section-title">QuickBooks</div>
              <div className="pdt-edit-description">
                {effectiveLine.poDescription || 'No QuickBooks line.'}
              </div>
              <dl className="pdt-edit-facts">
                <div><dt>Qty</dt><dd>{effectiveLine.poQty ?? '-'}</dd></div>
                <div><dt>Rate</dt><dd>{effectiveLine.poUnitCost ?? '-'}</dd></div>
              </dl>
            </section>
          </div>

          {effectiveLine.issueType && (
            <div className="pdt-review-issue">
              <strong>Issue:</strong> {effectiveLine.issueType}
            </div>
          )}

          {currentReview && (
            <div className="pdt-review-current">
              Current decision: {formatReviewSummary(currentReview)}
              {currentReview.created_at ? `, ${formatDateTime(currentReview.created_at)}` : ''}
              {currentReview.note ? ` - "${currentReview.note}"` : ''}
            </div>
          )}

          <fieldset className="pdt-review-options" disabled={isSaving}>
            <legend>Decision</legend>
            {!canPair && (
              <div className="pdt-review-hint">
                Same product / different product need one vendor line and one QuickBooks line.
                {showLinkSelector ? ' Choose the matching line in "Link with", or drag this row onto it in the table.' : ''}
              </div>
            )}
            {isLinking && (
              <div className="pdt-review-hint">
                The rows are shown as one linked row right away. Reprocess the PO to apply the link to the comparison and totals.
              </div>
            )}
            {REVIEW_DECISIONS.map((option) => (
              <label
                key={option.value}
                className={`pdt-review-option${decision === option.value ? ' pdt-review-option--selected' : ''}${option.requiresPair && !canPair ? ' pdt-review-option--disabled' : ''}`}
              >
                <input
                  checked={decision === option.value}
                  disabled={option.requiresPair && !canPair}
                  name="review-decision"
                  type="radio"
                  value={option.value}
                  onChange={() => setDecision(option.value)}
                />
                <span>
                  <strong>{option.label}</strong>
                  <small>{option.description}</small>
                </span>
              </label>
            ))}
          </fieldset>

          <label className="pdt-edit-description-field">
            <span>Note (optional)</span>
            <textarea
              disabled={isSaving}
              maxLength={2000}
              rows={3}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>

          {error && <div className="pdt-edit-error">{error}</div>}
        </div>

        <div className="pdt-edit-actions">
          <button className="pdt-edit-secondary" type="button" onClick={onClose} disabled={isSaving}>
            Cancel
          </button>
          <button
            className="pdt-edit-primary"
            type="button"
            disabled={isSaving || !decisionAllowed}
            onClick={() => onSave({ decision, note, line: effectiveLine })}
          >
            {isSaving ? 'Saving...' : isLinking && selectedOption?.value?.startsWith('SAME_PRODUCT') ? 'Save link' : 'Save decision'}
          </button>
        </div>
      </div>
    </div>
  );
}
