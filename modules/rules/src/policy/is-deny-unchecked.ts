import type { RulesRuling } from '../match/pick-ruling.ts';

// Whether a deny rule might have matched, and its condition or a list it turns on couldn't be checked.
export function isDenyUnchecked(ruled: RulesRuling): boolean {
  return ruled.conditionErrors?.some((failed) => failed.ruling === 'deny') === true;
}
