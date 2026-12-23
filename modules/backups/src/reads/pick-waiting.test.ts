import { expect, test } from 'bun:test';
import { pickWaiting } from './pick-waiting.ts';
import type { WaitingFacts } from './pick-waiting.ts';

type Expected = readonly [setID: string | null, sinceMs: number | null, nextAtMs: number | null];

test.each<[string, Partial<WaitingFacts>, Expected]>([
  ['nothing right after a start', {}, [null, null, 2000]],
  [
    'nothing while the set that waits is young',
    { firstUnanswered: { setID: 'young', stagedAtMs: 100 } },
    [null, null, 1100],
  ],
  [
    'a set that nobody received for an interval',
    { nowMs: 1100, firstUnanswered: { setID: 'late', stagedAtMs: 100 } },
    ['late', 1100, null],
  ],
  [
    'nothing for a set that waited while nixie was off',
    { nowMs: 5100, startedAtMs: 5000, firstUnanswered: { setID: 'old', stagedAtMs: 100 } },
    [null, null, 6000],
  ],
  [
    'the first failed set before a late one',
    {
      nowMs: 9000,
      firstFailed: { setID: 'failed', receivedAtMs: 300 },
      firstUnanswered: { setID: 'late', stagedAtMs: 100 },
    },
    ['failed', 300, null],
  ],
  [
    'the first check that failed',
    { firstFailedCheck: { setID: 'checked', outcome: 'broken', atMs: 400 } },
    ['checked', 400, 2000],
  ],
])('it shows %s', (_name, facts, expected) => {
  const waiting = pickWaiting({
    nowMs: 500,
    everyMs: 1000,
    startedAtMs: 0,
    lastPublished: null,
    firstFailed: null,
    firstUnanswered: null,
    firstFailedCheck: null,
    ...facts,
  });

  const [item] = waiting.items;

  expect([item?.subject.id ?? null, item?.sinceMs ?? null, waiting.nextAtMs]).toStrictEqual([
    ...expected,
  ]);
});
