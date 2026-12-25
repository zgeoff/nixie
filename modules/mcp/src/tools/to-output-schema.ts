import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { FORMS, FORM_MAPS } from './constants.ts';
import { findFormPart } from './find-form-part.ts';
import { toFormCheck } from './to-form-check.ts';

// The schema that checks the data of an answer against a tool's form, or null when nixie can't build
// one. All of the data is text from outside, and a script reads its fields by the server's names.
export function toOutputSchema(form: JsonObject): z.ZodType<JsonValue> | null {
  const check = toFormCheck(form);

  if (check === null) {
    return null;
  }

  const shown = toInlinedForm(check.form);

  const fitting = z
    .json()
    .refine((data) => check.checker.isFitting(data), 'must fit the form that the server lists');

  // A refined schema can't show a form of its own, and a pipe can.
  const schema = z.unknown().pipe(fitting);

  // oxlint-disable-next-line eslint/no-underscore-dangle -- Zod keeps this hook there
  schema._zod.toJSONSchema = () => ({ ...shown, field: 'outside-text' });

  return schema;
}

// The form with each reference replaced by what it names, because the data is one field of a larger
// form, where a reference would lead elsewhere. It takes only a form that stays small so, because the
// work doubles with each part that names the next one twice.
function toInlinedForm(form: JsonObject): JsonObject {
  const inlined = toInlined(form, { form, open: new Set(['#']) });

  return isObject(inlined) ? inlined : {};
}

interface Place {
  readonly form: JsonObject;

  // The references that lead here. One that comes back shows as any value.
  readonly open: ReadonlySet<string>;
}

// Keywords that name a part or lead to one, which mean nothing once the parts are filled in.
const NAMING: ReadonlySet<string> = new Set([
  '$ref',
  '$defs',
  'definitions',
  '$id',
  '$anchor',
  '$dynamicRef',
  '$dynamicAnchor',
  '$recursiveRef',
  '$recursiveAnchor',
]);

function toInlined(value: JsonValue, place: Place): JsonValue {
  if (isList(value)) {
    return value.map((entry) => toInlined(entry, place));
  }

  if (!isObject(value)) {
    return value;
  }

  const own = Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !NAMING.has(key))
      .map(([key, part]) => [key, toInlinedKeyword(key, part, place)]),
  );

  const ref = value['$ref'];

  if (typeof ref !== 'string') {
    return own;
  }

  const named = toNamedPart(ref, place);

  if (Object.keys(own).length === 0) {
    return named;
  }

  // What stands beside a reference counts too.
  return { ...own, allOf: [...(isList(own['allOf']) ? own['allOf'] : []), named] };
}

function isList(value: JsonValue | undefined): value is readonly JsonValue[] {
  return Array.isArray(value);
}

function isObject(value: JsonValue): value is JsonObject {
  return typeof value === 'object' && value !== null && !isList(value);
}

function toInlinedKeyword(key: string, value: JsonValue, place: Place): JsonValue {
  if (FORM_MAPS.has(key) && isObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([name, form]) => [name, toInlined(form, place)]),
    );
  }

  // Any other keyword holds plain values, and null is one of them.
  return FORMS.has(key) ? toInlined(value, place) : value;
}

function toNamedPart(ref: string, place: Place): JsonValue {
  const part = place.open.has(ref) ? undefined : findFormPart(place.form, ref);

  return part === undefined
    ? {}
    : toInlined(part, { form: place.form, open: new Set([...place.open, ref]) });
}
