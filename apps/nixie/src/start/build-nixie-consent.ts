import type { ConsentOptions } from '@heynixie/rules';
import {
  ALWAYS_ASK_EFFECTS,
  CONTEXT_OPERATIONS,
  HOST_CODE_OPERATIONS,
  LONG_QUESTION_OPERATIONS,
  ONE_PRESS_EFFECTS,
  TAP_LEVELS,
} from './constants.ts';
import type { Actors } from './types.ts';

const HOUR_MS = 60 * 60 * 1000;
const QUESTION_LIMIT_MS = 72 * HOUR_MS;
const LONG_QUESTION_LIMIT_MS = 14 * 24 * HOUR_MS;

interface TapSource {
  // Whether nixie serves a browser. With none, as on install, nobody can tap and nobody acts as you
  // from outside, so nothing takes one.
  readonly canTap: boolean;
  readonly isPresent: ConsentOptions['isPresent'];
}

// What you do that widens access takes a passkey tap, and one tap covers the next ten minutes. Any
// other actor's widening asks, and the host issues sign-in codes by rule alone.
export function buildNixieConsent(actors: Actors, taps: TapSource): ConsentOptions {
  return {
    you: actors.owner.id,
    widensAccess: 'ask',
    widenByRule: [{ actorID: actors.host.id, operations: [...HOST_CODE_OPERATIONS] }],
    alwaysAsk: ALWAYS_ASK_EFFECTS,
    neverAsk: CONTEXT_OPERATIONS,
    neverStanding: ONE_PRESS_EFFECTS,
    leftOutOfOfferedRules: ['tasks.run'],
    tapLevels: taps.canTap ? TAP_LEVELS : 'none',
    isPresent: taps.isPresent,
    latestWordWins: true,
    questionLimitMs: QUESTION_LIMIT_MS,
    questionLimitByOperationMs: Object.fromEntries(
      LONG_QUESTION_OPERATIONS.map((operation) => [operation, LONG_QUESTION_LIMIT_MS]),
    ),
  };
}
