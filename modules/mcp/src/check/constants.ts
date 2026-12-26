// The keywords beside patternProperties under which cfworker checks every entry of a value, even past
// one that breaks the part.
export const ENTRY_KEYWORDS = [
  'additionalItems',
  'unevaluatedItems',
  'contains',
  'propertyNames',
  'additionalProperties',
  'unevaluatedProperties',
] as const;
