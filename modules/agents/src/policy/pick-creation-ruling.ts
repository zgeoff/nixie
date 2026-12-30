import type { PolicyInput, Ruling } from '@heynixie/kernel';
import type { AgentsOptions } from '../types.ts';

type CreationOptions = Pick<AgentsOptions, 'isOwner' | 'creationApproval'>;

// Under creationApproval, a request for a new agent by anyone but the user waits for their yes,
// whatever the policy under it allows, a rule that they wrote included.
export function pickCreationRuling(
  asked: Pick<PolicyInput, 'actor' | 'operation' | 'check' | 'atMs'>,
  ruling: Ruling,
  options: CreationOptions,
): Ruling {
  const approval = options.creationApproval;
  const createsAgent = asked.operation === 'agents.create' || asked.operation === 'agents.clone';
  const isRequest = createsAgent && asked.check.kind === 'new';

  if (
    approval === undefined ||
    !isRequest ||
    ruling.kind !== 'allow' ||
    options.isOwner(asked.actor)
  ) {
    return ruling;
  }

  return {
    kind: 'ask',
    reason: {
      text: 'a new agent needs approval',
      credits: [],
    },
    expiresAtMs: asked.atMs + approval.questionLimitMs,
  };
}
