import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { buildToolForm } from './build-tool-form.ts';
import { collectFormFaults } from './collect-form-faults.ts';
import { isBoundedForm } from './is-bounded-form.ts';

// A default would put a value there that nobody saw, and an example is no part of the check.
const UNCHECKED: ReadonlySet<string> = new Set(['default', 'examples']);

interface Checked<Value> {
  readonly schema: z.ZodType<Value>;

  // The part of the form that the schema checks, whose references end soon.
  readonly form: JsonObject;
}

// The schema that checks JSON of one kind against a server's form too, or null when nixie can't check
// the form.
export function toCheckedSchema<Value extends JsonValue>(
  form: JsonObject,
  json: z.ZodType<Value>,
): Checked<Value> | null {
  const checked = buildToolForm(form, UNCHECKED);

  if (checked === null || !isBoundedForm(checked)) {
    return null;
  }

  const fitting = json.superRefine((value, ctx) => {
    for (const fault of collectFormFaults(value, checked)) {
      ctx.addIssue({ code: 'custom', path: [...fault.path], message: fault.message });
    }
  });

  // Zod keeps a refined schema tied to the plain one, and fails to show it once its shown form is set.
  // A pipe has no such tie.
  return { schema: z.unknown().pipe(fitting), form: checked };
}
