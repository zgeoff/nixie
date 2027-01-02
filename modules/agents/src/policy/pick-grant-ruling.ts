import type { PolicyInput, Ruling } from '@heynixie/kernel';
import type { AgentsOptions } from '../types.ts';

type GrantOptions = Pick<AgentsOptions, 'canGrant' | 'creationApproval'>;

// A general rule allowing an operation cannot give its caller authority to issue a new grant.
export function pickGrantRuling(
  asked: Pick<PolicyInput, 'actor' | 'operation' | 'impact' | 'check' | 'atMs'>,
  ruling: Ruling,
  options: GrantOptions,
): Ruling {
  const creates = asked.operation === 'agents.create' || asked.operation === 'agents.clone';
  const widens = asked.operation === 'agents.edit' && asked.impact.widensAccess;

  if ((!creates && !widens) || ruling.kind === 'deny' || options.canGrant(asked.actor)) {
    return ruling;
  }

  if (!creates && ruling.kind === 'allow' && ruling.reason.credits.length > 0) {
    return ruling;
  }

  if (asked.check.kind === 'answer' && options.canGrant(asked.check.answeredBy)) {
    return ruling;
  }

  if (asked.check.kind === 'new') {
    if (ruling.kind === 'ask') {
      return ruling;
    }

    if (options.creationApproval !== undefined) {
      return {
        kind: 'ask',
        reason: {
          text: creates
            ? 'a new agent needs approval'
            : 'giving an agent more access needs approval',
          credits: [],
        },
        expiresAtMs: asked.atMs + options.creationApproval.questionLimitMs,
      };
    }
  }

  return {
    kind: 'deny',
    reason: { text: 'the action needs approval from someone who can grant access', credits: [] },
  };
}
