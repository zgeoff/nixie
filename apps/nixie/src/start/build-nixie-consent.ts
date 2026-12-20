import type { RulesPolicyConfig } from '@heynixie/rules';
import { HOST_CODE_OPERATIONS } from './constants.ts';
import type { NixieActors } from './pick-nixie-actors.ts';

const HOUR_MS = 60 * 60 * 1000;
const QUESTION_LIMIT_MS = 72 * HOUR_MS;
const LONG_QUESTION_LIMIT_MS = 14 * 24 * HOUR_MS;

// A change to what the assistant knows or may do waits two weeks, as v1's skill, rule change,
// prompt and server proposals did.
const LONG_QUESTION_OPERATIONS = [
  'skills.write',
  'skills.edit',
  'skills.retire',
  'rules.change',
  'instructions.change',
] as const;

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
    get widenByRule() {
      const actors = boundActors();

      return actors === null
        ? []
        : [{ actorID: actors.host.id, operations: [...HOST_CODE_OPERATIONS] }];
    },
    presence: 'none',
    latestWordWins: true,
    questionLimitMs: QUESTION_LIMIT_MS,
    questionLimitByOperationMs: Object.fromEntries(
      LONG_QUESTION_OPERATIONS.map((operation) => [operation, LONG_QUESTION_LIMIT_MS]),
    ),
  };
}
