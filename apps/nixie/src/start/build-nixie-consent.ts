import type { ConsentOptions } from '@heynixie/rules';
import {
  ALWAYS_ASK,
  CONTEXT_OPERATIONS,
  HOST_CODE_OPERATIONS,
  LONG_QUESTIONS,
  ONE_PRESS_EFFECTS,
  RULE_SETTINGS,
  TAP_LEVELS,
} from './constants.ts';
import type { Actors, RuleSettings } from './types.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

interface TapSource {
  // Whether nixie serves a browser. With none, as on install, nobody can tap and nobody acts as you
  // from outside, so nothing takes one.
  readonly canTap: boolean;
  readonly isPresent: ConsentOptions['isPresent'];
}

// What you do that widens access takes a passkey tap, and one tap covers the next ten minutes. Any
// other actor's widening asks. The host issues sign-in codes and answers a card by rule alone, and its
// answer counts as a recent tap, so only a card that takes a fresh one waits for your browser.
export function buildNixieConsent(
  actors: Actors,
  taps: TapSource,
  lapseDays: RuleSettings['lapseDays'] = RULE_SETTINGS.lapseDays,
): ConsentOptions {
  return {
    you: actors.owner.id,
    widensAccess: 'ask',
    widenByRule: [
      { actorID: actors.host.id, operations: [...HOST_CODE_OPERATIONS, 'kernel.answer'] },
    ],
    alwaysAsk: ALWAYS_ASK,
    neverAsk: CONTEXT_OPERATIONS,
    neverStanding: ONE_PRESS_EFFECTS,
    leftOutOfOfferedRules: ['tasks.run'],
    tapLevels: taps.canTap ? TAP_LEVELS : 'none',
    recentWithoutTap: [actors.host.id],
    isPresent: taps.isPresent,
    latestWordWins: true,
    questionLimitMs: lapseDays.action * DAY_MS,
    questionLimitByOperationMs: Object.fromEntries(
      (['skill', 'ruleChange', 'prompt'] as const).flatMap((kind) =>
        LONG_QUESTIONS[kind].map((operation) => [operation, lapseDays[kind] * DAY_MS]),
      ),
    ),
  };
}
