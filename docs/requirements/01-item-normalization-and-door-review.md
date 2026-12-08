# Valtrim requirements — Part 1: Item normalization and door review

Source: first requirements text sent by Valtrim (received 2026-12-07). Kept verbatim in substance so the reconciliation work can always be checked against it.

## ABS — Vendor PO and QuickBooks item normalization

### 1. Objective
Prevent false discrepancies when the vendor and QuickBooks use different descriptions for the same material.

### 2. Normalization rules
- Ignore capitalization differences.
- Remove unnecessary spaces and punctuation.
- Recognize common spelling mistakes, such as "Soltice" versus "Solstice."
- Ignore location identifiers such as `(@ Garage)`, when they do not change the actual product.
- Recognize manufacturer abbreviations and alternative product descriptions.
- Recognize equivalent finish descriptions, such as `619`, `SN`, and `Satin Nickel` for Schlage.
- Match manufacturer part numbers whenever available.
- Combine quantities for identical normalized items within the same PO.

### 3. Example
The following descriptions represent the same product:
- PASSAGE SOLSTICE LEVER 619
- Schlage - Passage Soltice Lever (J10 SOL 619) SN (@ Garage)
- Schlage - Passage Soltice Lever (J10 SOL 619) SN

All three should map to the same normalized item:
`SCHLAGE | J10 SOL 619 | PASSAGE | SOLSTICE | SATIN NICKEL`

### 4. Quantity aggregation
For PO 33621:
- QuickBooks line 4: 10 units
- QuickBooks line 7: 29 units
- Normalized QuickBooks quantity: 39 units

The system must compare the combined quantity of 39 against the vendor's quantity, rather than comparing each QuickBooks line independently.

### 5. Error validation
Only flag a discrepancy after normalization and quantity aggregation if:
- Total quantities do not match.
- The actual product is different.
- The finish is different.
- The hardware function is different.
- The item is missing from either document.
- The unit price differs after unit-of-measure conversion.

### 6. Learning from corrections
When a user confirms that two descriptions represent the same product, save the relationship in a permanent item alias database so that future purchase orders containing those descriptions are matched automatically. Preserve the original descriptions and line numbers for auditing purposes.

### Important safeguards
The system must not incorrectly combine similar but different products.

| Description comparison | Result |
|---|---|
| Solstice vs. Soltice | Same item |
| Garage passage vs. regular passage, same SKU | Same item |
| 619 vs. Satin Nickel, same manufacturer | Same item |
| Passage vs. Privacy | Different item |
| Satin Nickel vs. Matte Black | Different item |

### Make the system learn from corrections
Whenever the purchasing department reviews an error, provide these options:

Example discrepancy review — Vendor: PASSAGE SOLSTICE LEVER 619 / QuickBooks: Passage Soltice Lever J10 SOL 619 (@ Garage) — Potential description mismatch
- Same product — remember permanently
- Different product — never match these
- Match for this PO only
- Needs further review

### Instruction for the engineer
We need to implement an intelligent product normalization system for vendor PDF and QuickBooks PO comparisons.

Instead of comparing descriptions as plain text, extract manufacturer, product type, function, style, finish, dimensions, and part number into structured attributes.

Create editable normalization dictionaries for spelling errors, abbreviations, finish codes, manufacturer names, and product aliases.

Location identifiers should not affect product matching when the actual material is identical.

Critical attributes such as function, finish, dimensions, and product model must match. AI similarity alone must not override conflicting product attributes.

Allow users to confirm that two descriptions are the same product and permanently save that correction to the database. Also save rejected matches to prevent recurring incorrect suggestions.

After normalization, aggregate all lines representing the same product within each PO before comparing quantities and prices.

The goal is for the system to improve with every correction and eliminate recurring false discrepancies without hiding real purchasing errors.

## Doors — review of 10 discrepancies

| # | PO | Qty | Differences identified | Recommended action |
|---|---|---|---|---|
| 1 | 33711 | 3 | MDF vs. Pine | Verify material |
| 2 | 33711 | 3 | MDF vs. Pine | Verify material |
| 3 | 33711 | 3 | MDF vs. Pine, right vs. left hand | Verify material and hand |
| 4 | 33714 | 3 | Right vs. left hand, material unspecified in QB | Verify handing |
| 5 | 33787 | 1 | WDLL vs. #730, right vs. left hand | Verify handing and model |
| 6 | 33843 | 1 | Single bore vs. no bore | Machining discrepancy |
| 7 | 34067 | 2 | Left vs. right hand | Verify handing |
| 8 | 34077 | 1 | Left vs. right hand, outswing vs. S/I | Verify hand and swing |
| 9 | 34080 | 1 | Left vs. right hand, outswing vs. S/I | Verify hand and swing |
| 10 | 34083 | 2 | Left vs. right hand, outswing vs. S/I | Verify hand and swing |

All 10 lines have matching quantities, totaling 20 doors. However, some of the description differences may represent legitimate manufacturing errors.

### Normalize door sizes
The vendor uses nominal door dimensions and specifies the actual height separately under the carpet cut instructions. QuickBooks uses actual door dimensions directly.

| Vendor nominal height | Vendor carpet cut | QuickBooks height | Result |
|---|---|---|---|
| 8/0 | 7' 11-1/8" | 7' 11-1/8" | Match |
| 8/0 | 7' 11-1/4" | 7' 11-1/4" | Match |
| 6/8 | 6' 7-1/4" | 6' 7-1/4" | Match |

The system should store nominal height and actual height separately, using the carpet cut dimension when comparing actual heights.

Convert all dimensions into inches:

| Original format | Normalized value |
|---|---|
| 2/0 or 2-0 | 24" |
| 2/8 or 2-8 | 32" |
| 2/10 or 2-10 | 34" |
| 3/0 or 3-0 | 36" |
| 7' 11-1/8" | 95.125" |
| 7/11-1/4" | 95.25" |
| 6/7-1/4" | 79.25" |
| 1-3/8" | 1.375" |

### Door terminology dictionary

| Vendor description | QuickBooks description | Normalized value |
|---|---|---|
| Louver/Louver | LVR/LVR | Full louver |
| Louver/Louver | Full louver | Full louver |
| WDLL | #730 | Full louver — subject to approved model mapping |
| No Bore | NB, N/B | No bore |
| Single Bore | SB, S/B | Single bore |
| Right Hand | RH, R | Right hand under the same convention |
| Left Hand | LH, L | Left hand under the same convention |
| Slats Up | Louvers Up | Slats up |
| Slats Down | Louvers Down | Slats down |
| Inswing | SI, S/I | Inswing, if confirmed |
| Outswing | SO, S/O | Outswing, if confirmed |
| 1 Lite Clear | Full 1-Lite Clear | One clear-glass lite |
| INTPREFIT | Interior Prefit | Interior prefit |

### Extract structured door attributes
Instead of comparing long descriptions, convert every door into a structured record. Example, PO 33787 (vendor line 1 / QuickBooks line 2):

| Attribute | Vendor | QB |
|---|---|---|
| Width | 34 in | 34 in |
| Actual height | 95.125 in | 95.125 in |
| Thickness | 1.375 in | 1.375 in |
| Style | Full louver | Full louver |
| Material | MDF | MDF |
| Bore | Single | Single |
| Slat direction | Down | Down |
| Handing | Right | Left |
| Swing | Outswing | SO |
| Quantity | 1 | 1 |

Model equivalency and handing remain subject to approved vendor mappings. This allows the software to identify the exact attribute causing the discrepancy rather than flagging the entire description.

### Discrepancy levels

| Discrepancy | Action |
|---|---|
| Capitalization, spacing, punctuation | Automatically normalize |
| Abbreviations | Automatically normalize using dictionary |
| Dimension formatting | Automatically convert |
| Nominal vs. actual height | Compare corresponding measurements |
| Additional vendor manufacturing details | Store separately; do not flag solely because QB omits them |
| Approved manufacturer model aliases | Automatically normalize |
| Missing critical information | Flag as unverified |
| Different handing | Apply approved vendor conversion or flag |
| Different door material | Flag |
| Different slat direction | Flag |
| Different bore preparation | Flag |
| Different actual dimensions | Flag |
| Different quantities | Flag |

### Door PO normalization requirements (for the engineer)
1. Create a category-specific normalization engine for comparing vendor door acknowledgments against QuickBooks purchase orders.
2. Extract structured door attributes instead of comparing full descriptions.
3. Convert all dimensions to numeric inches while preserving nominal dimensions, actual dimensions, and carpet cut dimensions separately.
4. Create editable dictionaries for door terminology, abbreviations, manufacturer models, machining instructions, and material aliases.
5. Create vendor-specific handing and swing conversion tables. Do not apply universal left-hand/right-hand reversal rules.
6. Separate additional manufacturing specifications from the primary product identity.
7. Preserve hinge locations, hinge preparation, bevel, bore dimensions, backset, latch preparation, and lock location for manufacturing validation.
8. Distinguish between missing information and conflicting information.
9. Flag individual conflicting attributes rather than flagging an entire description as incorrect.
10. Allow authorized employees to approve permanent normalization rules and product aliases.
11. Save previously approved and rejected matches to prevent recurring false discrepancies.
12. Aggregate identical normalized products before comparing quantities.
13. Preserve original descriptions, document line references, and the normalization rules applied for auditing.

AI should be used to extract attributes and suggest equivalencies. The approved normalization database and deterministic validation rules should control the final comparison.

Recommendation for Valtrim: create separate normalization rules for each major material category — doors, frames, jambs, hardware, hinges, shelving, moldings, and bath accessories. Each category has different critical attributes, and using one generic text-matching algorithm for everything will continue producing false discrepancies.
