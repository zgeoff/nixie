import { matchRule } from '../match/match-rule.ts';
import type { RuleBody, RuledAction } from '../types.ts';

// Whether a rule with no condition surely matches the action.
export function isMetBy(body: RuleBody, action: RuledAction): boolean {
  return (
    matchRule(body, action, {
      condition: { ...action, args: {}, actor: action.actorID, cause: [], destinations: [] },
    }) === 'match'
  );
}
