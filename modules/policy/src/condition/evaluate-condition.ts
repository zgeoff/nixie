import type { Rule, RuleCall } from '../types';
import { evaluateCompiledCondition } from './evaluate-compiled-condition';
import { readCompiledCondition } from './read-compiled-condition';
import type { ConditionResult } from './types';

// The result of a condition on a call never changes, so the decision point's stages share one
// evaluation per condition text.
const evaluated = new WeakMap<RuleCall, Map<string, ConditionResult>>();

// Called by isRuleMatch only after every fixed field matched.
export function evaluateCondition(
  rule: Pick<Rule, 'cel' | 'note'>,
  call: RuleCall,
): ConditionResult {
  if (rule.cel === undefined) {
    return { kind: 'true' };
  }

  const key = `${rule.note === undefined ? '-' : 'n'}${rule.cel}`;
  const held = evaluated.get(call) ?? new Map<string, ConditionResult>();
  const cached = held.get(key);

  if (cached !== undefined) {
    return cached;
  }

  const compiled = readCompiledCondition({ cel: rule.cel, note: rule.note });
  const result = evaluateCompiledCondition(compiled, call, 'task');

  held.set(key, result);
  evaluated.set(call, held);

  return result;
}
