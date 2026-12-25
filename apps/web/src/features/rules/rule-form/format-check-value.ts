import type { RuleCheck } from './types.ts';

// The value of a check as the form shows it, with the values of a list one to a line.
export function formatCheckValue(check: RuleCheck): string {
  if (check.op === 'left-out') {
    return '';
  }

  return check.op === 'in' ? check.value.join('\n') : String(check.value);
}
