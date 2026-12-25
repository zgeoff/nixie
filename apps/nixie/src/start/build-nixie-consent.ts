import type { ConsentOptions } from '@heynixie/rules';
import {
  CONTEXT_OPERATIONS,
  HOST_CODE_OPERATIONS,
  LONG_QUESTION_OPERATIONS,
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
// other actor's widening asks. The host issues sign-in codes and marks places known by rule alone,
// because nobody is there to ask.
export function buildNixieConsent(actors: Actors, taps: TapSource): ConsentOptions {
  return {
    you: actors.owner.id,
    widensAccess: 'ask',
    widenByRule: [
      { actorID: actors.host.id, operations: [...HOST_CODE_OPERATIONS, 'places.mark'] },
    ],

    // Each widens access, so it asks anyway. Here a task's card can name it among what may still ask.
    alwaysAsk: ['places.propose', 'places.propose-contact'],
    neverAsk: CONTEXT_OPERATIONS,
    neverStanding: [],
    neverNamed: ['tasks.run'],
    tapLevels: taps.canTap ? TAP_LEVELS : 'none',
    isPresent: taps.isPresent,
    latestWordWins: true,
    questionLimitMs: QUESTION_LIMIT_MS,
    questionLimitByOperationMs: Object.fromEntries(
      LONG_QUESTION_OPERATIONS.map((operation) => [operation, LONG_QUESTION_LIMIT_MS]),
    ),
  };
}
