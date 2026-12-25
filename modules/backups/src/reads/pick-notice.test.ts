import { expect, test } from 'bun:test';
import type { PickedNotice } from '../types.ts';
import { pickNotice } from './pick-notice.ts';
import type { NoticeFacts } from './pick-notice.ts';

test.each<[string, Partial<NoticeFacts>, PickedNotice]>([
  ['nothing right after a start', {}, { notice: null, nextAtMs: 2000 }],
  [
    'nothing while the set that waits is young',
    { firstUnanswered: { setID: 'young', stagedAtMs: 100 } },
    { notice: null, nextAtMs: 1100 },
  ],
  [
    'a set that nobody received for an interval',
    { nowMs: 1100, firstUnanswered: { setID: 'late', stagedAtMs: 100 } },
    { notice: { cause: 'late', sinceMs: 1100, setID: 'late' }, nextAtMs: null },
  ],
  [
    'nothing for a set that waited while nixie was off',
    { nowMs: 5100, startedAtMs: 5000, firstUnanswered: { setID: 'old', stagedAtMs: 100 } },
    { notice: null, nextAtMs: 6000 },
  ],
  [
    'the first failed set before a late one',
    {
      nowMs: 9000,
      firstFailed: { setID: 'failed', receivedAtMs: 300 },
      firstUnanswered: { setID: 'late', stagedAtMs: 100 },
    },
    { notice: { cause: 'failed', sinceMs: 300, setID: 'failed' }, nextAtMs: null },
  ],
  [
    'the first check that failed',
    { firstFailedCheck: { setID: 'checked', outcome: 'broken', atMs: 400 } },
    { notice: { cause: 'check', sinceMs: 400, setID: 'checked' }, nextAtMs: 2000 },
  ],
  [
    'a set that is due and was never staged',
    { nowMs: 2000 },
    { notice: { cause: 'late', sinceMs: 2000, setID: null }, nextAtMs: null },
  ],
])('it shows %s', (_name, facts, expected) => {
  const picked = pickNotice({
    nowMs: 500,
    everyMs: 1000,
    startedAtMs: 0,
    lastPublished: null,
    firstFailed: null,
    firstUnanswered: null,
    firstFailedCheck: null,
    ...facts,
  });

  expect(picked).toStrictEqual(expected);
});
