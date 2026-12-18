import type { InstalledOperationFacts } from '@heynixie/kernel';
import type { RulesPolicyConfig } from '@heynixie/rules';
import { PASSKEY_TRANSPORT } from '../transport/presence/create-passkey-presence.ts';
import type { NixieActors } from './pick-nixie-actors.ts';

const QUESTION_LIMIT_MS = 24 * 60 * 60 * 1000;

export interface NixieConsentOptions {
  readonly actors: Pick<NixieActors, 'owner' | 'host'>;

  // Every operation there is now, as listOperations gives them.
  readonly operations: () => readonly InstalledOperationFacts[];
  readonly readZone: () => string;
}

// Nothing keeps the user's passkeys yet, so presence is none: your widening runs, any other actor's
// asks, and the host issues sign-in codes by rule alone.
export function buildNixieConsent(options: NixieConsentOptions): RulesPolicyConfig {
  return {
    you: options.actors.owner.id,
    operations: options.operations,
    readZone: options.readZone,

    // The transport proved the tap for this very action before the kernel saw it.
    isFreshTap: (presence) => presence.transport === PASSKEY_TRANSPORT,
    widensAccess: 'ask',
    alwaysAsk: [],
    widenByRule: [{ actorID: options.actors.host.id, operations: ['devices.issue-operator-code'] }],
    presence: 'none',
    latestWordWins: true,
    questionLimitMs: QUESTION_LIMIT_MS,
  };
}
