// Keywords of a form whose value maps names to forms. A name under dependencies may give a list of
// names in place of a form.
export const FORM_MAPS: ReadonlySet<string> = new Set([
  'properties',
  'patternProperties',
  'dependentSchemas',
  'dependencies',
  '$defs',
  'definitions',
]);

// Keywords of a form whose value is a form, or a list of forms.
export const FORMS: ReadonlySet<string> = new Set([
  'items',
  'prefixItems',
  'additionalItems',
  'unevaluatedItems',
  'contains',
  'additionalProperties',
  'unevaluatedProperties',
  'propertyNames',
  'anyOf',
  'oneOf',
  'allOf',
  'not',
  'if',
  'then',
  'else',
]);

// The steps that a form may be deep, with its references followed.
export const MAX_DEPTH = 200;
