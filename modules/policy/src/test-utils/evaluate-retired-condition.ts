import type { ParseResult } from '@marcbachmann/cel-js';
import { buildConditionContext } from '../condition/build-condition-context';
import { maxConditionNodes } from '../condition/constants';
import { hasExceededConditionWork } from '../condition/has-exceeded-condition-work';
import { makeConditionEnvironment } from '../condition/make-condition-environment';
import { normalizeConditionLiterals } from '../condition/normalize-condition-literals';
import { rewriteHostMethods } from '../condition/rewrite-host-methods';
import { startConditionWork } from '../condition/start-condition-work';
import type { ConditionResult } from '../condition/types';
import { wrapRunOperands } from '../condition/wrap-run-operands';
import type { RuleCall } from '../types';

// The result of a condition on a call as the release before read it, when the task variable was
// named definition: the same parse, rewrites and run as the condition check and the evaluator. A
// condition that fails the type check gives condition_invalid, as it does there.
export function evaluateRetiredCondition(cel: string, call: RuleCall): ConditionResult {
  const run = compileRetired(cel);

  if (run === null) {
    return { kind: 'error', code: 'condition_invalid' };
  }

  const built = buildConditionContext(call);

  if (built.status === 'too_large') {
    return { kind: 'error', code: 'input_too_large' };
  }

  const { task, ...rest } = built.context;

  startConditionWork();

  try {
    const value: unknown = run({ ...rest, definition: task });

    if (hasExceededConditionWork()) {
      return { kind: 'error', code: 'condition_too_costly' };
    }

    return value === true ? { kind: 'true' } : pickFalse(value);
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null;

    return { kind: 'error', code: typeof code === 'string' ? code : 'evaluation_failed' };
  }
}

const retiredEnvironment = makeConditionEnvironment(maxConditionNodes, 'definition');

function compileRetired(cel: string): ParseResult | null {
  try {
    const parsed = retiredEnvironment.parse(cel);

    normalizeConditionLiterals(parsed.ast);
    rewriteHostMethods(parsed.ast);

    if (!parsed.check().valid) {
      return null;
    }

    const runnable = retiredEnvironment.parse(wrapRunOperands(cel, parsed.ast));

    normalizeConditionLiterals(runnable.ast);
    rewriteHostMethods(runnable.ast);

    return runnable.check().valid ? runnable : null;
  } catch {
    return null;
  }
}

function pickFalse(value: unknown): ConditionResult {
  return value === false ? { kind: 'false' } : { kind: 'error', code: 'not_bool' };
}
