import { evaluateCompiledCondition } from './evaluate-compiled-condition.ts';
import { readCompiledCondition } from './read-compiled-condition.ts';
import type { ConditionInput, ConditionResult, ConditionSource } from './types.ts';

// The result of a condition on an action never changes, so one ruling's rules share one evaluation
// per condition text.
const evaluated = new WeakMap<ConditionInput, Map<string, ConditionResult>>();

// Called only after every fixed field of a rule matched.
export function evaluateCondition(source: ConditionSource, call: ConditionInput): ConditionResult {
  const key = `${source.note === undefined ? '-' : 'n'}${source.cel}`;
  const held = evaluated.get(call) ?? new Map<string, ConditionResult>();
  const cached = held.get(key);

  if (cached !== undefined) {
    return cached;
  }

  const result = evaluateCompiledCondition(readCompiledCondition(source), call);

  held.set(key, result);
  evaluated.set(call, held);

  return result;
}
