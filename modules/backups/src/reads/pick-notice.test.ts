import { expect, test } from 'bun:test';
import { pickNotice } from './pick-notice.ts';
import type { BackupsNotice, NoticeFacts } from './pick-notice.ts';

test.each<[string, Partial<NoticeFacts>, BackupsNotice | null]>([
  ['nothing before the first set', { firstUnanswered: null }, null],
  ['nothing for a set that waits less than an interval', { nowMs: 1099 }, null],
  ['a set that has waited an interval', { nowMs: 1100 }, { cause: 'late', sinceMs: 1100 }],
  [
    'a failed set while the next one is young',
    { nowMs: 1099, answered: { state: 'failed', receivedAtMs: 50 } },
    { cause: 'failed', sinceMs: 50 },
  ],
  [
    'a late set over the failed one before it',
    { nowMs: 1100, answered: { state: 'failed', receivedAtMs: 50 } },
    { cause: 'late', sinceMs: 1100 },
  ],
  [
    'nothing once a set was published',
    { firstUnanswered: null, answered: { state: 'published', receivedAtMs: 50 } },
    null,
  ],
])('it shows %s', (_name, facts, expected) => {
  const notice = pickNotice({
    nowMs: 500,
    everyMs: 1000,
    answered: null,
    firstUnanswered: { stagedAtMs: 100 },
    ...facts,
  });

  expect(notice).toStrictEqual(expected);
});
