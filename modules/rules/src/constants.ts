export const RULE_LAPSED_KIND = 'rules.rule-lapsed';

// How often the lapse worker looks for an ask or deny rule that expired.
export const LAPSE_EVERY_MS = 60_000;

// How a rule names a list of places, such as @known. No address or host starts with @ and has no dot.
export const PLACE_LIST_NAME = /^@[a-z][a-z-]*$/u;
