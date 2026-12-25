import type { JsonObject } from '@heynixie/kernel';
import { buildFormChecker } from '../check/build-form-checker.ts';
import type { FormChecker } from '../check/build-form-checker.ts';
import { buildToolForm } from './build-tool-form.ts';
import { isBoundedForm } from './is-bounded-form.ts';
import { isShallow } from './is-shallow.ts';

// No check reads these, and an example can be large.
const UNCHECKED: ReadonlySet<string> = new Set(['default', 'examples']);

interface FormCheck {
  readonly checker: FormChecker;

  // The part of the form that it checks, which stays small with each reference filled in.
  readonly form: JsonObject;
}

// What checks a value against a server's form, or null when nixie can't check the form.
export function toFormCheck(form: JsonObject): FormCheck | null {
  const checked = isShallow(form) ? buildToolForm(form, UNCHECKED) : null;
  const checker = checked !== null && isBoundedForm(checked) ? buildFormChecker(checked) : null;

  return checked === null || checker === null ? null : { checker, form: checked };
}
