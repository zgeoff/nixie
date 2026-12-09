import type { ParseResult } from '@marcbachmann/cel-js';
import { buildConditionView } from './build-condition-view';
import { maxConditionChars, maxConditionDepth, maxConditionNodes } from './constants';
import { getConditionDepth } from './get-condition-depth';
import { hasRetiredVariable } from './has-retired-variable';
import { makeConditionEnvironment } from './make-condition-environment';
import { normalizeConditionLiterals } from './normalize-condition-literals';
import { pickRefusedConstruct } from './pick-refused-construct';
import { rewriteHostMethods } from './rewrite-host-methods';
import type { CompiledCondition } from './types';
import { wrapRunOperands } from './wrap-run-operands';

export type ConditionCompiler = (text: string, hasNote: boolean) => CompiledCondition;

// The condition check in force names the task variable task, and refuses the retired name
// definition. A test builds the release before's check, which named the variable definition and
// retired no name, from the same steps.
export function makeConditionCompiler(
  taskVariable: string,
  retiredTaskVariable: string | null,
): ConditionCompiler {
  const environment = makeConditionEnvironment(0, taskVariable);

  // Each macro adds one wrapper node, and the node limit bounds the macros, so the node limit again
  // is room enough. The wrapper adds at most one level, and the room in depth covers it.
  const runEnvironment = makeConditionEnvironment(maxConditionNodes, taskVariable);

  // The steps run in this order and stop at the first fault.
  return (text, hasNote) => {
    if (!hasNote) {
      return refuse('condition_note_missing', 'a rule with a condition needs a note');
    }

    if (text.length > maxConditionChars) {
      return refuse('condition_too_large', `over ${maxConditionChars} characters`);
    }

    let parsed: ParseResult;

    try {
      parsed = environment.parse(text);
    } catch (error) {
      const fault = isLimitError(error) ? 'condition_too_large' : 'condition_syntax';

      return refuse(fault, describeError(error));
    }

    // A condition that reads the old name of the task variable would fail the type check with no
    // word on the rename, so it is refused first with the new name.
    if (retiredTaskVariable !== null && hasRetiredVariable(parsed.ast, retiredTaskVariable)) {
      return refuse(
        'condition_retired_name',
        `the condition variable ${retiredTaskVariable} is now ${taskVariable}`,
      );
    }

    normalizeConditionLiterals(parsed.ast);

    if (getConditionDepth(parsed.ast) > maxConditionDepth) {
      return refuse('condition_too_large', `deeper than ${maxConditionDepth} levels`);
    }

    const construct = pickRefusedConstruct(parsed.ast);

    if (construct !== null) {
      return refuse('condition_not_allowed', construct);
    }

    const view = buildConditionView(parsed.ast);

    rewriteHostMethods(parsed.ast);

    const refused = pickTypeRefusal(parsed.check());

    if (refused !== null) {
      return refused;
    }

    const runnable = runEnvironment.parse(wrapRunOperands(text, parsed.ast));

    normalizeConditionLiterals(runnable.ast);
    rewriteHostMethods(runnable.ast);

    const wrapped = pickTypeRefusal(runnable.check());

    return wrapped ?? { check: { ok: true, view }, run: runnable };
  };
}

function refuse(
  fault: Extract<CompiledCondition['check'], { ok: false }>['fault'],
  detail: string,
): CompiledCondition {
  return { check: { ok: false, fault, detail }, run: null };
}

function isLimitError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'limit_exceeded'
  );
}

function describeError(error: unknown): string {
  return typeof error === 'object' &&
    error !== null &&
    'summary' in error &&
    typeof error.summary === 'string'
    ? error.summary
    : 'the condition does not parse';
}

// The type check runs on the text as written, which holds each macro's receiver at its own type, and
// again on the text that runs.
function pickTypeRefusal(checked: ReturnType<ParseResult['check']>): CompiledCondition | null {
  if (!checked.valid) {
    return refuse('condition_type', checked.error?.summary ?? 'the type check failed');
  }

  if (checked.type !== 'bool') {
    return refuse('condition_type', `the condition gives ${checked.type}, and it must give bool`);
  }

  return null;
}
