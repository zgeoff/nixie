import type { Rule } from '../types';

// The body of the deny rule for these blocked places, or null when no place is blocked.
export function buildBlockedPlaceRule(patterns: readonly string[]): Omit<Rule, 'id'> | null {
  if (patterns.length === 0) {
    return null;
  }

  return { outcome: 'deny', destinations: [...patterns], note: 'The places you blocked.' };
}
