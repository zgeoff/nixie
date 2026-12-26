import { readCompiledCondition } from './read-compiled-condition.ts';
import type { ConditionCheck, ConditionSource } from './types.ts';

// Every path that accepts a rule with a condition calls this. It runs the note, the limits, the
// parse, the subset walk and the type check, then builds the view.
export function checkCondition(rule: ConditionSource): ConditionCheck {
  return readCompiledCondition(rule).check;
}
