import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { jsonObjectSchema } from '../schema/json-object-schema.ts';
import { toFormCheck } from './to-form-check.ts';

// The schema that checks a call against a tool's form, or null when nixie can't build one. An argument
// that the form allows and doesn't name goes through, and the assistant reads the form itself.
export function toInputSchema(form: JsonObject): z.ZodType<JsonObject> | null {
  const check = form['type'] === 'object' ? toFormCheck(form) : null;

  if (check === null) {
    return null;
  }

  const fitting = jsonObjectSchema.superRefine((input, ctx) => {
    for (const fault of check.checker.collectFaults(input)) {
      ctx.addIssue({ code: 'custom', path: [...fault.path], message: fault.message });
    }
  });

  // Zod keeps a refined schema tied to the plain one, and fails to show it once its shown form is set.
  // A pipe has no such tie.
  const schema = z.unknown().pipe(fitting);

  // oxlint-disable-next-line eslint/no-underscore-dangle -- Zod keeps this hook there
  schema._zod.toJSONSchema = () => ({ ...form });

  return schema;
}
