import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { FORMS, FORM_MAPS } from './constants.ts';
import { findFormPart } from './find-form-part.ts';
import { toCheckedSchema } from './to-checked-schema.ts';

// The schema that checks the data of an answer against a tool's form, or null when nixie can't build
// one. All of the data is text from outside, and a script reads its fields by the server's names.
export function toOutputSchema(form: JsonObject): z.ZodType<JsonValue> | null {
  const checked = toCheckedSchema<JsonValue>(form, z.json());

  if (checked === null) {
    return null;
  }

  const shown = toInlinedForm(checked.form);
  const schema = checked.schema;

  // oxlint-disable-next-line eslint/no-underscore-dangle -- Zod keeps this hook there
  schema._zod.toJSONSchema = () => ({ ...shown, field: 'outside-text' });

  return schema;
}

// The form with each reference replaced by what it names, because the data is one field of a larger
// form, where a reference would lead elsewhere. It takes only a form whose references end soon, because
// the work doubles with each part that names the next one twice.
function toInlinedForm(form: JsonObject): JsonObject {
  const { $defs: _parts, definitions: _olderParts, ...shown } = form;
  const inlined = toInlined(shown, form);

  return isObject(inlined) ? inlined : {};
}

function toInlined(value: JsonValue | undefined, root: JsonObject): JsonValue {
  if (isList(value)) {
    return value.map((entry) => toInlined(entry, root));
  }

  if (!isObject(value)) {
    return value ?? {};
  }

  const ref = value['$ref'];

  return typeof ref === 'string'
    ? toInlined(findFormPart(root, ref), root)
    : Object.fromEntries(
        Object.entries(value).map(([key, part]) => [key, toInlinedKeyword(key, part, root)]),
      );
}

function isList(value: JsonValue | undefined): value is readonly JsonValue[] {
  return Array.isArray(value);
}

function isObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !isList(value);
}

function toInlinedKeyword(key: string, value: JsonValue, root: JsonObject): JsonValue {
  if (FORM_MAPS.has(key) && isObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([name, form]) => [name, toInlined(form, root)]),
    );
  }

  // Any other keyword holds plain values, and null is one of them.
  return FORMS.has(key) ? toInlined(value, root) : value;
}
