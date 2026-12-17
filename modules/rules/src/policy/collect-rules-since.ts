import type { StoredRule } from '../types.ts';

// The rules that changed after the given time, a restore included, so a deny restored after an
// answer counts as a later word; every rule when the time is null.
export function collectRulesSince<Rule extends StoredRule>(
  stored: readonly Rule[],
  afterMs: number | null,
): readonly Rule[] {
  return afterMs === null ? stored : stored.filter((rule) => rule.changedAtMs > afterMs);
}
