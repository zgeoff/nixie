import { renderCodeSpan } from '../mandate/render-code-span.ts';
import type { ConditionError } from '../types.ts';

// What the model reads of each rule whose condition failed, or null when none did. It leaves out
// the condition library's own message, which can quote an argument's text.
export function renderConditionNotice(errors: readonly ConditionError[]): string | null {
  return errors.length === 0 ? null : errors.map((error) => renderError(error)).join(' ');
}

// An allow rule that lacks an argument may match once the call gives it, so its sentence names it.
function renderError(error: ConditionError): string {
  const rule = renderCodeSpan(error.rule);

  return error.ruling === 'allow' && error.code === 'no_such_key' && error.missing !== undefined
    ? `The rule ${rule} could not check its condition (no_such_key). The call omitted ${renderCodeSpan(error.missing)}.`
    : `The condition of the rule ${rule} failed with the error ${error.code}.`;
}
