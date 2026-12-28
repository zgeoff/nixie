import type { PolicyInput, Ruling } from '@heynixie/kernel';
import type { AgentsOptions } from '../types.ts';

type CreationOptions = Pick<AgentsOptions, 'isOwner' | 'creationQuestionLimitMs'>;

// A request for a new agent by anyone but the user waits for their yes, whatever the policy under it
// allows, a rule that they wrote included.
export function pickCreationRuling(
  asked: Pick<PolicyInput, 'actor' | 'operation' | 'check' | 'atMs'>,
  ruling: Ruling,
  options: CreationOptions,
): Ruling {
  const isRequest = asked.operation === 'agents.create' && asked.check.kind === 'new';

  if (!isRequest || ruling.kind !== 'allow' || options.isOwner(asked.actor)) {
    return ruling;
  }

  return {
    kind: 'ask',
    reason: { text: 'a new agent always asks', credits: [] },
    expiresAtMs: asked.atMs + options.creationQuestionLimitMs,
  };
}
