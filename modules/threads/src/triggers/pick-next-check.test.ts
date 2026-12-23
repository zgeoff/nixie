import { expect, test } from 'bun:test';
import { pickNextCheck } from './pick-next-check.ts';
import type { CheckedWait } from './pick-next-check.ts';

test.each([
  ['nothing to do', [{ until_ms: null, gone_since_ms: null, broken: null }], null],
  [
    'the first of two waits past their end that goes',
    [
      { until_ms: 2000, gone_since_ms: null, broken: null },
      { until_ms: 1000, gone_since_ms: null, broken: null },
    ],
    604_801_000,
  ],
  [
    'an absence that nobody was told of',
    [{ until_ms: null, gone_since_ms: 1000, broken: null }],
    1500,
  ],
  [
    'an absence that was told already',
    [{ until_ms: null, gone_since_ms: 1000, broken: 'source-gone' }],
    null,
  ],
  [
    'an absence that the end comes before',
    [{ until_ms: 1200, gone_since_ms: 1000, broken: null }],
    604_801_200,
  ],
] satisfies [string, CheckedWait[], number | null][])(
  'it picks the time of the next check for %s',
  (_case, waits, atMs) => {
    expect(pickNextCheck(waits, 500)).toBe(atMs);
  },
);
