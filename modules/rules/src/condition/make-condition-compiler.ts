import type { ASTNode, ParseResult } from '@marcbachmann/cel-js';
import { buildConditionView } from './build-condition-view.ts';
import { collectConditionChildren } from './collect-condition-children.ts';
import { collectPlaceLiterals } from './collect-place-literals.ts';
import { maxConditionChars, maxConditionDepth, maxConditionNodes } from './constants.ts';
import { getConditionDepth } from './get-condition-depth.ts';
import { makeConditionEnvironment } from './make-condition-environment.ts';
import { normalizeConditionLiterals } from './normalize-condition-literals.ts';
import { pickRefusedConstruct } from './pick-refused-construct.ts';
import { rewriteHostMethods } from './rewrite-host-methods.ts';
import type { CompiledCondition } from './types.ts';
import { wrapMacroReceivers } from './wrap-macro-receivers.ts';

const ACTOR_REFUSAL =
  "a condition can't read actor. Use agents to say which agents the rule is for, or system for a caller that is no agent";

export type ConditionCompiler = (text: string, hasNote: boolean) => CompiledCondition;

export function makeConditionCompiler(): ConditionCompiler {
  const environment = makeConditionEnvironment(0);

  // Each macro adds one wrapper node, and the node limit bounds the macros, so the node limit again
  // is room enough. The wrapper adds at most one level, and the room in depth covers it.
  const runEnvironment = makeConditionEnvironment(maxConditionNodes);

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

    normalizeConditionLiterals(parsed.ast);

    if (getConditionDepth(parsed.ast) > maxConditionDepth) {
      return refuse('condition_too_large', `deeper than ${maxConditionDepth} levels`);
    }

    const construct = pickRefusedConstruct(parsed.ast);

    if (construct !== null) {
      return refuse('condition_not_allowed', construct);
    }

    const view = buildConditionView(parsed.ast);
    const readsActor = hasActorName(parsed.ast);

    const capitals = collectPlaceLiterals(parsed.ast)
      .map((literal) => literal.text)
      .filter((literal) => !literal.includes('://') && literal !== literal.toLowerCase());

    rewriteHostMethods(parsed.ast);

    const refused = pickTypeRefusal(parsed.check());

    if (refused !== null) {
      // A condition can't read who acts, so the type check fails on the name. Say what does that job.
      return readsActor ? refuse('condition_type', ACTOR_REFUSAL) : refused;
    }

    const runnable = runEnvironment.parse(wrapMacroReceivers(text, parsed.ast));

    normalizeConditionLiterals(runnable.ast);
    rewriteHostMethods(runnable.ast);

    const wrapped = pickTypeRefusal(runnable.check());

    return (
      wrapped ?? {
        check: { ok: true, view, capitals: [...new Set(capitals)] },
        run: runnable,
      }
    );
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

function hasActorName(node: ASTNode): boolean {
  if (node.op === 'id') {
    return node.args === 'actor';
  }

  if (node.op === 'rcall' && (node.args[0] === 'all' || node.args[0] === 'exists')) {
    return hasActorName(node.args[1]);
  }

  return collectConditionChildren(node).some((child) => hasActorName(child));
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
