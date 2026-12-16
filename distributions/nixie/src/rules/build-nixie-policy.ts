import type { Decision, Policy, PolicyCall } from '@heynixie/core';
import { nixieAssistantEffects, nixieGrants } from '../build-nixie-features.ts';
import type { NixieOperations } from '../build-nixie-features.ts';
import { pickRuleDecision } from './pick-rule-decision.ts';
import type { Effect, NixieRule } from './types.ts';

// The grants decide who may call what. Within them the owner's calls run, as the owner's own
// actions did in v1, and the owner's rules decide each tool call of the assistant.
export function buildNixiePolicy(rules: readonly NixieRule[]): Policy<NixieOperations> {
  const names = new Set<string>([...nixieGrants.owner, ...nixieGrants.assistant]);

  const decide = (call: PolicyCall<unknown>) => pickNixieDecision(rules, call);

  return Object.fromEntries([...names].map((name) => [name, decide]));
}

export function pickNixieDecision(
  rules: readonly NixieRule[],
  call: PolicyCall<unknown>,
): Decision {
  if (call.actor.role === 'owner') {
    return { kind: 'allow' };
  }

  const effects = findAssistantEffects(call.operation);

  if (call.actor.role !== 'assistant' || effects === undefined) {
    return {
      kind: 'deny',
      reason: `no grant of the role ${call.actor.role} names ${call.operation}`,
    };
  }

  if (effects === null) {
    return { kind: 'allow' };
  }

  const context = call.context;

  return pickRuleDecision(rules, {
    operation: call.operation,
    effects,
    context: context.taskID === undefined && context.jobID === undefined ? 'conversation' : 'task',
    task: context.jobID ?? null,
    input: call.input,
    nowMs: call.nowMs,
  });
}

const assistantEffects: Readonly<Record<string, readonly Effect[] | null>> = nixieAssistantEffects;

// undefined for an operation outside the assistant's grant.
function findAssistantEffects(operation: string): readonly Effect[] | null | undefined {
  return Object.hasOwn(assistantEffects, operation) ? assistantEffects[operation] : undefined;
}
