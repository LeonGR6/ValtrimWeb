const item = $input.first();
const input = item.json || {};
const binary = item.binary || {};

const pdfData = input.pdfData || {};
const qbData = input.qbData || {};

const MONEY_TOL = 0.05;
const QTY_TOL = 0.0001;
const DIMENSION_TOL_INCHES = 0.125;
const ACTUAL_DIMENSION_TOL_INCHES = 1 / 32;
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
  if (/\bFIBERGLASS\b|\bFIBER\s*GLASS\b/.test(value)) found.add('FIBERGLASS');
  if (/\bSTEEL\b/.test(value)) found.add('STEEL');

  return singleFound(found);
}

function extractBorePrep(description) {
  const value = cleanText(description);
  const found = new Set();

  if (/(^|[^A-Z0-9])N\/B([^A-Z0-9]|$)|\bNB\b|\bNO\s+BORE\b|\b(?:RH|LH)NB\b/.test(value)) {
    found.add('NO_BORE');
  }

  if (/(^|[^A-Z0-9])S\/B([^A-Z0-9]|$)|\bSB\b|\bSINGLE\s+BORE\b/.test(value)) {
    found.add('SINGLE_BORE');
  }

  if (/(^|[^A-Z0-9])D\/B([^A-Z0-9]|$)|\bDB\b|\bDBL\s+BORE\b|\bDOUBLE\s+BORE\b/.test(value)) {
    found.add('DOUBLE_BORE');
  }

  return singleFound(found);
}

function extractSlatDirection(description) {
  const value = cleanText(description);
  const found = new Set();

  for (const match of value.matchAll(/\b(?:SLATS?|LOUVERS?)\s+(UP|DOWN)\b/g)) {
    found.add(match[1]);
  }

  return singleFound(found);
}

function extractPrimarySize(description) {
  const value = cleanText(description)
    .replace(/(\d)\s*'\s*/g, '$1-')
    .replace(/"/g, '');

  let match = value.match(
    /\b([1-9])\s*[/-]\s*(\d{1,2}(?:-\d+\/\d+)?)\s*X\s*([1-9])\s*[/-]\s*(\d{1,2}(?:-\d+\/\d+)?(?:\s+\d+\/\d+)?)\b/
  );

  if (!match) {
    match = value.match(
      /\b([1-9])\s*[/-]\s*(\d{1,2}(?:-\d+\/\d+)?)\s+([1-9])\s*[/-]\s*(\d{1,2}(?:-\d+\/\d+)?(?:\s+\d+\/\d+)?)\b/
    );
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

function extractTrackSize(description) {
  const rawValue = cleanText(description);
  const value = rawValue
    .replace(/(\d)\s*'\s*/g, '$1-')
    .replace(/"/g, '');

  let match = value.match(/\b([2-9])\/0\s+(?:ALUMINUM\s+)?(?:(?:BYPASS|BIPASS|BI-PASS)\s+)?TRACK\b/);
  if (match) return `${match[1]}-0`;

  match = value.match(/\b([2-9])\/0\s+TRACK\b/);
  if (match) return `${match[1]}-0`;

  match = value.match(/\b([2-9])-0\s+(?:ALUMINUM\s+)?(?:BYPASS|BIPASS|BI-PASS)\s+TRACK\b/);
  if (match) return `${match[1]}-0`;

  match = value.match(/\b([2-9])-0\s+TRACK\b/);
  if (match) return `${match[1]}-0`;

  match = rawValue.match(/\b([2-9])\s*'\s+(?:ALUMINUM\s+)?(?:BYPASS|BIPASS|BI-PASS)\s+TRACK\b/);
  if (match) return `${match[1]}-0`;

  match = value.match(/\b([2-9])-(?:ALUMINUM\s+)?(?:BYPASS|BIPASS|BI-PASS)\s+TRACK\b/);
  if (match) return `${match[1]}-0`;

  match = rawValue.match(/\b63050-0([2-9])\b/);
  if (match) return `${match[1]}-0`;

  match = value.match(/\b4530\s+([2-9])\s*'\b/);
  if (match) return `${match[1]}-0`;

  return null;
}

function extractJambDepth(description) {
  const value = cleanText(description).replace(/"/g, '');

  if (/\b4\s*-\s*9\/16\b/.test(value)) return '4-9/16';
  if (/\b5\s*-\s*1\/4\b/.test(value)) return '5-1/4';

  return null;
}

function extractThickness(description) {
  const value = cleanText(description).replace(/"/g, '');

  if (/\b1(?:\s*-\s*|\s+)3\/8\b/.test(value)) return '1-3/8';
  if (/\b1(?:\s*-\s*|\s+)3\/4\b/.test(value)) return '1-3/4';

  return null;
}

function extractCore(description) {
  const value = cleanText(description);

  if (/\bHC\b/.test(value)) return 'HC';
  if (/\bSC\b/.test(value)) return 'SC';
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

  const profileMatch = value.match(/\b(10[78]|120)(?:MUL|CSG)?\b/);
  if (profileMatch) return profileMatch[1];

  return null;
}

function extractCasingSize(description) {
  const value = cleanText(description).replace(/"/g, '');

  if (/\b1\s*-\s*5\/8\b/.test(value)) return '1-5/8';
  if (/\b2\s*-\s*1\/4\b/.test(value)) return '2-1/4';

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
    /\bS8000[\s-]*LE\b/.test(value)
  );
}

function extractDoorModel(description) {
  const value = cleanText(description);
  const s1Model = value.match(/\bS1([LR])CL\s*-?\s*FFLE\b/);

  if (s1Model) return `S1${s1Model[1]}CL-FFLE`;
  if (/\bS8000\s*-?\s*LE\b/.test(value)) return 'S8000LE';
  if (isLouverDescription(value) && /(?:#\s*|\b)730\b/.test(value)) return '730';

  return null;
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
  if (hasBypass && hasTrack && !hasHardware) return 'BYPASS_TRACK';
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
  if (/\bINTERIOR(?:\s+WOOD)?\s+DOOR\b|\bDOOR\s+ENTRY\b|\bCARRARA\b|\bHC\b|\b2PNL\b|\b2[\s-]PANEL\b|\bINTPREFIT\b|\b1[\s-]*LITE\b|\b1LT\b/.test(value)) return 'INTERIOR_DOOR';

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
  const category = detectCategory(description);
  const size = extractPrimarySize(description);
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
  const doorModel = extractDoorModel(description);
  const hand = side === 'pdf'
    ? normalizePdfHand(description, category)
    : extractHand(description);
  const trackSize = extractTrackSize(description);
  const jambDepth = extractJambDepth(description);
  const thickness = extractThickness(description) || (
    category === 'ENTRY_UNIT' && isThermaTruEntryDescription(description)
      ? '1-3/4'
      : null
  );
  const core = extractCore(description);
  const material = extractMaterial(description);
  const style = extractStyle(description);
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
  const comparison = {
    category,
    hand,
    raw_hand: rawHand,
    hand_converted: handConverted,
    width: comparisonWidth,
    actual_height: comparisonHeight,
    thickness: isDoor ? thickness : null,
    core: isDoor && (core === 'HC' || core === 'SC') ? core : null,
    material: isDoor ? extractComparisonMaterial(description) : null,
    bore_prep: isDoor ? extractBorePrep(description) : null,
    slat_direction: isDoor && isLouver ? extractSlatDirection(description) : null,
    door_model: doorModel,
    display: {
      hand: handConverted ? `${hand} (vendor metal hand ${rawHand} converted to wood hand ${hand})` : hand,
      width: comparisonWidth ? formatFeetInches(comparisonWidth) : null,
      actual_height: comparisonHeight ? formatFeetInches(comparisonHeight) : null,
    },
  };

  return {
    category,
    productType: category,
    comparison,
    isLouver,
    doorModel,
    productKey,
    productLabel,
    itemDescription: productLabel,
    normalizedDescription: productLabel,
    rawHand: extractHand(description),
    comparisonHand: hand,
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

function buildBundleMatch({ qbLine, trackLine, hardwareLine }) {
  const qty = qbLine.qty;
  const trackAmount = roundMoney(qty * trackLine.unitPrice);
  const hardwareAmount = roundMoney(qty * hardwareLine.unitPrice);
  const pdfTotal = roundMoney(trackAmount + hardwareAmount);

  return {
    status: 'MATCHED',
    match_type: 'MANY_PDF_TO_ONE_QB',
    match_rule: 'BYPASS_TRACK_HARDWARE_BUNDLE',
    product_key: qbLine.normalized.productKey,
    product_label: qbLine.normalized.productLabel,
    item_description: qbLine.normalized.itemDescription,
    pdf_line: joinValues([trackLine.line, hardwareLine.line]),
    pdf_item_id: joinValues([trackLine.item_id, hardwareLine.item_id]),
    pdf_item_description: joinValues([trackLine.item_description, hardwareLine.item_description], ' / '),
    pdf_description: joinValues([trackLine.description, hardwareLine.description], ' / '),
    pdf_qty: joinValues([qty, qty]),
    pdf_unit_price: joinValues([trackLine.unitPrice, hardwareLine.unitPrice]),
    pdf_extd_price: pdfTotal,
    qb_line: qbLine.line,
    qb_item_description: qbLine.item_description,
    qb_description: qbLine.description,
    qb_qty: qbLine.qty,
    qb_rate: qbLine.unitPrice,
    qb_amount: qbLine.amount,
    variance: roundMoney(pdfTotal - qbLine.amount),
    match_score: 100,
    match_similarity: 1,
    message: `${qbLine.normalized.productLabel} matched as track/hardware bundle.`,
    pdf_allocations: [
      {
        line: String(trackLine.line),
        item_id: trackLine.item_id,
        item_description: trackLine.item_description,
        description: trackLine.description,
        qty_used: qty,
        unit_price: trackLine.unitPrice,
        extd_price: trackAmount,
        source_qty: trackLine.qty,
      },
      {
        line: String(hardwareLine.line),
        item_id: hardwareLine.item_id,
        item_description: hardwareLine.item_description,
        description: hardwareLine.description,
        qty_used: qty,
        unit_price: hardwareLine.unitPrice,
        extd_price: hardwareAmount,
        source_qty: hardwareLine.qty,
      },
    ],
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

function matchBypassBundles(pdfLines, qbLines) {
  const matches = [];
  const bundleLines = qbLines.filter((line) => line.normalized.category === 'BYPASS_BUNDLE');

  for (const qbLine of bundleLines) {
    if (qbLine.used) continue;

    const trackSize = qbLine.normalized.trackSize;
    const trackLine = pdfLines.find((line) => (
      line.normalized.category === 'BYPASS_TRACK' &&
      !line.priceMissing &&
      line.normalized.trackSize === trackSize &&
      toNumber(line.remainingQty) >= qbLine.qty - QTY_TOL
    ));
    const hardwareLine = pdfLines.find((line) => (
      line.normalized.category === 'BYPASS_HARDWARE' &&
      !line.priceMissing &&
      toNumber(line.remainingQty) >= qbLine.qty - QTY_TOL
    ));

    if (!trackLine || !hardwareLine) continue;

    const expectedPdfTotal = roundMoney(qbLine.qty * trackLine.unitPrice + qbLine.qty * hardwareLine.unitPrice);

    if (!moneyMatch(expectedPdfTotal, qbLine.amount)) continue;

    matches.push(buildBundleMatch({ qbLine, trackLine, hardwareLine }));
    allocatePdfLine(trackLine, qbLine.qty);
    allocatePdfLine(hardwareLine, qbLine.qty);
    qbLine.used = true;
  }

  return matches;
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
  { field: 'door_model', discrepancy_class: 'PRODUCT MODEL MISMATCH' },
];

function comparisonDisplayValue(attributes, field) {
  return attributes?.display?.[field] ?? attributes?.[field];
}

function compareComparisonAttributes(pdfAttributes, qbAttributes) {
  if (!pdfAttributes || !qbAttributes) return [];

  const conflicts = [];

  for (const spec of COMPARISON_FIELDS) {
    const pdfValue = pdfAttributes[spec.field];
    const qbValue = qbAttributes[spec.field];

    if (!hasValue(pdfValue) || !hasValue(qbValue)) continue;

    const differs = spec.numeric
      ? Math.abs(Number(pdfValue) - Number(qbValue)) > ACTUAL_DIMENSION_TOL_INCHES
      : String(pdfValue) !== String(qbValue);

    if (differs) {
      conflicts.push({
        field: spec.field,
        pdf_value: comparisonDisplayValue(pdfAttributes, spec.field),
        qb_value: comparisonDisplayValue(qbAttributes, spec.field),
        discrepancy_class: spec.discrepancy_class,
      });
    }
  }

  return conflicts;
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
    `${conflict.discrepancy_class || 'DESCRIPTION MISMATCH'}: ${conflict.field} differs (Vendor=${conflict.pdf_value}, QuickBooks=${conflict.qb_value}).`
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

function buildDescriptionMismatchRow(group, pdfAgg, qbAgg, conflicts) {
  return {
    type: 'DESCRIPTION_MISMATCH',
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
    discrepancy_classes: conflictClasses(conflicts),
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

const pdfLines = (Array.isArray(pdfData.line_items) ? pdfData.line_items : []).map(normalizePdfLine);
const qbLines = (Array.isArray(qbData.qb_line_items) ? qbData.qb_line_items : []).map(normalizeQbLine);
const bypassBundleMatches = matchBypassBundles(pdfLines, qbLines);
const absHomeownerKeysRows = matchAmericanBuildingSupplyHomeownerKeysBundles(pdfLines, qbLines);
const absHomeownerKeysMatches = absHomeownerKeysRows.filter((row) => row.status === 'MATCHED');
const absHomeownerKeysDiscrepancies = absHomeownerKeysRows.filter((row) => row.status !== 'MATCHED');
const bundleMatches = [...bypassBundleMatches, ...absHomeownerKeysMatches];
const groups = new Map();

for (const line of residualPdfLines(pdfLines)) {
  addGroup(groups, 'pdf', line);
}

for (const line of qbLines.filter((qbLine) => !qbLine.used)) {
  addGroup(groups, 'qb', line);
}

const matched_lines = [...bundleMatches];
const discrepancias = [...absHomeownerKeysDiscrepancies];
const comparison_rows = [...bundleMatches, ...absHomeownerKeysDiscrepancies];

for (const group of [...groups.values()].sort((a, b) => String(a.product_key).localeCompare(String(b.product_key)))) {
  const { pairs, pdfOnly, qbOnly } = pairGroupLines(group.pdf, group.qb);

  for (const { pdfLine, qbLine } of pairs) {
    const pdfAgg = aggregateGroup([pdfLine]);
    const qbAgg = aggregateGroup([qbLine]);
    const conflicts = identityConflicts(pdfLine, qbLine);
    const isMatch = (
      conflicts.length === 0 &&
      qtyMatch(pdfAgg.qty, qbAgg.qty) &&
      hasValue(pdfAgg.unitPrice) &&
      hasValue(qbAgg.unitPrice) &&
      moneyMatch(pdfAgg.unitPrice, qbAgg.unitPrice) &&
      moneyMatch(pdfAgg.amount, qbAgg.amount)
    );
    const row = conflicts.length > 0
      ? buildDescriptionMismatchRow(group, pdfAgg, qbAgg, conflicts)
      : isMatch
        ? buildMatchedRow(group, pdfAgg, qbAgg)
        : buildDiscrepancyRow(group, pdfAgg, qbAgg);

    if (isMatch) matched_lines.push(row);
    else discrepancias.push(row);

    comparison_rows.push(row);
  }

  for (const pdfLine of pdfOnly) {
    const row = buildDiscrepancyRow(group, aggregateGroup([pdfLine]), aggregateGroup([]));
    discrepancias.push(row);
    comparison_rows.push(row);
  }

  for (const qbLine of qbOnly) {
    const row = buildDiscrepancyRow(group, aggregateGroup([]), aggregateGroup([qbLine]));
    discrepancias.push(row);
    comparison_rows.push(row);
  }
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

const vendor = resolveVendor();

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
      'Door slab dimensions are never rounded. A vendor CARPET CUT or CUSTOM CARPET CUT DIMENSION is the actual height and must equal the QuickBooks actual height; a nominal 6/8 or 8/0 without a carpet cut is only grouped with the corresponding actual height.',
      'Width/height formats such as 2-8, 2/8, 2/10, 6-8, 6/8, 8-0, and 8/0 are normalized before comparison.',
      'S/B, SB, and SINGLE BORE normalize to SINGLE_BORE; D/B, DB, DBL BORE, and DOUBLE BORE normalize to DOUBLE_BORE.',
      '20min, 20/MIN, 20MIN, and APPLY 20MIN LABEL normalize to 20MIN_FIRE_LABEL.',
      'Explicit vendor metal handing (RH METAL, LH METAL, METAL HANDING, RIGHT/LEFT HAND METAL ACTIVE) is converted once to Valtrim wood handing for every product type; wood handing is never reversed. Therma-Tru and Timely entry units keep reverse hand logic.',
      'Louver doors are reconciled one-to-one by size, thickness, model/style, quantity, unit price, and total; missing QuickBooks LH/RH does not block a match.',
      'Repeated product keys are paired one-to-one and are never aggregated, except for explicit deterministic bundle rules.',
      'Explicit door model differences remain DESCRIPTION_MISMATCH even when financial values match.',
      'When both sources state them, door width, actual height, thickness, core, material (MDF, PINE, FIBERGLASS, STEEL), bore prep (NO_BORE, SINGLE_BORE, DOUBLE_BORE), louver slat direction, and hand must match; a conflict is a DESCRIPTION_MISMATCH that names the attribute. Information missing on one side is not a conflict.',
      'A blank vendor price is unknown, never $0. The line becomes REQUIRES_CONFIRMATION instead of a match or a price mismatch.',
      'Matched PDF doors containing LOUVER/LOUVERED/LVR or a 1-3/4-inch thickness require a QuickBooks swing marker (SWING IN, SI, S/I, SWING OUT, SO, or S/O); a missing marker remains a match but creates an actionable warning during final cleanup.',
      'Same product plus same unit price but different quantity becomes QTY_MISMATCH.',
      'Same product plus same quantity but different unit price becomes PRICE_MISMATCH.',
      'Financial totals alone never create a product match.',
      'Bypass track plus hardware kit is an allowed automatic bundle match.',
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
      productTypes: ['ENTRY_UNIT', 'INTERIOR_DOOR', 'INTERIOR_DOOR_LOUVER', 'PREFIT_JAMB', 'CASED_OPENING', 'BYPASS_TRACK', 'BYPASS_HARDWARE', 'ABS_HOMEOWNER_KEYS_BUNDLE', 'TRANSPORT'],
      louver: ['LOUVER = LOUVERED = LVR when the surrounding door identity also matches'],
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
      instruction: `Review only ambiguous description normalization using individual normalized and raw line descriptions. Do not override numeric mismatches. Do not aggregate repeated product keys or combine different products just because totals match. Explicit deterministic bundles, including American Building Supply homeowner keys, are resolved before AI review. Use pdf_attributes and qb_attributes: hand is already converted from vendor metal handing to wood handing, and a vendor carpet cut is the actual height. Never confirm a match when an attribute stated on both sides differs.`,
      items: ai_review_items,
    },
    summary,
    pdfData,
    qbData,
    reconciledAt: new Date().toISOString(),
  },
  binary,
}];
