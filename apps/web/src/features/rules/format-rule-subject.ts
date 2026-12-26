import type { ListedRule } from './types.ts';

// A rule as an activity row or a question credits it, by the name the owner sees in Rules. A rule
// that would not open reads by its short ID.
export function formatRuleSubject(rules: readonly ListedRule[], itemID: string): string {
  const rule = rules.find((candidate) => candidate.item === itemID);

  if (rule === undefined) {
    return 'a rule nixie no longer has';
  }

  return rule.body === null ? `the rule ${rule.rule}` : `the rule “${rule.body.name}”`;
}
