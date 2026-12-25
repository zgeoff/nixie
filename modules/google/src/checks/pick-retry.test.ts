import { expect, test } from 'bun:test';
import { pickRetry } from './pick-retry.ts';

test.each([
  ['the first failure', undefined, null, { signedInSeq: 5, tries: 1, retryAtMs: 61_000 }],
  ['the third in a row', 2, null, { signedInSeq: 5, tries: 3, retryAtMs: 241_000 }],
  ['a long row', 20, null, { signedInSeq: 5, tries: 21, retryAtMs: 3_601_000 }],
  [
    'a longer wait that Google asks',
    20,
    7_200_000,
    { signedInSeq: 5, tries: 21, retryAtMs: 7_201_000 },
  ],
  [
    'a shorter wait that Google asks',
    undefined,
    5,
    { signedInSeq: 5, tries: 1, retryAtMs: 61_000 },
  ],
])('it picks the wait after %s', (_title, tries, retryAfterMs, expected) => {
  const earlier = tries === undefined ? undefined : { signedInSeq: 5, tries, retryAtMs: 900 };
  const retry = pickRetry(earlier, { signedInSeq: 5 }, { nowMs: 1000, retryAfterMs });

  expect(retry).toStrictEqual(expected);
});

test('it starts afresh after a new sign-in', () => {
  const retry = pickRetry(
    { signedInSeq: 5, tries: 4, retryAtMs: 900 },
    { signedInSeq: 9 },
    { nowMs: 1000, retryAfterMs: null },
  );

  expect(retry).toStrictEqual({ signedInSeq: 9, tries: 1, retryAtMs: 61_000 });
});
