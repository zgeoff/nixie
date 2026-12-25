import type { JsonObject } from '@heynixie/kernel';
import type { z } from 'zod';
import { jsonObjectSchema } from '../schema/json-object-schema.ts';
import { toCheckedSchema } from './to-checked-schema.ts';

// The schema that checks a call against a tool's form, or null when nixie can't build one. An argument
// that the form allows and doesn't name goes through, and the assistant reads the form itself.
export function toInputSchema(form: JsonObject): z.ZodType<JsonObject> | null {
  const checked = form['type'] === 'object' ? toCheckedSchema(form, jsonObjectSchema) : null;

  if (checked === null) {
    return null;
  }

  const schema = checked.schema;

  // oxlint-disable-next-line eslint/no-underscore-dangle -- Zod keeps this hook there
  schema._zod.toJSONSchema = () => ({ ...form });

  return schema;
}
