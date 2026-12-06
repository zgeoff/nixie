const valueTypes: Readonly<Record<string, 'array' | 'boolean' | 'number' | 'string'>> = {
  multipleOf: 'number',
  maximum: 'number',
  exclusiveMaximum: 'number',
  minimum: 'number',
  exclusiveMinimum: 'number',
  maxLength: 'number',
  minLength: 'number',
  maxItems: 'number',
  minItems: 'number',
  maxProperties: 'number',
  minProperties: 'number',
  maxContains: 'number',
  minContains: 'number',
  pattern: 'string',
  format: 'string',
  $ref: 'string',
  $anchor: 'string',
  $dynamicRef: 'string',
  $dynamicAnchor: 'string',
  $recursiveRef: 'string',
  $recursiveAnchor: 'boolean',
  uniqueItems: 'boolean',
  required: 'array',
  enum: 'array',
};

// A keyword whose value has the wrong type, such as a minLength of "2", is a fault in the schema
// that a check would read wrongly. Returns the type the keyword's value must have, or null when the
// value fits or the keyword has no fixed type.
export function findKeywordValueType(key: string, value: unknown): string | null {
  const type = Object.hasOwn(valueTypes, key) ? valueTypes[key] : undefined;

  if (type === undefined) {
    return null;
  }

  const fits = type === 'array' ? Array.isArray(value) : typeof value === type;

  return fits ? null : type;
}
