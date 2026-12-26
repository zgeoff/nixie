import { expect, test } from 'bun:test';
import { pickCheckStep } from './pick-check-step.ts';
import type { CheckFacts, CheckStep } from './pick-check-step.ts';

test.each<[string, Partial<CheckFacts>, CheckStep]>([
  ['asks for no pair before a set is published', { hasPublished: false }, { kind: 'wait' }],
  ['asks for the pair once a set is published', {}, { kind: 'ask' }],
  [
    'waits while the last good check is recent',
    { lastCheck: { outcome: 'opens', atMs: 9001 } },
    { kind: 'wait' },
  ],
  [
    'asks again once the good check is old',
    { lastCheck: { outcome: 'opens', atMs: 9000 } },
    { kind: 'ask' },
  ],
  [
    'asks again sooner after a failed check',
    { lastCheck: { outcome: 'broken', atMs: 9900 } },
    { kind: 'ask' },
  ],
  ['waits for the answer', { askedAtMs: 9900 }, { kind: 'wait' }],
  [
    'gives up on an answer that takes too long',
    { askedAtMs: 9899 },
    {
      kind: 'record',
      outcome: 'no-answer',
      reason: 'the backup job did not answer in time',
    },
  ],
  [
    'counts the wait for an answer from its own start',
    { askedAtMs: 1000, startedAtMs: 9950 },
    { kind: 'wait' },
  ],
  [
    'opens the pair that came',
    { askedAtMs: 9900, fetched: { kind: 'pair', folder: '/pair', fileNames: [] } },
    { kind: 'open', pair: { kind: 'pair', folder: '/pair', fileNames: [] } },
  ],
  [
    'records a fetch that failed as broken',
    { askedAtMs: 9900, fetched: { kind: 'failed', failure: 'no key snapshot' } },
    {
      kind: 'record',
      outcome: 'broken',
      reason: 'the backup job could not fetch the newest pair: no key snapshot',
    },
  ],
  [
    'clears a pair whose check is on record',
    { askedAtMs: 9900, lastCheck: { outcome: 'opens', atMs: 9950 } },
    { kind: 'clear' },
  ],
  [
    'clears a request with nothing published',
    { askedAtMs: 9900, hasPublished: false },
    { kind: 'clear' },
  ],
])('it %s', (_name, facts, expected) => {
  const step = pickCheckStep({
    nowMs: 10_000,
    startedAtMs: 0,
    checkEveryMs: 1000,
    checkRetryMs: 100,
    hasPublished: true,
    lastCheck: null,
    askedAtMs: null,
    fetched: null,
    ...facts,
  });

  expect(step).toStrictEqual(expected);
});
