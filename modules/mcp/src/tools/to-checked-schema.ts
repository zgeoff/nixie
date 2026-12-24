import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { buildToolForm } from './build-tool-form.ts';
import { isBoundedForm } from './is-bounded-form.ts';

// Left to the server. A bad pattern could keep nixie busy for good, a default would put a value there
// that nobody saw, and an example is no part of the check.
const UNCHECKED: ReadonlySet<string> = new Set(['pattern', 'default', 'examples']);

interface Checked {
  readonly schema: z.ZodType;

  // The part of the form that the schema checks, whose references end soon.
  readonly form: JsonObject;
}

// The schema that checks a value against a server's form, or null when nixie can't build one.
export function toCheckedSchema(form: JsonObject): Checked | null {
  const checked = buildToolForm(form, UNCHECKED);

  if (checked === null || !isBoundedForm(checked)) {
    return null;
  }

  try {
    return { schema: z.fromJSONSchema(checked), form: checked };
  } catch {
    return null;
  }
}
