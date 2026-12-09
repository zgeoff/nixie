import type { ParseResult } from '@marcbachmann/cel-js';
import type { RuleCall } from '../types';
import { buildConditionContext } from './build-condition-context';
import { hasExceededConditionWork } from './has-exceeded-condition-work';
import { startConditionWork } from './start-condition-work';
import type { CompiledCondition, ConditionResult } from './types';

// Runs a checked condition on a call, with the task run's definition ID under the name the
// condition's check declared for it.
export function evaluateCompiledCondition(
  compiled: CompiledCondition,
  call: RuleCall,
  taskVariable: string,
): ConditionResult {
  if (compiled.run === null) {
    return { kind: 'error', code: 'condition_invalid' };
  }

  const built = buildConditionContext(call);

  if (built.status === 'too_large') {
    return { kind: 'error', code: 'input_too_large' };
  }

  const { task, ...rest } = built.context;

  startConditionWork();

  const result = runCompiled(compiled.run, { ...rest, [taskVariable]: task });

  return hasExceededConditionWork() ? { kind: 'error', code: 'condition_too_costly' } : result;
}

function runCompiled(run: ParseResult, context: Record<string, unknown>): ConditionResult {
  try {
    const value: unknown = run(context);

    return value === true ? { kind: 'true' } : toFalseOrError(value);
  } catch (error) {
    return toErrorResult(error);
  }
}

function toFalseOrError(value: unknown): ConditionResult {
  return value === false ? { kind: 'false' } : { kind: 'error', code: 'not_bool' };
}

// a key that names an argument, quoted or not; one with a control character is not named
const missingKeyPattern = /^No such key: (?<key>[^\p{C}]{1,64})$/u;

function toErrorResult(error: unknown): ConditionResult {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null;

  const summary =
    typeof error === 'object' && error !== null && 'summary' in error ? error.summary : null;

  if (typeof code !== 'string') {
    return { kind: 'error', code: 'evaluation_failed' };
  }

  const missing =
    code === 'no_such_key' && typeof summary === 'string'
      ? missingKeyPattern.exec(summary)?.groups?.['key']
      : undefined;

  return missing === undefined ? { kind: 'error', code } : { kind: 'error', code, missing };
}
