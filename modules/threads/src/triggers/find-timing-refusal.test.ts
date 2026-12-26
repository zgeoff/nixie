import { expect, test } from 'bun:test';
import { findTimingRefusal } from './find-timing-refusal.ts';

test.each([
  ['after the end', 7_200_000],
  ['at the end', 3_600_000],
])('it refuses a wait whose one time comes %s', (_case, comesAtMs) => {
  const refused = findTimingRefusal(
    { untilMs: 3_600_000, windowMs: undefined },
    { nowMs: 0, comesAtMs },
  );

  expect(refused).toStrictEqual({
    kind: 'refused',
    path: 'untilMs',
    reason:
      'The trigger ends before what it waits for comes. Set an end after that time, or leave it out.',
  });
});

test('it takes a wait whose one time comes before the end', () => {
  const refused = findTimingRefusal(
    { untilMs: 3_600_000, windowMs: undefined },
    { nowMs: 0, comesAtMs: 3_599_999 },
  );

  expect(refused).toBeNull();
});
