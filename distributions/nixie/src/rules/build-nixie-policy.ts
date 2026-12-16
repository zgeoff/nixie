import type { Decision, Policy, PolicyCall } from '@heynixie/core';
import { nixieGrants, nixieHostGrant } from '../build-nixie-features.ts';
import type { NixieOperations } from '../build-nixie-features.ts';
import { nixieRuleCatalog } from './nixie-rule-catalog.ts';
import { pickRuleDecision } from './pick-rule-decision.ts';
import type { NixieRule } from './types.ts';

// The grants decide who may call what. Within them the owner's calls run, as the owner's own
// actions did in v1, and the owner's rules decide each tool call of the assistant. The host grant
// is the owner's too, for commands run on the host, and no rule may hold a device code in a hold.
export function buildNixiePolicy(rules: readonly NixieRule[]): Policy<NixieOperations> {
  const names = new Set<string>([
    ...nixieGrants.owner,
    ...nixieGrants.assistant,
    ...nixieHostGrant,
  ]);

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

  const entry = nixieRuleCatalog.get(call.operation);

  if (call.actor.role !== 'assistant' || entry === undefined || !entry.isAssistant) {
    return {
      kind: 'deny',
      reason: `no grant of the role ${call.actor.role} names ${call.operation}`,
    };
  }

  const effects = entry.effects;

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
