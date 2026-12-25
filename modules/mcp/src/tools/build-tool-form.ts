import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { FORMS, FORM_MAPS } from './constants.ts';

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

const typeName = z.enum(['array', 'boolean', 'integer', 'null', 'number', 'object', 'string']);

// The other keywords that nixie knows, with what each may hold. A value of another type would make the
// model's provider refuse every tool of the turn.
const KEPT: Readonly<Record<string, z.ZodType>> = {
  $schema: z.unknown(),
  $ref: z.string(),
  type: z.union([typeName, z.array(typeName)]),
  title: z.unknown(),
  description: z.unknown(),
  enum: z.array(z.unknown()),
  const: z.unknown(),
  default: z.unknown(),
  examples: z.unknown(),
  format: z.string(),
  pattern: z.string(),
  required: z.array(z.string()),
  minLength: z.number(),
  maxLength: z.number(),
  minItems: z.number(),
  maxItems: z.number(),
  uniqueItems: z.boolean(),
  minProperties: z.number(),
  maxProperties: z.number(),
  minimum: z.number(),
  maximum: z.number(),
  exclusiveMinimum: z.number(),
  exclusiveMaximum: z.number(),
  multipleOf: z.number(),
};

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

    const isKept = Object.hasOwn(KEPT, key) || FORMS.has(key) || FORM_MAPS.has(key);

    if (!isKept || omitted.has(key)) {
      continue;
    }

    const kept = buildKeyword(key, value, omitted);

    if (kept === null) {
      return null;
    }

    entries.push([key, kept.value]);
  }

  return Object.fromEntries(entries);
}

// A value of its own, because null is a value that a keyword can have.
interface Kept {
  readonly value: JsonValue;
}

function buildKeyword(key: string, value: JsonValue, omitted: ReadonlySet<string>): Kept | null {
  const plain = Object.hasOwn(KEPT, key) ? KEPT[key] : undefined;

  if (plain !== undefined) {
    return plain.safeParse(value).success ? { value } : null;
  }

  if (FORM_MAPS.has(key)) {
    const map = isObject(value) ? buildFormMap(value, omitted) : null;

    return map === null ? null : { value: map };
  }

  const forms = buildForms(value, omitted);

  return forms === null ? null : { value: forms };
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
