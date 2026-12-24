import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { jsonObjectSchema } from '../schema/json-object-schema.ts';
import { buildToolForm } from './build-tool-form.ts';
import { isBoundedForm } from './is-bounded-form.ts';

// Left to the server. A bad pattern could keep nixie busy for good, a default would put an argument
// in the call that nobody saw, and an example is no part of the check.
const UNCHECKED: ReadonlySet<string> = new Set(['pattern', 'default', 'examples']);

// The schema that checks a call against a tool's form, or null when nixie can't build one. The model
// reads the form as it is.
export function toInputSchema(form: JsonObject): z.ZodType<JsonObject> | null {
  const checked = buildToolForm(form, UNCHECKED);

  if (checked === null || checked['type'] !== 'object' || !isBoundedForm(checked)) {
    return null;
  }

  try {
    const schema = z.unknown().pipe(z.fromJSONSchema(checked)).pipe(jsonObjectSchema);

    // oxlint-disable-next-line eslint/no-underscore-dangle -- Zod keeps this hook there
    schema._zod.toJSONSchema = () => ({ ...form });

    return schema;
  } catch {
    return null;
  }
}
