import type { Rule } from '../types';
import { buildPlaceRuleBody } from './build-place-rules';
import type { PlaceFileEntry } from './parse-place-file';
import { toPlaceRuleID } from './place-rule-ids';
import { toPlaceRulePattern } from './to-place-rule-pattern';

const fileRuleBases = ['blocked', 'read', 'act'] as const;

// The place rules that the entries of places.yaml stand for, by rule ID. An entry at act is in
// place-read and in place-act, as an entry at act is after the upgrade, one at read is in
// place-read, and one at blocked is in place-blocked. known holds no rule.
export function collectPlaceFileRules(
  entries: readonly PlaceFileEntry[],
): ReadonlyMap<string, Omit<Rule, 'id'>> {
  const patterns: Record<'blocked' | 'read' | 'act', string[]> = { blocked: [], read: [], act: [] };

  for (const entry of entries) {
    const pattern = toPlaceRulePattern(entry.key);

    if (entry.trust === 'blocked') {
      patterns.blocked.push(pattern);
    } else if (entry.trust === 'read' || entry.trust === 'act') {
      patterns.read.push(pattern);
    }

    if (entry.trust === 'act') {
      patterns.act.push(pattern);
    }
  }

  const rules = new Map<string, Omit<Rule, 'id'>>();

  for (const base of fileRuleBases) {
    const body = patterns[base].length === 0 ? null : buildPlaceRuleBody(base, patterns[base]);

    if (body !== null) {
      rules.set(toPlaceRuleID(base, 'sites'), body);
    }
  }

  return rules;
}
