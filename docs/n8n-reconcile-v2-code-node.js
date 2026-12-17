const item = $input.first();
const input = item.json || {};
const binary = item.binary || {};

const pdfData = input.pdfData || {};
const qbData = input.qbData || {};

const MONEY_TOL = 0.05;
const QTY_TOL = 0.0001;
const DIMENSION_TOL_INCHES = 0.125;
const ACTUAL_DIMENSION_TOL_INCHES = 1 / 32;
// A height stated as the door size (e.g. Woodgrain 6/7-1/4) may differ from the QuickBooks actual
// height by up to 1/8"; the difference is reported as unverified. A carpet cut must match exactly.
const DOOR_SIZE_HEIGHT_TOL_INCHES = 0.125;
// Jamb depths within 1/16" (e.g. vendor 4-13/16 vs QuickBooks 4-3/4) are reported as unverified,
// pending Valtrim's confirmation; larger differences are a DIMENSION MISMATCH.
const JAMB_DEPTH_TOL_INCHES = 1 / 16;
const DOOR_CATEGORIES = new Set(['INTERIOR_DOOR', 'ENTRY_UNIT']);
const OPENING_CATEGORIES = new Set(['INTERIOR_DOOR', 'ENTRY_UNIT', 'PREFIT_JAMB', 'CASED_OPENING']);
const VENDOR_PROFILES = [
  { key: 'EL_AND_EL', name: 'EL & EL Wood Products', pattern: /\bEL\s*(?:&|AND)\s*EL\b/ },
  { key: 'WOODGRAIN', name: 'Woodgrain', pattern: /\bWOODGRAIN\b/ },
  { key: 'OREPAC', name: 'OrePac', pattern: /\bORE\s*PAC\b/ },
  { key: 'TM_COBB', name: 'TM Cobb', pattern: /\bT\s*\.?\s*M\s*\.?\s*COBB\b/ },
  { key: 'HALEY', name: 'Haley Bros.', pattern: /\bHALEY\b/ },
  { key: 'ABS', name: 'American Building Supply', pattern: /\bAMERICAN\s+BUILDING\s+SUPPLY\b|^ABS$/ },
  { key: 'BANNER', name: 'Banner Solutions', pattern: /\bBANNER\b/ },
  { key: 'TOP_NOTCH', name: 'Top Notch Distributors', pattern: /\bTOP\s*NOTCH\b/ },
];

// Hardware normalization (requirements part 2, sections 14-16).
// Finish codes are manufacturer-specific and never shared across manufacturers.
const HARDWARE_FINISH_CODES = {
  SCHLAGE: { '619': 'SATIN_NICKEL', '622': 'MATTE_BLACK' },
  KWIKSET: { '514': 'MATTE_BLACK', '15': 'SATIN_NICKEL', '26': 'POLISHED_CHROME' },
};
const HARDWARE_FINISH_WORDS = [
  [/\bSATIN\s+NICKEL\b|\bSN\b/, 'SATIN_NICKEL'],
  [/\bMATTE\s+BLACK\b/, 'MATTE_BLACK'],
  [/\bUS\s*26\b|\bPOLISHED\s+CHROME\b/, 'POLISHED_CHROME'],
];
const SCHLAGE_SERIES_FUNCTIONS = {
  J10: 'PASSAGE',
  F10: 'PASSAGE',
  J40: 'PRIVACY',
  F40: 'PRIVACY',
  J170: 'DUMMY',
  F170: 'DUMMY',
  J54: 'ENTRY',
  F51: 'ENTRY',
  JD60: 'SINGLE_CYLINDER_DEADBOLT',
  BE489: 'SMART_DEADBOLT',
  BE499: 'SMART_DEADBOLT',
};
const SCHLAGE_DESIGNS = {
  SOL: 'SOLSTICE',
  SOLSTICE: 'SOLSTICE',
  SOLTICE: 'SOLSTICE',
  LAT: 'LATITUDE',
  LATITUDE: 'LATITUDE',
  CEN: 'CENTURY',
  CENTURY: 'CENTURY',
};
const KWIKSET_DESIGNS = {
  LRL: 'LADERA',
  HFL: 'HALIFAX',
  J: 'JUNO',
  CEXJ: 'CHELSEA_JUNO',
  CNT: 'CONTEMPORARY',
  AMD: 'AMADOR',
};
const KWIKSET_ROSES = { RDT: 'ROUND', SQT: 'SQUARE' };
const KWIKSET_CODE_TOKENS = [
  'ZWAVE', 'STRKP', 'RCAL', 'UNIV', 'CEXJ', 'LRL', 'HFL', 'CNT', 'AMD', 'RDT', 'SQT',
  'SMT', 'RBP', 'RCS', 'KA3', 'CP', 'RH', 'LH', 'K4', 'J',
];

// Requirements part 2, section 23: vendor and manufacturer rules kept as data, with the audit
// fields the client asked for. Only APPROVED rules change a comparison. A PENDING_VERIFICATION
// alias never creates a match; it only explains why a line requires confirmation.
// input.normalization_rules (loaded from the database) overrides a default rule with the same
// rule_id, or adds DOOR_MODEL_ALIAS rules.
const DEFAULT_NORMALIZATION_RULES = [
  {
    rule_id: 'METAL-HANDING-001',
    vendors: [],
    category: 'DOORS',
    kind: 'HANDING_CONVERSION',
    original: ['RH METAL', 'LH METAL', 'RIGHT HAND METAL ACTIVE', 'LEFT HAND METAL ACTIVE', 'METAL HANDING'],
    normalized: 'Reverse to Valtrim wood handing (RH METAL = L, LH METAL = R)',
    conditions: 'Only when metal handing is stated explicitly; wood handing is never reversed; never reversed twice.',
    exceptions: 'Therma-Tru and Timely entry units keep their reverse-hand rule.',
    approval_status: 'APPROVED', approved_by: 'Valtrim requirements part 2, section 7', approval_date: '2026-12-08', version: 1,
  },
  {
    rule_id: 'LOUVER-SLAT-SWING-001',
    vendors: [],
    category: 'INTERIOR_DOOR_LOUVER',
    kind: 'SWING_CONVERSION',
    original: ['SLATS DOWN', 'LOUVERS DOWN', 'SLATS UP', 'LOUVERS UP'],
    normalized: 'SLATS/LOUVERS DOWN = S/O; SLATS/LOUVERS UP = S/I',
    conditions: 'Louver doors: slat orientation controls the swing; vendor INSWING/OUTSWING is ignored.',
    approval_status: 'APPROVED', approved_by: 'Valtrim requirements part 2, section 9', approval_date: '2026-12-08', version: 1,
  },
  {
    rule_id: 'ELEL-SWING-001',
    vendors: ['EL_AND_EL'],
    category: 'DOORS',
    kind: 'SWING_CONVERSION',
    original: ['OUTSWING', 'INSWING'],
    normalized: 'OUTSWING = S/I; INSWING = S/O',
    conditions: 'Non-louver doors only.',
    approval_status: 'APPROVED', approved_by: 'Valtrim requirements part 2, section 8', approval_date: '2026-12-08', version: 1,
  },
  {
    rule_id: 'MIRROR-TYCO7000-001',
    vendors: ['TM_COBB', 'HALEY'],
    category: 'INTERIOR_DOOR',
    kind: 'DOOR_MODEL_ALIAS',
    original: ['TYCO7000 MIRROR', 'TYCO 7000 MIRROR'],
    normalized: '2_SIDED_MIRROR',
    conditions: 'Mirror doors only. IS-1 used as a handing designation on another door is not a mirror.',
    approval_status: 'APPROVED', approved_by: 'Valtrim requirements part 2, section 5', approval_date: '2026-12-08', version: 1,
  },
  {
    rule_id: 'TMCOBB-HALEY-BYPASS-HANDING-001',
    vendors: ['TM_COBB', 'HALEY'],
    category: 'INTERIOR_DOOR',
    kind: 'BYPASS_HANDING_SPLIT',
    original: ['Vendor LH and RH bypass door lines'],
    normalized: 'One combined QuickBooks quantity; vendor LH quantity must equal RH quantity',
    conditions: 'Per door size, model, core, thickness and machining. Odd quantities or missing vendor handing require confirmation.',
    approval_status: 'APPROVED', approved_by: 'Valtrim requirements part 2, section 6', approval_date: '2026-12-08', version: 1,
  },
  {
    rule_id: 'OREPAC-REVERSIBLE-001',
    vendors: ['OREPAC'],
    category: 'DOORS',
    kind: 'HANDING_NOT_REQUIRED',
    original: ['TS100 TRAD ST', 'S100 SMOOTH STAR FLUSH', 'S84800 CRAFTSMAN SHAKER', 'Other reversible doors'],
    normalized: 'Handing ignored; left- and right-hand quantities combined',
    conditions: 'Not applied to CCR doors or 1-Lite doors (S2000 / S8000 with LE), which keep handing validation.',
    approval_status: 'APPROVED', approved_by: 'Valtrim requirements part 2, section 10', approval_date: '2026-12-08', version: 1,
  },
  {
    rule_id: 'BOOK-PREP-001',
    vendors: [],
    category: 'INTERIOR_DOOR',
    kind: 'PREP_ALIAS',
    original: ['SQUARE EDGE, DBL BOTTOM', 'SQUARE EDGE, DOUBLE BOTTOM', 'SQ EDGE, DBL BOTTOM'],
    normalized: 'BOOK',
    conditions: 'Door preparation only. Hollow-core versus solid-core differences are still reported.',
    approval_status: 'APPROVED', approved_by: 'Valtrim requirements part 2, section 12', approval_date: '2026-12-08', version: 1,
  },
  {
    rule_id: 'WOODGRAIN-CARRARA-001',
    vendors: ['WOODGRAIN'],
    category: 'INTERIOR_DOOR',
    kind: 'DOOR_MODEL_ALIAS',
    original: ['2PNL SQ', '2 PANEL SQUARE TOP'],
    normalized: 'CARRARA',
    inferred: true,
    conditions: 'Approved Woodgrain product only. Similar panel designs from other vendors are not mapped.',
    approval_status: 'APPROVED', approved_by: 'Valtrim requirements part 2, section 13', approval_date: '2026-12-08', version: 1,
  },
  {
    rule_id: 'WOODGRAIN-BYPASS-BORE-THRU-001',
    vendors: ['WOODGRAIN'],
    category: 'INTERIOR_DOOR',
    kind: 'PREP_ALIAS',
    original: ['BIPASS PREP / BORE THRU', 'BIPASS DOOR PREP / BORE HOLE ALL THE WAY THRU DOOR'],
    normalized: 'S/B (Valtrim bypass bore preparation)',
    conditions: 'Woodgrain bypass doors whose vendor line states BIPASS PREP. Other bore-through operations are not treated as a single bore.',
    approval_status: 'APPROVED', approved_by: 'Valtrim requirements part 2, section 13', approval_date: '2026-12-08', version: 1,
  },
  {
    rule_id: 'CAIMAN-001',
    vendors: [],
    category: 'INTERIOR_DOOR',
    kind: 'DOOR_MODEL_ALIAS',
    original: ['2 PANEL CURVE TOP SMOOTH HC'],
    normalized: 'CAIMAN',
    inferred: true,
    conditions: 'After model verification.',
    approval_status: 'PENDING_VERIFICATION', approved_by: null, approval_date: null, version: 1,
  },
  {
    rule_id: 'ELEL-WDLL-730-001',
    vendors: ['EL_AND_EL'],
    category: 'INTERIOR_DOOR_LOUVER',
    kind: 'DOOR_MODEL_ALIAS',
    original: ['WDLL'],
    raw_model: 'WDLL',
    normalized: '730',
    conditions: 'MDF #730 Full Louver, after model verification.',
    approval_status: 'PENDING_VERIFICATION', approved_by: null, approval_date: null, version: 1,
  },
];

function asList(value) {
  if (Array.isArray(value)) return value.filter((entry) => entry !== null && entry !== undefined && entry !== '');
  if (value === null || value === undefined || value === '') return [];

  return [value];
}

function normalizeRuleRecord(record) {
  return {
    ...record,
    rule_id: String(record.rule_id || '').trim(),
    vendors: asList(record.vendors ?? record.vendor_keys).map((vendor) => String(vendor).toUpperCase()),
    original: asList(record.original ?? record.original_terms).map(String),
    approval_status: String(record.approval_status || 'PENDING_VERIFICATION').toUpperCase(),
    version: record.version ?? 1,
  };
}

// Database rows use vendor_keys / original_terms; only columns present in the row override a default.
function canonicalRuleOverride(record) {
  const override = {};
  const copy = (target, ...sources) => {
    for (const source of sources) {
      if (Object.prototype.hasOwnProperty.call(record, source) && record[source] !== undefined) {
        override[target] = record[source];
        return;
      }
    }
  };

  copy('rule_id', 'rule_id');
  copy('kind', 'kind');
  copy('vendors', 'vendors', 'vendor_keys');
  copy('category', 'category');
  copy('original', 'original', 'original_terms');
  copy('normalized', 'normalized');
  copy('raw_model', 'raw_model');
  copy('inferred', 'inferred');
  copy('conditions', 'conditions');
  copy('exceptions', 'exceptions');
  copy('approval_status', 'approval_status');
  copy('approved_by', 'approved_by');
  copy('approval_date', 'approval_date');
  copy('version', 'version');

  if (override.kind) override.kind = String(override.kind).toUpperCase();

  return override;
}

function buildRuleSet() {
  const rules = new Map(DEFAULT_NORMALIZATION_RULES.map((rule) => [rule.rule_id, normalizeRuleRecord(rule)]));
  const overrides = Array.isArray(input.normalization_rules) ? input.normalization_rules : [];

  for (const record of overrides) {
    if (!record || !record.rule_id) continue;

    const override = canonicalRuleOverride(record);
    const current = rules.get(String(override.rule_id).trim());

    if (current) {
      // The behavior of a built-in rule is fixed by code; the database controls its approval and terms.
      rules.set(current.rule_id, normalizeRuleRecord({ ...current, ...override, kind: current.kind }));
    } else if (override.kind === 'DOOR_MODEL_ALIAS' && hasValue(override.normalized)) {
      rules.set(String(override.rule_id).trim(), normalizeRuleRecord(override));
    }
  }

  return rules;
}

const NORMALIZATION_RULES = buildRuleSet();
const RULE_SOURCE = Array.isArray(input.normalization_rules) && input.normalization_rules.length ? 'DATABASE' : 'DEFAULT';
// Section 25, step 2: the vendor is identified before any line is normalized.
const VENDOR = resolveVendor();

// Employee review decisions (requirements part 2, section 24), loaded by n8n from
// public.reconciliation_reviews (latest decision per PO row). Decisions on another PO only count
// when they are DIFFERENT_PRODUCT or an APPROVED permanent alias for the same vendor.
const CURRENT_PO_NUMBER = String(pdfData.po_number || qbData.qb_po_number || input.po_number || '').trim();
const REVIEW_DECISION_ROWS = Array.isArray(input.review_decisions) ? input.review_decisions.filter(Boolean) : [];

function descriptionKey(value) {
  return cleanText(value).replace(/[^A-Z0-9]+/g, ' ').trim();
}

function normalizeReviewRefs(value) {
  if (value === null || value === undefined || value === '') return '-';

  const refs = String(value)
    .split(',')
    .map((ref) => ref.trim())
    .filter(Boolean)
    .map((ref) => (/^\d+(?:\.0+)?$/.test(ref) ? String(Number(ref)) : ref));

  return refs.length ? refs.join(',') : '-';
}

function reviewKeyFor(pdfRef, qbRef) {
  return `${normalizeReviewRefs(pdfRef)}|${normalizeReviewRefs(qbRef)}`;
}

function isSingleReviewRef(value) {
  const refs = normalizeReviewRefs(value);

  return refs !== '-' && !refs.includes(',');
}

function pairDescriptionKey(pdfDescription, qbDescription) {
  return `${descriptionKey(pdfDescription)}||${descriptionKey(qbDescription)}`;
}

function summarizeReview(review) {
  return {
    decision: review.decision,
    rule_proposal_status: review.rule_proposal_status || null,
    note: review.note || null,
    reviewed_by: review.created_by_email || null,
    reviewed_at: review.created_at || null,
    review_po_number: review.po_number || null,
  };
}

function buildReviewDecisionIndex(rows) {
  const poReviews = new Map();
  const rejected = new Set();
  const confirmed = [];

  for (const review of rows) {
    const samePo = String(review.po_number || '').trim() === CURRENT_PO_NUMBER && Boolean(CURRENT_PO_NUMBER);
    const vendorOk = !review.vendor_key || review.vendor_key === VENDOR.key;

    if (samePo && review.review_key) poReviews.set(String(review.review_key), review);

    const pairable = (
      hasValue(review.pdf_description) &&
      hasValue(review.qb_description) &&
      isSingleReviewRef(review.pdf_line) &&
      isSingleReviewRef(review.qb_line)
    );

    if (!pairable || !vendorOk) continue;

    const pairKey = pairDescriptionKey(review.pdf_description, review.qb_description);

    if (review.decision === 'DIFFERENT_PRODUCT') {
      rejected.add(pairKey);
    } else if (samePo && (review.decision === 'SAME_PRODUCT_THIS_PO' || review.decision === 'SAME_PRODUCT_PERMANENT')) {
      confirmed.push({ review, pairKey, scope: 'THIS_PO' });
    } else if (review.decision === 'SAME_PRODUCT_PERMANENT' && review.rule_proposal_status === 'APPROVED') {
      confirmed.push({ review, pairKey, scope: 'APPROVED_ALIAS' });
    }
  }

  // A confirmation on this PO wins over a rejection recorded on another PO.
  for (const entry of confirmed) {
    if (entry.scope === 'THIS_PO') rejected.delete(entry.pairKey);
  }

  confirmed.sort((a, b) => (a.scope === b.scope ? 0 : a.scope === 'THIS_PO' ? -1 : 1));

  return { poReviews, rejected, confirmed };
}

const REVIEW_INDEX = buildReviewDecisionIndex(REVIEW_DECISION_ROWS);

function isRejectedPair(pdfLine, qbLine) {
  if (!REVIEW_INDEX.rejected.size || !pdfLine || !qbLine) return false;

  return REVIEW_INDEX.rejected.has(pairDescriptionKey(pdfLine.description, qbLine.description));
}

function ruleAppliesToVendor(rule, vendorKey) {
  return !rule.vendors.length || rule.vendors.includes(vendorKey);
}

function ruleEnabled(ruleId, vendorKey) {
  const rule = NORMALIZATION_RULES.get(ruleId);

  return Boolean(rule && rule.approval_status === 'APPROVED' && ruleAppliesToVendor(rule, vendorKey));
}

function phrasePattern(phrase) {
  const tokens = String(phrase)
    .toUpperCase()
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

  return tokens.length ? new RegExp(`(?:^|[^A-Z0-9])${tokens.join('[\\s,/-]*')}(?=[^A-Z0-9]|$)`) : null;
}

function toNumber(value) {
  const n = Number(String(value ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function roundMoney(value) {
  return Math.round(toNumber(value) * 100) / 100;
}

function parseOptionalNumber(value) {
  if (value === null || value === undefined) return null;

  const digits = String(value).trim().replace(/[^0-9.-]/g, '');

  if (!digits) return null;

  const n = Number(digits);

  return Number.isFinite(n) ? n : null;
}

function moneyMatch(a, b, tolerance = MONEY_TOL) {
  return Math.abs(toNumber(a) - toNumber(b)) <= tolerance;
}

function qtyMatch(a, b) {
  return Math.abs(toNumber(a) - toNumber(b)) <= QTY_TOL;
}

function hasValue(value) {
  return value !== null && value !== undefined && value !== '';
}

function cleanText(value) {
  return String(value || '')
    .toUpperCase()
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanOcrDescription(value) {
  return String(value || '')
    .replace(
      /(\*{3}\s*BEVEL\s+2\s+SIDES\s*\*{3})(?:\s*\*{3}\s*BEVEL\s+2\s+SIDES\s*\*{3})+/gi,
      '$1'
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function joinValues(values, separator = ', ') {
  const visible = values.filter(hasValue);
  return visible.length ? visible.join(separator) : null;
}

function uniqueNumbers(values) {
  const seen = new Set();
  const result = [];

  for (const value of values) {
    const n = roundMoney(value);
    const key = String(n);

    if (!seen.has(key)) {
      seen.add(key);
      result.push(n);
    }
  }

  return result;
}

function parseFraction(value) {
  const match = String(value || '').trim().match(/^(\d+)\/(\d+)$/);

  if (!match) return 0;

  const numerator = Number(match[1]);
  const denominator = Number(match[2]);

  return denominator ? numerator / denominator : 0;
}

function parseInchesPart(value) {
  const text = String(value || '')
    .replace(/"/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) return 0;

  let match = text.match(/^(\d+)-(\d+\/\d+)$/);
  if (match) return Number(match[1]) + parseFraction(match[2]);

  match = text.match(/^(\d+)\s+(\d+\/\d+)$/);
  if (match) return Number(match[1]) + parseFraction(match[2]);

  match = text.match(/^(\d+)$/);
  if (match) return Number(match[1]);

  return toNumber(text);
}

function formatDimensionFromInches(totalInches) {
  if (!Number.isFinite(totalInches) || totalInches <= 0) return null;

  const rounded = Math.round(totalInches * 8) / 8;
  const feet = Math.floor(rounded / 12);
  const inches = rounded - feet * 12;
  const whole = Math.floor(inches);
  const fraction = Math.round((inches - whole) * 8);

  if (fraction === 0) return `${feet}-${whole}`;
  if (fraction === 4) return `${feet}-${whole}-1/2`;
  if (fraction === 2) return `${feet}-${whole}-1/4`;
  if (fraction === 6) return `${feet}-${whole}-3/4`;

  return `${feet}-${whole}-${fraction}/8`;
}

function formatCanonicalDimension(totalInches) {
  const formatted = formatDimensionFromInches(totalInches);

  if (!formatted) return null;

  return formatted.replace(/^(\d+)-(\d+)/, '$1/$2');
}

function dimensionClose(a, b, tolerance = DIMENSION_TOL_INCHES) {
  return (
    Number.isFinite(a) &&
    Number.isFinite(b) &&
    Math.abs(a - b) <= tolerance
  );
}

function normalizeNominalHeight(totalInches) {
  if (!Number.isFinite(totalInches) || totalInches <= 0) return null;

  if (totalInches >= 79 && totalInches <= 80.25) return '6-8';
  if (totalInches >= 95 && totalInches <= 96.25) return '8-0';

  return formatDimensionFromInches(totalInches);
}

function isStandardNominalHeight(totalInches) {
  return (
    Number.isFinite(totalInches) &&
    (Math.abs(totalInches - 80) < 0.01 || Math.abs(totalInches - 96) < 0.01)
  );
}

function formatFeetInches(totalInches) {
  const formatted = formatDimensionFromInches(totalInches);

  if (!formatted) return null;

  const match = formatted.match(/^(\d+)-(.+)$/);

  return match ? `${match[1]}' ${match[2]}"` : formatted;
}

function extractCarpetCutInches(description) {
  const value = cleanText(description)
    .replace(/[′]/g, "'")
    .replace(/[″]/g, '"');
  const match = value.match(
    /\bCARPET\s*CUT\s*,?\s*(?:DIMENSION\s*:?\s*)?(\d{1,2})\s*(?:'|\/|-)\s*(\d{1,2})(?:\s*-\s*(\d+\/\d+)|\s+(\d+\/\d+))?/
  );

  if (!match) return null;

  const feet = Number(match[1]);
  const inches = Number(match[2]);

  if (feet < 5 || feet > 9 || inches > 11) return null;

  return feet * 12 + inches + parseFraction(match[3] || match[4] || '');
}

function stripHandingPhrases(value) {
  return value
    .replace(/\b(?:LH|RH|LHNB|RHNB|LEFT\s+HAND|RIGHT\s+HAND)\s+(?:WOOD|METAL|STEEL)(?:\s+ACTIVE)?\b/g, ' ')
    .replace(/\b(?:WOOD|METAL|STEEL)\s+(?:HAND(?:ING|LING|ED)?|ACTIVE)\b/g, ' ');
}

function singleFound(found) {
  return found.size === 1 ? [...found][0] : null;
}

function extractComparisonMaterial(description) {
  const value = stripHandingPhrases(cleanText(description));
  const found = new Set();

  if (/\bMDF\b/.test(value)) found.add('MDF');
  if (/\bPINE\b/.test(value)) found.add('PINE');
  // Common misspellings such as FIBEGLASS or FIBERGLAS are normalized (requirements part 2, section 1).
  if (/\bFIB[A-Z]{0,3}GLAS{1,2}\b|\bFIBER\s*GLASS\b/.test(value)) found.add('FIBERGLASS');
  // Metal doors are steel doors; metal handing phrases were removed above.
  if (/\bSTEEL\b|\bMETAL\b|\bMTL\b|\bTRAD\s+ST\b/.test(value)) found.add('STEEL');

  return singleFound(found);
}

function extractPanelCount(description) {
  const value = cleanText(description);
  const found = new Set();

  for (const match of value.matchAll(/\b([1-9])\s*-?\s*(?:PNL|PANEL)S?\b/g)) {
    found.add(`${match[1]}_PANEL`);
  }

  return singleFound(found);
}

function extractBorePrep(description) {
  const value = cleanText(description);
  const found = new Set();

  if (/(^|[^A-Z0-9])N\/B([^A-Z0-9]|$)|\bNB\b|\bNO\s+BORE\b|\b(?:RH|LH)NB\b/.test(value)) {
    found.add('NO_BORE');
  }

  if (/(^|[^A-Z0-9])S\/B([^A-Z0-9]|$)|\bSB\b|\bSINGLE\s+BORE\b|\bSGL\s+BORE\b/.test(value)) {
    found.add('SINGLE_BORE');
  }

  if (/(^|[^A-Z0-9])D\/B([^A-Z0-9]|$)|\bDB\b|\bDBL\s+BORE\b|\bDOUBLE\s+BORE\b/.test(value)) {
    found.add('DOUBLE_BORE');
  }

  return singleFound(found);
}

function isBypassDoorText(description) {
  return /\b(?:BYPASS|BIPASS|BI-PASS)\b/.test(cleanText(description));
}

function isBoreThruText(description) {
  return /\bBORE\s+THRU\b|\bBORE\s+THROUGH\b|\bBORE\s+HOLE\s+ALL\s+THE\s+WAY\s+THRU\b/.test(cleanText(description));
}

// Book doors (requirements part 2, section 12).
const BOOK_VENDOR_PATTERN = /\b(?:SQUARE|SQ)(?:[\s,]+EDGE)?[\s,]+(?:FIBER[\s,]+)?(?:DBL|DOUBLE)\s+BOTTOM\b/;

function stripBookPhrases(description) {
  return cleanText(description).replace(BOOK_VENDOR_PATTERN, ' ');
}

function extractEdgePrep(description, side, vendorKey) {
  const value = cleanText(description);

  if (side === 'qb') return /\bBOOK\b/.test(value) ? { value: 'BOOK', rule: null } : null;
  if (BOOK_VENDOR_PATTERN.test(value) && ruleEnabled('BOOK-PREP-001', vendorKey)) {
    return { value: 'BOOK', rule: 'BOOK-PREP-001' };
  }

  return null;
}

// Swing direction in Valtrim notation: S/I or S/O (requirements part 2, sections 8 and 9).
function extractStatedSwing(description) {
  const value = cleanText(description);
  const found = new Set();

  if (/(^|[^A-Z0-9])S\/I([^A-Z0-9]|$)|\bSI\b|\bSWING[\s-]*IN\b/.test(value)) found.add('S/I');
  if (/(^|[^A-Z0-9])S\/O([^A-Z0-9]|$)|\bSO\b|\bSWING[\s-]*OUT\b/.test(value)) found.add('S/O');

  return found.size > 1 ? 'CONTRADICTORY' : singleFound(found);
}

function extractVendorSwingWord(description) {
  const value = cleanText(description);
  const found = new Set();

  if (/\bIN[\s-]*SWING\b/.test(value)) found.add('INSWING');
  if (/\bOUT[\s-]*SWING\b/.test(value)) found.add('OUTSWING');

  return found.size > 1 ? 'CONTRADICTORY' : singleFound(found);
}

function slatSwing(slatDirection) {
  if (slatDirection === 'DOWN') return 'S/O';
  if (slatDirection === 'UP') return 'S/I';

  return null;
}

function extractSwing(description, side, { isLouver, slatDirection, vendorKey }) {
  if (side === 'pdf') {
    if (isLouver) {
      return ruleEnabled('LOUVER-SLAT-SWING-001', vendorKey) && slatDirection
        ? { value: slatSwing(slatDirection), rule: 'LOUVER-SLAT-SWING-001' }
        : null;
    }

    if (ruleEnabled('ELEL-SWING-001', vendorKey)) {
      const word = extractVendorSwingWord(description);

      if (word === 'OUTSWING') return { value: 'S/I', rule: 'ELEL-SWING-001' };
      if (word === 'INSWING') return { value: 'S/O', rule: 'ELEL-SWING-001' };
      if (word === 'CONTRADICTORY') return { value: 'CONTRADICTORY', rule: 'ELEL-SWING-001' };
    }

    return null;
  }

  // QuickBooks already uses Valtrim notation. Swing is only compared where a vendor rule
  // defines the conversion (louver doors, EL & EL).
  if (!isLouver && vendorKey !== 'EL_AND_EL') return null;

  const stated = extractStatedSwing(description);
  const fromSlats = isLouver ? slatSwing(slatDirection) : null;

  if (stated && fromSlats && stated !== fromSlats) return { value: 'CONTRADICTORY', rule: null };
  if (stated) return { value: stated, rule: null };
  if (fromSlats) return { value: fromSlats, rule: 'LOUVER-SLAT-SWING-001' };

  return null;
}

// OREPac reversible doors (requirements part 2, section 10).
function orepacRequiresHanding(description) {
  const value = cleanText(description);

  return /\bCCR\b|\bS2000\b|\bS8000\b|\b1[\s-]*LITE\b|\bONE[\s-]*LITE\b|\bFULL\s+LITE\b|\bLE\b|\bLOW[\s-]*E\b/.test(value);
}

function extractSlatDirection(description) {
  const value = cleanText(description);
  const found = new Set();

  for (const match of value.matchAll(/\b(?:SLATS?|LOUVERS?)\s+(UP|DOWN)\b/g)) {
    found.add(match[1]);
  }

  return singleFound(found);
}

function hardwareFinishFromText(value) {
  for (const [pattern, finish] of HARDWARE_FINISH_WORDS) {
    if (pattern.test(value)) return finish;
  }

  return null;
}

function hardwareFunctionFromText(value) {
  if (/\bPASSAGE\b/.test(value)) return 'PASSAGE';
  if (/\bPRIVACY\b/.test(value)) return 'PRIVACY';
  if (/\bDUMMY\b/.test(value)) return 'DUMMY';

  if (/\bDEADBOLT\b/.test(value)) {
    if (/\bSMART\b|\bENCODE\b|\bELECTRONIC\b|\bZ-?WAVE\b|\bWI-?FI\b/.test(value)) return 'SMART_DEADBOLT';
    if (/\b(?:DOUBLE|DBL)\s+CYL/.test(value)) return 'DOUBLE_CYLINDER_DEADBOLT';

    return 'SINGLE_CYLINDER_DEADBOLT';
  }

  if (/\bHANDLESET\b/.test(value)) return 'HANDLESET';
  if (/\bENTRY\b|\bKEYED\b|\bKEYLOCK\b/.test(value)) return 'ENTRY';

  return null;
}

function compactParts2(parts) {
  return parts.filter((part) => part !== null && part !== undefined && part !== '').join(' ');
}

function parseSchlageHardware(text) {
  const value = cleanText(text);
  const brand = /\bSCHLAGE\b|\bSCH\b|\bDEXTER\b|\b9DEX|\b9SCH|\bSOLSTICE\b|\bSOLTICE\b/.test(value);
  const code = value.match(
    /(?:\b|9DEX|9SCH)(BE\d{3}|JD\d{2}|J\d{2,3}|F\d{2,3})(WB)?C?[\s.,-]*(SOL|LAT|CEN)?[\s.,-]*(\d{3})?(?![0-9])/
  );
  const codeLooksSchlage = Boolean(code && (code[3] || HARDWARE_FINISH_CODES.SCHLAGE[code[4]]));

  if (!brand && !codeLooksSchlage) return null;

  const series = code ? code[1] : null;
  const designWord = (code && code[3]) || (value.match(/\b(SOLSTICE|SOLTICE|LATITUDE|CENTURY)\b/) || [])[1];
  const design = designWord ? SCHLAGE_DESIGNS[designWord] : null;
  const hardwareFunction = (series && SCHLAGE_SERIES_FUNCTIONS[series]) || hardwareFunctionFromText(value);
  const finishCode = code ? code[4] : null;
  const finish = finishCode
    ? HARDWARE_FINISH_CODES.SCHLAGE[finishCode] || `SCHLAGE_${finishCode}`
    : hardwareFinishFromText(value);
  const smart = (code && code[2]) || /\bWI-?FI\b/.test(value) ? 'WIFI' : null;

  if (!hardwareFunction && !series) return null;

  return {
    manufacturer: 'SCHLAGE',
    key: `HARDWARE|SCHLAGE|${hardwareFunction || series}`,
    series,
    fn: hardwareFunction,
    design,
    rose: null,
    finish,
    smart,
    hand: null,
    label: compactParts2(['SCHLAGE', series, design, hardwareFunction, finish]),
  };
}

function splitKwiksetRun(run) {
  const tokens = [];
  let rest = run;

  while (rest) {
    const token = KWIKSET_CODE_TOKENS
      .filter((candidate) => rest.startsWith(candidate))
      .sort((a, b) => b.length - a.length)[0];

    if (!token) {
      tokens.push(rest);
      break;
    }

    tokens.push(token);
    rest = rest.slice(token.length);
  }

  return tokens;
}

function parseKwiksetCode(code) {
  const value = cleanText(code)
    .replace(/ZW\s*-?\s*700\s*(?:LR)?/g, ' ZWAVE ')
    .replace(/[(),]/g, ' ')
    .trim();
  const match = value.match(/^(\d{3})\s*-?\s*([A-Z]*)(.*)$/);

  if (!match) return null;

  const tokens = splitKwiksetRun(match[2]);
  let finishCode = null;

  for (const raw of match[3].split(/[\s.\-/]+/).filter(Boolean)) {
    const finishMatch = raw.match(/^(514|15|26D?|11P)S?$/);

    if (finishMatch && !finishCode) {
      finishCode = finishMatch[1];
      continue;
    }

    if (/^[A-Z]+$/.test(raw)) tokens.push(...splitKwiksetRun(raw));
    else tokens.push(raw);
  }

  const hasDesign = tokens.some((token) => KWIKSET_DESIGNS[token] || KWIKSET_ROSES[token]);

  if (!finishCode && !hasDesign) return null;

  return { model: match[1], tokens, finishCode };
}

function parseKwiksetHardware(description, codeText) {
  const value = cleanText([codeText, description].filter(hasValue).join(' '));
  const brand = /\bKWIKSET\b|\bKWK\b|\bKWIK\b|\bKIWK\b|\bJUNO\b|\bLADERA\b|\bHALIFAX\b|\bCHELSEA\b|\bAMADOR\b|\bDOWNTOWN\b|\bSMARTKEY\b/.test(value);

  if (!brand) return null;

  const descriptionText = cleanText(description);
  const candidates = [];

  if (hasValue(codeText)) candidates.push(codeText);

  for (const match of descriptionText.matchAll(/\(([^)]*)\)/g)) candidates.push(match[1]);
  for (const match of descriptionText.matchAll(/\b\d{3}[A-Z]{0,6}(?:[\s.-][A-Z0-9]{1,8}){1,6}/g)) candidates.push(match[0]);

  const parsed = candidates.map(parseKwiksetCode).find(Boolean);

  if (!parsed) return null;

  const design = parsed.tokens.map((token) => KWIKSET_DESIGNS[token]).find(Boolean) || null;
  const rose = parsed.tokens.map((token) => KWIKSET_ROSES[token]).find(Boolean) || null;
  const finish = parsed.finishCode
    ? HARDWARE_FINISH_CODES.KWIKSET[parsed.finishCode] || `KWIKSET_${parsed.finishCode}`
    : hardwareFinishFromText(value);
  const hand = parsed.tokens.includes('RH') ? 'R' : parsed.tokens.includes('LH') ? 'L' : null;
  const smart = parsed.tokens.includes('ZWAVE') ? 'ZWAVE' : null;

  return {
    manufacturer: 'KWIKSET',
    key: `HARDWARE|KWIKSET|${parsed.model}`,
    series: parsed.model,
    fn: null,
    design,
    rose,
    finish,
    smart,
    hand,
    label: compactParts2(['KWIKSET', parsed.model, design, rose, smart, finish, hand ? `HAND_${hand}` : null]),
  };
}

function parseHardware(description, codeText) {
  const value = cleanText([codeText, description].filter(hasValue).join(' '));
  const kwiksetFirst = /\bKWIKSET\b|\bKWK\b|\bKWIK\b|\bKIWK\b|\bJUNO\b|\bLADERA\b|\bHALIFAX\b/.test(value);

  if (kwiksetFirst) {
    return parseKwiksetHardware(description, codeText) || parseSchlageHardware(value);
  }

  return parseSchlageHardware(value) || parseKwiksetHardware(description, codeText);
}

function extractPrimarySize(description) {
  const value = cleanText(description)
    .replace(/(\d)\s*'\s*/g, '$1-')
    .replace(/"/g, '');

  let match = value.match(
    /\b([1-9])\s*[/-]\s*(\d{1,2}(?:-\d+\/\d+)?)\s*X\s*([1-9])\s*[/-]\s*(\d{1,2}(?:-\d+\/\d+)?(?:\s+\d+\/\d+)?)(?![0-9/])/
  );

  if (!match) {
    match = value.match(
      /\b([1-9])\s*[/-]\s*(\d{1,2}(?:-\d+\/\d+)?)\s+([1-9])\s*[/-]\s*(\d{1,2}(?:-\d+\/\d+)?(?:\s+\d+\/\d+)?)(?![0-9/])/
    );
  }

  if (!match) {
    // Width in feet-inches and height in inches, e.g. 3-0 X 80" (section 3: 80" = 6/8, 96" = 8/0).
    const inchHeight = value.match(/\b([1-9])\s*[/-]\s*(\d{1,2})\s*X\s*(\d{2,3}(?:\s*-\s*\d+\/\d+)?)(?![0-9/])/);
    const heightInches = inchHeight ? parseInchesPart(inchHeight[3].replace(/\s+/g, '')) : null;

    if (inchHeight && heightInches >= 60 && heightInches <= 120) {
      match = [inchHeight[0], inchHeight[1], inchHeight[2], '0', String(heightInches)];
    }
  }

  if (!match) {
    return {
      width: null,
      widthCanonical: null,
      widthInches: null,
      height: null,
      heightCanonical: null,
      heightInches: null,
    };
  }

  const widthFeet = Number(match[1]);
  const widthInchesPart = parseInchesPart(match[2]);
  const heightFeet = Number(match[3]);
  const heightInchesPart = parseInchesPart(match[4]);
  const widthInches = widthFeet * 12 + widthInchesPart;
  const heightInches = heightFeet * 12 + heightInchesPart;

  return {
    width: formatDimensionFromInches(widthInches),
    widthCanonical: formatCanonicalDimension(widthInches),
    widthInches,
    height: normalizeNominalHeight(heightInches),
    heightCanonical: normalizeNominalHeight(heightInches)?.replace(/^(\d+)-(\d+)/, '$1/$2') ?? null,
    heightInches,
  };
}

// Compact door sizes such as 2868, 3068 or 268013/8 (requirements part 2, section 3).
function extractCompactDoorSize(description) {
  const value = cleanText(description);
  const match = value.match(/(?:^|[^A-Z0-9])([1-3])([0-9])([6-8])([0-9])(?=1[0-9]\/[0-9]|[^0-9]|$)/);

  if (!match) return null;

  const widthInches = Number(match[1]) * 12 + Number(match[2]);
  const heightInches = Number(match[3]) * 12 + Number(match[4]);

  return {
    width: formatDimensionFromInches(widthInches),
    widthCanonical: formatCanonicalDimension(widthInches),
    widthInches,
    height: normalizeNominalHeight(heightInches),
    heightCanonical: normalizeNominalHeight(heightInches)?.replace(/^(\d+)-(\d+)/, '$1/$2') ?? null,
    heightInches,
  };
}

function stockTrackSize(feet, inches = 0) {
  const totalInches = Number(feet) * 12 + Number(inches || 0);

  if (!Number.isFinite(totalInches) || totalInches <= 0) return null;

  // Bypass tracks are stocked in whole feet: round up any additional inches.
  return `${Math.ceil(totalInches / 12 - 1e-9)}-0`;
}

function extractTrackInstallLength(description) {
  const value = cleanText(description)
    .replace(/(\d)\s*'\s*/g, '$1-')
    .replace(/"/g, '');
  const match = value.match(
    /\b([2-9])\s*[-/]\s*(\d{1,2})\s+(?:ALUMINUM\s+)?(?:(?:BYPASS|BIPASS|BI-PASS)\s+)?TRACK\b/
  );

  if (match && Number(match[2]) < 12) {
    return { feet: Number(match[1]), inches: Number(match[2]) };
  }

  return null;
}

function extractTrackSize(description) {
  const rawValue = cleanText(description);
  const value = rawValue
    .replace(/(\d)\s*'\s*/g, '$1-')
    .replace(/"/g, '');
  const install = extractTrackInstallLength(description);

  if (install) return stockTrackSize(install.feet, install.inches);

  let match = rawValue.match(/\b([2-9])\s*'\s+(?:ALUMINUM\s+)?(?:BYPASS|BIPASS|BI-PASS)\s+TRACK\b/);
  if (match) return `${match[1]}-0`;

  match = value.match(/\b([2-9])-(?:ALUMINUM\s+)?(?:BYPASS|BIPASS|BI-PASS)\s+TRACK\b/);
  if (match) return `${match[1]}-0`;

  match = value.match(/\b([2-9])\s*-?\s*(?:FOOT|FT)\s+(?:ALUMINUM\s+)?(?:(?:BYPASS|BIPASS|BI-PASS)\s+)?TRACK\b/);
  if (match) return `${match[1]}-0`;

  match = rawValue.match(/\b63050-0([2-9])\b/);
  if (match) return `${match[1]}-0`;

  match = rawValue.match(/\b4530\s+([2-9])\s*'/);
  if (match) return `${match[1]}-0`;

  return null;
}

function extractJambDepth(description) {
  const value = cleanText(description).replace(/"/g, '');

  if (/\b4\s*-\s*9\/16\b/.test(value)) return '4-9/16';
  if (/\b5\s*-\s*1\/4\b/.test(value)) return '5-1/4';
  if (/\b5\s+(?:FB\s+)?(?:MDF\s+)?(?:PRIMED\s+|PREFIT\s+)?JAMB\b/.test(value)) return '5';

  const generic = value.match(/\b([4-7])\s*-\s*(\d+\/\d+)\s+(?:FB\s+)?(?:MDF\s+)?(?:PRIMED\s+)?(?:PREFIT\s+)?(?:JAMB|JMB)\b/);
  if (generic) return `${generic[1]}-${generic[2]}`;

  return null;
}

function extractThickness(description) {
  const value = cleanText(description).replace(/"/g, '');

  if (/\b1(?:\s*-\s*|\s+)3\/8\b/.test(value)) return '1-3/8';
  if (/\b1(?:\s*-\s*|\s+)3\/4\b/.test(value)) return '1-3/4';
  // Compact vendor codes such as 268013/8 (size 2680, thickness 1-3/8).
  if (/(?:^|[^A-Z0-9])[1-3][0-9][6-8][0-9]13\/8\b/.test(value)) return '1-3/8';
  if (/(?:^|[^A-Z0-9])[1-3][0-9][6-8][0-9]13\/4\b/.test(value)) return '1-3/4';

  return null;
}

function extractCore(description) {
  const value = cleanText(description);

  // HCHB / SCHB = hollow / solid core hardboard.
  if (/\bHC(?:HB)?\b/.test(value)) return 'HC';
  if (/\bSC(?:HB)?\b/.test(value)) return 'SC';
  if (/\bFIBERGLASS\b|\bFIBER\s*GLASS\b|\bFG\b/.test(value)) return 'FIBERGLASS';

  return null;
}

function extractMaterial(description) {
  const value = cleanText(description);

  if (/\bMDF\b/.test(value)) return 'MDF';
  if (/\bFIBERGLASS\b|\bFIBER\s*GLASS\b|\bFG\b/.test(value)) return 'FIBERGLASS';
  if (/\bWOOD\b/.test(value)) return 'WOOD';
  if (/\bSTEEL\b|\bMETAL\b/.test(value)) return 'METAL';

  return null;
}

function extractStyle(description) {
  const value = cleanText(description);
  const style = [];

  if (/\b(?:2PNL|2-PANEL|2 PANEL)\b/.test(value)) style.push('2PANEL');
  if (/\bLOUVER(?:ED)?\b|\bLVR\b/.test(value)) style.push('LOUVER');
  if (/\b(?:SQTP|SQ\s*TOP|SQ)\b/.test(value)) style.push('SQ');

  return style.length ? style.join('-') : null;
}

function extractCasing(description) {
  const casing = [];
  const profile = extractCasingProfile(description);
  const size = extractCasingSize(description);
  const style = extractCasingStyle(description);

  if (profile) casing.push(profile);
  if (size) casing.push(size);
  if (style) casing.push(style);

  return casing.length ? casing.join('-') : null;
}

function extractFireRating(description) {
  const value = cleanText(description);

  if (/\b20\s*\/?\s*MIN\b|\b20MIN\b/.test(value)) return '20MIN_FIRE_LABEL';

  return null;
}

function extractPrep(description) {
  const value = cleanText(description);
  const prep = [];

  if (/(^|[^A-Z0-9])D\/B([^A-Z0-9]|$)|\bDB\b|\bDBL\s+BORE\b|\bDOUBLE\s+BORE\b/.test(value)) {
    prep.push('DOUBLE_BORE');
  }

  if (/(^|[^A-Z0-9])S\/B([^A-Z0-9]|$)|\bSB\b|\bSINGLE\s+BORE\b/.test(value)) {
    prep.push('SINGLE_BORE');
  }

  if (/\b(?:BYPASS|BIPASS|BI-PASS)\s+DOOR\s+PREP\b/.test(value)) {
    prep.push('BIPASS_PREP');
  }

  if (/\bTOP\s+HANG\b|\bNO\s+HINGE\s+PREP\b|\bSQ\s+EDGE\s+DOOR\b/.test(value)) {
    prep.push('NO_HINGE_PREP');
  }

  return prep.length ? prep.join('+') : null;
}

function prepForIdentity(category, prep) {
  if (category === 'ENTRY_UNIT') {
    return prep || 'UNKNOWN';
  }

  if (category === 'INTERIOR_DOOR') {
    if (String(prep || '').includes('DOUBLE_BORE')) return 'DOUBLE_BORE';
    if (String(prep || '').includes('NO_HINGE_PREP')) return 'NO_HINGE_PREP';

    return 'STANDARD_PREP';
  }

  return prep || 'NO_PREP';
}

function extractHingeCount(description) {
  const value = cleanText(description);
  const match = value.match(/\b(\d+)\s+(?:US3-4\s+)?HINGES?\b/);

  return match ? Number(match[1]) : null;
}

function extractSpecialPrep(description) {
  const value = cleanText(description);
  const special = [];

  if (/\bTIMELY\s+HINGE\s+PREP\b|\bTIMELY\b/.test(value)) special.push('TIMELY_PREP');
  if (/\b5\s*-\s*1\/2\s*(?:\"|INCH|INCHES)?\s*O\.?C\.?\b/.test(value)) special.push('5-1/2_OC');
  if (/\bSI\b/.test(value)) special.push('SI');
  if (/\b(?:10\s*(?:\"|INCH|INCHES)?\s+BOTTOM\s+RAIL|COMMERCIAL\s+10\s*(?:\"|INCH|INCHES)?\s+BOTTOM\s+RAIL|ADA\s+BOTTOM\s+RAIL)\b/.test(value)) {
    special.push('10IN_BOTTOM_RAIL');
  }
  if (/\bPIN\s+NAIL\s+STOP\b/.test(value)) special.push('PIN_NAIL_STOP');

  return special;
}

function extractCasingProfile(description) {
  const value = cleanText(description);

  if (/\b711\b/.test(value)) return '711';

  const profileMatch = value.match(/\b(10[78]|120)(?:MUL|CSG)?\b/) || value.match(/(10[78]|120)(?:MUL|CSG)\b/);
  if (profileMatch) return profileMatch[1];

  return null;
}

function extractCasingSize(description) {
  const value = cleanText(description).replace(/"/g, '');

  if (/\b1\s*-\s*5\/8\b/.test(value)) return '1-5/8';
  if (/\b2\s*-\s*1\/4\b/.test(value)) return '2-1/4';
  if (/\b2\s*-\s*1\/2\b/.test(value)) return '2-1/2';

  return null;
}

function extractCasingStyle(description) {
  const value = cleanText(description);

  if (/\b2RE\b/.test(value)) return '2RE';

  return null;
}

function extractHand(description) {
  const value = cleanText(description);
  const explicit = value.match(/\bHAND\s*:\s*([LR])\b/);

  if (explicit) return explicit[1];
  if (/\bLH(?:NB)?\b|\bLEFT\s+HAND\b/.test(value)) return 'L';
  if (/\bRH(?:NB)?\b|\bRIGHT\s+HAND\b/.test(value)) return 'R';

  return null;
}

function isLouverDescription(description) {
  const value = cleanText(description);

  return /\bLOUVER(?:ED)?\b|\bLVR\b|\bLVR\s*\/\s*LVR\b/.test(value);
}

function isThermaTruEntryDescription(description) {
  const value = cleanText(description);

  return (
    /\bTHERMA[\s-]*TRU\b/.test(value) ||
    /\bSMOOTH[\s-]*STAR\b/.test(value) ||
    /\bS8000[\s-]*LE\b/.test(value) ||
    /\b(?:S84800|TS100|S2000)\b|\bTRAD\s+ST\b/.test(value)
  );
}

// Manufacturer models and Valtrim model names that identify a door on either document.
const EXPLICIT_DOOR_MODELS = [
  [/\bS8000\s*-?\s*LE\b/, 'S8000LE'],
  [/\bS2000\s*-?\s*LE\b/, 'S2000LE'],
  [/\bS84800\b/, 'S84800'],
  [/\bTS\s*100\b/, 'TS100'],
  [/\bS100\b/, 'S100'],
  [/\bCCR\b/, 'CCR'],
  [/\b2[\s-]*SIDED\s+MIRROR\b/, '2_SIDED_MIRROR'],
  [/\bCARRARA\b/, 'CARRARA'],
  [/\bCAIMAN\b/, 'CAIMAN'],
];

function doorModelAliasRules() {
  return [...NORMALIZATION_RULES.values()].filter((rule) => rule.kind === 'DOOR_MODEL_ALIAS');
}

// Returns { model, inferred, rule, pendingAlias }. Vendor aliases only apply to the vendor
// document; QuickBooks already uses Valtrim model names.
function extractDoorModelInfo(description, side, vendorKey) {
  const value = cleanText(description);
  const s1Model = value.match(/\bS1([LR])CL\s*-?\s*FFLE\b/);

  if (s1Model) return { model: `S1${s1Model[1]}CL-FFLE` };

  for (const [pattern, model] of EXPLICIT_DOOR_MODELS) {
    if (pattern.test(value)) return { model };
  }

  if (isLouverDescription(value) && /(?:#\s*|\b)730\b/.test(value)) return { model: '730' };

  if (side === 'pdf') {
    for (const rule of doorModelAliasRules()) {
      if (!ruleAppliesToVendor(rule, vendorKey)) continue;
      if (!rule.original.some((phrase) => phrasePattern(phrase)?.test(value))) continue;

      if (rule.approval_status === 'APPROVED') {
        return { model: rule.normalized, inferred: Boolean(rule.inferred), rule: rule.rule_id };
      }

      // A pending alias never matches; the vendor model is kept as stated.
      return {
        model: rule.raw_model || null,
        pendingAlias: { rule_id: rule.rule_id, normalized: rule.normalized, original: rule.raw_model || rule.original[0] },
      };
    }
  }

  return { model: null };
}

function extractDoorModel(description, side = 'qb', vendorKey = VENDOR.key) {
  return extractDoorModelInfo(description, side, vendorKey).model;
}

function hasMetalHanding(description) {
  const value = cleanText(description);

  return (
    /\b(?:METAL|STEEL)\s+HAND(?:ING|LING|ED)?\b/.test(value) ||
    /\b(?:RH|LH|RHNB|LHNB)\s+(?:METAL|STEEL)\b/.test(value) ||
    /\b(?:RIGHT|LEFT)\s+HAND\s+(?:METAL|STEEL)\b/.test(value) ||
    /\bMETAL\s+ACTIVE\b/.test(value)
  );
}

function usesReverseEntryHand(description) {
  const value = cleanText(description);

  return (
    hasMetalHanding(value) ||
    /\bTIMELY\b/.test(value) ||
    isThermaTruEntryDescription(value)
  );
}

function normalizePdfHand(description, productType) {
  const hand = extractHand(description);

  if (!hand) return null;

  // Explicit metal handing is converted to Valtrim wood handing exactly once, for every
  // product type. Entry units also keep the existing Timely/Therma-Tru reverse-hand rule.
  if (
    hasMetalHanding(description) ||
    (productType === 'ENTRY_UNIT' && usesReverseEntryHand(description))
  ) {
    return hand === 'R' ? 'L' : 'R';
  }

  return hand;
}

function detectCategory(description) {
  const value = cleanText(description);
  const hasBypass = /\b(?:BYPASS|BIPASS|BI-PASS|BP)\b/.test(value);
  const hasTrack = /\bTRACK\b/.test(value);
  const hasHardware = /\b(?:HARDWARE|HDWR|WHEEL|WHEELS|BLOCK|GUIDE|BAG|ROLLER|FINGER\s+PULL|NO\s+FINGER\s+PULL)\b/.test(value);

  if (/\b(?:TRANS|TRANSPORT|TRANSPORTATION|FREIGHT|SHIPPING|HINGE\s+PINS?)\b/.test(value)) return 'TRANSPORT';
  if (/\b39074G\b|\b12-079-000\b/.test(value)) return 'BYPASS_HARDWARE';
  if (/\b63050-0[2-9]\b/.test(value) && !hasHardware) return 'BYPASS_TRACK';
  if (hasBypass && hasTrack && !hasHardware) return 'BYPASS_TRACK';
  // QuickBooks: "4/0 TRACK ONLY" and "BAG OF WHEELS & BLOCK" are the bypass components (section 17).
  if (/\bTRACK\s+ONLY\b/.test(value) && !hasHardware) return 'BYPASS_TRACK';
  if (!hasTrack && /\bBAG\s+OF\s+WHEELS\b|\bWHEELS?\s*(?:&|AND)\s*BLOCK\b/.test(value)) return 'BYPASS_HARDWARE';
  if (hasTrack && hasHardware) return 'BYPASS_BUNDLE';
  if (hasBypass && hasHardware) return 'BYPASS_HARDWARE';
  if (/\bCASED\s+OPENING\b|\bC\/O\b|\bC\s*O\s+JAMB\b/.test(value)) return 'CASED_OPENING';
  if (/\bPREFIT\s+JAMB\b|\bJAMB\s+SET\b|\bFB\s+PREFIT\s+JAMB\b|\bMDF\s+CASING\b/.test(value)) return 'PREFIT_JAMB';
  if (
    isLouverDescription(value) &&
    /\bDOOR\b|\bSLAB\b|\bMDF\b|\bPRIMED\b|(?:#\s*|\b)730\b|\b2[\s-]*PANEL\b|\bB2\b|\bFULL\s+LOUVER(?:ED)?\b|\bLVR\s*\/\s*LVR\b|\bLOUVER\s*\/\s*LOUVER\b/.test(value)
  ) return 'INTERIOR_DOOR';
  if (
    /\bENTRY\s+UNIT\b|\b20\s*\/?\s*MIN\b|\b20MIN\b/.test(value) ||
    isThermaTruEntryDescription(value) ||
    (
      /\b1\s*-\s*3\/4\b/.test(value) &&
      /\b(?:SC|FIBERGLASS|FIBER\s*GLASS|PLASTPRO|LOW\s*-?\s*E|1\s*-?\s*LITE|1LT)\b/.test(value)
    )
  ) return 'ENTRY_UNIT';
  if (/\bINTERIOR(?:\s+WOOD)?\s+DOOR\b|\bDOOR\s+ENTRY\b|\bCARRARA\b|\bMIRROR\b|\bHC\b|\b2PNL\b|\b2[\s-]PANEL\b|\bINTPREFIT\b|\b1[\s-]*LITE\b|\bONE[\s-]*LITE\b|\b1LT\b|\b(?:HC|SC)\s+(?:HARDBOARD|HDBD)\b|\bHARDBOARD\s+(?:SLAB|FLUSH)\b/.test(value)) return 'INTERIOR_DOOR';

  return 'OTHER';
}

function fallbackSignature(description) {
  return cleanText(description)
    .replace(/\|\s*QTY\s*:\s*\d+(?:\.\d+)?/g, '')
    .replace(/\bQTY\s*:\s*\d+(?:\.\d+)?/g, '')
    .replace(/\bVENDOR\s+PROD\s*:\s*\S+/g, '')
    .replace(/[^A-Z0-9]+/g, ' ')
    .split(' ')
    .filter((token) => token.length >= 2 && !/^\d+$/.test(token))
    .slice(0, 12)
    .join('-');
}

function compactParts(parts) {
  return parts.filter(hasValue).join(' ');
}

function dimensionText(size, key) {
  return size?.[`${key}Canonical`] || size?.[key] || null;
}

function buildItemDescription(fields) {
  const base = [
    fields.category,
    fields.size?.widthCanonical || fields.size?.width,
    fields.size?.heightCanonical || fields.size?.height,
  ];

  if (fields.category === 'ENTRY_UNIT' || fields.category === 'INTERIOR_DOOR') {
    base.push(
      fields.thickness,
      fields.core,
      fields.isLouver ? 'LOUVER' : fields.style,
      fields.doorModel,
      fields.prep,
      fields.fireRating,
      !fields.isLouver && fields.hand ? `HAND_${fields.hand}` : null
    );
  } else if (fields.category === 'PREFIT_JAMB') {
    base.push(
      fields.jambDepth,
      fields.material,
      fields.casing,
      fields.hand ? `HAND_${fields.hand}` : null
    );
  } else if (fields.category === 'CASED_OPENING') {
    base.push(
      fields.jambDepth,
      fields.material,
      fields.casing,
      'CASED_OPENING'
    );
  } else if (fields.category === 'BYPASS_TRACK') {
    base.splice(1, 2, fields.trackSize);
  } else if (fields.category === 'BYPASS_BUNDLE') {
    base.splice(1, 2, fields.trackSize, 'TRACK_HARDWARE_BUNDLE');
  } else if (fields.category === 'BYPASS_HARDWARE') {
    base.splice(1, 2, 'TRACK_HARDWARE');
  }

  if (fields.hingeCount) base.push(`${fields.hingeCount}_HINGES`);
  if (Array.isArray(fields.specialPrep)) base.push(...fields.specialPrep);

  return compactParts(base);
}

function normalizeProduct(line, side) {
  const description = side === 'pdf'
    ? line.description ?? line.pdf_description
    : line.qb_description ?? line.description;
  const codeText = side === 'pdf'
    ? line.item_id ?? line.pdf_item_id
    : line.qb_sku ?? line.sku;
  const vendorKey = VENDOR.key;
  const appliedRules = [];
  const detectedCategory = detectCategory(description);
  const hardware = detectedCategory === 'OTHER' ? parseHardware(description, codeText) : null;
  const category = hardware ? 'HARDWARE' : detectedCategory;
  let size = extractPrimarySize(description);

  if (!size.width && DOOR_CATEGORIES.has(category)) {
    size = extractCompactDoorSize(description) || size;
  }

  const carpetCutInches = extractCarpetCutInches(description);

  if (carpetCutInches) {
    // The vendor states the nominal size first and the manufactured height as a carpet cut.
    size.nominalHeight = size.height;
    size.height = normalizeNominalHeight(carpetCutInches);
    size.heightCanonical = size.height?.replace(/^(\d+)-(\d+)/, '$1/$2') ?? null;
  }

  const actualHeight = carpetCutInches || (
    Number.isFinite(size.heightInches) && !isStandardNominalHeight(size.heightInches)
      ? size.heightInches
      : null
  );
  const isLouver = isLouverDescription(description);
  const isDoorCategory = DOOR_CATEGORIES.has(category);
  const modelInfo = isDoorCategory || isLouver
    ? extractDoorModelInfo(description, side, vendorKey)
    : { model: null };
  const doorModel = modelInfo.model;

  if (modelInfo.rule) appliedRules.push(modelInfo.rule);

  let hand = (
    side === 'pdf'
      ? normalizePdfHand(description, category)
      : extractHand(description)
  ) || hardware?.hand || null;

  if (side === 'pdf' && hasMetalHanding(description) && hand) appliedRules.push('METAL-HANDING-001');

  // OREPac reversible doors: handing is not validated and LH/RH quantities combine (section 10).
  let handingNote = null;
  let bypassHand = null;

  if (
    isDoorCategory &&
    ruleEnabled('OREPAC-REVERSIBLE-001', vendorKey) &&
    !orepacRequiresHanding(description)
  ) {
    if (hand) handingNote = `hand ${hand} not validated (OREPac reversible door)`;
    hand = null;
    appliedRules.push('OREPAC-REVERSIBLE-001');
  }

  // TM Cobb / Haley bypass doors: vendor LH and RH lines combine into one QuickBooks quantity (section 6).
  const bypassSplit = (
    category === 'INTERIOR_DOOR' &&
    isBypassDoorText(description) &&
    ruleEnabled('TMCOBB-HALEY-BYPASS-HANDING-001', vendorKey)
  );

  if (bypassSplit) {
    bypassHand = hand;
    hand = null;
    appliedRules.push('TMCOBB-HALEY-BYPASS-HANDING-001');
  }
  const trackSize = extractTrackSize(description);
  const trackInstall = extractTrackInstallLength(description);
  const trackInstallLength = trackInstall ? `${trackInstall.feet}-${trackInstall.inches}` : null;
  const jambDepth = extractJambDepth(description);
  const thickness = extractThickness(description) || (
    category === 'ENTRY_UNIT' && isThermaTruEntryDescription(description)
      ? '1-3/4'
      : null
  );
  const core = extractCore(description);
  const material = extractMaterial(description);
  // A book door's "SQ EDGE, DBL BOTTOM" is door preparation, not a square-top panel style.
  const style = extractStyle(stripBookPhrases(description));
  const casing = extractCasing(description);
  const casingProfile = extractCasingProfile(description);
  const casingSize = extractCasingSize(description);
  const casingStyle = extractCasingStyle(description);
  const fireRating = extractFireRating(description);
  const prep = extractPrep(description);
  const identityPrep = prepForIdentity(category, prep);
  const hingeCount = extractHingeCount(description);
  const specialPrep = extractSpecialPrep(description);

  let productKey;
  let productLabel;
  const normalizedFields = {
    category,
    isLouver,
    doorModel,
    size,
    hand,
    trackSize,
    jambDepth,
    thickness,
    core,
    material,
    style,
    casing,
    casingProfile,
    casingSize,
    casingStyle,
    fireRating,
    prep,
    identityPrep,
    hingeCount,
    specialPrep,
  };
  const itemDescription = buildItemDescription(normalizedFields);

  if (category === 'BYPASS_TRACK') {
    productKey = `BYPASS_TRACK|size=${trackSize || 'UNKNOWN'}`;
    productLabel = itemDescription || `${trackSize || 'Unknown'} bypass track`;
  } else if (category === 'BYPASS_HARDWARE') {
    productKey = `BYPASS_HARDWARE|kit=TRACK_HARDWARE`;
    productLabel = itemDescription || 'Bypass hardware kit';
  } else if (category === 'BYPASS_BUNDLE') {
    productKey = `BYPASS_BUNDLE|size=${trackSize || 'UNKNOWN'}`;
    productLabel = itemDescription || `${trackSize || 'Unknown'} track + hardware bundle`;
  } else if (category === 'PREFIT_JAMB') {
    productKey = [
      'PREFIT_JAMB',
      `w=${size.width || 'UNKNOWN'}`,
      `h=${size.height || 'UNKNOWN'}`,
      `depth=${jambDepth || 'UNKNOWN'}`,
      `casing=${casing || 'UNKNOWN'}`,
      `hand=${hand || 'NO_HAND'}`,
    ].join('|');
    productLabel = itemDescription || `${size.width || '?'} x ${size.height || '?'} ${jambDepth || '?'} ${casing || ''} jamb ${hand || ''}`.trim();
  } else if (category === 'CASED_OPENING') {
    productKey = [
      'CASED_OPENING',
      `w=${size.width || 'UNKNOWN'}`,
      `h=${size.height || 'UNKNOWN'}`,
      `depth=${jambDepth || 'UNKNOWN'}`,
      `casing=${casing || 'UNKNOWN'}`,
    ].join('|');
    productLabel = itemDescription || `${size.width || '?'} x ${size.height || '?'} ${jambDepth || '?'} ${casing || ''} cased opening`.trim();
  } else if (category === 'INTERIOR_DOOR' && isLouver) {
    productKey = [
      'INTERIOR_DOOR_LOUVER',
      `w=${size.width || 'UNKNOWN'}`,
      `h=${size.height || 'UNKNOWN'}`,
      `thick=${thickness || 'UNKNOWN'}`,
      `model=${doorModel || 'LOUVER'}`,
    ].join('|');
    productLabel = itemDescription || `${size.width || '?'} x ${size.height || '?'} ${thickness || ''} louver door`.trim();
  } else if (category === 'ENTRY_UNIT' || category === 'INTERIOR_DOOR') {
    productKey = [
      category,
      `w=${size.width || 'UNKNOWN'}`,
      `h=${size.height || 'UNKNOWN'}`,
      `thick=${thickness || 'UNKNOWN'}`,
      `core=${core || 'UNKNOWN'}`,
      `style=${style || 'UNKNOWN'}`,
      `prep=${identityPrep || 'UNKNOWN'}`,
      `fire=${fireRating || 'NO_FIRE'}`,
      `hand=${hand || 'NO_HAND'}`,
    ].join('|');
    productLabel = itemDescription || `${size.width || '?'} x ${size.height || '?'} ${thickness || ''} ${core || ''} ${style || ''} door ${hand || ''}`.trim();
  } else if (category === 'HARDWARE') {
    productKey = hardware.key;
    productLabel = hardware.label;
  } else if (category === 'TRANSPORT') {
    const signature = fallbackSignature(description);
    productKey = `TRANSPORT|${signature || 'UNKNOWN'}`;
    productLabel = itemDescription || signature || 'Transport/accessory line';
  } else {
    const signature = fallbackSignature(description);
    const handKey = hand ? `hand=${hand}` : 'hand=NO_HAND';
    productKey = [
      'OTHER',
      `w=${size.width || 'UNKNOWN'}`,
      `h=${size.height || 'UNKNOWN'}`,
      `thick=${thickness || 'UNKNOWN'}`,
      `material=${material || 'UNKNOWN'}`,
      `style=${style || 'UNKNOWN'}`,
      `prep=${identityPrep || 'NO_PREP'}`,
      `signature=${signature || 'UNKNOWN'}`,
      handKey,
    ].join('|');
    productLabel = compactParts([
      signature || itemDescription || 'Unclassified product',
      hand ? `HAND_${hand}` : null,
    ]);
  }

  const rawHand = extractHand(description);
  const isOpening = OPENING_CATEGORIES.has(category);
  const isDoor = DOOR_CATEGORIES.has(category);
  const comparisonWidth = isOpening && Number.isFinite(size.widthInches) ? size.widthInches : null;
  const comparisonHeight = isOpening ? actualHeight : null;
  const handConverted = Boolean(hand && rawHand && hand !== rawHand);
  const isJamb = category === 'PREFIT_JAMB' || category === 'CASED_OPENING';
  const slatDirection = isDoor && isLouver ? extractSlatDirection(description) : null;
  const swingInfo = isDoor ? extractSwing(description, side, { isLouver, slatDirection, vendorKey }) : null;
  const edgePrepInfo = isDoor ? extractEdgePrep(description, side, vendorKey) : null;
  let borePrep = isDoor ? extractBorePrep(description) : null;

  let boreDisplay = null;

  // Woodgrain bypass doors: the vendor's BIPASS PREP / BORE THRU is the bypass bore preparation
  // that Valtrim writes as S/B (section 13). Other bore-through operations are not a single bore.
  if (
    side === 'pdf' &&
    category === 'INTERIOR_DOOR' &&
    ruleEnabled('WOODGRAIN-BYPASS-BORE-THRU-001', vendorKey) &&
    isBypassDoorText(description) &&
    isBoreThruText(description) &&
    !borePrep
  ) {
    borePrep = 'SINGLE_BORE';
    boreDisplay = 'SINGLE_BORE (vendor BIPASS PREP / BORE THRU)';
    appliedRules.push('WOODGRAIN-BYPASS-BORE-THRU-001');
  }

  if (swingInfo?.rule) appliedRules.push(swingInfo.rule);
  if (edgePrepInfo?.rule) appliedRules.push(edgePrepInfo.rule);

  const comparison = {
    category,
    hand,
    raw_hand: rawHand,
    hand_converted: handConverted,
    width: comparisonWidth,
    actual_height: comparisonHeight,
    height_source: comparisonHeight ? (carpetCutInches ? 'CARPET_CUT' : 'DOOR_SIZE') : null,
    thickness: isDoor ? thickness : null,
    core: isDoor && (core === 'HC' || core === 'SC') ? core : null,
    material: isDoor ? extractComparisonMaterial(description) : null,
    bore_prep: borePrep,
    slat_direction: slatDirection,
    swing: swingInfo?.value ?? null,
    edge_prep: edgePrepInfo?.value ?? null,
    panel_count: isDoor ? extractPanelCount(description) : null,
    door_model: doorModel,
    door_model_inferred: modelInfo.inferred || undefined,
    pending_model_alias: modelInfo.pendingAlias || undefined,
    jamb_depth: isJamb && jambDepth ? parseInchesPart(jambDepth) : null,
    casing_profile: isJamb ? casingProfile : null,
    casing_size: isJamb ? casingSize : null,
    hardware_series: hardware?.series ?? null,
    hardware_function: hardware?.fn ?? null,
    hardware_design: hardware?.design ?? null,
    hardware_rose: hardware?.rose ?? null,
    hardware_finish: hardware?.finish ?? null,
    smart_tech: hardware?.smart ?? null,
    display: {
      hand: handConverted ? `${hand} (vendor metal hand ${rawHand} converted to wood hand ${hand})` : hand,
      bore_prep: boreDisplay || borePrep,
      jamb_depth: isJamb && jambDepth ? `${jambDepth}"` : null,
      handing_note: handingNote || (bypassSplit && bypassHand ? `bypass door ${bypassHand} (combined with the opposite hand)` : null),
      swing: swingInfo?.value === 'CONTRADICTORY'
        ? 'contradictory swing / slat orientation'
        : swingInfo?.value ?? null,
      width: comparisonWidth ? formatFeetInches(comparisonWidth) : null,
      actual_height: comparisonHeight ? formatFeetInches(comparisonHeight) : null,
    },
  };

  return {
    category,
    productType: category,
    comparison,
    hardware,
    trackInstallLength,
    isLouver,
    doorModel,
    productKey,
    productLabel,
    itemDescription: productLabel,
    normalizedDescription: productLabel,
    rawHand: extractHand(description),
    comparisonHand: hand,
    bypassSplit,
    bypassHand,
    appliedRules: [...new Set(appliedRules)],
    size,
    trackSize,
    jambDepth,
    thickness,
    core,
    material,
    style,
    casing,
    casingProfile,
    casingSize,
    casingStyle,
    fireRating,
    prep,
    identityPrep,
    hingeCount,
    specialPrep,
  };
}

function normalizePdfLine(line) {
  const rawDescription = line.description ?? line.pdf_description ?? '';
  const description = cleanOcrDescription(rawDescription);
  const qty = toNumber(line.ordered ?? line.qty ?? line.pdf_qty);
  const explicitUnitPrice = parseOptionalNumber(line.unit_price ?? line.pdf_unit_price);
  const explicitAmount = parseOptionalNumber(line.extd_price ?? line.pdf_extd_price);
  const unitPrice = explicitUnitPrice ?? (
    explicitAmount !== null && qty > 0 ? explicitAmount / qty : null
  );
  const amount = explicitAmount !== null
    ? roundMoney(explicitAmount)
    : unitPrice !== null ? roundMoney(qty * unitPrice) : null;
  const priceMissing = explicitUnitPrice === null && explicitAmount === null;
  const normalized = normalizeProduct({ ...line, description }, 'pdf');

  return {
    side: 'pdf',
    line: line.line ?? line.pdf_line ?? null,
    item_id: line.item_id ?? line.pdf_item_id ?? null,
    description,
    source_description: rawDescription,
    item_description: normalized.itemDescription,
    qty,
    unitPrice,
    amount,
    priceMissing,
    remainingQty: qty,
    normalized,
  };
}

function normalizeQbLine(line) {
  const qty = toNumber(line.qb_qty ?? line.qty);
  const unitPrice = toNumber(line.qb_rate ?? line.rate);
  const amount = roundMoney(line.qb_amount ?? line.amount ?? qty * unitPrice);
  const normalized = normalizeProduct(line, 'qb');

  return {
    side: 'qb',
    line: line.qb_line_num ?? line.qb_line ?? line.line ?? null,
    sku: line.qb_sku ?? line.sku ?? null,
    description: line.qb_description ?? line.description ?? '',
    item_description: normalized.itemDescription,
    qty,
    unitPrice,
    amount,
    used: false,
    normalized,
  };
}

function lineRefs(lines) {
  return joinValues(lines.map((line) => line.line));
}

function descriptions(lines, separator = ' / ') {
  return joinValues(lines.map((line) => line.description), separator);
}

function itemDescriptions(lines, separator = ' / ') {
  return joinValues(lines.map((line) => line.item_description || line.normalized?.itemDescription), separator);
}

function quantities(lines) {
  return joinValues(lines.map((line) => line.qty));
}

function unitPrices(lines) {
  return joinValues(lines.map((line) => line.unitPrice));
}

function amounts(lines) {
  return roundMoney(lines.reduce((sum, line) => sum + toNumber(line.amount), 0));
}

function allocatePdfLine(line, qtyUsed) {
  line.remainingQty = Math.max(0, toNumber(line.remainingQty) - toNumber(qtyUsed));
}

function buildBundleRow({ qbLine, trackLine, hardwareParts }) {
  const qty = qbLine.qty;
  const parts = [{ line: trackLine, qty }, ...hardwareParts];
  const partAmounts = parts.map((part) => roundMoney(part.qty * part.line.unitPrice));
  const pdfTotal = roundMoney(partAmounts.reduce((sum, amount) => sum + amount, 0));
  const hardwareQty = hardwareParts.reduce((sum, part) => sum + part.qty, 0);
  const complete = hardwareQty >= qty - QTY_TOL;
  const pdfAssemblyUnitPrice = qty > 0 ? roundMoney(pdfTotal / qty) : null;
  const unitOk = complete && moneyMatch(pdfAssemblyUnitPrice, qbLine.unitPrice);
  const amountOk = complete && moneyMatch(pdfTotal, qbLine.amount);
  const isMatch = complete && amountOk;
  const installNote = qbLine.normalized.trackInstallLength
    ? ` QuickBooks installation length ${qbLine.normalized.trackInstallLength} uses a ${qbLine.normalized.trackSize} stock track.`
    : '';
  let type;
  let discrepancyClasses = [];
  let message = `${qbLine.normalized.productLabel} matched as ${roundMoney(qty)} track + hardware assemblies.${installNote}`;

  if (!complete) {
    type = 'MISSING_ASSEMBLY_COMPONENT';
    discrepancyClasses = ['MISSING ASSEMBLY COMPONENT'];
    message = `QuickBooks line ${qbLine.line} is a bypass track and hardware assembly, but the vendor confirmation has no two-door hardware kit available for it.${installNote}`;
  } else if (!amountOk) {
    type = unitOk ? 'TOTAL_MISMATCH' : 'PRICE_MISMATCH';
    discrepancyClasses = [unitOk ? 'EXTENDED PRICE MISMATCH' : 'UNIT PRICE MISMATCH'];
    message = `Bypass assembly identified (${roundMoney(qty)} track + ${roundMoney(qty)} hardware = ${roundMoney(qty)} assemblies), but the combined vendor price ${pdfTotal} differs from QuickBooks ${qbLine.amount}.${installNote}`;
  }

  return {
    status: isMatch ? 'MATCHED' : undefined,
    type,
    source: 'BOTH',
    match_type: 'MANY_PDF_TO_ONE_QB',
    match_rule: 'BYPASS_TRACK_HARDWARE_BUNDLE',
    product_key: qbLine.normalized.productKey,
    product_label: qbLine.normalized.productLabel,
    item_description: qbLine.normalized.itemDescription,
    pdf_line: joinValues(parts.map((part) => part.line.line)),
    pdf_item_id: joinValues(parts.map((part) => part.line.item_id)),
    pdf_item_description: joinValues(parts.map((part) => part.line.item_description), ' / '),
    pdf_description: joinValues(parts.map((part) => part.line.description), ' / '),
    pdf_qty: joinValues(parts.map((part) => part.qty)),
    pdf_unit_price: joinValues(parts.map((part) => part.line.unitPrice)),
    pdf_extd_price: pdfTotal,
    qb_line: qbLine.line,
    qb_item_description: qbLine.item_description,
    qb_description: qbLine.description,
    qb_qty: qbLine.qty,
    qb_rate: qbLine.unitPrice,
    qb_amount: qbLine.amount,
    unit_price_difference: complete ? roundMoney(pdfAssemblyUnitPrice - qbLine.unitPrice) : null,
    amount_difference: roundMoney(pdfTotal - qbLine.amount),
    variance: roundMoney(pdfTotal - qbLine.amount),
    discrepancy_classes: discrepancyClasses.length ? discrepancyClasses : undefined,
    match_score: isMatch ? 100 : undefined,
    match_similarity: isMatch ? 1 : undefined,
    message,
    pdf_allocations: parts.map((part, index) => ({
      line: String(part.line.line),
      item_id: part.line.item_id,
      item_description: part.line.item_description,
      description: part.line.description,
      qty_used: part.qty,
      unit_price: part.line.unitPrice,
      extd_price: partAmounts[index],
      source_qty: part.line.qty,
    })),
    qb_allocations: [
      {
        line: String(qbLine.line),
        item_description: qbLine.item_description,
        description: qbLine.description,
        qty: qbLine.qty,
        rate: qbLine.unitPrice,
        amount: qbLine.amount,
      },
    ],
  };
}

// Hardware kits are interchangeable, so take them from the kit lines listed right after the
// track first (vendors usually list a track followed by its kit), splitting across lines when
// needed. Each kit unit is allocated only once.
function takeBypassHardware(pdfLines, qty, trackLine) {
  const trackPosition = lineSortValue(trackLine);
  const distance = (line) => {
    const offset = lineSortValue(line) - trackPosition;

    return offset > 0 ? offset : 1000000 + Math.abs(offset);
  };
  const candidates = pdfLines
    .filter((line) => (
      line.normalized.category === 'BYPASS_HARDWARE' &&
      !line.priceMissing &&
      toNumber(line.remainingQty) > QTY_TOL
    ))
    .sort((a, b) => distance(a) - distance(b));
  const available = candidates.reduce((sum, line) => sum + toNumber(line.remainingQty), 0);

  if (available < qty - QTY_TOL) return [];

  const parts = [];
  let needed = qty;

  for (const line of candidates) {
    if (needed <= QTY_TOL) break;

    const take = Math.min(needed, toNumber(line.remainingQty));
    parts.push({ line, qty: take });
    needed -= take;
  }

  return parts;
}

function matchBypassBundles(pdfLines, qbLines) {
  const rows = [];
  const bundleLines = qbLines.filter((line) => line.normalized.category === 'BYPASS_BUNDLE');

  for (const qbLine of bundleLines) {
    if (qbLine.used) continue;

    const trackSize = qbLine.normalized.trackSize;

    if (!trackSize) continue;

    const trackLine = pdfLines.find((line) => (
      line.normalized.category === 'BYPASS_TRACK' &&
      !line.priceMissing &&
      line.normalized.trackSize === trackSize &&
      toNumber(line.remainingQty) >= qbLine.qty - QTY_TOL
    ));

    if (!trackLine) continue;

    const hardwareParts = takeBypassHardware(pdfLines, qbLine.qty, trackLine);

    rows.push(buildBundleRow({ qbLine, trackLine, hardwareParts }));
    allocatePdfLine(trackLine, qbLine.qty);
    for (const part of hardwareParts) allocatePdfLine(part.line, part.qty);
    qbLine.used = true;
  }

  return rows;
}

function absLineIdentity(line) {
  return cleanText([
    line?.item_id,
    line?.sku,
    line?.description,
    line?.source_description,
    line?.item_description,
    line?.normalized?.itemDescription,
  ].filter(hasValue).join(' '));
}

function isAmericanBuildingSupplyOrder() {
  const supplier = cleanText(
    pdfData.supplier ||
    qbData.qb_vendor_name ||
    input.supplier ||
    input.vendor_name
  );

  return /\bAMERICAN\s+BUILDING\s+SUPPLY\b/.test(supplier);
}

function isAbsCutKeysLine(line) {
  const value = absLineIdentity(line);

  return (
    /\b9LAB003\b/.test(value) ||
    /\bCUT[\s-]*KEYS?\s+STANDARD\b/.test(value)
  );
}

function isAbsSchlageKeyblankLine(line) {
  const value = absLineIdentity(line);

  return (
    /\b9SCH35100C\b/.test(value) ||
    /\bSCH(?:LAGE)?[\s,-]*KEY\s*BLANK\b/.test(value)
  );
}

function isAbsHomeownerKeysQbLine(line) {
  const value = absLineIdentity(line);

  return (
    /\bHOME\s*OWNERS?\s+KEYS?\b/.test(value) ||
    /\bHOMEOWNERS?\s+KEYS?\b/.test(value)
  );
}

function buildAbsHomeownerKeysPdfBundles(pdfLines) {
  const cutKeysLines = pdfLines
    .filter((line) => isAbsCutKeysLine(line) && !line.priceMissing && toNumber(line.remainingQty) > QTY_TOL)
    .sort((a, b) => lineSortValue(a) - lineSortValue(b));
  const keyblankLines = pdfLines
    .filter((line) => isAbsSchlageKeyblankLine(line) && !line.priceMissing && toNumber(line.remainingQty) > QTY_TOL)
    .sort((a, b) => lineSortValue(a) - lineSortValue(b));
  const usedKeyblankLines = new Set();
  const bundles = [];

  for (const cutKeysLine of cutKeysLines) {
    const qty = toNumber(cutKeysLine.remainingQty);
    const keyblankLine = keyblankLines.find((line) => (
      !usedKeyblankLines.has(line) &&
      qtyMatch(line.remainingQty, qty)
    ));

    if (!keyblankLine) continue;

    usedKeyblankLines.add(keyblankLine);
    bundles.push({
      cutKeysLine,
      keyblankLine,
      logicalQty: qty,
    });
  }

  return bundles;
}

function absHomeownerKeysMessage({ hasQb, qtyOk, unitOk, amountOk }) {
  if (!hasQb) {
    return 'American Building Supply key cutting and Schlage keyblank components were grouped, but no equivalent homeowner keys line was found in QuickBooks.';
  }

  if (qtyOk && unitOk && amountOk) {
    return 'American Building Supply key cutting and Schlage keyblank components match the QuickBooks homeowner keys line.';
  }

  if (!qtyOk && !unitOk) {
    return 'American Building Supply homeowner keys bundle has different quantity and combined unit price in the PDF and QuickBooks.';
  }

  if (!qtyOk) {
    return 'American Building Supply homeowner keys bundle has a different logical quantity in the PDF and QuickBooks.';
  }

  if (!unitOk) {
    return 'American Building Supply homeowner keys bundle has the same logical quantity, but the combined PDF unit price differs from QuickBooks.';
  }

  return 'American Building Supply homeowner keys bundle has matching quantity and combined unit price, but the total differs.';
}

function buildAbsHomeownerKeysRow({ bundle, qbLine }) {
  const { cutKeysLine, keyblankLine, logicalQty } = bundle;
  const pdfBundleLines = [cutKeysLine, keyblankLine];
  const pdfTotal = roundMoney(
    pdfBundleLines.reduce((sum, line) => sum + toNumber(line.amount), 0)
  );
  const effectiveUnitPrices = pdfBundleLines.map((line) => (
    roundMoney(toNumber(line.amount) / logicalQty)
  ));
  const combinedUnitPrice = roundMoney(pdfTotal / logicalQty);
  const hasQb = Boolean(qbLine);
  const qtyOk = hasQb && qtyMatch(logicalQty, qbLine.qty);
  const unitOk = hasQb && moneyMatch(combinedUnitPrice, qbLine.unitPrice);
  const amountOk = hasQb && moneyMatch(pdfTotal, qbLine.amount);
  const isMatch = qtyOk && unitOk && amountOk;
  const qtyDifference = hasQb ? roundMoney(logicalQty - qbLine.qty) : null;
  const unitPriceDifference = hasQb ? roundMoney(combinedUnitPrice - qbLine.unitPrice) : null;
  const amountDifference = hasQb ? roundMoney(pdfTotal - qbLine.amount) : pdfTotal;
  let type;

  if (!hasQb) type = 'LINE_NOT_FOUND_IN_QB';
  else if (!qtyOk && !unitOk) type = 'QTY_PRICE_MISMATCH';
  else if (!qtyOk) type = 'QTY_MISMATCH';
  else if (!unitOk) type = 'PRICE_MISMATCH';
  else if (!amountOk) type = 'TOTAL_MISMATCH';

  const row = {
    status: isMatch ? 'MATCHED' : undefined,
    type,
    source: hasQb ? 'BOTH' : 'PDF',
    match_type: 'MANY_PDF_TO_ONE_QB',
    match_rule: 'ABS_HOMEOWNER_KEYS_BUNDLE',
    product_key: 'ABS_HOMEOWNER_KEYS_BUNDLE',
    product_label: 'American Building Supply homeowner keys bundle',
    item_description: 'CUT KEYS STANDARD + SCHLAGE KEYBLANK',
    pdf_line: joinValues(pdfBundleLines.map((line) => line.line)),
    pdf_item_id: joinValues(pdfBundleLines.map((line) => line.item_id)),
    pdf_item_description: joinValues(
      pdfBundleLines.map((line) => line.item_description || line.normalized?.itemDescription),
      ' / '
    ),
    pdf_description: joinValues(pdfBundleLines.map((line) => line.description), ' / '),
    pdf_qty: joinValues([logicalQty, logicalQty]),
    pdf_unit_price: joinValues(effectiveUnitPrices),
    pdf_extd_price: pdfTotal,
    qb_line: qbLine?.line ?? null,
    qb_item_description: qbLine?.item_description ?? null,
    qb_description: qbLine?.description ?? null,
    qb_qty: qbLine?.qty ?? null,
    qb_rate: qbLine?.unitPrice ?? null,
    qb_amount: qbLine?.amount ?? null,
    qty_difference: qtyDifference,
    excess_side: hasQb && !qtyOk ? (qtyDifference > 0 ? 'PDF' : 'QB') : null,
    unit_price_difference: unitPriceDifference,
    amount_difference: amountDifference,
    variance: amountDifference,
    match_score: isMatch ? 100 : undefined,
    match_similarity: isMatch ? 1 : undefined,
    message: absHomeownerKeysMessage({ hasQb, qtyOk, unitOk, amountOk }),
    pdf_allocations: pdfBundleLines.map((line, index) => ({
      line: String(line.line),
      item_id: line.item_id,
      item_description: line.item_description,
      description: line.description,
      qty_used: logicalQty,
      unit_price: effectiveUnitPrices[index],
      extd_price: roundMoney(line.amount),
      source_qty: line.qty,
    })),
    qb_allocations: hasQb
      ? [{
          line: String(qbLine.line),
          item_description: qbLine.item_description,
          description: qbLine.description,
          qty: qbLine.qty,
          rate: qbLine.unitPrice,
          amount: qbLine.amount,
        }]
      : [],
  };

  return row;
}

function matchAmericanBuildingSupplyHomeownerKeysBundles(pdfLines, qbLines) {
  if (!isAmericanBuildingSupplyOrder()) return [];

  const pdfBundles = buildAbsHomeownerKeysPdfBundles(pdfLines);
  const qbCandidates = qbLines
    .filter((line) => !line.used && isAbsHomeownerKeysQbLine(line))
    .sort((a, b) => lineSortValue(a) - lineSortValue(b));
  const rows = [];

  for (const bundle of pdfBundles) {
    const availableQbLines = qbCandidates.filter((line) => !line.used);
    const qbLine = availableQbLines.sort((a, b) => {
      const aQtyDifference = Math.abs(bundle.logicalQty - toNumber(a.qty));
      const bQtyDifference = Math.abs(bundle.logicalQty - toNumber(b.qty));

      if (aQtyDifference !== bQtyDifference) return aQtyDifference - bQtyDifference;
      return lineSortValue(a) - lineSortValue(b);
    })[0] || null;

    rows.push(buildAbsHomeownerKeysRow({ bundle, qbLine }));
    allocatePdfLine(bundle.cutKeysLine, bundle.logicalQty);
    allocatePdfLine(bundle.keyblankLine, bundle.logicalQty);

    if (qbLine) qbLine.used = true;
  }

  return rows;
}

function residualPdfLines(pdfLines) {
  return pdfLines
    .filter((line) => toNumber(line.remainingQty) > QTY_TOL)
    .map((line) => {
      const qty = toNumber(line.remainingQty);
      return {
        ...line,
        qty,
        amount: line.unitPrice === null ? null : roundMoney(qty * line.unitPrice),
      };
    });
}

function addGroup(groups, side, line) {
  const key = line.normalized.productKey;

  if (!groups.has(key)) {
    groups.set(key, {
      product_key: key,
      product_label: line.normalized.productLabel,
      item_description: line.normalized.itemDescription,
      category: line.normalized.category,
      pdf: [],
      qb: [],
    });
  }

  groups.get(key)[side].push(line);
}

function aggregateGroup(lines) {
  const qty = lines.reduce((sum, line) => sum + toNumber(line.qty), 0);
  const amount = roundMoney(lines.reduce((sum, line) => sum + toNumber(line.amount), 0));
  const priceMissing = lines.some((line) => line.priceMissing || line.unitPrice === null);
  const unitPriceList = uniqueNumbers(
    lines.map((line) => line.unitPrice).filter((value) => value !== null && value !== undefined)
  );
  const unitPrice = !priceMissing && unitPriceList.length === 1 ? unitPriceList[0] : null;

  return {
    lines,
    lineRefs: lineRefs(lines),
    itemIds: joinValues(lines.map((line) => line.item_id)),
    descriptions: descriptions(lines),
    itemDescriptions: itemDescriptions(lines),
    qty,
    unitPrice,
    unitPriceList,
    amount,
    priceMissing,
  };
}

function lineSortValue(line) {
  const numeric = Number(line?.line);

  return Number.isFinite(numeric) ? numeric : Number.MAX_SAFE_INTEGER;
}

function pairEligible(pdfLine, qbLine) {
  // An employee marked these two descriptions as different products.
  if (isRejectedPair(pdfLine, qbLine)) return false;

  const pdfHand = pdfLine?.normalized?.comparisonHand;
  const qbHand = qbLine?.normalized?.comparisonHand;

  if (pdfHand && qbHand && pdfHand !== qbHand) return false;

  return true;
}

function linePairScore(pdfLine, qbLine) {
  let score = 0;
  const pdfModel = pdfLine?.normalized?.doorModel;
  const qbModel = qbLine?.normalized?.doorModel;

  if (pdfModel && qbModel) {
    score += pdfModel === qbModel ? 2000 : -2000;
  }

  score += qtyMatch(pdfLine.qty, qbLine.qty)
    ? 1000
    : -Math.abs(toNumber(pdfLine.qty) - toNumber(qbLine.qty)) * 25;
  score += moneyMatch(pdfLine.unitPrice, qbLine.unitPrice)
    ? 500
    : -Math.abs(toNumber(pdfLine.unitPrice) - toNumber(qbLine.unitPrice)) * 5;
  score += moneyMatch(pdfLine.amount, qbLine.amount)
    ? 250
    : -Math.abs(toNumber(pdfLine.amount) - toNumber(qbLine.amount)) / 5;

  // Door model conflicts are already penalized above.
  score -= identityConflicts(pdfLine, qbLine)
    .filter((conflict) => conflict.field !== 'door_model')
    .length * 5000;

  return score;
}

function pairGroupLines(pdfLines, qbLines) {
  const candidates = [];
  const usedPdf = new Set();
  const usedQb = new Set();

  for (let pdfIndex = 0; pdfIndex < pdfLines.length; pdfIndex += 1) {
    for (let qbIndex = 0; qbIndex < qbLines.length; qbIndex += 1) {
      const pdfLine = pdfLines[pdfIndex];
      const qbLine = qbLines[qbIndex];

      if (!pairEligible(pdfLine, qbLine)) continue;

      candidates.push({
        pdfIndex,
        qbIndex,
        pdfLine,
        qbLine,
        score: linePairScore(pdfLine, qbLine),
      });
    }
  }

  candidates.sort((a, b) => (
    b.score - a.score ||
    lineSortValue(a.pdfLine) - lineSortValue(b.pdfLine) ||
    lineSortValue(a.qbLine) - lineSortValue(b.qbLine)
  ));

  const pairs = [];

  for (const candidate of candidates) {
    if (usedPdf.has(candidate.pdfIndex) || usedQb.has(candidate.qbIndex)) continue;

    usedPdf.add(candidate.pdfIndex);
    usedQb.add(candidate.qbIndex);
    pairs.push(candidate);
  }

  pairs.sort((a, b) => lineSortValue(a.pdfLine) - lineSortValue(b.pdfLine));

  return {
    pairs,
    pdfOnly: pdfLines.filter((_, index) => !usedPdf.has(index)),
    qbOnly: qbLines.filter((_, index) => !usedQb.has(index)),
  };
}

// A conflict exists only when both sources state the attribute explicitly and the values differ.
// Missing information on one side is never treated as a conflict.
const COMPARISON_FIELDS = [
  { field: 'hand', discrepancy_class: 'HANDING MISMATCH' },
  { field: 'width', numeric: true, discrepancy_class: 'DIMENSION MISMATCH' },
  { field: 'actual_height', numeric: true, discrepancy_class: 'DIMENSION MISMATCH' },
  { field: 'thickness', discrepancy_class: 'DIMENSION MISMATCH' },
  { field: 'core', discrepancy_class: 'CORE TYPE MISMATCH' },
  { field: 'material', discrepancy_class: 'MATERIAL MISMATCH' },
  { field: 'bore_prep', discrepancy_class: 'BORE PREPARATION MISMATCH' },
  { field: 'slat_direction', discrepancy_class: 'LOUVER ORIENTATION MISMATCH' },
  { field: 'swing', discrepancy_class: 'SWING DIRECTION MISMATCH' },
  { field: 'edge_prep', discrepancy_class: 'BORE PREPARATION MISMATCH' },
  { field: 'panel_count', discrepancy_class: 'PRODUCT MODEL MISMATCH' },
  { field: 'door_model', discrepancy_class: 'PRODUCT MODEL MISMATCH' },
  { field: 'jamb_depth', numeric: true, discrepancy_class: 'DIMENSION MISMATCH' },
  { field: 'casing_profile', discrepancy_class: 'PRODUCT MODEL MISMATCH' },
  { field: 'casing_size', discrepancy_class: 'DIMENSION MISMATCH' },
  { field: 'hardware_series', discrepancy_class: 'PRODUCT MODEL MISMATCH' },
  { field: 'hardware_function', discrepancy_class: 'PRODUCT MODEL MISMATCH' },
  { field: 'hardware_design', discrepancy_class: 'PRODUCT MODEL MISMATCH' },
  { field: 'hardware_rose', discrepancy_class: 'PRODUCT MODEL MISMATCH' },
  { field: 'hardware_finish', discrepancy_class: 'FINISH MISMATCH' },
  { field: 'smart_tech', discrepancy_class: 'PRODUCT MODEL MISMATCH' },
];

function comparisonDisplayValue(attributes, field) {
  return attributes?.display?.[field] ?? attributes?.[field];
}

function numericTolerance(field, pdfAttributes, qbAttributes) {
  if (field === 'jamb_depth') return JAMB_DEPTH_TOL_INCHES;
  if (field !== 'actual_height') return ACTUAL_DIMENSION_TOL_INCHES;

  const carpetCut = pdfAttributes?.height_source === 'CARPET_CUT' || qbAttributes?.height_source === 'CARPET_CUT';

  return carpetCut ? ACTUAL_DIMENSION_TOL_INCHES : DOOR_SIZE_HEIGHT_TOL_INCHES;
}

function compareComparisonAttributes(pdfAttributes, qbAttributes) {
  if (!pdfAttributes || !qbAttributes) return [];

  const conflicts = [];

  for (const spec of COMPARISON_FIELDS) {
    const pdfValue = pdfAttributes[spec.field];
    const qbValue = qbAttributes[spec.field];

    if (!hasValue(pdfValue) || !hasValue(qbValue)) continue;

    const differs = spec.numeric
      ? Math.abs(Number(pdfValue) - Number(qbValue)) > numericTolerance(spec.field, pdfAttributes, qbAttributes)
      : String(pdfValue) !== String(qbValue);

    if (differs) {
      const conflict = {
        field: spec.field,
        pdf_value: comparisonDisplayValue(pdfAttributes, spec.field),
        qb_value: comparisonDisplayValue(qbAttributes, spec.field),
        discrepancy_class: spec.discrepancy_class,
      };
      const pending = spec.field === 'door_model' ? pdfAttributes.pending_model_alias : null;

      // The vendor model maps to the QuickBooks model only through an alias that is not approved yet.
      if (pending && String(pending.normalized) === String(qbValue)) {
        conflict.pending_alias_rule = pending.rule_id;
      }

      conflicts.push(conflict);
    }
  }

  return conflicts;
}

function onlyPendingAliasConflicts(conflicts) {
  return conflicts.length > 0 && conflicts.every((conflict) => conflict.pending_alias_rule);
}

function identityConflicts(pdfLine, qbLine) {
  return compareComparisonAttributes(
    pdfLine?.normalized?.comparison,
    qbLine?.normalized?.comparison
  );
}

function conflictClasses(conflicts) {
  return [...new Set(conflicts.map((conflict) => conflict.discrepancy_class).filter(Boolean))];
}

function describeConflicts(conflicts) {
  return conflicts.map((conflict) => (
    conflict.pending_alias_rule
      ? `REQUIRES CONFIRMATION: vendor model ${conflict.pdf_value} = QuickBooks model ${conflict.qb_value} only through alias ${conflict.pending_alias_rule}, which is pending verification.`
      : `${conflict.discrepancy_class || 'DESCRIPTION MISMATCH'}: ${conflict.field} differs (Vendor=${conflict.pdf_value}, QuickBooks=${conflict.qb_value}).`
  )).join(' ');
}

function resolveVendor() {
  const candidates = [pdfData.supplier, qbData.qb_vendor_name, input.supplier, input.vendor_name];

  for (const candidate of candidates) {
    const value = cleanText(candidate);

    if (!value) continue;

    const profile = VENDOR_PROFILES.find((vendorProfile) => vendorProfile.pattern.test(value));

    if (profile) return { key: profile.key, name: profile.name };
  }

  return { key: 'UNKNOWN', name: pdfData.supplier || qbData.qb_vendor_name || null };
}

function buildLineAttributes(lines) {
  const attributes = {};

  for (const line of lines) {
    if (!hasValue(line.line)) continue;

    attributes[String(line.line).trim()] = line.normalized.comparison;
  }

  return attributes;
}

function buildMatchedRow(group, pdfAgg, qbAgg) {
  const isLouver = String(group.product_key || '').startsWith('INTERIOR_DOOR_LOUVER|');

  return {
    status: 'MATCHED',
    match_type: 'ONE_TO_ONE_PRODUCT',
    match_rule: isLouver ? 'LOUVER_ONE_TO_ONE_QTY_RATE_TOTAL' : 'SAME_PRODUCT_QTY_UNIT_TOTAL',
    product_key: group.product_key,
    product_label: group.product_label,
    item_description: group.item_description || group.product_label,
    pdf_line: pdfAgg.lineRefs,
    pdf_item_id: pdfAgg.itemIds,
    pdf_item_description: pdfAgg.itemDescriptions,
    pdf_description: pdfAgg.descriptions,
    pdf_qty: pdfAgg.qty,
    pdf_unit_price: pdfAgg.unitPrice,
    pdf_extd_price: pdfAgg.amount,
    qb_line: qbAgg.lineRefs,
    qb_item_description: qbAgg.itemDescriptions,
    qb_description: qbAgg.descriptions,
    qb_qty: qbAgg.qty,
    qb_rate: qbAgg.unitPrice,
    qb_amount: qbAgg.amount,
    variance: roundMoney(pdfAgg.amount - qbAgg.amount),
    match_score: 100,
    match_similarity: 1,
    message: isLouver
      ? 'Louver door matched one-to-one by size, thickness, model, quantity, unit price, and total; QuickBooks hand may be omitted.'
      : 'Same product, quantity, unit price, and total.',
  };
}

function financialClasses(pdfAgg, qbAgg) {
  const classes = [];
  const qtyOk = qtyMatch(pdfAgg.qty, qbAgg.qty);

  if (!qtyOk) classes.push('QUANTITY MISMATCH');
  if (pdfAgg.priceMissing) {
    classes.push('REQUIRES CONFIRMATION');
  } else if (hasValue(pdfAgg.unitPrice) && hasValue(qbAgg.unitPrice) && !moneyMatch(pdfAgg.unitPrice, qbAgg.unitPrice)) {
    classes.push('UNIT PRICE MISMATCH');
  } else if (qtyOk && !moneyMatch(pdfAgg.amount, qbAgg.amount)) {
    classes.push('EXTENDED PRICE MISMATCH');
  }

  return classes;
}

function buildDescriptionMismatchRow(group, pdfAgg, qbAgg, conflicts) {
  const pendingOnly = onlyPendingAliasConflicts(conflicts);
  const realConflicts = conflicts.filter((conflict) => !conflict.pending_alias_rule);
  const classes = [
    ...conflictClasses(realConflicts),
    ...(realConflicts.length < conflicts.length ? ['REQUIRES CONFIRMATION'] : []),
    ...financialClasses(pdfAgg, qbAgg),
  ];

  return {
    type: pendingOnly ? 'REQUIRES_CONFIRMATION' : 'DESCRIPTION_MISMATCH',
    source: 'BOTH',
    product_key: group.product_key,
    product_label: group.product_label,
    item_description: group.item_description || group.product_label,
    pdf_line: pdfAgg.lineRefs,
    pdf_item_id: pdfAgg.itemIds,
    pdf_item_description: pdfAgg.itemDescriptions,
    pdf_description: pdfAgg.descriptions,
    pdf_qty: pdfAgg.qty,
    pdf_unit_price: pdfAgg.unitPrice,
    pdf_extd_price: pdfAgg.amount,
    qb_line: qbAgg.lineRefs,
    qb_item_description: qbAgg.itemDescriptions,
    qb_description: qbAgg.descriptions,
    qb_qty: qbAgg.qty,
    qb_rate: qbAgg.unitPrice,
    qb_amount: qbAgg.amount,
    description_differences: conflicts,
    discrepancy_classes: [...new Set(classes)],
    price_missing: pdfAgg.priceMissing || undefined,
    variance: pdfAgg.priceMissing ? null : roundMoney(pdfAgg.amount - qbAgg.amount),
    message: describeConflicts(conflicts),
  };
}

function buildDiscrepancyRow(group, pdfAgg, qbAgg) {
  const hasPdf = pdfAgg.lines.length > 0;
  const hasQb = qbAgg.lines.length > 0;

  if (!hasPdf) {
    return {
      type: 'LINE_NOT_FOUND_IN_PDF',
      source: 'QB',
      product_key: group.product_key,
      product_label: group.product_label,
      item_description: group.item_description || group.product_label,
      pdf_line: null,
      pdf_item_description: null,
      pdf_description: null,
      pdf_qty: null,
      pdf_unit_price: null,
      pdf_extd_price: null,
      qb_line: qbAgg.lineRefs,
      qb_item_description: qbAgg.itemDescriptions,
      qb_description: qbAgg.descriptions,
      qb_qty: qbAgg.qty,
      qb_rate: qbAgg.unitPrice,
      qb_amount: qbAgg.amount,
      variance: roundMoney(0 - qbAgg.amount),
      message: `Product found in QuickBooks but not in PDF: ${group.product_label}.`,
    };
  }

  if (!hasQb) {
    return {
      type: 'LINE_NOT_FOUND_IN_QB',
      source: 'PDF',
      product_key: group.product_key,
      product_label: group.product_label,
      item_description: group.item_description || group.product_label,
      pdf_line: pdfAgg.lineRefs,
      pdf_item_id: pdfAgg.itemIds,
      pdf_item_description: pdfAgg.itemDescriptions,
      pdf_description: pdfAgg.descriptions,
      pdf_qty: pdfAgg.qty,
      pdf_unit_price: pdfAgg.unitPrice,
      pdf_extd_price: pdfAgg.amount,
      qb_line: null,
      qb_item_description: null,
      qb_description: null,
      qb_qty: null,
      qb_rate: null,
      qb_amount: null,
      price_missing: pdfAgg.priceMissing || undefined,
      variance: pdfAgg.priceMissing ? null : pdfAgg.amount,
      message: `Product found in PDF but not in QuickBooks: ${group.product_label}.`,
    };
  }

  const qtyOk = qtyMatch(pdfAgg.qty, qbAgg.qty);
  const unitOk = hasValue(pdfAgg.unitPrice) && hasValue(qbAgg.unitPrice) && moneyMatch(pdfAgg.unitPrice, qbAgg.unitPrice);
  const amountOk = moneyMatch(pdfAgg.amount, qbAgg.amount);
  const qtyDiff = pdfAgg.qty - qbAgg.qty;
  const amountDiff = pdfAgg.priceMissing ? null : roundMoney(pdfAgg.amount - qbAgg.amount);

  let type = 'LINE_MISMATCH';
  let message = `Same product but values differ: ${group.product_label}.`;

  if (pdfAgg.priceMissing) {
    type = 'REQUIRES_CONFIRMATION';
    message = qtyOk
      ? 'Vendor price is blank on the confirmation. It was not treated as $0; confirm the price with the vendor.'
      : `Vendor price is blank on the confirmation and quantity differs (Vendor ${roundMoney(pdfAgg.qty)}, QuickBooks ${roundMoney(qbAgg.qty)}). The blank price was not treated as $0.`;
  } else if (!qtyOk && unitOk) {
    type = 'QTY_MISMATCH';
    message = qtyDiff > 0
      ? `Same product and unit price, but PDF has ${roundMoney(qtyDiff)} more than QuickBooks.`
      : `Same product and unit price, but QuickBooks has ${roundMoney(Math.abs(qtyDiff))} more than PDF.`;
  } else if (qtyOk && !unitOk) {
    type = 'PRICE_MISMATCH';
    message = 'Same product and quantity, but unit price differs.';
  } else if (qtyOk && unitOk && !amountOk) {
    type = 'TOTAL_MISMATCH';
    message = 'Same product, quantity, and unit price, but total differs.';
  } else if (!qtyOk && !unitOk) {
    type = 'QTY_PRICE_MISMATCH';
    message = 'Same product, but quantity and unit price differ.';
  }

  return {
    type,
    source: 'BOTH',
    product_key: group.product_key,
    product_label: group.product_label,
    item_description: group.item_description || group.product_label,
    pdf_line: pdfAgg.lineRefs,
    pdf_item_id: pdfAgg.itemIds,
    pdf_item_description: pdfAgg.itemDescriptions,
    pdf_description: pdfAgg.descriptions,
    pdf_qty: pdfAgg.qty,
    pdf_unit_price: pdfAgg.unitPrice,
    pdf_extd_price: pdfAgg.amount,
    qb_line: qbAgg.lineRefs,
    qb_item_description: qbAgg.itemDescriptions,
    qb_description: qbAgg.descriptions,
    qb_qty: qbAgg.qty,
    qb_rate: qbAgg.unitPrice,
    qb_amount: qbAgg.amount,
    qty_difference: roundMoney(qtyDiff),
    excess_side: qtyOk ? null : (qtyDiff > 0 ? 'PDF' : 'QB'),
    price_missing: pdfAgg.priceMissing || undefined,
    amount_difference: amountDiff,
    variance: amountDiff,
    message,
  };
}

// Attributes that are critical for validation; when only one source states them the
// match is kept but the attribute is reported as unverified (missing is not conflicting).
const UNVERIFIED_FIELDS = [
  'hand', 'actual_height', 'material', 'bore_prep', 'slat_direction', 'swing', 'edge_prep', 'core',
  'door_model', 'jamb_depth', 'casing_profile', 'hardware_finish',
];

function statesUnverifiedField(line, field) {
  const comparison = line.normalized?.comparison;

  // A model inferred from a generic vendor description (e.g. Woodgrain 2PNL SQ = Carrara) is not reported.
  if (field === 'door_model' && comparison?.door_model_inferred) return false;

  return hasValue(comparison?.[field]);
}
const COMPATIBLE_PAIR_CATEGORIES = new Set(['INTERIOR_DOOR', 'ENTRY_UNIT', 'PREFIT_JAMB', 'CASED_OPENING']);

function unverifiedAttributes(pdfSourceLines, qbSourceLines) {
  const result = [];

  for (const field of UNVERIFIED_FIELDS) {
    const pdfLine = pdfSourceLines.find((line) => statesUnverifiedField(line, field));
    const qbLine = qbSourceLines.find((line) => statesUnverifiedField(line, field));

    if (pdfLine && !qbLine) {
      result.push({
        field,
        stated_by: 'VENDOR',
        value: comparisonDisplayValue(pdfLine.normalized.comparison, field),
      });
    } else if (qbLine && !pdfLine) {
      result.push({
        field,
        stated_by: 'QUICKBOOKS',
        value: comparisonDisplayValue(qbLine.normalized.comparison, field),
      });
    } else if ((field === 'actual_height' || field === 'jamb_depth') && pdfLine && qbLine) {
      // Both state the dimension and it is within the tolerance but not identical.
      const pdfValue = pdfLine.normalized.comparison[field];
      const qbValue = qbLine.normalized.comparison[field];
      const exactTolerance = field === 'jamb_depth' ? 1e-6 : ACTUAL_DIMENSION_TOL_INCHES;
      const difference = Math.abs(Number(pdfValue) - Number(qbValue));
      const allowed = numericTolerance(field, pdfLine.normalized.comparison, qbLine.normalized.comparison);

      // Only a difference inside the tolerance is unverified; a larger one is already a conflict.
      if (difference > exactTolerance && difference <= allowed + 1e-9) {
        result.push({
          field,
          stated_by: 'BOTH',
          value: `Vendor ${comparisonDisplayValue(pdfLine.normalized.comparison, field)} / QuickBooks ${comparisonDisplayValue(qbLine.normalized.comparison, field)}`,
        });
      }
    }
  }

  return result;
}

function withUnverified(row, pdfSourceLines, qbSourceLines) {
  const unverified = unverifiedAttributes(pdfSourceLines, qbSourceLines);

  return unverified.length ? { ...row, unverified_attributes: unverified } : row;
}

function pdfAllocation(line) {
  return {
    line: String(line.line),
    item_id: line.item_id,
    item_description: line.item_description,
    description: line.description,
    qty_used: line.qty,
    unit_price: line.unitPrice,
    extd_price: line.amount,
    source_qty: line.qty,
  };
}

function qbAllocation(line) {
  return {
    line: String(line.line),
    item_description: line.item_description,
    description: line.description,
    qty: line.qty,
    rate: line.unitPrice,
    amount: line.amount,
  };
}

function pairIsMatch(pdfAgg, qbAgg) {
  return (
    qtyMatch(pdfAgg.qty, qbAgg.qty) &&
    hasValue(pdfAgg.unitPrice) &&
    hasValue(qbAgg.unitPrice) &&
    moneyMatch(pdfAgg.unitPrice, qbAgg.unitPrice) &&
    moneyMatch(pdfAgg.amount, qbAgg.amount)
  );
}

function evaluatePair(group, pdfLine, qbLine, options = {}) {
  const pdfAgg = aggregateGroup([pdfLine]);
  const qbAgg = aggregateGroup([qbLine]);
  const conflicts = identityConflicts(pdfLine, qbLine);
  const isMatch = conflicts.length === 0 && pairIsMatch(pdfAgg, qbAgg);
  let row = conflicts.length > 0
    ? buildDescriptionMismatchRow(group, pdfAgg, qbAgg, conflicts)
    : isMatch
      ? buildMatchedRow(group, pdfAgg, qbAgg)
      : buildDiscrepancyRow(group, pdfAgg, qbAgg);

  if (options.compatible) {
    row = {
      ...row,
      match_type: 'COMPATIBLE_ATTRIBUTES',
      match_rule: isMatch ? 'COMPATIBLE_ATTRIBUTES_QTY_UNIT_TOTAL' : row.match_rule,
      message: isMatch
        ? 'Matched by compatible attributes: the descriptions differ in detail, but no attribute stated by both sources conflicts.'
        : row.message,
    };
  }

  return { row: withUnverified(row, [pdfLine], [qbLine]), isMatch };
}

function isHomogeneousGroup(group) {
  const lines = [...group.pdf, ...group.qb];

  if (lines.some((line) => line.priceMissing)) return false;
  if (group.pdf.some((pdfLine) => group.qb.some((qbLine) => isRejectedPair(pdfLine, qbLine)))) return false;

  for (let left = 0; left < lines.length; left += 1) {
    for (let right = left + 1; right < lines.length; right += 1) {
      const conflicts = compareComparisonAttributes(
        lines[left].normalized.comparison,
        lines[right].normalized.comparison
      );

      if (conflicts.length > 0) return false;
    }
  }

  const pdfPrices = uniqueNumbers(group.pdf.map((line) => line.unitPrice));
  const qbPrices = uniqueNumbers(group.qb.map((line) => line.unitPrice));

  return pdfPrices.length <= 1 && qbPrices.length <= 1;
}

function shouldAggregateGroup(group) {
  return (
    group.category !== 'TRANSPORT' &&
    group.pdf.length > 0 &&
    group.qb.length > 0 &&
    (group.pdf.length > 1 || group.qb.length > 1) &&
    isHomogeneousGroup(group)
  );
}

function buildAggregatedRow(group) {
  const pdfAgg = aggregateGroup(group.pdf);
  const qbAgg = aggregateGroup(group.qb);
  const isMatch = pairIsMatch(pdfAgg, qbAgg);
  const base = isMatch ? buildMatchedRow(group, pdfAgg, qbAgg) : buildDiscrepancyRow(group, pdfAgg, qbAgg);
  const detail = `Combined ${group.pdf.length} vendor line(s) (${pdfAgg.lineRefs}) and ${group.qb.length} QuickBooks line(s) (${qbAgg.lineRefs}) of the same product: vendor qty ${roundMoney(pdfAgg.qty)}, QuickBooks qty ${roundMoney(qbAgg.qty)}.`;
  const row = {
    ...base,
    match_type: 'AGGREGATED_PRODUCT',
    match_rule: isMatch ? 'AGGREGATED_IDENTICAL_PRODUCT' : (base.match_rule || 'AGGREGATED_IDENTICAL_PRODUCT'),
    message: isMatch ? detail : `${base.message} ${detail}`,
    pdf_allocations: group.pdf.map(pdfAllocation),
    qb_allocations: group.qb.map(qbAllocation),
  };

  return { row: withUnverified(row, group.pdf, group.qb), isMatch };
}

function stylesCompatible(left, right) {
  if (!left || !right) return true;

  const leftTokens = left.split('-');
  const rightTokens = right.split('-');

  return (
    leftTokens.every((token) => rightTokens.includes(token)) ||
    rightTokens.every((token) => leftTokens.includes(token))
  );
}

function compatibleIdentity(pdfLine, qbLine) {
  const pdfProduct = pdfLine.normalized;
  const qbProduct = qbLine.normalized;

  if (pdfProduct.category !== qbProduct.category) return false;
  if (!COMPATIBLE_PAIR_CATEGORIES.has(pdfProduct.category)) return false;
  if (pdfProduct.isLouver !== qbProduct.isLouver) return false;
  if (!pdfProduct.size?.width || pdfProduct.size.width !== qbProduct.size?.width) return false;
  if (!pdfProduct.size?.height || pdfProduct.size.height !== qbProduct.size?.height) return false;
  if (pdfProduct.thickness && qbProduct.thickness && pdfProduct.thickness !== qbProduct.thickness) return false;
  if (pdfProduct.fireRating && qbProduct.fireRating && pdfProduct.fireRating !== qbProduct.fireRating) return false;
  // Core is HC or SC; FIBERGLASS is a material and is compared as one.
  if (pdfProduct.comparison.core && qbProduct.comparison.core && pdfProduct.comparison.core !== qbProduct.comparison.core) return false;
  if (!stylesCompatible(pdfProduct.style, qbProduct.style)) return false;
  // A model stated on only one side is missing information (reported as unverified). Two different
  // models, such as WDLL vs #730 before its alias is approved, are a conflict below.

  return compareComparisonAttributes(pdfProduct.comparison, qbProduct.comparison).length === 0;
}

function pairCompatibleLeftovers(leftoverPdf, leftoverQb) {
  const candidates = [];

  leftoverPdf.forEach((pdfEntry, pdfIndex) => {
    leftoverQb.forEach((qbEntry, qbIndex) => {
      if (!compatibleIdentity(pdfEntry.line, qbEntry.line)) return;
      if (!pairEligible(pdfEntry.line, qbEntry.line)) return;

      // Identity is established by attributes; quantity or unit price only disambiguates candidates.
      const anchored = (
        qtyMatch(pdfEntry.line.qty, qbEntry.line.qty) ||
        (hasValue(pdfEntry.line.unitPrice) && moneyMatch(pdfEntry.line.unitPrice, qbEntry.line.unitPrice))
      );

      if (!anchored) return;

      candidates.push({ pdfIndex, qbIndex, score: linePairScore(pdfEntry.line, qbEntry.line) });
    });
  });

  candidates.sort((a, b) => (
    b.score - a.score ||
    lineSortValue(leftoverPdf[a.pdfIndex].line) - lineSortValue(leftoverPdf[b.pdfIndex].line) ||
    lineSortValue(leftoverQb[a.qbIndex].line) - lineSortValue(leftoverQb[b.qbIndex].line)
  ));

  const usedPdf = new Set();
  const usedQb = new Set();
  const pairs = [];

  for (const candidate of candidates) {
    if (usedPdf.has(candidate.pdfIndex) || usedQb.has(candidate.qbIndex)) continue;

    usedPdf.add(candidate.pdfIndex);
    usedQb.add(candidate.qbIndex);
    pairs.push({ pdf: leftoverPdf[candidate.pdfIndex], qb: leftoverQb[candidate.qbIndex] });
  }

  return {
    pairs,
    remainingPdf: leftoverPdf.filter((_, index) => !usedPdf.has(index)),
    remainingQb: leftoverQb.filter((_, index) => !usedQb.has(index)),
  };
}

function buildFinancialDescriptionConflicts(discrepancies) {
  const pdfOnly = discrepancies.filter((line) => line.type === 'LINE_NOT_FOUND_IN_QB');
  const qbOnly = discrepancies.filter((line) => line.type === 'LINE_NOT_FOUND_IN_PDF');
  const conflicts = [];

  for (const pdfLine of pdfOnly) {
    for (const qbLine of qbOnly) {
      if (
        qtyMatch(pdfLine.pdf_qty, qbLine.qb_qty) &&
        moneyMatch(pdfLine.pdf_unit_price, qbLine.qb_rate) &&
        moneyMatch(pdfLine.pdf_extd_price, qbLine.qb_amount)
      ) {
        conflicts.push({
          type: 'FINANCIALS_MATCH_DESCRIPTION_DIFF',
          severity: 'INFO',
          pdf_line: pdfLine.pdf_line,
          qb_line: qbLine.qb_line,
          pdf_item_description: pdfLine.pdf_item_description,
          qb_item_description: qbLine.qb_item_description,
          pdf_description: pdfLine.pdf_description,
          qb_description: qbLine.qb_description,
          message: 'Quantity and price match, but normalized descriptions are different. This is not an automatic match.',
        });
      }
    }
  }

  return conflicts;
}

// TM Cobb / Haley bypass doors (requirements part 2, section 6): the vendor lists LH and RH doors
// separately, QuickBooks combines them. Quantities are individual slabs, never pairs.
function isBypassSplitGroup(group) {
  const lines = [...group.pdf, ...group.qb];

  return group.pdf.length > 0 && group.qb.length > 0 && lines.every((line) => line.normalized.bypassSplit);
}

function buildBypassHandingRow(group) {
  const pdfAgg = aggregateGroup(group.pdf);
  const qbAgg = aggregateGroup(group.qb);
  const handQty = (hand) => group.pdf
    .filter((line) => line.normalized.bypassHand === hand)
    .reduce((sum, line) => sum + toNumber(line.qty), 0);
  const lhQty = handQty('L');
  const rhQty = handQty('R');
  const unhandedQty = roundMoney(pdfAgg.qty - lhQty - rhQty);
  const qbQty = roundMoney(qbAgg.qty);
  const handingText = `Vendor LH ${roundMoney(lhQty)}, RH ${roundMoney(rhQty)}${unhandedQty > 0 ? `, no hand stated ${unhandedQty}` : ''}; QuickBooks combined quantity ${qbQty}.`;
  const allocations = {
    match_type: 'BYPASS_HANDING_SPLIT',
    pdf_allocations: group.pdf.map(pdfAllocation),
    qb_allocations: group.qb.map(qbAllocation),
  };
  let row;
  let isMatch = false;

  if (!qtyMatch(pdfAgg.qty, qbAgg.qty)) {
    const base = buildDiscrepancyRow(group, pdfAgg, qbAgg);
    row = { ...base, message: `${base.message} ${handingText}` };
  } else if (unhandedQty > QTY_TOL || Math.abs(qbQty % 2) > QTY_TOL) {
    const base = buildDiscrepancyRow(group, pdfAgg, qbAgg);
    row = {
      ...base,
      type: 'REQUIRES_CONFIRMATION',
      discrepancy_classes: [...new Set(['REQUIRES CONFIRMATION', ...financialClasses(pdfAgg, qbAgg)])],
      message: `TM Cobb / Haley bypass doors must be split equally into LH and RH doors. ${unhandedQty > 0 ? 'The vendor does not state the hand of every door. ' : ''}${Math.abs(qbQty % 2) > QTY_TOL ? 'The QuickBooks quantity is odd. ' : ''}${handingText}`,
    };
  } else if (!qtyMatch(lhQty, rhQty)) {
    const base = buildDiscrepancyRow(group, pdfAgg, qbAgg);
    row = {
      ...base,
      type: 'BYPASS_HANDING_IMBALANCE',
      discrepancy_classes: [...new Set(['BYPASS HANDING IMBALANCE', ...financialClasses(pdfAgg, qbAgg)])],
      message: `Bypass handing imbalance: QuickBooks quantity ${qbQty} requires ${qbQty / 2} LH and ${qbQty / 2} RH doors. ${handingText}`,
    };
  } else if (pairIsMatch(pdfAgg, qbAgg)) {
    isMatch = true;
    row = {
      ...buildMatchedRow(group, pdfAgg, qbAgg),
      match_rule: 'TMCOBB_HALEY_BYPASS_HANDING_SPLIT',
      message: `Bypass doors matched: equal LH and RH vendor quantities combine into the QuickBooks quantity. ${handingText}`,
    };
  } else {
    const base = buildDiscrepancyRow(group, pdfAgg, qbAgg);
    row = { ...base, message: `${base.message} ${handingText}` };
  }

  return { row: withUnverified({ ...row, ...allocations }, group.pdf, group.qb), isMatch };
}

function pseudoGroup(pdfEntries, qbEntries) {
  const anchor = pdfEntries[0]?.group || qbEntries[0]?.group;

  return {
    product_key: anchor.product_key,
    product_label: anchor.product_label,
    item_description: anchor.item_description,
    category: anchor.category,
    pdf: pdfEntries.map((entry) => entry.line),
    qb: qbEntries.map((entry) => entry.line),
  };
}

// Leftover lines connected by compatible attributes (missing information is not a conflict).
function buildCompatibleComponents(leftoverPdf, leftoverQb) {
  const parent = new Map();
  const find = (node) => {
    while (parent.get(node) !== node) node = parent.get(node);
    return node;
  };
  const union = (a, b) => parent.set(find(a), find(b));
  const edges = new Set();

  leftoverPdf.forEach((_, index) => parent.set(`p${index}`, `p${index}`));
  leftoverQb.forEach((_, index) => parent.set(`q${index}`, `q${index}`));

  leftoverPdf.forEach((pdfEntry, pdfIndex) => {
    leftoverQb.forEach((qbEntry, qbIndex) => {
      if (!compatibleIdentity(pdfEntry.line, qbEntry.line)) return;
      if (!pairEligible(pdfEntry.line, qbEntry.line)) return;

      edges.add(`${pdfIndex}|${qbIndex}`);
      union(`p${pdfIndex}`, `q${qbIndex}`);
    });
  });

  const components = new Map();
  const ensure = (root) => {
    if (!components.has(root)) components.set(root, { pdf: [], qb: [], pdfIndexes: [], qbIndexes: [] });
    return components.get(root);
  };

  leftoverPdf.forEach((entry, index) => {
    const component = ensure(find(`p${index}`));
    component.pdf.push(entry);
    component.pdfIndexes.push(index);
  });
  leftoverQb.forEach((entry, index) => {
    const component = ensure(find(`q${index}`));
    component.qb.push(entry);
    component.qbIndexes.push(index);
  });

  return [...components.values()].map((component) => ({
    ...component,
    fullyConnected: component.pdfIndexes.every((pdfIndex) => (
      component.qbIndexes.every((qbIndex) => edges.has(`${pdfIndex}|${qbIndex}`))
    )),
  }));
}

function componentCanAggregate(component, group) {
  if (component.pdf.length === 0 || component.qb.length === 0) return false;
  if (component.pdf.length === 1 && component.qb.length === 1) return false;
  if (!component.fullyConnected || !isHomogeneousGroup(group)) return false;

  const pdfAgg = aggregateGroup(group.pdf);
  const qbAgg = aggregateGroup(group.qb);

  // Identity comes from attributes; the combined quantity or the unit price anchors the comparison.
  return qtyMatch(pdfAgg.qty, qbAgg.qty) || (hasValue(pdfAgg.unitPrice) && moneyMatch(pdfAgg.unitPrice, qbAgg.unitPrice));
}

// Last pass: a vendor line and a QuickBooks line in the same position (same door type, size and
// quantity, and the only candidate for each other) are compared attribute by attribute so the
// report names the conflicting attribute instead of two "missing product" rows.
function positionConflicts(pdfLine, qbLine) {
  const conflicts = identityConflicts(pdfLine, qbLine);
  const pdfProduct = pdfLine.normalized;
  const qbProduct = qbLine.normalized;

  if (!stylesCompatible(pdfProduct.style, qbProduct.style) && !conflicts.some((conflict) => conflict.field === 'panel_count')) {
    conflicts.push({ field: 'style', pdf_value: pdfProduct.style, qb_value: qbProduct.style, discrepancy_class: 'PRODUCT MODEL MISMATCH' });
  }

  if (pdfProduct.fireRating !== qbProduct.fireRating && (pdfProduct.fireRating || qbProduct.fireRating)) {
    conflicts.push({ field: 'fire_rating', pdf_value: pdfProduct.fireRating || 'not stated', qb_value: qbProduct.fireRating || 'not stated', discrepancy_class: 'PRODUCT MODEL MISMATCH' });
  }

  return conflicts;
}

function positionPairEligible(pdfLine, qbLine) {
  const pdfProduct = pdfLine.normalized;
  const qbProduct = qbLine.normalized;

  return (
    !isRejectedPair(pdfLine, qbLine) &&
    pdfProduct.category === qbProduct.category &&
    COMPATIBLE_PAIR_CATEGORIES.has(pdfProduct.category) &&
    Boolean(pdfProduct.size?.width) &&
    pdfProduct.size.width === qbProduct.size?.width &&
    Boolean(pdfProduct.size?.height) &&
    pdfProduct.size.height === qbProduct.size?.height &&
    qtyMatch(pdfLine.qty, qbLine.qty)
  );
}

function pairSamePositionLeftovers(remainingPdf, remainingQb) {
  // First pair lines that differ only by a pending alias, then lines whose converted hand agrees,
  // then any remaining unique candidates.
  const tiers = [
    (pdfLine, qbLine) => positionPairEligible(pdfLine, qbLine) && identityConflicts(pdfLine, qbLine).every((conflict) => conflict.pending_alias_rule),
    (pdfLine, qbLine) => positionPairEligible(pdfLine, qbLine) && pairEligible(pdfLine, qbLine),
    positionPairEligible,
  ];
  let pdfPool = remainingPdf;
  let qbPool = remainingQb;
  const pairs = [];

  for (const eligible of tiers) {
    const result = pairUniquePositions(pdfPool, qbPool, eligible);
    pairs.push(...result.pairs);
    pdfPool = result.remainingPdf;
    qbPool = result.remainingQb;
  }

  return { pairs, remainingPdf: pdfPool, remainingQb: qbPool };
}

function pairUniquePositions(remainingPdf, remainingQb, eligible) {
  const pdfCandidates = remainingPdf.map((pdfEntry) => remainingQb
    .map((qbEntry, qbIndex) => (eligible(pdfEntry.line, qbEntry.line) ? qbIndex : -1))
    .filter((qbIndex) => qbIndex >= 0));
  const qbCandidateCounts = remainingQb.map((_, qbIndex) => (
    pdfCandidates.filter((candidates) => candidates.includes(qbIndex)).length
  ));
  const pairs = [];
  const usedPdf = new Set();
  const usedQb = new Set();

  pdfCandidates.forEach((candidates, pdfIndex) => {
    if (candidates.length !== 1) return;

    const qbIndex = candidates[0];

    if (qbCandidateCounts[qbIndex] !== 1) return;

    usedPdf.add(pdfIndex);
    usedQb.add(qbIndex);
    pairs.push({ pdf: remainingPdf[pdfIndex], qb: remainingQb[qbIndex] });
  });

  return {
    pairs,
    remainingPdf: remainingPdf.filter((_, index) => !usedPdf.has(index)),
    remainingQb: remainingQb.filter((_, index) => !usedQb.has(index)),
  };
}

function buildSamePositionRow(pdfEntry, qbEntry) {
  const group = pdfEntry.group;
  const pdfAgg = aggregateGroup([pdfEntry.line]);
  const qbAgg = aggregateGroup([qbEntry.line]);
  const conflicts = positionConflicts(pdfEntry.line, qbEntry.line);
  let row;

  if (conflicts.length) {
    row = buildDescriptionMismatchRow(group, pdfAgg, qbAgg, conflicts);
  } else {
    const pdfComparison = pdfEntry.line.normalized.comparison;
    const qbComparison = qbEntry.line.normalized.comparison;
    const pending = pdfComparison.pending_model_alias;
    const modelSide = pdfComparison.door_model ? 'the vendor' : 'QuickBooks';
    const model = pdfComparison.door_model || qbComparison.door_model;
    let reason = 'The descriptions differ in identity details the engine cannot compare.';

    if (pending) {
      reason = `Vendor description maps to model ${pending.normalized} only through alias ${pending.rule_id}, which is pending verification.`;
    } else if (model) {
      reason = `Door model ${model} is stated only by ${modelSide}; no approved alias links the two descriptions.`;
    }

    row = {
      ...buildDiscrepancyRow(group, pdfAgg, qbAgg),
      type: 'REQUIRES_CONFIRMATION',
      discrepancy_classes: [...new Set(['REQUIRES CONFIRMATION', ...financialClasses(pdfAgg, qbAgg)])],
      message: `Same position (size and quantity) and no conflicting attribute, but the product identity needs confirmation. ${reason}`,
    };
  }

  return withUnverified({ ...row, match_rule: 'SAME_SIZE_QTY_POSITION' }, [pdfEntry.line], [qbEntry.line]);
}

const pdfLines = (Array.isArray(pdfData.line_items) ? pdfData.line_items : []).map(normalizePdfLine);
const qbLines = (Array.isArray(qbData.qb_line_items) ? qbData.qb_line_items : []).map(normalizeQbLine);
const bypassBundleRows = matchBypassBundles(pdfLines, qbLines);
const bypassBundleMatches = bypassBundleRows.filter((row) => row.status === 'MATCHED');
const bypassBundleDiscrepancies = bypassBundleRows.filter((row) => row.status !== 'MATCHED');
const absHomeownerKeysRows = matchAmericanBuildingSupplyHomeownerKeysBundles(pdfLines, qbLines);
const absHomeownerKeysMatches = absHomeownerKeysRows.filter((row) => row.status === 'MATCHED');
const absHomeownerKeysDiscrepancies = absHomeownerKeysRows.filter((row) => row.status !== 'MATCHED');
const bundleMatches = [...bypassBundleMatches, ...absHomeownerKeysMatches];
const groups = new Map();
let residualPdf = residualPdfLines(pdfLines);
let residualQb = qbLines.filter((qbLine) => !qbLine.used);
const employeeConfirmedRows = [];

// One comparison row for vendor and QuickBooks lines an employee confirmed as the same product.
// `edges` are the confirmed pairs ({ pdfLine, qbLine, entry }); with several lines on one side (one
// vendor line split into several QuickBooks lines, or the other way) the summed quantity and total
// are compared, and quantity and price are still validated.
function buildEmployeeConfirmedRow(pdfGroupLines, qbGroupLines, edges) {
  const sortLines = (lines) => [...lines].sort((a, b) => lineSortValue(a) - lineSortValue(b));
  const pdfSorted = sortLines(pdfGroupLines);
  const qbSorted = sortLines(qbGroupLines);
  const first = pdfSorted[0];
  const group = {
    product_key: first.normalized.productKey,
    product_label: first.normalized.productLabel,
    item_description: first.normalized.itemDescription,
    category: first.normalized.category,
  };
  const pdfAgg = aggregateGroup(pdfSorted);
  const qbAgg = aggregateGroup(qbSorted);
  const seenConflicts = new Set();
  const overridden = edges
    .flatMap(({ pdfLine, qbLine }) => identityConflicts(pdfLine, qbLine))
    .filter((conflict) => {
      const key = `${conflict.field}|${conflict.pdf_value}|${conflict.qb_value}`;

      if (seenConflicts.has(key)) return false;

      seenConflicts.add(key);
      return true;
    });
  const isMatch = pairIsMatch(pdfAgg, qbAgg);
  const base = isMatch ? buildMatchedRow(group, pdfAgg, qbAgg) : buildDiscrepancyRow(group, pdfAgg, qbAgg);
  const reviews = edges.map(({ entry }) => entry.review);
  const latest = reviews.reduce((current, review) => (
    !current || String(review.created_at || '') > String(current.created_at || '') ? review : current
  ), null);
  const emails = [...new Set(reviews.map((review) => review.created_by_email).filter(Boolean))];
  const who = emails.length ? ` by ${emails.join(', ')}` : '';
  const isAlias = edges.every(({ entry }) => entry.scope !== 'THIS_PO');
  const isGroup = pdfSorted.length > 1 || qbSorted.length > 1;
  const groupText = isGroup
    ? ` Linked ${pdfSorted.length} vendor line(s) (${pdfAgg.lineRefs}) with ${qbSorted.length} QuickBooks line(s) (${qbAgg.lineRefs}); quantities and totals are added up.`
    : '';
  const scopeText = isAlias
    ? `Same product through an approved employee alias (PO ${latest.po_number}${who}).`
    : `Confirmed as the same product for this PO${who}.`;
  const overriddenText = overridden.length
    ? ` Attribute differences overridden by that decision: ${overridden.map((conflict) => `${conflict.field} (Vendor=${conflict.pdf_value}, QuickBooks=${conflict.qb_value})`).join(', ')}.`
    : '';

  return {
    row: withUnverified({
      ...base,
      match_type: 'EMPLOYEE_CONFIRMED',
      match_rule: isAlias ? 'APPROVED_EMPLOYEE_ALIAS' : isGroup ? 'EMPLOYEE_SAME_PRODUCT_THIS_PO_GROUP' : 'EMPLOYEE_SAME_PRODUCT_THIS_PO',
      overridden_differences: overridden.length ? overridden : undefined,
      employee_review: summarizeReview(latest),
      employee_links: isGroup
        ? edges.map(({ pdfLine, qbLine, entry }) => ({ pdf_line: String(pdfLine.line), qb_line: String(qbLine.line), ...summarizeReview(entry.review) }))
        : undefined,
      message: isMatch ? `${scopeText}${groupText}${overriddenText}` : `${base.message} ${scopeText}${groupText}${overriddenText}`,
    }, pdfSorted, qbSorted),
    isMatch,
  };
}

// Employee "same product" decisions are applied before the automatic comparison.
// On this PO each decision names a vendor line and a QuickBooks line; decisions that share a line
// form one group (1 vendor line : N QuickBooks lines, N : 1, or N : M).
{
  const refMatches = (line, ref) => normalizeReviewRefs(line.line) === normalizeReviewRefs(ref);
  const edges = [];
  const linkedLines = new Set();

  for (const entry of REVIEW_INDEX.confirmed.filter((candidate) => candidate.scope === 'THIS_PO')) {
    const [pdfKey, qbKey] = entry.pairKey.split('||');
    const pdfCandidates = residualPdf.filter((line) => descriptionKey(line.description) === pdfKey);
    const qbCandidates = residualQb.filter((line) => descriptionKey(line.description) === qbKey);
    // The named line first; if line numbers changed, a line with the same description not yet linked.
    const pdfLine = pdfCandidates.find((line) => refMatches(line, entry.review.pdf_line)) ||
      pdfCandidates.find((line) => !linkedLines.has(line)) || pdfCandidates[0];
    const qbLine = qbCandidates.find((line) => refMatches(line, entry.review.qb_line)) ||
      qbCandidates.find((line) => !linkedLines.has(line)) || qbCandidates[0];

    if (!pdfLine || !qbLine) continue;
    if (edges.some((edge) => edge.pdfLine === pdfLine && edge.qbLine === qbLine)) continue;

    edges.push({ pdfLine, qbLine, entry });
    linkedLines.add(pdfLine);
    linkedLines.add(qbLine);
  }

  const parent = new Map();
  const find = (line) => {
    let root = line;

    while (parent.get(root) !== root) root = parent.get(root);

    return root;
  };

  for (const { pdfLine, qbLine } of edges) {
    if (!parent.has(pdfLine)) parent.set(pdfLine, pdfLine);
    if (!parent.has(qbLine)) parent.set(qbLine, qbLine);

    parent.set(find(qbLine), find(pdfLine));
  }

  const components = new Map();

  for (const edge of edges) {
    const root = find(edge.pdfLine);
    const component = components.get(root) || { pdf: new Set(), qb: new Set(), edges: [] };

    component.pdf.add(edge.pdfLine);
    component.qb.add(edge.qbLine);
    component.edges.push(edge);
    components.set(root, component);
  }

  for (const component of components.values()) {
    employeeConfirmedRows.push(buildEmployeeConfirmedRow([...component.pdf], [...component.qb], component.edges));
  }

  residualPdf = residualPdf.filter((line) => !linkedLines.has(line));
  residualQb = residualQb.filter((line) => !linkedLines.has(line));
}

// Approved aliases from other POs pair one vendor line with one QuickBooks line; each line once.
for (const entry of REVIEW_INDEX.confirmed.filter((candidate) => candidate.scope !== 'THIS_PO')) {
  const [pdfKey, qbKey] = entry.pairKey.split('||');
  const pdfLine = residualPdf.find((line) => descriptionKey(line.description) === pdfKey);
  const qbLine = residualQb.find((line) => descriptionKey(line.description) === qbKey);

  if (!pdfLine || !qbLine) continue;

  employeeConfirmedRows.push(buildEmployeeConfirmedRow([pdfLine], [qbLine], [{ pdfLine, qbLine, entry }]));
  residualPdf = residualPdf.filter((line) => line !== pdfLine);
  residualQb = residualQb.filter((line) => line !== qbLine);
}

for (const line of residualPdf) {
  addGroup(groups, 'pdf', line);
}

for (const line of residualQb) {
  addGroup(groups, 'qb', line);
}

const matched_lines = [...bundleMatches];
const discrepancias = [...bypassBundleDiscrepancies, ...absHomeownerKeysDiscrepancies];
const comparison_rows = [...bundleMatches, ...bypassBundleDiscrepancies, ...absHomeownerKeysDiscrepancies];

function recordRow(row, isMatch) {
  if (isMatch) matched_lines.push(row);
  else discrepancias.push(row);

  comparison_rows.push(row);
}

for (const { row, isMatch } of employeeConfirmedRows) recordRow(row, isMatch);

const leftoverPdf = [];
const leftoverQb = [];

for (const group of [...groups.values()].sort((a, b) => String(a.product_key).localeCompare(String(b.product_key)))) {
  const { pairs, pdfOnly, qbOnly } = pairGroupLines(group.pdf, group.qb);
  const evaluatedPairs = pairs.map(({ pdfLine, qbLine }) => evaluatePair(group, pdfLine, qbLine));
  const everyLineMatched = (
    pdfOnly.length === 0 &&
    qbOnly.length === 0 &&
    evaluatedPairs.every((pair) => pair.isMatch)
  );

  if (!everyLineMatched && isBypassSplitGroup(group)) {
    const bypass = buildBypassHandingRow(group);
    recordRow(bypass.row, bypass.isMatch);
    continue;
  }

  // Identical products split differently on each side are compared as one combined quantity.
  if (!everyLineMatched && shouldAggregateGroup(group)) {
    const aggregated = buildAggregatedRow(group);
    recordRow(aggregated.row, aggregated.isMatch);
    continue;
  }

  for (const { row, isMatch } of evaluatedPairs) recordRow(row, isMatch);
  for (const line of pdfOnly) leftoverPdf.push({ group, line });
  for (const line of qbOnly) leftoverQb.push({ group, line });
}

const remainingPdf = [];
const remainingQb = [];

for (const component of buildCompatibleComponents(leftoverPdf, leftoverQb)) {
  if (component.pdf.length === 0 || component.qb.length === 0) {
    remainingPdf.push(...component.pdf);
    remainingQb.push(...component.qb);
    continue;
  }

  const group = pseudoGroup(component.pdf, component.qb);
  const oneToOne = pairCompatibleLeftovers(component.pdf, component.qb);
  const evaluated = oneToOne.pairs.map(({ pdf, qb }) => evaluatePair(pdf.group, pdf.line, qb.line, { compatible: true }));
  const oneToOneComplete = (
    oneToOne.remainingPdf.length === 0 &&
    oneToOne.remainingQb.length === 0 &&
    evaluated.every((pair) => pair.isMatch)
  );

  if (!oneToOneComplete && isBypassSplitGroup(group)) {
    const bypass = buildBypassHandingRow(group);
    recordRow(bypass.row, bypass.isMatch);
    continue;
  }

  // Identical products split differently and described in different detail: compare the combined quantity.
  if (!oneToOneComplete && componentCanAggregate(component, group)) {
    const aggregated = buildAggregatedRow(group);
    recordRow({
      ...aggregated.row,
      match_type: 'COMPATIBLE_AGGREGATED',
      match_rule: aggregated.isMatch ? 'COMPATIBLE_ATTRIBUTES_AGGREGATED' : aggregated.row.match_rule,
    }, aggregated.isMatch);
    continue;
  }

  for (const { row, isMatch } of evaluated) recordRow(row, isMatch);
  remainingPdf.push(...oneToOne.remainingPdf);
  remainingQb.push(...oneToOne.remainingQb);
}

const samePosition = pairSamePositionLeftovers(remainingPdf, remainingQb);

for (const { pdf, qb } of samePosition.pairs) {
  recordRow(buildSamePositionRow(pdf, qb), false);
}

for (const { group, line } of samePosition.remainingPdf) {
  recordRow(buildDiscrepancyRow(group, aggregateGroup([line]), aggregateGroup([])), false);
}

for (const { group, line } of samePosition.remainingQb) {
  recordRow(buildDiscrepancyRow(group, aggregateGroup([]), aggregateGroup([line])), false);
}

// Show the current employee decision on the row it was made for; flag it when the documents changed.
for (const row of comparison_rows) {
  if (row.employee_review) continue;

  const review = REVIEW_INDEX.poReviews.get(reviewKeyFor(row.pdf_line, row.qb_line));

  if (!review) continue;

  const changed = (
    (hasValue(review.pdf_description) && hasValue(row.pdf_description) && descriptionKey(review.pdf_description) !== descriptionKey(row.pdf_description)) ||
    (hasValue(review.qb_description) && hasValue(row.qb_description) && descriptionKey(review.qb_description) !== descriptionKey(row.qb_description))
  );

  row.employee_review = { ...summarizeReview(review), outdated: changed || undefined };
}

const rejected_pairs = [];

if (REVIEW_INDEX.rejected.size) {
  for (const pdfLine of pdfLines) {
    for (const qbLine of qbLines) {
      if (isRejectedPair(pdfLine, qbLine)) rejected_pairs.push({ pdf_line: String(pdfLine.line), qb_line: String(qbLine.line) });
    }
  }
}

// Audit trail (requirements part 1, door requirement 13): rules applied to the lines of each row.
const pdfLinesByRef = new Map(pdfLines.map((line) => [String(line.line ?? '').trim(), line]));
const qbLinesByRef = new Map(qbLines.map((line) => [String(line.line ?? '').trim(), line]));

function refsOf(value) {
  return String(value ?? '').split(',').map((ref) => ref.trim()).filter(Boolean);
}

for (const row of comparison_rows) {
  const rules = new Set();

  for (const ref of refsOf(row.pdf_line)) for (const rule of pdfLinesByRef.get(ref)?.normalized.appliedRules || []) rules.add(rule);
  for (const ref of refsOf(row.qb_line)) for (const rule of qbLinesByRef.get(ref)?.normalized.appliedRules || []) rules.add(rule);
  for (const conflict of row.description_differences || []) if (conflict.pending_alias_rule) rules.add(conflict.pending_alias_rule);

  if (rules.size) row.applied_rules = [...rules].sort();
}

const lineAttributes = {
  pdf: buildLineAttributes(pdfLines),
  qb: buildLineAttributes(qbLines),
};

function singleLineAttributes(side, lineRef) {
  const ref = String(lineRef ?? '').trim();

  if (!ref || ref.includes(',')) return null;

  return lineAttributes[side][ref] ?? null;
}

const ai_review_items = [
  ...discrepancias.filter((line) => (
    line.type === 'LINE_NOT_FOUND_IN_QB' ||
    line.type === 'LINE_NOT_FOUND_IN_PDF' ||
    line.type === 'LINE_MISMATCH' ||
    line.type === 'DESCRIPTION_MISMATCH'
  )).map((line) => ({
    ...line,
    pdf_attributes: singleLineAttributes('pdf', line.pdf_line),
    qb_attributes: singleLineAttributes('qb', line.qb_line),
  })),
  ...buildFinancialDescriptionConflicts(discrepancias),
];

const totalPdf = roundMoney(pdfData.sub_total ?? pdfLines.reduce((sum, line) => sum + line.amount, 0));
const totalQb = roundMoney(qbData.qb_total ?? qbLines.reduce((sum, line) => sum + line.amount, 0));
const totalsMatch = moneyMatch(totalPdf, totalQb);
const verified = discrepancias.length === 0 && totalsMatch;
const status = verified ? 'MATCH_TOTAL' : 'REVIEW';

const vendor = VENDOR;

const summary = {
  pdf_lines_count: pdfLines.length,
  qb_lines_count: qbLines.length,
  matched_lines_count: matched_lines.length,
  discrepancies_count: discrepancias.length,
  qty_mismatches_count: discrepancias.filter((line) => String(line.type).includes('QTY')).length,
  price_mismatches_count: discrepancias.filter((line) => String(line.type).includes('PRICE')).length,
  description_mismatches_count: discrepancias.filter((line) => line.type === 'DESCRIPTION_MISMATCH').length,
  pdf_not_in_qb: discrepancias.filter((line) => line.type === 'LINE_NOT_FOUND_IN_QB').length,
  qb_not_in_pdf: discrepancias.filter((line) => line.type === 'LINE_NOT_FOUND_IN_PDF').length,
  bundle_matches_count: bundleMatches.length,
  employee_confirmed_count: employeeConfirmedRows.length,
  abs_homeowner_keys_bundle_count: absHomeownerKeysRows.length,
  ai_review_items_count: ai_review_items.length,
  total_pdf: totalPdf,
  total_qb: totalQb,
  total_difference: roundMoney(totalPdf - totalQb),
  totals_match: totalsMatch,
};

return [{
  json: {
    po_number: pdfData.po_number || qbData.qb_po_number || null,
    supplier: pdfData.supplier || qbData.qb_vendor_name || null,
    vendor_key: vendor.key,
    vendor_canonical_name: vendor.name,
    normalization_rule_source: RULE_SOURCE,
    normalization_rules_load_error: input.normalization_rules_load_error || null,
    review_decisions_used: REVIEW_DECISION_ROWS.length,
    rejected_pairs,
    normalization_rules_applied: [...new Set(comparison_rows.flatMap((row) => row.applied_rules || []))]
      .sort()
      .map((ruleId) => NORMALIZATION_RULES.get(ruleId))
      .filter(Boolean)
      .map((rule) => ({
        rule_id: rule.rule_id,
        kind: rule.kind,
        normalized: rule.normalized,
        approval_status: rule.approval_status,
        approved_by: rule.approved_by ?? null,
        approval_date: rule.approval_date ?? null,
        version: rule.version,
      })),
    job: qbData.qb_job_name || null,
    phaseLots: qbData.qb_phase_lots || null,
    required_date: qbData.qb_required_date || null,
    order_date: pdfData.order_date || null,
    ship_date: pdfData.ship_date || null,
    totalPdf,
    totalQb,
    status,
    verified,
    final_status: status,
    final_verified: verified,
    message: verified
      ? 'PDF and QuickBooks match by product, quantity, unit price, and total.'
      : 'Review required. One or more product-level differences were found.',
    comparison_rules: [
      'MATCH only when normalized product description, quantity, unit price, and total match.',
      'A vendor CARPET CUT or CUSTOM CARPET CUT DIMENSION is the actual height and must equal the QuickBooks actual height exactly. A height stated as the door size (e.g. 6/7-1/4) may differ from the QuickBooks actual height by up to 1/8 inch; that difference is reported in unverified_attributes, never hidden. A nominal 6/8 or 8/0 is only grouped with the corresponding actual height.',
      'Width/height formats such as 2-8, 2/8, 2/10, 6-8, 6/8, 8-0, and 8/0 are normalized before comparison.',
      'S/B, SB, and SINGLE BORE normalize to SINGLE_BORE; D/B, DB, DBL BORE, and DOUBLE BORE normalize to DOUBLE_BORE.',
      '20min, 20/MIN, 20MIN, and APPLY 20MIN LABEL normalize to 20MIN_FIRE_LABEL.',
      'Explicit vendor metal handing (RH METAL, LH METAL, METAL HANDING, RIGHT/LEFT HAND METAL ACTIVE) is converted once to Valtrim wood handing for every product type; wood handing is never reversed. Therma-Tru and Timely entry units keep reverse hand logic.',
      'Louver doors are reconciled one-to-one by size, thickness, model/style, quantity, unit price, and total; missing QuickBooks LH/RH does not block a match.',
      'Lines with the same product key are paired one-to-one first. When that leaves differences and every line in the group states compatible attributes and one unit price per side, the group is compared as one combined quantity (one-to-many, many-to-one and many-to-many). Every source line is allocated once.',
      'Lines left unmatched are paired by compatible attributes (same door type, width, nominal height and no attribute stated by both sides in conflict) when quantity or unit price agrees. Attributes stated by only one source are reported as unverified_attributes.',
      'Schlage and Kwikset hardware is identified by manufacturer code (Schlage series such as J10 or JD60, Kwikset model such as 405 or 966), with manufacturer-specific finishes (Schlage 619 = SN = Satin Nickel, 622 = Matte Black; Kwikset 514 = Matte Black, 15 = Satin Nickel, 26 = US26). Location notes such as (@ GARAGE) and packaging suffixes do not change the product.',
      'Explicit door model differences remain DESCRIPTION_MISMATCH even when financial values match.',
      'When both sources state them, door width, actual height, thickness, core, material (MDF, PINE, FIBERGLASS, STEEL), bore prep (NO_BORE, SINGLE_BORE, DOUBLE_BORE), louver slat direction, and hand must match; a conflict is a DESCRIPTION_MISMATCH that names the attribute. Information missing on one side is not a conflict.',
      'A blank vendor price is unknown, never $0. The line becomes REQUIRES_CONFIRMATION instead of a match or a price mismatch.',
      'Matched PDF doors containing LOUVER/LOUVERED/LVR or a 1-3/4-inch thickness require a QuickBooks swing marker (SWING IN, SI, S/I, SWING OUT, SO, or S/O); a missing marker remains a match but creates an actionable warning during final cleanup.',
      'Vendor and manufacturer rules (requirements part 2, sections 5-13 and 20) are data with an ID, approval status and version (normalization_rules_applied). Only APPROVED rules change a comparison; input.normalization_rules from the database can approve, reject or add rules. Each row lists applied_rules.',
      'TM Cobb / Haley: TYCO7000 MIRROR = 2-SIDED MIRROR. Bypass doors listed LH and RH by the vendor combine into one QuickBooks quantity; LH must equal RH (BYPASS_HANDING_IMBALANCE otherwise); odd quantities or missing vendor hand require confirmation.',
      'Swing in Valtrim notation (S/I, S/O): louver doors take it from the slats (DOWN = S/O, UP = S/I); EL & EL non-louver doors convert OUTSWING = S/I and INSWING = S/O. A different or contradictory swing is a SWING DIRECTION MISMATCH.',
      'OREPac reversible doors (TS100, S100, S84800 and other non-CCR, non-1-Lite doors) ignore handing and combine LH and RH QuickBooks quantities; CCR and 1-Lite / LE doors keep handing validation.',
      'Book doors: vendor SQUARE EDGE, DBL BOTTOM = QuickBooks BOOK (preparation only; HC vs SC is still reported). Woodgrain 2PNL SQ = Carrara and Woodgrain BIPASS PREP / BORE THRU = Valtrim bypass S/B.',
      'Pending aliases (WDLL = #730, 2 PANEL CURVE TOP SMOOTH HC = Caiman) never match; a pair that differs only by a pending alias is REQUIRES_CONFIRMATION.',
      'Lines left unpaired that share door type, size and quantity, and are each other\'s only candidate, are compared attribute by attribute so the conflicting attribute is named instead of two MISSING PRODUCT rows.',
      'Employee decisions (requirements part 2, section 24): DIFFERENT_PRODUCT never lets the same vendor and QuickBooks descriptions be paired again (any PO of the vendor, including AI review). SAME_PRODUCT on this PO pairs the two lines even if attributes differ (listed in overridden_differences); quantity and price are still validated. A permanent alias applies to other POs only after approval.',
      'Same product plus same unit price but different quantity becomes QTY_MISMATCH.',
      'Same product plus same quantity but different unit price becomes PRICE_MISMATCH.',
      'Financial totals alone never create a product match.',
      'Bypass track lengths round up to the next whole stock foot (5-8 uses a 6-0 track). One QuickBooks track & hardware line equals one vendor track plus one two-door hardware kit per unit; a missing kit is MISSING_ASSEMBLY_COMPONENT and a combined price difference is a price mismatch.',
      'For American Building Supply only, CUT KEYS STANDARD plus SCHLAGE KEYBLANK with equal PDF quantities form one homeowner keys bundle. The shared quantity is compared once and is never summed; each net PDF unit price is derived from extended price divided by quantity, and the actual PDF extended prices are summed before comparison with the equivalent QuickBooks homeowner keys line.',
    ],
    normalization_dictionary: {
      size: ['2-8 = 2/8', '2-10 = 2/10', '6-8 = 6/8', '8-0 = 8/0', '80 inches = 6/8', '96 inches = 8/0'],
      prep: ['N/B = NB = NO BORE = NO_BORE', 'S/B = SB = SINGLE BORE = SINGLE_BORE', 'D/B = DB = DBL BORE = DOUBLE BORE = DOUBLE_BORE'],
      carpetCut: ['CARPET CUT 7\' 11-1/8" = CUSTOM CARPET CUT DIMENSION 7/11-1/8 = actual height 95.125 inches'],
      material: ['MDF', 'PINE', 'FIBERGLASS', 'STEEL'],
      slats: ['SLATS UP = LOUVERS UP', 'SLATS DOWN = LOUVERS DOWN'],
      handing: ['RH METAL = RIGHT HAND METAL ACTIVE = wood L', 'LH METAL = LEFT HAND METAL ACTIVE = wood R', 'RH WOOD = R', 'LH WOOD = L'],
      fire: ['20min Rating = 20MIN = 20/MIN = APPLY 20MIN LABEL = 20MIN_FIRE_LABEL'],
      casing: ['CSG = CASING', '120MUL = 120CSG = 120', '711 = 711'],
      productTypes: ['ENTRY_UNIT', 'INTERIOR_DOOR', 'INTERIOR_DOOR_LOUVER', 'PREFIT_JAMB', 'CASED_OPENING', 'BYPASS_TRACK', 'BYPASS_HARDWARE', 'BYPASS_BUNDLE', 'HARDWARE', 'ABS_HOMEOWNER_KEYS_BUNDLE', 'TRANSPORT'],
      hardwareFinishes: ['Schlage 619 = SN = SATIN NICKEL', 'Schlage 622 = MATTE BLACK', 'Kwikset 514 = MATTE BLACK', 'Kwikset 15 = SN = SATIN NICKEL', 'Kwikset 26 = US26'],
      hardwareSpelling: ['SOLTICE = SOLSTICE', 'SOL = SOLSTICE', 'LAT = LATITUDE', 'CEN = CENTURY'],
      bypassTrack: ['63050-04/05/06 = 4/5/6 ft aluminum bypass track', '39074G = 12-079-000 = two-door bypass hardware', 'stock feet = ceiling(installation inches / 12)'],
      louver: ['LOUVER = LOUVERED = LVR when the surrounding door identity also matches'],
      vendorModels: ['TYCO7000 MIRROR = TYCO 7000 MIRROR = 2_SIDED_MIRROR (TM Cobb, Haley)', 'WOODGRAIN 2PNL SQ = CARRARA', 'WDLL = #730 (pending verification)', '2 PANEL CURVE TOP SMOOTH HC = CAIMAN (pending verification)', 'TS100, S100, S84800, S2000 LE, S8000 LE, CCR are kept as model numbers'],
      compactSizes: ['2068 = 2/0 x 6/8', '2868 = 2/8 x 6/8', '3068 = 3/0 x 6/8', '3080 = 3/0 x 8/0', '268013/8 = 2/6 x 8/0 x 1-3/8', '80" = 6/8', '96" = 8/0'],
      book: ['SQUARE EDGE, DBL BOTTOM = SQ EDGE, DBL BOTTOM = SQ, FIBER, DOUBLE BOTTOM = BOOK'],
      swing: ['SLATS/LOUVERS DOWN = S/O', 'SLATS/LOUVERS UP = S/I', 'EL & EL OUTSWING = S/I (non-louver)', 'EL & EL INSWING = S/O (non-louver)'],
      jamb: ['MDF CSG = MDF CASING', 'F2480HCOL120CSG = casing profile 120', 'jamb depth difference up to 1/16 inch = unverified'],
      doorSwing: ['Required when the matched PDF door is LOUVER/LOUVERED/LVR or 1-3/4 inch thick', 'SWING IN = SI = S/I', 'SWING OUT = SO = S/O', 'Missing swing marker creates a warning without rejecting the match'],
    },
    dimension_tolerance_inches: ACTUAL_DIMENSION_TOL_INCHES,
    matched_lines,
    discrepancias,
    comparison_rows,
    warnings: [],
    ai_review_items,
    line_attributes: lineAttributes,
    ai_review_payload: {
      instruction: `Review only ambiguous description normalization using individual normalized and raw line descriptions. Do not override numeric mismatches. Do not aggregate repeated product keys or combine different products just because totals match. Explicit deterministic bundles, including American Building Supply homeowner keys, are resolved before AI review. Use pdf_attributes and qb_attributes: hand is already converted from vendor metal handing to wood handing, and a vendor carpet cut is the actual height. Never confirm a match when an attribute stated on both sides differs. Swing is already in Valtrim notation (louver slats control it; EL & EL OUTSWING = S/I). Pending aliases (WDLL = #730, Caiman) are never matches.`,
      items: ai_review_items,
    },
    summary,
    pdfData,
    qbData,
    reconciledAt: new Date().toISOString(),
  },
  binary,
}];
