import { expect, test } from 'bun:test';
import { pickSleepMs } from './pick-sleep-ms.ts';

test('it picks the whole back-off when that is longer than the interval', () => {
  const sleepMs = pickSleepMs({
    everyMs: 30_000,
    backOffMs: 60_000,
    atMs: 1000,
    nowMs: 1200,
    nextAtMs: 1000,
    hasAppended: false,
  });

  expect(sleepMs).toBe(60_000);
});

test.each([
  { title: 'its interval with no due time', nextAtMs: null, hasAppended: false, sleepMs: 60_000 },
  { title: 'until a later due time', nextAtMs: 1500, hasAppended: false, sleepMs: 300 },
  {
    title: 'its interval before a due time past it',
    nextAtMs: 90_000,
    hasAppended: false,
    sleepMs: 60_000,
  },
  {
    title: 'no time when work fell due during the round',
    nextAtMs: 1100,
    hasAppended: false,
    sleepMs: 0,
  },
  {
    title: 'the back-off when due work is left and nothing was appended',
    nextAtMs: 1000,
    hasAppended: false,
    sleepMs: 500,
  },
  {
    title: 'no time when due work is left and the round appended',
    nextAtMs: 1000,
    hasAppended: true,
    sleepMs: 0,
  },
])('it picks $title', (row) => {
  const sleepMs = pickSleepMs({
    everyMs: 60_000,
    backOffMs: 500,
    atMs: 1000,
    nowMs: 1200,
    nextAtMs: row.nextAtMs,
    hasAppended: row.hasAppended,
  });

  expect(sleepMs).toBe(row.sleepMs);
});
