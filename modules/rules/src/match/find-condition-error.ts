import { isRecord } from '@zgeoff/std';
import { evaluateCondition } from '../condition/evaluate-condition.ts';
import type { ConditionError, RuleBody, RuledAction } from '../types.ts';
import type { MatchContext } from './match-rule.ts';
import { pickFixedMatch } from './pick-fixed-match.ts';

const UNREAD_LIST_CODE = 'place_list_unreadable';

// Why a rule that may match an action can't be checked, or null when it can: its condition failed, or
// it turns on a list of places that couldn't be read.
export function findConditionError(
  rule: RuleBody,
  action: RuledAction,
  context: MatchContext,
): ConditionError | null {
  const fixed = pickFixedMatch(rule, action);

  if (fixed === 'miss') {
    return null;
  }

  const unread =
    fixed === 'error' ? { rule: rule.name, ruling: rule.ruling, code: UNREAD_LIST_CODE } : null;

  if (rule.condition === undefined) {
    return unread;
  }

  const result = evaluateCondition({ cel: rule.condition, note: rule.note }, context.condition);

  if (result.kind !== 'error') {
    return result.kind === 'true' ? unread : null;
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
