import { match } from 'ts-pattern';
import { evaluateCondition } from '../condition/evaluate-condition.ts';
import type { ConditionInput } from '../condition/types.ts';
import type { RuleBody, RuleMatch, RuledAction } from '../types.ts';
import { pickFixedMatch } from './pick-fixed-match.ts';

// What matching one rule needs besides the rule and the action: the condition's view of the action.
export interface MatchContext {
  readonly condition: ConditionInput;
}

// A condition that errors, or a list of places that can't be read, is no match for an allow, and an
// error for an ask or a deny, which then asks. An expired rule matches nothing.
export function matchRule(rule: RuleBody, action: RuledAction, context: MatchContext): RuleMatch {
  const fixed = pickFixedMatch(rule, action);
  const failed: RuleMatch = rule.ruling === 'allow' ? 'miss' : 'error';

  if (fixed === 'miss') {
    return 'miss';
  }

  const fits: RuleMatch = fixed === 'match' ? 'match' : failed;

  if (rule.condition === undefined) {
    return fits;
  }

  const result = evaluateCondition({ cel: rule.condition, note: rule.note }, context.condition);

  return match(result)
    .with({ kind: 'true' }, (): RuleMatch => fits)
    .with({ kind: 'false' }, (): RuleMatch => 'miss')
    .with({ kind: 'error' }, (): RuleMatch => failed)
    .exhaustive();
}
