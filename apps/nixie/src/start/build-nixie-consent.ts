import type { RulesPolicyConfig } from '@heynixie/rules';
import { HOST_CODE_OPERATIONS } from './constants.ts';
import type { NixieActors } from './pick-nixie-actors.ts';

const QUESTION_LIMIT_MS = 24 * 60 * 60 * 1000;

// No transport verifies a passkey tap, so presence is none: your widening runs, any other actor's
// asks, and the host issues sign-in codes by rule alone. The actor fields read the installation's
// actors on each ruling, because the kernel names them only once the host is bound.
export function buildNixieConsent(
  boundActors: () => NixieActors | null,
  readZone: () => string,
): RulesPolicyConfig {
  return {
    get you() {
      return boundActors()?.owner.id ?? '';
    },
    readZone,
    isFreshTap: () => false,
    widensAccess: 'ask',
    alwaysAsk: [],
    get widenByRule() {
      const actors = boundActors();

      return actors === null
        ? []
        : [{ actorID: actors.host.id, operations: [...HOST_CODE_OPERATIONS] }];
    },
    presence: 'none',
    latestWordWins: true,
    questionLimitMs: QUESTION_LIMIT_MS,
  };
}
