import { evaluateCompiledCondition } from '../condition/evaluate-compiled-condition';
import { makeConditionCompiler } from '../condition/make-condition-compiler';
import type { ConditionResult } from '../condition/types';
import type { RuleCall } from '../types';

const compileRetired = makeConditionCompiler('definition', null);

// The result of a condition on a call as the release before read it, when the task variable was
// named definition: the condition check and the evaluator in force, with only that name changed,
// for a rule with a note.
export function evaluateRetiredCondition(cel: string, call: RuleCall): ConditionResult {
  return evaluateCompiledCondition(compileRetired(cel, true), call, 'definition');
}
