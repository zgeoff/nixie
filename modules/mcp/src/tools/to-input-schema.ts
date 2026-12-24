import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { jsonObjectSchema } from '../schema/json-object-schema.ts';
import { toCheckedSchema } from './to-checked-schema.ts';

// The schema that checks a call against a tool's form, or null when nixie can't build one. The model
// reads the form as it is.
export function toInputSchema(form: JsonObject): z.ZodType<JsonObject> | null {
  const checked = form['type'] === 'object' ? toCheckedSchema(form) : null;

  if (checked === null) {
    return null;
  }

  const schema = z.unknown().pipe(checked).pipe(jsonObjectSchema);

  // oxlint-disable-next-line eslint/no-underscore-dangle -- Zod keeps this hook there
  schema._zod.toJSONSchema = () => ({ ...form });

  return schema;
}
