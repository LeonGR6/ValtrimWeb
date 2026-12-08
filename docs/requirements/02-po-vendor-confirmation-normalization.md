# Valtrim requirements — Part 2: Purchase order and vendor confirmation normalization

Source: second requirements text sent by VALTRIM INC. after reviewing system errors (received 2026-12-08). Kept verbatim in substance; this is the controlling specification for the reconciliation engine.

**Objective:** Eliminate false discrepancies between vendor confirmations and QuickBooks purchase orders while continuing to identify actual purchasing, manufacturing, quantity and pricing errors.

## 1. General normalization rules
The system must not compare entire product descriptions as plain text. It must extract product attributes, normalize them and compare the actual material being purchased.

Automatically normalize: capitalization; extra spaces and punctuation; common misspellings; manufacturer abbreviations; approved alternative product names; approved manufacturer part number variations; different dimension formats; equivalent finish descriptions; vendor-specific terminology; location identifiers that do not change the product.

Preserve the original descriptions and line numbers for auditing.

## 2. Quantity and line aggregation
Vendors and QuickBooks may combine or separate identical products differently. The system must support:
- One PDF line matching one QuickBooks line.
- One PDF line matching multiple QuickBooks lines.
- Multiple PDF lines matching one QuickBooks line.
- Multiple PDF lines matching multiple QuickBooks lines.

Example: vendor confirmation 4 electronic deadbolts; QuickBooks line 1: 2 deadbolts, line 2: 1 deadbolt, line 3: 1 deadbolt. The system must combine the three QuickBooks lines and compare the total quantity of 4.

Only aggregate items with equivalent product identities and applicable specifications within the same PO.

## 3. Door dimension normalization
Convert all dimensions to numeric inches.

| Description | Normalized dimension |
|---|---|
| 2/0, 2-0 | 24 inches |
| 2/4, 2-4 | 28 inches |
| 2/6, 2-6 | 30 inches |
| 2/8, 2-8 | 32 inches |
| 2/10, 2-10 | 34 inches |
| 3/0, 3-0 | 36 inches |
| 6/8, 6-8, 80" | 80 inches |
| 8/0, 8-0, 96" | 96 inches |
| 2068 | 24 × 80 inches |
| 2868 | 32 × 80 inches |
| 3068 | 36 × 80 inches |
| 3080 | 36 × 96 inches |
| 7/11-1/8 | 95.125 inches |
| 7/11-1/4 | 95.25 inches |
| 7/10-1/2 | 94.5 inches |
| 6/7-1/4 | 79.25 inches |
| 1-3/8" | 1.375 inches |
| 1-3/4" | 1.75 inches |

Store nominal dimensions and actual manufactured dimensions separately. When a vendor specifies a carpet cut or custom door height, compare that dimension against the actual height in QuickBooks. Do not round door slab dimensions or automatically disregard dimensional differences.

## 4. General door terminology

| Vendor description | Valtrim terminology |
|---|---|
| HC | Hollow Core |
| SC | Solid Core |
| NB, N/B | No Bore |
| SB, S/B | Single Bore |
| DB, D/B | Double Bore |
| HP | Hinge Prep |
| BIPASS | BYPASS |
| LVR/LVR | Full Louver |
| LOUVER/LOUVER | Full Louver |
| 2PNL SQ | 2 Panel Square |
| 2 PANEL CURVE TOP | 2 Panel Arch Top |
| INTPREFIT | Interior Prefit |

Product names must also be mapped using approved manufacturer and vendor aliases. Do not assume that all doors with similar panel designs are the same manufacturer's product.

## 5. TM Cobb and Haley — Mirror doors

| Vendor terminology | Valtrim terminology |
|---|---|
| TYCO7000 MIRROR | 2-Sided Mirror |
| TYCO 7000 MIRROR | 2-Sided Mirror |
| IS-1 mirror door | 2-Sided Mirror |

Apply this rule specifically to TM Cobb and Haley mirror doors. Do not interpret IS-1 as a mirror door when it appears as a handing designation for an unrelated door. Continue validating door dimensions, thickness, machining, quantity and price.

## 6. TM Cobb and Haley — Bypass door handing
TM Cobb and Haley separate bypass doors into left-hand and right-hand doors. Valtrim combines the quantities in QuickBooks. For each matching bypass door model and size, the vendor must provide equal quantities of left-hand and right-hand doors.

| QB quantity | Required vendor LH | Required vendor RH |
|---|---|---|
| 2 | 1 | 1 |
| 4 | 2 | 2 |
| 6 | 3 | 3 |
| 8 | 4 | 4 |
| 10 | 5 | 5 |
| 12 | 6 | 6 |

Examples: QB 8, vendor 4 LH and 4 RH: MATCH. QB 8, vendor 5 LH and 3 RH: HANDING ERROR. QB 8, vendor 4 LH and 3 RH: QUANTITY ERROR.

Validate handing separately for every door size, model, core, thickness and machining configuration. Do not balance handing across different door sizes. Odd quantities or missing vendor handing must be flagged for review. PO comparison quantities are individual door slabs, not pairs.

## 7. EL & EL — Metal handing conversion
EL & EL uses metal handing in its confirmations. Valtrim uses wood handing. Read the actual description before deciding whether to reverse the handing.

Metal indicators: METAL HAND, METAL HANDING, METAL ACTIVE, RH METAL, LH METAL.

| Vendor description | Valtrim wood handing |
|---|---|
| RH METAL | L |
| LH METAL | R |
| RIGHT HAND METAL ACTIVE | L |
| LEFT HAND METAL ACTIVE | R |
| RH WOOD | R |
| LH WOOD | L |

Only reverse handing when metal handing is explicitly specified. Do not reverse handing when the vendor specifies wood handing. If the handing convention cannot be determined, flag it for review. Never reverse the handing twice.

## 8. EL & EL — Swing direction
For non-louver doors:

| EL & EL | Valtrim |
|---|---|
| OUTSWING | S/I |
| INSWING | S/O |

For louver doors, override this rule using the slat orientation requirements in Section 9.

## 9. Louver doors — Slat orientation
For louver doors, determine swing direction from the slat orientation.

| Vendor description | Valtrim |
|---|---|
| SLATS DOWN | S/O |
| LOUVERS DOWN | S/O |
| SLATS UP | S/I |
| LOUVERS UP | S/I |

Ignore EL & EL's INSWING and OUTSWING terminology when comparing louver doors. Slat orientation is the controlling attribute. If the orientation is missing or contradictory, flag it for review. Continue independently validating handing, bore, material and dimensions.

## 10. OREPac — Reversible and handed doors
OREPac only requires handing validation for CCR and 1-Lite doors. Identify 1-Lite doors by their product descriptions and applicable model numbers, including S2000 and S8000 with LE designations.

| Product | Handing validation |
|---|---|
| CCR | Required |
| S2000 1-Lite / LE | Required |
| S8000 1-Lite / LE | Required |
| TS100 Traditional Steel | Not required |
| S100 Smooth Star Flush | Not required |
| S84800 Craftsman Shaker | Not required |
| Other reversible doors | Not required |

For reversible doors: ignore handing differences; ignore installation swing differences; combine left-hand and right-hand QuickBooks quantities; do not generate an error because OREPac does not specify handing. For CCR and 1-Lite doors, continue validating handing. Preserve LE glass specifications. Do not combine different glass configurations.

## 11. OREPac — Product terminology

| Vendor description | Valtrim description |
|---|---|
| TRAD ST | Traditional Steel |
| TS100 TRAD ST Flush | Therma-Tru TS100 Metal Flush |
| SS | Smooth Star |
| DB | Double Bore |
| HP | Hinge Prep |
| S84800 SS Craftsman Shaker | Smooth Star Craftsman Shaker S84800 |

Preserve the actual manufacturer model numbers.

## 12. Book doors
When QuickBooks contains BOOK in its description, recognize the following vendor preparation description as equivalent:

| Vendor description | Valtrim description |
|---|---|
| SQUARE EDGE, DBL BOTTOM | BOOK |
| SQUARE EDGE, DOUBLE BOTTOM | BOOK |
| SQ EDGE, DBL BOTTOM | BOOK |

This equivalency concerns door preparation only. Do not ignore hollow-core versus solid-core differences because a door is a book door.

## 13. Carrara and other door model aliases
Create vendor-specific product aliases. Examples:

| Vendor description | Valtrim description |
|---|---|
| 2PNL SQ | Carrara, for the approved vendor product |
| 2 PANEL SQUARE TOP | Carrara, for the approved vendor product |
| 2 PANEL CURVE TOP SMOOTH HC | Caiman, after model verification |
| WDLL MDF LOUVER/LOUVER | MDF #730 Full Louver, after model verification |

For the reviewed Carrara bypass items, recognize BIPASS PREP / BORE THRU as the corresponding Valtrim bypass bore preparation. Do not globally treat every bore-through operation as equivalent to a regular single bore. Do not universally map similar panel designs to a specific manufacturer's model.

## 14. Schlage hardware normalization
The following descriptions represent the same product: PASSAGE SOLSTICE LEVER 619; Schlage Passage Soltice Lever (J10 SOL 619) SN; Schlage Passage Soltice Lever (J10 SOL 619) SN (@ Garage).

Canonical product: SCHLAGE J10 SOL 619 — SOLSTICE PASSAGE LEVER — SATIN NICKEL.

Normalize Soltice to Solstice. Ignore location descriptions such as @ Garage when the actual hardware is identical. Combine identical hardware quantities. Example: 10 garage passage levers plus 29 regular passage levers equals 39 identical passage levers.

## 15. Kwikset hardware normalization
Approved SKU equivalencies:

| Vendor SKU | QuickBooks SKU |
|---|---|
| 918CNTZW700-514S | 918CNT ZW700LR SMT 514 |
| 966LRLRDTRH-514.UNIV | 966LRL-RDT-RH-514 |

The first product is the Contemporary Electronic Smart Deadbolt with Z-Wave technology in Matte Black. The second product is the Ladera Right-Hand Interior Handleset Trim with Round Rose in Matte Black.

Normalize approved differences in part number formatting. Do not universally remove SKU suffixes because they may identify important product specifications. Aggregate duplicate lines before comparing quantities and prices.

## 16. Hardware finish normalization
Create manufacturer-specific finish dictionaries.

| Manufacturer | Equivalent descriptions |
|---|---|
| Schlage | 619, SN, Satin Nickel |
| Schlage | 622, Matte Black |
| Kwikset | 514, Matte Black |

Finish mappings must be manufacturer-specific. Never consider different actual finishes equivalent.

## 17. Bypass track and hardware terminology

| Vendor description | Valtrim description |
|---|---|
| ALUMINUM BIPASS TRACK | Aluminum Bypass Track |
| 2-DOOR BYPASS HARDWARE | Bypass Hardware |
| 2-DOOR BIPASS HARDWARE NO FINGER PULL | Corresponding two-door hardware kit |

Vendor part numbers:

| Part number | Product |
|---|---|
| 63050-04 | 4-foot aluminum bypass track |
| 63050-05 | 5-foot aluminum bypass track |
| 63050-06 | 6-foot aluminum bypass track |
| 39074G / 12-079-000 | Two-door bypass hardware |

Recognize vendor product number 4530 with its applicable track length. Use approved vendor-specific aliases when a vendor's shorter track description represents the complete Valtrim track-and-hardware item. Do not automatically assume all standalone tracks include hardware.

## 18. Bypass track length rounding
Always round bypass track lengths up to the next whole foot when additional inches are specified.

| QuickBooks dimension | Vendor stock length |
|---|---|
| 4-0 | 4 feet |
| 4-1 through 4-11 | 5 feet |
| 5-0 | 5 feet |
| 5-1 through 5-11 | 6 feet |
| 6-0 | 6 feet |
| 6-1 through 6-11 | 7 feet |
| 7-0 | 7 feet |
| 7-1 through 7-11 | 8 feet |

Formula: stock length in feet = ceiling(actual length in inches ÷ 12). Do not round exact whole-foot dimensions up an additional foot. Apply this rule to bypass tracks only, not door slabs, jambs or other products requiring exact dimensions. Preserve the original installation dimension.

## 19. Bypass track and hardware assemblies
Vendors frequently separate track and hardware into individual lines, while Valtrim combines them. One standard bypass assembly consists of one aluminum bypass track and one corresponding two-door bypass hardware kit.

Example: QuickBooks: 5-8 TRACK & HARDWARE, quantity 2, total $53.76. Vendor: 6-foot aluminum track, quantity 2, total $44.06; two-door bypass hardware, quantity 2, total $9.70. Normalized vendor assembly: quantity 2 assemblies, total $53.76. Result: MATCH.

The system must compare complete assemblies rather than adding component quantities together. Two tracks plus two hardware kits equal two assemblies, not four assemblies. Preserve any required wheels, blocks, guides and finger-pull specifications.

## 20. Prefit jamb assemblies
Normalize common jamb terminology.

| Vendor description | Valtrim description |
|---|---|
| PREFIT JAMB SET | Prefit Jamb |
| MDF CSG | MDF Casing |
| MDF PRIMED JAMB | Primed MDF Jamb |
| RH WOOD | Hand R |
| LH WOOD | Hand L |

Compare: door opening width and height; jamb depth; jamb material; casing profile and width; handing; hinge requirements; quantity; price.

Additional manufacturing instructions such as pin-nailing stops should not generate discrepancies merely because they are absent from the shorter QuickBooks description. Where the vendor combines door and jamb pricing, compare the complete door-and-jamb assembly value. Only apply bundled pricing when the vendor's pricing structure has been confirmed. Blank prices must not automatically be treated as zero or included in another item.

## 21. Critical specifications that must not be ignored
When applicable: manufacturer; product model; material; hollow core versus solid core; door width; actual door height; door thickness; handing; swing direction; louver orientation; bore preparation; fire rating; glass type; hardware function; hardware finish; smart lock technology; required assembly components; quantity; unit price; extended price.

Only approved vendor-specific exceptions may override a difference in these attributes. Matching prices alone do not prove that products are identical.

## 22. Discrepancy classifications
Replace general description mismatches with specific results: MATCH; PRODUCT MODEL MISMATCH; QUANTITY MISMATCH; UNIT PRICE MISMATCH; EXTENDED PRICE MISMATCH; DIMENSION MISMATCH; HANDING MISMATCH; BYPASS HANDING IMBALANCE; MATERIAL MISMATCH; CORE TYPE MISMATCH; BORE PREPARATION MISMATCH; FINISH MISMATCH; MISSING PRODUCT; MISSING ASSEMBLY COMPONENT; REQUIRES CONFIRMATION.

A shorter description is not automatically a discrepancy. Distinguish between conflicting information and information that is simply not stated.

## 23. Permanent normalization database
Create a centralized, editable database for: vendor-specific rules; manufacturer-specific rules; approved SKU aliases; product description aliases; common spelling corrections; finish codes; dimension conversions; handing conversions; product assemblies; approved exceptions; rejected product matches.

Each rule should include: unique rule ID; applicable manufacturer or vendor; product category; original description or attribute; normalized value; applicable conditions; exceptions; approval status; approval date; approved by; rule version.

Authorized Valtrim employees must be able to add and update rules without requiring the engineer to modify the source code.

## 24. Learning from corrections
When an employee reviews a discrepancy, provide the following options:
- Same product — permanently remember.
- Same product — match this PO only.
- Different product — never automatically match.
- Missing information — requires confirmation.
- Actual purchasing error.

Approved corrections must be saved to the database and used during future comparisons. Allow previously processed POs to be reprocessed using the latest approved rules. Do not allow AI suggestions to automatically become permanent rules without approval.

## 25. AI and comparison engine
AI should extract product information from vendor PDFs and QuickBooks descriptions and suggest possible product equivalencies. The deterministic normalization engine must control the final comparison.

Processing order:
1. Extract PDF and QuickBooks line items.
2. Identify the vendor and product category.
3. Extract structured product attributes.
4. Apply approved vendor and manufacturer rules.
5. Normalize product identity and dimensions.
6. Apply handing and swing conversions.
7. Group identical items.
8. Build applicable material assemblies.
9. Compare specifications, quantities and prices.
10. Report actual discrepancies and unresolved information.
11. Save authorized employee corrections.
12. Reprocess affected purchase orders when necessary.

Every matched source line must be allocated only once. Never reuse the same quantity to satisfy multiple purchase order lines.

The ultimate goal is to eliminate recurring false discrepancies while preserving the ability to identify actual purchasing errors.

## Vendor-specific rules at a glance

| Vendor / Manufacturer | Rule | Normalization |
|---|---|---|
| TM Cobb | Mirror doors | TYCO7000 / IS-1 = 2-Sided Mirror |
| Haley | Mirror doors | TYCO7000 / IS-1 = 2-Sided Mirror |
| TM Cobb | Bypass doors | 50% LH / 50% RH |
| Haley | Bypass doors | 50% LH / 50% RH |
| EL & EL | Metal handing | Reverse RH/LH when metal handing is specified |
| EL & EL | Wood handing | Do not reverse |
| EL & EL | Non-louver swing | Outswing = S/I; Inswing = S/O |
| EL & EL | Louver doors | Slats down = S/O; Slats up = S/I |
| OREPac | Reversible doors | Ignore handing and aggregate |
| OREPac | CCR doors | Validate handing |
| OREPac | S2000 / S8000 1-Lite LE | Validate handing |
| Schlage | Solstice passage | Normalize descriptions and aggregate quantities |
| Kwikset | Electronic deadbolt | Approved SKU equivalency |
| Kwikset | Ladera interior trim | Approved SKU equivalency; preserve handing |
| Applicable door vendors | Book doors | Square Edge, Double Bottom = BOOK |
| All bypass track vendors | Track sizing | Round up to next whole foot |
| All applicable vendors | Assemblies | Combine equivalent components |
| All vendors | Duplicate lines | Aggregate identical products |
