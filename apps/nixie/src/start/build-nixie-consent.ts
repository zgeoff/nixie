import type { RulesPolicyConfig } from '@heynixie/rules';
import { HOST_CODE_OPERATIONS, LONG_QUESTION_OPERATIONS } from './constants.ts';
import type { Actors } from './types.ts';

const HOUR_MS = 60 * 60 * 1000;
const QUESTION_LIMIT_MS = 72 * HOUR_MS;
const LONG_QUESTION_LIMIT_MS = 14 * 24 * HOUR_MS;

// No transport verifies a passkey tap, so presence is none: your widening runs, any other actor's
// asks, and the host issues sign-in codes by rule alone.
export function buildNixieConsent(
  actors: Actors,
  readZone: () => string,
  operations: RulesPolicyConfig['operations'],
  reads: Pick<RulesPolicyConfig, 'readShortID' | 'isBrought'>,
): RulesPolicyConfig {
  return {
    you: actors.owner.id,
    readZone,
    operations,
    readShortID: reads.readShortID,
    isBrought: reads.isBrought,
    isFreshTap: () => false,
    widensAccess: 'ask',
    widenByRule: [{ actorID: actors.host.id, operations: [...HOST_CODE_OPERATIONS] }],
    presence: 'none',
    latestWordWins: true,
    questionLimitMs: QUESTION_LIMIT_MS,
    questionLimitByOperationMs: Object.fromEntries(
      LONG_QUESTION_OPERATIONS.map((operation) => [operation, LONG_QUESTION_LIMIT_MS]),
    ),
  };
}
