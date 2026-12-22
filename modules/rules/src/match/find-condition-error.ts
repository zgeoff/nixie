import { isRecord } from '@zgeoff/std';
import { evaluateCondition } from '../condition/evaluate-condition.ts';
import type { ConditionError, RuleBody, RuledAction } from '../types.ts';
import { isFixedMatch } from './is-fixed-match.ts';
import type { MatchContext } from './match-rule.ts';

// Why the condition of a rule that otherwise matches an action failed, or null when it didn't.
export function findConditionError(
  rule: RuleBody,
  action: RuledAction,
  context: MatchContext,
): ConditionError | null {
  if (rule.condition === undefined || !isFixedMatch(rule, action)) {
    return null;
  }

  const result = evaluateCondition({ cel: rule.condition, note: rule.note }, context.condition);

  if (result.kind !== 'error') {
    return null;
  }

  const missing = result.missing;

  return {
    rule: rule.name,
    ruling: rule.ruling,
    code: result.code,
    ...(missing === undefined || !isOmitted(missing, action) ? {} : { missing }),
  };
}

// A condition finds no content argument, and none at all when the operation marks no content, so a
// missing key alone never shows that the call left the argument out.
function isOmitted(name: string, action: RuledAction): boolean {
  return (
    action.contentArgs !== 'all' &&
    !action.contentArgs.has(name) &&
    !(isRecord(action.input) && Object.hasOwn(action.input, name))
  );
}
