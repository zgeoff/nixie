import type { JsonObject, JsonValue } from '@heynixie/kernel';

// Keywords that nixie can't check an input against, and the one that asks for an argument to be
// sent in a header too, which nixie doesn't do.
const REFUSED: ReadonlySet<string> = new Set([
  'not',
  'if',
  'then',
  'else',
  'patternProperties',
  'propertyNames',
  'contains',
  'additionalItems',
  'dependencies',
  'dependentRequired',
  'dependentSchemas',
  'unevaluatedItems',
  'unevaluatedProperties',
  'x-mcp-header',
]);

// A server's form for a tool's input, with only the keywords nixie knows. Any other says nothing
// about the input, and one such as field would pass for a mark of nixie's own. Null for a form that
// nixie can't check. It leaves out each keyword in omitted too.
export function buildToolForm(
  form: JsonObject,
  omitted: ReadonlySet<string> = new Set(),
): JsonObject | null {
  const entries: [string, JsonValue][] = [];

  for (const [key, value] of Object.entries(form)) {
    if (REFUSED.has(key)) {
      return null;
    }

    const kept = omitted.has(key) ? undefined : buildKeyword(key, value, omitted);

    if (kept === null) {
      return null;
    }

    if (kept !== undefined) {
      entries.push([key, kept]);
    }
  }

  return Object.fromEntries(entries);
}

// Keywords whose value maps names to forms.
const FORM_MAPS: ReadonlySet<string> = new Set(['properties', '$defs', 'definitions']);

// Keywords whose value is a form, or a list of forms.
const FORMS: ReadonlySet<string> = new Set([
  'items',
  'prefixItems',
  'additionalProperties',
  'anyOf',
  'oneOf',
  'allOf',
]);

const KEPT: ReadonlySet<string> = new Set([
  '$schema',
  '$ref',
  'type',
  'title',
  'description',
  'enum',
  'const',
  'default',
  'examples',
  'format',
  'pattern',
  'required',
  'minLength',
  'maxLength',
  'minItems',
  'maxItems',
  'uniqueItems',
  'minProperties',
  'maxProperties',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
]);

// Undefined for a keyword to drop.
function buildKeyword(
  key: string,
  value: JsonValue,
  omitted: ReadonlySet<string>,
): JsonValue | null | undefined {
  if (FORM_MAPS.has(key)) {
    return isObject(value) ? buildFormMap(value, omitted) : null;
  }

  if (FORMS.has(key)) {
    return buildForms(value, omitted);
  }

  return KEPT.has(key) ? value : undefined;
}

function isObject(value: JsonValue): value is JsonObject {
  return typeof value === 'object' && value !== null && !isList(value);
}

function isList(value: JsonValue): value is readonly JsonValue[] {
  return Array.isArray(value);
}

function buildFormMap(map: JsonObject, omitted: ReadonlySet<string>): JsonObject | null {
  const entries: [string, JsonValue][] = [];

  for (const [name, form] of Object.entries(map)) {
    const kept = buildForms(form, omitted);

    if (kept === null) {
      return null;
    }

    entries.push([name, kept]);
  }

  return Object.fromEntries(entries);
}

function buildForms(value: JsonValue, omitted: ReadonlySet<string>): JsonValue | null {
  if (typeof value === 'boolean') {
    return value;
  }

  if (isList(value)) {
    const kept = value.map((form) => buildForms(form, omitted));

    return kept.includes(null) ? null : kept;
  }

  return isObject(value) ? buildToolForm(value, omitted) : null;
}
