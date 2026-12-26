import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { FORMS, FORM_MAPS } from './constants.ts';

// The keyword that asks for an argument to be sent in a header too, which nixie doesn't do.
const REFUSED = 'x-mcp-header';
const typeName = z.enum(['array', 'boolean', 'integer', 'null', 'number', 'object', 'string']);
const names = z.array(z.string());

// The other keywords that nixie knows, with what each may hold. A value of another type would make the
// model's provider refuse every tool of the turn.
const KEPT: Readonly<Record<string, z.ZodType>> = {
  $schema: z.unknown(),
  $id: z.string(),
  $ref: z.string(),
  $anchor: z.string(),
  $dynamicRef: z.string(),
  $dynamicAnchor: z.string(),
  $recursiveRef: z.string(),
  $recursiveAnchor: z.boolean(),
  nullable: z.boolean(),
  type: z.union([typeName, z.array(typeName).min(1)]),
  title: z.unknown(),
  description: z.unknown(),
  enum: z.array(z.unknown()),
  const: z.unknown(),
  default: z.unknown(),
  examples: z.unknown(),
  format: z.string(),
  pattern: z.string().refine(isPattern),
  required: names,
  dependentRequired: z.record(z.string(), names),
  minContains: z.number(),
  maxContains: z.number(),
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
    if (key === REFUSED) {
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

function isPattern(text: string): boolean {
  try {
    return new RegExp(text, 'u').source !== '';
  } catch {
    return false;
  }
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

  const kept = buildForms(key, value, omitted);

  return kept === null ? null : { value: kept };
}

// Keywords whose value is always a list of forms.
const FORM_LISTS: ReadonlySet<string> = new Set(['prefixItems', 'anyOf', 'oneOf', 'allOf']);

function buildForms(key: string, value: JsonValue, omitted: ReadonlySet<string>): JsonValue | null {
  if (FORM_MAPS.has(key)) {
    return isObject(value) ? buildFormMap(key, value, omitted) : null;
  }

  // An older form lists the forms of the first entries under items.
  if (isList(value)) {
    return FORM_LISTS.has(key) || key === 'items' ? buildFormList(value, omitted) : null;
  }

  return FORM_LISTS.has(key) ? null : buildForm(value, omitted);
}

function isObject(value: JsonValue): value is JsonObject {
  return typeof value === 'object' && value !== null && !isList(value);
}

function isList(value: JsonValue): value is readonly JsonValue[] {
  return Array.isArray(value);
}

function buildFormMap(
  key: string,
  map: JsonObject,
  omitted: ReadonlySet<string>,
): JsonObject | null {
  const entries: [string, JsonValue][] = [];

  for (const [name, form] of Object.entries(map)) {
    // An older form may list the names that a field needs beside it.
    const isNameList = key === 'dependencies' && names.safeParse(form).success;
    const kept = isNameList ? form : buildForm(form, omitted);

    if (kept === null || (key === 'patternProperties' && !isPattern(name))) {
      return null;
    }

    entries.push([name, kept]);
  }

  return Object.fromEntries(entries);
}

function buildForm(value: JsonValue, omitted: ReadonlySet<string>): JsonValue | null {
  if (typeof value === 'boolean') {
    return value;
  }

  return isObject(value) ? buildToolForm(value, omitted) : null;
}

function buildFormList(
  forms: readonly JsonValue[],
  omitted: ReadonlySet<string>,
): JsonValue | null {
  const kept = forms.map((form) => buildForm(form, omitted));

  return kept.length === 0 || kept.includes(null) ? null : kept;
}
