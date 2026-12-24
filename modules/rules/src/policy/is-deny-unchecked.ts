import type { RulesRuling } from '../match/pick-ruling.ts';

export function isDenyUnchecked(ruled: RulesRuling): boolean {
  return ruled.conditionErrors?.some((failed) => failed.ruling === 'deny') === true;
}
