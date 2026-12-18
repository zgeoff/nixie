import type { RulesPolicyConfig } from '@heynixie/rules';
import { PASSKEY_TRANSPORT } from '../transport/presence/create-passkey-presence.ts';
import { HOST_CODE_OPERATIONS } from './constants.ts';
import type { NixieActors } from './pick-nixie-actors.ts';

const QUESTION_LIMIT_MS = 24 * 60 * 60 * 1000;

// Nothing keeps the user's passkeys yet, so presence is none: your widening runs, any other actor's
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

    // The transport proved the tap for this very action before the kernel saw it.
    isFreshTap: (presence) => presence.transport === PASSKEY_TRANSPORT,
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
