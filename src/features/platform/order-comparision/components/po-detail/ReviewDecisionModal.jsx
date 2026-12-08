import { useState } from 'react';
import {
  REVIEW_DECISIONS,
  canDecideProductIdentity,
  formatReviewSummary,
} from '../../utils/reconciliationReviews.js';

const formatDateTime = (value) => {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return '';

  return new Intl.DateTimeFormat('en-US', { dateStyle: 'short', timeStyle: 'short' }).format(date);
};

export default function ReviewDecisionModal({
  currentReview = null,
  error = '',
  isSaving = false,
  line,
  onClose,
  onSave,
}) {
  const canPair = canDecideProductIdentity(line);
  const initialDecision = currentReview?.decision || '';
  const [decision, setDecision] = useState(
    REVIEW_DECISIONS.some((option) => option.value === initialDecision && (canPair || !option.requiresPair))
      ? initialDecision
      : ''
  );
  const [note, setNote] = useState('');

  if (!line) return null;

  const lineLabel = [
    line.pdfLineNumber ? `Vendor line ${line.pdfLineNumber}` : null,
    line.poLineNumber ? `QB line ${line.poLineNumber}` : null,
  ].filter(Boolean).join(' / ');

  return (
    <div className="pdt-edit-overlay" role="dialog" aria-modal="true" aria-label="Review discrepancy">
      <div className="pdt-edit-modal pdt-review-modal">
        <div className="pdt-edit-header">
          <div>
            <div className="pdt-edit-eyebrow">Review discrepancy</div>
            <h3>{lineLabel || 'Comparison row'}</h3>
          </div>
          <button className="pdt-edit-close" type="button" onClick={onClose} disabled={isSaving}>
            Close
          </button>
        </div>

        <div className="pdt-edit-body">
          <div className="pdt-edit-comparison">
            <section>
              <div className="pdt-edit-section-title">Vendor</div>
              <div className="pdt-edit-description">
                {line.vendorDescription?.description || 'No vendor line.'}
              </div>
            </section>
            <section>
              <div className="pdt-edit-section-title">QuickBooks</div>
              <div className="pdt-edit-description">
                {line.poDescription || 'No QuickBooks line.'}
              </div>
            </section>
          </div>

          {line.issueType && (
            <div className="pdt-review-issue">
              <strong>Issue:</strong> {line.issueType}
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
                Same product / different product need one vendor line and one QuickBooks line. To pair this row with another, use Edit QB / Add QB.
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
            disabled={isSaving || !decision}
            onClick={() => onSave({ decision, note })}
          >
            {isSaving ? 'Saving...' : 'Save decision'}
          </button>
        </div>
      </div>
    </div>
  );
}
