import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { FORMS, FORM_MAPS } from './constants.ts';

// The keywords that say something of a value of each type, and nothing of any other value.
const KEYWORDS: Readonly<Record<string, readonly string[]>> = {
  string: ['pattern', 'minLength', 'maxLength', 'format'],
  number: ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf'],
  array: ['items', 'prefixItems', 'minItems', 'maxItems', 'uniqueItems'],
  object: ['properties', 'required', 'additionalProperties', 'minProperties', 'maxProperties'],
  boolean: [],
  null: [],
};

// Zod compiles a pattern without the u flag, and so reads these marks as plain letters.
const UNICODE_MARK = /\\(?:[pP]|u)\{/u;

// The same form for Zod to check, which reads no keyword of a part that names no type. Each such part
// becomes a choice of every type with its own keywords. A pattern that Zod would misread is left to the
// server.
export function toTypedForm(form: JsonObject): JsonObject {
  const kept = Object.fromEntries(
    Object.entries(addRequiredNames(form))
      .filter(
        ([key, value]) =>
          key !== 'pattern' || typeof value !== 'string' || !UNICODE_MARK.test(value),
      )
      .map(([key, value]) => [key, toTypedKeyword(key, value)]),
  );

  if (['type', 'enum', 'const', '$ref'].some((key) => Object.hasOwn(kept, key))) {
    return kept;
  }

  const all = kept['allOf'];

  // Zod skips a choice beside allOf too, so each stands as a part of its own.
  const parts = [
    ...(isList(all) ? all : []),
    ...['anyOf', 'oneOf'].map((key) => pickKeywords(kept, [key])),
    ...(isEmpty(pickKeywords(kept, Object.values(KEYWORDS).flat())) ? [] : [buildChoice(kept)]),
  ].filter((part) => typeof part === 'boolean' || (isObject(part) && !isEmpty(part)));

  return {
    ...pickKeywords(kept, ['$schema', '$defs', 'definitions']),
    ...(parts.length === 0 ? {} : { allOf: parts }),
  };
}

// Zod asks for a required field only when properties names it too.
function addRequiredNames(form: JsonObject): JsonObject {
  const required = form['required'];
  const properties = form['properties'] ?? {};

  if (!isList(required) || !isObject(properties)) {
    return form;
  }

  const unnamed = required
    .map(String)
    .filter((name) => !Object.hasOwn(properties, name))
    .map((name): [string, JsonValue] => [name, form['additionalProperties'] ?? true]);

  return unnamed.length === 0
    ? form
    : { ...form, properties: { ...properties, ...Object.fromEntries(unnamed) } };
}

function isList(value: JsonValue | undefined): value is readonly JsonValue[] {
  return Array.isArray(value);
}

function isObject(value: JsonValue): value is JsonObject {
  return typeof value === 'object' && value !== null && !isList(value);
}

function toTypedKeyword(key: string, value: JsonValue): JsonValue {
  if (FORM_MAPS.has(key) && isObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([name, form]) => [name, toTypedPart(form)]),
    );
  }

  return FORMS.has(key) ? toTypedPart(value) : value;
}

function toTypedPart(value: JsonValue): JsonValue {
  if (isList(value)) {
    return value.map((form) => toTypedPart(form));
  }

  return isObject(value) ? toTypedForm(value) : value;
}

function pickKeywords(form: JsonObject, keys: readonly string[]): JsonObject {
  return Object.fromEntries(Object.entries(form).filter(([key]) => keys.includes(key)));
}

function isEmpty(form: JsonObject): boolean {
  return Object.keys(form).length === 0;
}

function buildChoice(form: JsonObject): JsonObject {
  return {
    anyOf: Object.entries(KEYWORDS).map(([type, keys]) =>
      pickKeywords({ ...form, type }, ['type', ...keys]),
    ),
  };
}
