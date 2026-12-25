// Keywords of a form whose value maps names to forms.
export const FORM_MAPS: ReadonlySet<string> = new Set(['properties', '$defs', 'definitions']);

// Keywords of a form whose value is a form, or a list of forms.
export const FORMS: ReadonlySet<string> = new Set([
  'items',
  'prefixItems',
  'additionalProperties',
  'anyOf',
  'oneOf',
  'allOf',
]);
