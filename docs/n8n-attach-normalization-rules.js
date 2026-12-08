// n8n node "Attach Normalization Rules" (runs after "Load Normalization Rules").
// Adds the rules from Supabase table public.normalization_rules and the employee review
// decisions from public.reconciliation_reviews to the PO item for "Reconcile PDF vs QB V2". If the rules could not be loaded, the PO item passes through
// unchanged and the reconciliation uses the rules built into its code
// (normalization_rule_source = DEFAULT, normalization_rules_load_error explains why).
const source = $('QuickBooks PO Found?1').first();
const loaded = $input.first()?.json || {};
const rules = Array.isArray(loaded.normalization_rules) ? loaded.normalization_rules : [];
const reviewDecisions = Array.isArray(loaded.review_decisions) ? loaded.review_decisions : [];
let loadError = null;

if (loaded.error) {
  loadError = String(loaded.error.message || loaded.error);
} else if (!rules.length) {
  loadError = 'No rules returned by public.normalization_rules.';
}

const json = { ...source.json };

if (rules.length) json.normalization_rules = rules;
if (reviewDecisions.length) json.review_decisions = reviewDecisions;
if (loadError) json.normalization_rules_load_error = loadError;

return [{ json, binary: source.binary }];
