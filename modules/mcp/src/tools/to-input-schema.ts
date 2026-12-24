import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { jsonObjectSchema } from '../schema/json-object-schema.ts';
import { collectArgumentForms } from './collect-argument-forms.ts';
import { collectFormParts } from './collect-form-parts.ts';
import { isOpenForm } from './is-open-form.ts';
import { toCheckedSchema } from './to-checked-schema.ts';

// The schema that checks a call against a tool's form, or null when nixie can't build one. It refuses an
// argument that the form doesn't name, because no rule could tell what it holds. The model reads the form
// as it is.
export function toInputSchema(form: JsonObject): z.ZodType<JsonObject> | null {
  // The rules read the names of the arguments in the form, and follow no reference to them.
  const isHidden = collectFormParts(form).some((part) => typeof part['$ref'] === 'string');
  const checked = form['type'] === 'object' && !isHidden ? toCheckedSchema(form) : null;

  if (checked === null) {
    return null;
  }

  const names = isOpenForm(form) ? null : new Set(collectArgumentForms(form).keys());

  const named = jsonObjectSchema.superRefine((input, ctx) => {
    const unnamed = Object.keys(input).filter((name) => names !== null && !names.has(name));

    for (const name of unnamed) {
      ctx.addIssue({ code: 'custom', path: [name], message: 'the tool takes no such argument' });
    }
  });

  const schema = z.unknown().pipe(checked.schema).pipe(named);

  // oxlint-disable-next-line eslint/no-underscore-dangle -- Zod keeps this hook there
  schema._zod.toJSONSchema = () => ({ ...form });

  return schema;
}
